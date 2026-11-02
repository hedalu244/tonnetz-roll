import { z } from 'zod';
import {
  DEFAULT_TRACK_VIEW,
  err,
  scaleFromKeySignature,
  validateProject,
} from '../../core/model';
import type {
  Diagnostic,
  Project,
  Result,
  TrackId,
  TrackView,
} from '../../core/model';
import type {
  ProjectDecoder,
  ProjectEncoder,
  ProjectLoad,
  ProjectLoadError,
  ProjectSaveError,
} from '../../ports';

const envelopeSchema = z.object({
  formatVersion: z.number(),
  project: z.unknown(),
  trackViews: z.unknown().optional(),
});

const trackViewSchema = z
  .object({
    visible: z.boolean().optional(),
    locked: z.boolean().optional(),
    muted: z.boolean().optional(),
    soloed: z.boolean().optional(),
  })
  .partial();

const trackViewsSchema = z.record(z.string(), trackViewSchema);

function migrateProjectV1ToV2(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    return input;
  const project = input as Record<string, unknown>;
  const tracks = Array.isArray(project.tracks)
    ? project.tracks.map((track, index) => {
        if (typeof track !== 'object' || track === null || Array.isArray(track))
          return track;
        return { ...(track as Record<string, unknown>), colorIndex: index };
      })
    : project.tracks;
  return { ...project, schemaVersion: 2, tracks };
}

function migrateProjectV2ToV3(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    return input;
  const project = input as Record<string, unknown>;
  const tracks = Array.isArray(project.tracks)
    ? project.tracks.map((track) => {
        if (typeof track !== 'object' || track === null || Array.isArray(track))
          return track;
        return { ...(track as Record<string, unknown>), passthrough: [] };
      })
    : project.tracks;
  return { ...project, schemaVersion: 3, tracks, conductorEvents: [] };
}

type ProjectMigration = Readonly<{
  project: unknown;
  diagnostics: readonly Diagnostic[];
}>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function migrateProjectV3ToV4(input: unknown): ProjectMigration {
  if (!isRecord(input)) return { project: input, diagnostics: [] };
  if (!Array.isArray(input.conductorEvents) || !Array.isArray(input.tracks))
    return { project: input, diagnostics: [] };
  const tracks = input.tracks;
  if (
    tracks.some(
      (track) => !isRecord(track) || !Array.isArray(track.passthrough),
    )
  ) {
    return { project: input, diagnostics: [] };
  }
  const validationTracks = tracks.map((track) => ({
    ...(track as Record<string, unknown>),
    color: null,
  }));
  if (
    !validateProject({
      ...input,
      schemaVersion: 5,
      tracks: validationTracks,
      scaleMap: [],
    }).ok
  ) {
    return { project: input, diagnostics: [] };
  }

  const scalesByTick = new Map<
    number,
    Readonly<{ fifths: number; mode: 'major' | 'minor' }>
  >();
  let conflictingCount = 0;
  let firstConflict: string | undefined;
  let invalidCount = 0;
  let firstInvalid: string | undefined;

  function moveEvents(events: readonly unknown[], location: string): unknown[] {
    return events.filter((rawEvent, index) => {
      if (!isRecord(rawEvent) || !isRecord(rawEvent.event)) return true;
      const event = rawEvent.event;
      if (event.type !== 'keySignature') return true;
      const scale = scaleFromKeySignature(event.key, event.scale);
      const tick = rawEvent.tick;
      const hasValidTick =
        typeof tick === 'number' && Number.isSafeInteger(tick) && tick >= 0;
      if (scale === null) {
        invalidCount += 1;
        firstInvalid ??= `${location}[${index}], tick ${String(tick)}`;
        return true;
      }
      if (!hasValidTick) return true;
      const previous = scalesByTick.get(tick);
      if (
        previous !== undefined &&
        (previous.fifths !== scale.fifths || previous.mode !== scale.mode)
      ) {
        conflictingCount += 1;
        firstConflict ??= `${location}[${index}], tick ${tick}`;
      }
      scalesByTick.set(tick, scale);
      return false;
    });
  }

  const conductorEvents = moveEvents(input.conductorEvents, 'conductorEvents');
  const migratedTracks = tracks.map((rawTrack, index) => {
    const track = rawTrack as Record<string, unknown>;
    return {
      ...track,
      passthrough: moveEvents(
        track.passthrough as readonly unknown[],
        `Track ${index + 1}.passthrough`,
      ),
    };
  });
  const diagnostics: Diagnostic[] = [];
  if (conflictingCount > 0 && firstConflict !== undefined) {
    diagnostics.push(
      Object.freeze({
        code: 'conflicting-key-signature-repaired',
        severity: 'warning',
        message: `同じ tick の競合調号を ${conflictingCount} 件、Project の後の値に補正しました。最初: ${firstConflict}。`,
        noteIds: Object.freeze([]),
      }),
    );
  }
  if (invalidCount > 0 && firstInvalid !== undefined) {
    diagnostics.push(
      Object.freeze({
        code: 'invalid-key-signature-preserved',
        severity: 'warning',
        message: `不正な調号を ${invalidCount} 件、passthrough に保持しました。最初: ${firstInvalid}。`,
        noteIds: Object.freeze([]),
      }),
    );
  }
  return {
    project: {
      ...input,
      schemaVersion: 4,
      conductorEvents,
      tracks: migratedTracks,
      scaleMap: [...scalesByTick.entries()]
        .sort(([left], [right]) => left - right)
        .map(([at, scale]) => ({ at, scale })),
    },
    diagnostics: Object.freeze(diagnostics),
  };
}

function migrateProjectV4ToV5(input: unknown): unknown {
  if (!isRecord(input)) return input;
  const tracks = Array.isArray(input.tracks)
    ? input.tracks.map((track) => {
        if (!isRecord(track)) return track;
        return { ...track, color: null };
      })
    : input.tracks;
  return { ...input, schemaVersion: 5, tracks };
}

function loadError(
  code: ProjectLoadError['code'],
  message: string,
): Result<never, ProjectLoadError> {
  return err(Object.freeze({ code, message }));
}

export const decodeProject: ProjectDecoder = (text) => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return loadError(
      'InvalidJson',
      'プロジェクトの JSON を解析できませんでした。',
    );
  }

  const envelope = envelopeSchema.safeParse(parsed);
  if (!envelope.success) {
    return loadError(
      'InvalidFormat',
      'プロジェクトファイルの形式が正しくありません。',
    );
  }
  if (
    envelope.data.formatVersion !== 1 &&
    envelope.data.formatVersion !== 2 &&
    envelope.data.formatVersion !== 3 &&
    envelope.data.formatVersion !== 4 &&
    envelope.data.formatVersion !== 5
  ) {
    return loadError('UnknownVersion', '対応していないプロジェクト形式です。');
  }

  let projectInput = envelope.data.project;
  const diagnostics: Diagnostic[] = [];
  if (envelope.data.formatVersion <= 2) {
    if (envelope.data.formatVersion === 1)
      projectInput = migrateProjectV1ToV2(projectInput);
    projectInput = migrateProjectV2ToV3(projectInput);
  }
  if (envelope.data.formatVersion <= 3) {
    const migration = migrateProjectV3ToV4(projectInput);
    projectInput = migration.project;
    diagnostics.push(...migration.diagnostics);
  }
  if (envelope.data.formatVersion <= 4) {
    projectInput = migrateProjectV4ToV5(projectInput);
  }
  const projectResult = validateProject(projectInput);
  if (!projectResult.ok) {
    return loadError(
      'InvalidProject',
      'プロジェクトの内容が正しくありません。',
    );
  }

  const trackViewsInput =
    envelope.data.trackViews === undefined ? {} : envelope.data.trackViews;
  const trackViewsResult = trackViewsSchema.safeParse(trackViewsInput);
  if (!trackViewsResult.success) {
    return loadError(
      'InvalidFormat',
      'トラック表示設定の形式が正しくありません。',
    );
  }

  const trackIds = new Set(projectResult.value.tracks.map(({ id }) => id));
  const trackViews: Record<TrackId, TrackView> = {};
  for (const [id, view] of Object.entries(trackViewsResult.data)) {
    if (!trackIds.has(id as TrackId)) {
      diagnostics.push(
        Object.freeze({
          code: 'unknown-track-view',
          severity: 'info',
          message: `存在しないトラック「${id}」の表示設定を破棄しました。`,
          noteIds: Object.freeze([]),
        }),
      );
      continue;
    }
    trackViews[id as TrackId] = Object.freeze({
      visible: view.visible ?? DEFAULT_TRACK_VIEW.visible,
      locked: view.locked ?? DEFAULT_TRACK_VIEW.locked,
      muted: view.muted ?? DEFAULT_TRACK_VIEW.muted,
      soloed: view.soloed ?? DEFAULT_TRACK_VIEW.soloed,
    });
  }

  for (const track of projectResult.value.tracks) {
    trackViews[track.id] ??= DEFAULT_TRACK_VIEW;
  }

  const loaded: ProjectLoad = Object.freeze({
    project: projectResult.value,
    trackViews: Object.freeze(trackViews),
    diagnostics: Object.freeze(diagnostics),
  });
  return Object.freeze({ ok: true, value: loaded });
};

export const encodeProject: ProjectEncoder = (
  project: Project,
  trackViews: Readonly<Record<TrackId, TrackView>>,
): Result<string, ProjectSaveError> => {
  if (!validateProject(project).ok)
    return Object.freeze({
      ok: false,
      error: Object.freeze({
        code: 'EncodeFailed',
        message: 'Project またはトラック色が正しくありません。',
      }),
    });
  try {
    return Object.freeze({
      ok: true,
      value: JSON.stringify({ formatVersion: 5, project, trackViews }, null, 2),
    });
  } catch {
    return Object.freeze({
      ok: false,
      error: Object.freeze({
        code: 'EncodeFailed',
        message: 'プロジェクトを JSON に変換できませんでした。',
      }),
    });
  }
};
