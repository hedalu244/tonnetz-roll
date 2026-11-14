import { tickToX, xToTick } from '../../core/geometry';
import type { Point, Rect } from '../../core/geometry';
import type {
  GestureInput,
  GestureState,
  GestureTransition,
  LoopRangeStart,
} from './gesture-types';
import { IDLE_STATE, transition } from './gesture-transition';
import type { LoopRange } from '../editor';
import { boundedX } from './gesture-geometry';

function snapshotLoopRangeContext(context: LoopRangeStart): LoopRangeStart {
  return Object.freeze({
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    timeAxis: Object.freeze({ ...context.timeAxis }),
    snap: Object.freeze({
      ...context.snap,
      grid: Object.freeze({ ...context.snap.grid }),
    }),
    bounds: Object.freeze({ ...context.bounds }),
  });
}

function moveLoopRange(
  context: LoopRangeStart,
  previousRect: Rect | null,
  point: Point,
): Readonly<{ rect: Rect | null; loopRange: LoopRange | null }> {
  if (
    previousRect === null &&
    Math.abs(point.x - context.startPoint.x) <= context.dragThresholdPx
  )
    return Object.freeze({ rect: null, loopRange: null });

  const startX = boundedX(context.startPoint.x, context.bounds);
  const endX = boundedX(point.x, context.bounds);
  let first: ReturnType<typeof xToTick>;
  let last: ReturnType<typeof xToTick>;
  if (context.fixedTick === null) {
    first = xToTick(context.timeAxis, Math.min(startX, endX), context.snap);
    last = xToTick(context.timeAxis, Math.max(startX, endX), context.snap);
  } else {
    const movingTick = xToTick(context.timeAxis, endX, context.snap);
    first = context.fixedTick < movingTick ? context.fixedTick : movingTick;
    last = context.fixedTick < movingTick ? movingTick : context.fixedTick;
  }
  if (first === last)
    return Object.freeze({
      rect: Object.freeze({
        x: tickToX(context.timeAxis, first),
        y: context.bounds.y,
        width: 0,
        height: context.bounds.height,
      }),
      loopRange: null,
    });

  const start = first < last ? first : last;
  const end = first < last ? last : first;
  const x = tickToX(context.timeAxis, start);
  const right = tickToX(context.timeAxis, end);
  return Object.freeze({
    rect: Object.freeze({
      x,
      y: context.bounds.y,
      width: right - x,
      height: context.bounds.height,
    }),
    loopRange: Object.freeze({ start, end }),
  });
}

export function beginLoopRange(context: LoopRangeStart): GestureTransition {
  context = snapshotLoopRangeContext(context);
  const state: GestureState = Object.freeze({
    status: 'active',
    kind: 'loop-range',
    context,
    rect: null,
    loopRange: null,
  });
  return transition(state);
}

export function reduceLoopRange(
  state: Extract<GestureState, { kind: 'loop-range' }>,
  input: Extract<GestureInput, { type: 'move' | 'end' }>,
): GestureTransition {
  const next = moveLoopRange(state.context, state.rect, input.point);
  if (input.type === 'move')
    return transition(
      Object.freeze({
        status: 'active',
        kind: 'loop-range',
        context: state.context,
        ...next,
      }),
    );
  if (next.rect === null) return transition(IDLE_STATE);
  return transition(
    IDLE_STATE,
    Object.freeze({
      kind: 'loop-range',
      loopRange: next.loopRange,
    }),
  );
}
