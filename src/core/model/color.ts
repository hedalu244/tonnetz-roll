import { err, ok } from './values';
import type { OklchColor, Result } from './types';

export type ColorError = Readonly<{
  code:
    | 'invalid-color'
    | 'invalid-color-components'
    | 'invalid-color-lightness'
    | 'invalid-color-chroma'
    | 'invalid-color-hue'
    | 'invalid-color-alpha';
  message: string;
}>;

function colorError(code: ColorError['code'], message: string): ColorError {
  return Object.freeze({ code, message });
}

export function makeOklchColor(input: unknown): Result<OklchColor, ColorError> {
  if (typeof input !== 'object' || input === null || Array.isArray(input))
    return err(
      colorError('invalid-color', '色はオブジェクトである必要があります。'),
    );
  const record = input as Record<string, unknown>;
  const keys = Object.keys(record);
  if (
    keys.length !== 4 ||
    !['l', 'c', 'h', 'alpha'].every((key) => Object.hasOwn(record, key))
  )
    return err(
      colorError(
        'invalid-color-components',
        '色には l、c、h、alpha の4成分が必要です。',
      ),
    );
  const { l, c, h, alpha } = record;
  if (typeof l !== 'number' || !Number.isFinite(l) || l < 0 || l > 1)
    return err(
      colorError('invalid-color-lightness', 'l は0から1の有限値が必要です。'),
    );
  if (typeof c !== 'number' || !Number.isFinite(c) || c < 0)
    return err(
      colorError('invalid-color-chroma', 'c は非負の有限値が必要です。'),
    );
  if (typeof h !== 'number' || !Number.isFinite(h))
    return err(colorError('invalid-color-hue', 'h は有限値が必要です。'));
  if (
    typeof alpha !== 'number' ||
    !Number.isFinite(alpha) ||
    alpha < 0 ||
    alpha > 1
  )
    return err(
      colorError('invalid-color-alpha', 'alpha は0から1の有限値が必要です。'),
    );
  const normalizedHue = ((h % 360) + 360) % 360;
  return ok(
    Object.freeze({
      l: l === 0 ? 0 : l,
      c: c === 0 ? 0 : c,
      h: normalizedHue === 0 ? 0 : normalizedHue,
      alpha: alpha === 0 ? 0 : alpha,
    }),
  );
}

export function sameOklchColor(left: OklchColor, right: OklchColor): boolean {
  return (
    left.l === right.l &&
    left.c === right.c &&
    left.h === right.h &&
    left.alpha === right.alpha
  );
}
