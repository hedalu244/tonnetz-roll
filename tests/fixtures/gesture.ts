import type { GestureOptions } from '../../src/application/config';

export const DEFAULT_GESTURE_OPTIONS: GestureOptions = Object.freeze({
  duplicate: false,
  axis: 'free',
  snap: false,
  selectionOperation: 'replace',
});

export function gestureOptions(
  overrides: Partial<GestureOptions> = {},
): GestureOptions {
  return Object.freeze({ ...DEFAULT_GESTURE_OPTIONS, ...overrides });
}
