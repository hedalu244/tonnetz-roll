import { makeOklchColor } from '../../core/model';
import type { OklchValue } from './config';
import { isRecord } from './config-diagnostics';

export function normalizeHue(value: number): number {
  const hue = ((value % 360) + 360) % 360;
  return hue === 0 ? 0 : hue;
}

export function parseOklchValue(value: unknown): OklchValue | null {
  if (!isRecord(value)) return null;
  const result = makeOklchColor(value);
  return result.ok ? result.value : null;
}

export function cloneColor(color: OklchValue): OklchValue {
  return Object.freeze({
    l: color.l,
    c: color.c,
    h: color.h,
    alpha: color.alpha,
  });
}

export function colorCopy(color: OklchValue | null): OklchValue | null {
  return color === null ? null : cloneColor(color);
}
