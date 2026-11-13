import type { ScaleDefinition, ValidationIssue } from './types';
import { addIssue, isRecord } from './validation/shared';

export const SCALE_FIFTHS_MIN = -7;
export const SCALE_FIFTHS_MAX = 7;

export function readScale(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): ScaleDefinition {
  if (!isRecord(value)) {
    addIssue(
      issues,
      path,
      'invalid-scale',
      'scale はオブジェクトである必要があります。',
    );
    return { fifths: 0, mode: 'major' };
  }
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 2 || !keys.includes('fifths') || !keys.includes('mode')) {
    addIssue(
      issues,
      path,
      'invalid-scale',
      'scale は fifths と mode だけを持つ必要があります。',
    );
    return { fifths: 0, mode: 'major' };
  }

  const fifths = value.fifths;
  if (
    typeof fifths !== 'number' ||
    !Number.isSafeInteger(fifths) ||
    fifths < SCALE_FIFTHS_MIN ||
    fifths > SCALE_FIFTHS_MAX
  ) {
    addIssue(
      issues,
      `${path}.fifths`,
      'invalid-scale-fifths',
      `fifths は ${SCALE_FIFTHS_MIN}..${SCALE_FIFTHS_MAX} の整数である必要があります。`,
    );
  }
  const mode = value.mode;
  if (mode !== 'major' && mode !== 'minor') {
    addIssue(
      issues,
      `${path}.mode`,
      'invalid-scale-mode',
      "mode は 'major' または 'minor' である必要があります。",
    );
  }
  return {
    fifths:
      typeof fifths === 'number' &&
      Number.isSafeInteger(fifths) &&
      fifths >= SCALE_FIFTHS_MIN &&
      fifths <= SCALE_FIFTHS_MAX
        ? fifths
        : 0,
    mode: mode === 'minor' ? 'minor' : 'major',
  };
}

export function isValidScale(value: unknown): value is ScaleDefinition {
  const issues: ValidationIssue[] = [];
  readScale(value, 'scale', issues);
  return issues.length === 0;
}

export function scaleFromKeySignature(
  key: unknown,
  scale: unknown,
): ScaleDefinition | null {
  if (
    typeof key !== 'number' ||
    !Number.isSafeInteger(key) ||
    key < SCALE_FIFTHS_MIN ||
    key > SCALE_FIFTHS_MAX ||
    (scale !== 0 && scale !== 1)
  ) {
    return null;
  }
  const definition = Object.freeze({
    fifths: key,
    mode: scale === 1 ? 'minor' : 'major',
  });
  return isValidScale(definition) ? definition : null;
}
