import { err, ok } from '../core/model';
import type { Project, Result } from '../core/model';
import type { PitchError } from '../core/pitch';
import { inspectPitchSpace } from '../core/pitch';

export type ProjectCompatibilityError =
  PitchError | Readonly<{ code: 'UnsupportedKeyboard'; message: string }>;

export function validateEditableProject(
  project: Project,
): Result<void, ProjectCompatibilityError> {
  const capabilities = inspectPitchSpace(project.space);
  if (!capabilities.ok) return err(capabilities.error);
  if (!capabilities.value.supportsStandardKeyboard) {
    return err(
      Object.freeze({
        code: 'UnsupportedKeyboard',
        message: 'この音律は現在のキーボード表示に対応していません。',
      }),
    );
  }
  return ok(undefined);
}
