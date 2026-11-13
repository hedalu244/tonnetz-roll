import type { GestureOptions } from '../../src/application/config';
import type { GestureCommit } from '../../src/application/interaction';

export type EditGestureCommit = Extract<GestureCommit, { kind: 'edit' }>;
export type SelectionGestureCommit = Extract<
  GestureCommit,
  { kind: 'selection' }
>;
export type LoopRangeGestureCommit = Extract<
  GestureCommit,
  { kind: 'loop-range' }
>;

export function expectEditGestureCommit(
  commit: GestureCommit | null,
): EditGestureCommit {
  if (commit?.kind !== 'edit') throw new Error('expected edit gesture commit');
  return commit;
}

export function expectSelectionGestureCommit(
  commit: GestureCommit | null,
): SelectionGestureCommit {
  if (commit?.kind !== 'selection')
    throw new Error('expected selection gesture commit');
  return commit;
}

export function expectLoopRangeGestureCommit(
  commit: GestureCommit | null,
): LoopRangeGestureCommit {
  if (commit?.kind !== 'loop-range')
    throw new Error('expected loop range gesture commit');
  return commit;
}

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
