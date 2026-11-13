import type { OklchValue } from '../../application/config';

export function replaceColor<T extends readonly OklchValue[]>(
  palette: T,
  index: number,
  color: OklchValue,
): T {
  return Object.freeze(
    palette.map((value, currentIndex) =>
      currentIndex === index ? color : value,
    ),
  ) as T;
}
