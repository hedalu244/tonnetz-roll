import type { OklchValue } from './config';
import { normalizeHue } from './color-values';

export type OklabValue = Readonly<{ l: number; a: number; b: number }>;

export function toOklab(color: OklchValue): OklabValue {
  const angle = (color.h * Math.PI) / 180;
  return Object.freeze({
    l: color.l,
    a: color.c * Math.cos(angle),
    b: color.c * Math.sin(angle),
  });
}

export function fromOklab(
  l: number,
  a: number,
  b: number,
  alpha: number,
): OklchValue | null {
  if (![l, a, b, alpha].every(Number.isFinite)) return null;
  const chroma = Math.hypot(a, b);
  const hue =
    chroma === 0 ? 0 : normalizeHue((Math.atan2(b, a) * 180) / Math.PI);
  if (![chroma, hue].every(Number.isFinite)) return null;
  return Object.freeze({ l, c: chroma, h: hue, alpha });
}
