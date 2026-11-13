import type { Rect } from '../../core/geometry';

export function boundedX(x: number, bounds: Rect): number {
  return Math.max(bounds.x, Math.min(bounds.x + bounds.width, x));
}
