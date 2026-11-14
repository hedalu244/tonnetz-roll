import { describe, expect, test } from 'vitest';
import {
  gestureLoopRange,
  reduceGesture,
} from '../../src/application/interaction';
import type {
  GestureState,
  LoopRangeStart,
} from '../../src/application/interaction';
import type { Tick } from '../../src/core/model';
import { createProject, deepFreeze } from '../fixtures/project';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import { gestureOptions } from '../fixtures/gesture';

const project = deepFreeze(createProject({ ppq: 480 }));
const idle: GestureState = Object.freeze({ status: 'idle' });
const snap = deepFreeze({
  enabled: true,
  grid: gridMap(project, {
    noteQuarters: 1,
    kind: 'straight',
    swing: 0,
  }),
  rounding: 'nearest' as const,
});

function beginLoopRange(startTick: number, fixedTick: number | null = null) {
  const context: LoopRangeStart = deepFreeze({
    kind: 'loop-range',
    pointerId: 45,
    startPoint: { x: startTick, y: 12 },
    timeAxis: { originTick: 0 as Tick, originX: 0, pixelsPerTick: 1 },
    snap,
    bounds: { x: 0, y: 0, width: 4000, height: 24 },
    dragThresholdPx: 4,
    fixedTick: fixedTick === null ? null : (fixedTick as Tick),
  });
  return reduceGesture(idle, deepFreeze({ type: 'begin', context })).state;
}

function moveTo(state: GestureState, x: number): GestureState {
  return reduceGesture(
    state,
    deepFreeze({
      type: 'move',
      pointerId: 45,
      point: { x, y: 12 },
      options: gestureOptions(),
    }),
  ).state;
}

describe('C05 loop range gesture', () => {
  test('moves either endpoint with snapping and preserves the opposite tick', () => {
    const endDrag = beginLoopRange(2880, 960);
    expect(gestureLoopRange(moveTo(endDrag, 2884))).toBeNull();
    expect(gestureLoopRange(moveTo(endDrag, 3360))).toEqual({
      start: 960,
      end: 3360,
    });
    expect(gestureLoopRange(moveTo(endDrag, 960))).toBeNull();

    const crossingStart = beginLoopRange(960, 2880);
    expect(gestureLoopRange(moveTo(crossingStart, 3360))).toEqual({
      start: 2880,
      end: 3360,
    });
  });

  test('does not round the fixed tick', () => {
    const state = beginLoopRange(2880, 970);
    expect(gestureLoopRange(moveTo(state, 3400))).toEqual({
      start: 970,
      end: 3360,
    });
  });

  test('does not commit when the end remains below the drag threshold', () => {
    const state = beginLoopRange(960);
    const result = reduceGesture(
      state,
      deepFreeze({
        type: 'end',
        pointerId: 45,
        point: { x: 963, y: 12 },
        options: gestureOptions(),
      }),
    );

    expect(result.state).toEqual(idle);
    expect(result.commit).toBeNull();
  });

  test('commits an empty range after crossing the threshold and returning to start', () => {
    const state = beginLoopRange(960);
    const dragged = moveTo(state, 1440);
    expect(gestureLoopRange(dragged)).toEqual({ start: 960, end: 1440 });

    const returned = moveTo(dragged, 960);
    expect(gestureLoopRange(returned)).toBeNull();
    const result = reduceGesture(
      returned,
      deepFreeze({
        type: 'end',
        pointerId: 45,
        point: { x: 960, y: 12 },
        options: gestureOptions(),
      }),
    );

    expect(result.state).toEqual(idle);
    expect(result.commit).toEqual({ kind: 'loop-range', loopRange: null });
  });
});
