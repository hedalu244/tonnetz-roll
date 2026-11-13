import type { OklchValue } from './config';
import { cloneColor } from './color-values';
import { fromOklab, toOklab } from './oklab';

export function mixOklabPremultiplied(
  left: OklchValue,
  right: OklchValue,
  weight: number,
): OklchValue | null {
  if (weight === 0) return cloneColor(left);
  if (weight === 1) return cloneColor(right);
  const inverse = 1 - weight;
  const leftLab = toOklab(left);
  const rightLab = toOklab(right);
  const alpha = left.alpha * inverse + right.alpha * weight;
  const l =
    leftLab.l * left.alpha * inverse + rightLab.l * right.alpha * weight;
  const a =
    leftLab.a * left.alpha * inverse + rightLab.a * right.alpha * weight;
  const b =
    leftLab.b * left.alpha * inverse + rightLab.b * right.alpha * weight;
  if (![alpha, l, a, b].every(Number.isFinite)) return null;
  if (alpha === 0) return Object.freeze({ l: 0, c: 0, h: 0, alpha: 0 });
  return fromOklab(l / alpha, a / alpha, b / alpha, alpha);
}
