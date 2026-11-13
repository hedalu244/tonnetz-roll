import type { OklchValue } from '../application/config';

export function sameOklchColor(
  left: OklchValue | null,
  right: OklchValue | null,
): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      left.l === right.l &&
      left.c === right.c &&
      (left.h - right.h) % 360 === 0 &&
      left.alpha === right.alpha)
  );
}
