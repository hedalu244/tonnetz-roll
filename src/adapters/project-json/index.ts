import { z } from 'zod';
import { DEFAULT_TRACK_VIEW, err, validateProject } from '../../core/model';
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

function migrateProjectV3ToV4(input: unknown): unknown {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    return input;
  const project = input as Record<string, unknown>;
  return { ...project, schemaVersion: 4, scaleMap: [] };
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
    envelope.data.formatVersion !== 4
  ) {
    return loadError('UnknownVersion', '対応していないプロジェクト形式です。');
  }

  let projectInput = envelope.data.project;
  if (envelope.data.formatVersion <= 2) {
    if (envelope.data.formatVersion === 1)
      projectInput = migrateProjectV1ToV2(projectInput);
    projectInput = migrateProjectV2ToV3(projectInput);
  }
  if (envelope.data.formatVersion <= 3)
    projectInput = migrateProjectV3ToV4(projectInput);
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
  const diagnostics: Diagnostic[] = [];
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
  try {
    return Object.freeze({
      ok: true,
      value: JSON.stringify({ formatVersion: 4, project, trackViews }, null, 2),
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
