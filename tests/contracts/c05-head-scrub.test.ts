import { describe, expect, test } from 'vitest';
import { makeTick, type Tick } from '../../src/core/model';
import {
  reduceHeadScrub,
  type HeadScrubState,
} from '../../src/application/interaction';
import { deepFreeze } from '../fixtures/project';

function tick(value: number): Tick {
  const result = makeTick(value);
  if (!result.ok) throw new Error('fixture tick is invalid');
  return result.value;
}

const idle: HeadScrubState = Object.freeze({ status: 'idle' });

describe('C05 head scrub', () => {
  test('begins with the pointer and head position captured', () => {
    const originHead = tick(480);
    const transition = reduceHeadScrub(
      idle,
      deepFreeze({ type: 'begin', pointerId: 7, originHead }),
    );

    expect(transition).toEqual({
      state: { status: 'active', pointerId: 7, originHead },
      restoreHead: null,
    });
    expect(Object.isFrozen(transition.state)).toBe(true);
  });

  test('ignores a second begin while active and an end from another pointer', () => {
    const active = reduceHeadScrub(
      idle,
      deepFreeze({ type: 'begin', pointerId: 7, originHead: tick(120) }),
    ).state;

    const begunAgain = reduceHeadScrub(
      active,
      deepFreeze({ type: 'begin', pointerId: 8, originHead: tick(360) }),
    );
    const endedByOtherPointer = reduceHeadScrub(
      active,
      deepFreeze({ type: 'end', pointerId: 8 }),
    );

    expect(begunAgain).toEqual({ state: active, restoreHead: null });
    expect(begunAgain.state).toBe(active);
    expect(endedByOtherPointer).toEqual({ state: active, restoreHead: null });
    expect(endedByOtherPointer.state).toBe(active);
  });

  test('ends once for the active pointer and ignores a repeated end', () => {
    const active = reduceHeadScrub(
      idle,
      deepFreeze({ type: 'begin', pointerId: 11, originHead: tick(240) }),
    ).state;

    const ended = reduceHeadScrub(
      active,
      deepFreeze({ type: 'end', pointerId: 11 }),
    );
    const repeatedEnd = reduceHeadScrub(
      ended.state,
      deepFreeze({ type: 'end', pointerId: 11 }),
    );

    expect(ended).toEqual({ state: idle, restoreHead: null });
    expect(repeatedEnd).toEqual({ state: idle, restoreHead: null });
    expect(repeatedEnd.state).toBe(ended.state);
  });

  test('restores the original head on cancel and leaves idle unchanged', () => {
    const originHead = tick(720);
    const active = reduceHeadScrub(
      idle,
      deepFreeze({ type: 'begin', pointerId: 4, originHead }),
    ).state;

    const cancelled = reduceHeadScrub(active, deepFreeze({ type: 'cancel' }));
    const idleCancel = reduceHeadScrub(idle, deepFreeze({ type: 'cancel' }));

    expect(cancelled).toEqual({ state: idle, restoreHead: originHead });
    expect(idleCancel).toEqual({ state: idle, restoreHead: null });
    expect(idleCancel.state).toBe(idle);
  });
});
