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
    visible: z.boolean(),
    locked: z.boolean(),
    muted: z.boolean(),
    soloed: z.boolean(),
  })
  .partial();

const trackViewsSchema = z.record(z.string(), trackViewSchema);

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
  if (envelope.data.formatVersion !== 0) {
    return loadError('UnknownVersion', '対応していないプロジェクト形式です。');
  }

  const projectResult = validateProject(envelope.data.project);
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

  const diagnostics: Diagnostic[] = [];
  const trackIds = new Map<string, TrackId>(
    projectResult.value.tracks.map(({ id }) => [id, id]),
  );
  const trackViews: Record<TrackId, TrackView> = {};
  for (const [id, view] of Object.entries(trackViewsResult.data)) {
    const trackId = trackIds.get(id);
    if (trackId === undefined) {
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
    trackViews[trackId] = Object.freeze({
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
      value: JSON.stringify({ formatVersion: 0, project, trackViews }, null, 2),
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
