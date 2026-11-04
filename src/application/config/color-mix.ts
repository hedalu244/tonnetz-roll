import type { OklchValue } from './config';
import { cloneColor, normalizeHue } from './color-values';

export function mixOklabPremultiplied(
  left: OklchValue,
  right: OklchValue,
  weight: number,
): OklchValue | null {
  if (weight === 0) return cloneColor(left);
  if (weight === 1) return cloneColor(right);
  const inverse = 1 - weight;
  const leftAngle = (left.h * Math.PI) / 180;
  const rightAngle = (right.h * Math.PI) / 180;
  const alpha = left.alpha * inverse + right.alpha * weight;
  const l = left.l * left.alpha * inverse + right.l * right.alpha * weight;
  const a =
    left.c * Math.cos(leftAngle) * left.alpha * inverse +
    right.c * Math.cos(rightAngle) * right.alpha * weight;
  const b =
    left.c * Math.sin(leftAngle) * left.alpha * inverse +
    right.c * Math.sin(rightAngle) * right.alpha * weight;
  if (![alpha, l, a, b].every(Number.isFinite)) return null;
  if (alpha === 0) return Object.freeze({ l: 0, c: 0, h: 0, alpha: 0 });
  const lightness = l / alpha;
  const aa = a / alpha;
  const bb = b / alpha;
  const chroma = Math.hypot(aa, bb);
  const hue =
    chroma === 0 ? 0 : normalizeHue((Math.atan2(bb, aa) * 180) / Math.PI);
  if (![lightness, chroma, hue].every(Number.isFinite)) return null;
  return Object.freeze({ l: lightness, c: chroma, h: hue, alpha });
}
