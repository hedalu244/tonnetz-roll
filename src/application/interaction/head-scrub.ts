import type { Tick } from '../../core/model';

export type HeadScrubState =
  | Readonly<{ status: 'idle' }>
  | Readonly<{
      status: 'active';
      pointerId: number;
      originHead: Tick;
    }>;

export type HeadScrubInput =
  | Readonly<{ type: 'begin'; pointerId: number; originHead: Tick }>
  | Readonly<{ type: 'end'; pointerId: number }>
  | Readonly<{ type: 'cancel' }>;

export type HeadScrubTransition = Readonly<{
  state: HeadScrubState;
  restoreHead: Tick | null;
}>;

const IDLE_HEAD_SCRUB: HeadScrubState = Object.freeze({ status: 'idle' });

export function reduceHeadScrub(
  state: HeadScrubState,
  input: HeadScrubInput,
): HeadScrubTransition {
  if (input.type === 'cancel') {
    return state.status === 'active'
      ? Object.freeze({ state: IDLE_HEAD_SCRUB, restoreHead: state.originHead })
      : Object.freeze({ state, restoreHead: null });
  }

  if (input.type === 'begin') {
    if (state.status !== 'idle')
      return Object.freeze({ state, restoreHead: null });
    return Object.freeze({
      state: Object.freeze({
        status: 'active',
        pointerId: input.pointerId,
        originHead: input.originHead,
      }),
      restoreHead: null,
    });
  }

  if (state.status !== 'active' || state.pointerId !== input.pointerId)
    return Object.freeze({ state, restoreHead: null });
  return Object.freeze({ state: IDLE_HEAD_SCRUB, restoreHead: null });
}
