import { makeOklchColor } from '../../core/model';
import type { OklchValue } from './config';
import type { ColorModulation } from './config';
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

export function isValidModulation(value: unknown): value is ColorModulation {
  if (value === null || typeof value !== 'object') return false;
  const modulation = value as ColorModulation;
  return (
    Number.isFinite(modulation.lightnessScale) &&
    modulation.lightnessScale >= 0 &&
    modulation.lightnessScale <= 2 &&
    Number.isFinite(modulation.chromaScale) &&
    modulation.chromaScale >= 0 &&
    modulation.chromaScale <= 2
  );
}

export function modulateColor(
  color: OklchValue,
  modulation: ColorModulation,
): OklchValue | null {
  if (!isValidModulation(modulation)) return null;
  const l = Math.max(0, Math.min(1, color.l * modulation.lightnessScale));
  const c = color.c * modulation.chromaScale;
  return Number.isFinite(l) && Number.isFinite(c)
    ? cloneColor({ ...color, l, c })
    : null;
}
