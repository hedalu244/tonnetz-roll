import { err, ok } from '../core/model';
import type { Project, Result, TrackId, TrackView } from '../core/model';
import type { ProjectEncoder, ProjectSaveError, SaveFile } from '../ports';

export function projectTitleFromFileName(name: string): string {
  return name.replace(/\.tonnetz\.json$/i, '').replace(/\.json$/i, '') || name;
}

export function encodeProjectSaveFile(
  project: Project,
  trackViews: Readonly<Record<TrackId, TrackView>>,
  fileTitle: string,
  encoder: ProjectEncoder,
): Result<SaveFile, ProjectSaveError> {
  try {
    const encoded = encoder(project, trackViews);
    if (!encoded.ok) return encoded;
    return ok(
      Object.freeze({
        name: `${fileTitle}.tonnetz.json`,
        mimeType: 'application/json',
        bytes: new TextEncoder().encode(encoded.value),
      }),
    );
  } catch {
    return err(
      Object.freeze({
        code: 'EncodeFailed',
        message: 'プロジェクトを保存用データに変換できませんでした。',
      }),
    );
  }
}
