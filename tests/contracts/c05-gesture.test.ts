import { describe, expect, test } from 'vitest';
import {
  makeDuration,
  makeMidiNote,
  makeNoteId,
  makeTick,
  makeVelocity,
  type Tick,
} from '../../src/core/model';
import { type DurationPolicy } from '../../src/core/geometry';
import {
  reduceGesture,
  type GestureInput,
  type GestureStart,
  type GestureState,
} from '../../src/application/interaction';
import { createProject, deepFreeze } from '../fixtures/project';

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('gesture fixture value is invalid');
  return result.value;
}

const policy: DurationPolicy = deepFreeze({
  defaultDuration: required(makeDuration(80)),
  minDuration: required(makeDuration(1)),
  dragThresholdPx: 4,
  snap: { enabled: false, gridTicks: 10, rounding: 'nearest' },
});

function start(overrides: Partial<GestureStart> = {}): GestureStart {
  const project = createProject();
  return {
    source: 'tonnetz',
    pointerId: 7,
    startPoint: { x: 40, y: 50 },
    pitch: {
      basisId: project.space.basis.id,
      coord: { u: 2, v: -1 },
    },
    midi: required(makeMidiNote(67)),
    start: required(makeTick(100)),
    trackId: project.tracks[0]!.id,
    velocity: required(makeVelocity(96)),
    noteId: required(makeNoteId('gesture-note')),
    pixelsPerTick: 2,
    durationPolicy: policy,
    headAfterInsert: 'hold',
    ...overrides,
  };
}

const idle: GestureState = Object.freeze({ status: 'idle' });

function begin(context = start()) {
  return reduceGesture(idle, deepFreeze({ type: 'begin', context }));
}

function endAt(state: GestureState, x: number, y = 50, pointerId = 7) {
  return reduceGesture(
    state,
    deepFreeze({ type: 'end', pointerId, point: { x, y } }),
  );
}

describe('C05 gesture', () => {
  test('captures begin values and starts audition with a default length preview', () => {
    const firstPoint = { x: 40, y: 50 };
    const context = { ...start(), startPoint: firstPoint };
    const begun = reduceGesture(idle, { type: 'begin', context });

    firstPoint.x = 900;
    context.start = required(makeTick(500));
    context.pitch = {
      basisId: context.pitch.basisId,
      coord: { u: 9, v: 9 },
    };
    const ended = endAt(begun.state, 80);

    expect(begun.state.status).toBe('active');
    expect(begun.preview).toEqual({
      pitch: { basisId: 'basis-1', coord: { u: 2, v: -1 } },
      start: 100,
      duration: 80,
      sourcePoint: { x: 40, y: 50 },
    });
    expect(begun.audition).toMatchObject({ type: 'start', midi: 67 });
    expect(begun.commit).toBeNull();
    expect(ended.commit?.command).toMatchObject({
      type: 'insert-notes',
      notes: [
        {
          pitch: { basisId: 'basis-1', coord: { u: 2, v: -1 } },
          start: 100,
          duration: 20,
        },
      ],
    });
  });

  test('ignores a second begin while a gesture is active', () => {
    const begun = begin();
    const second = reduceGesture(
      begun.state,
      deepFreeze({ type: 'begin', context: start({ pointerId: 9 }) }),
    );

    expect(second.state).toBe(begun.state);
    expect(second.preview).toBe(begun.preview);
    expect(second.state.status === 'active' && second.state.context).toBe(
      begun.state.status === 'active' ? begun.state.context : undefined,
    );
    expect(second.commit).toBeNull();
    expect(second.audition).toBeNull();
  });

  test('uses horizontal drag only, including coordinates outside the source area', () => {
    const begun = begin();
    const moved = reduceGesture(
      begun.state,
      deepFreeze({
        type: 'move',
        pointerId: 7,
        point: { x: 60, y: 9000 },
      }),
    );

    expect(moved.preview).toEqual({
      pitch: start().pitch,
      start: 100,
      duration: 10,
      sourcePoint: { x: 40, y: 50 },
    });
    expect(moved.state.status).toBe('active');
    if (moved.state.status === 'active') {
      expect(moved.state.context).toBe(
        begun.state.status === 'active' ? begun.state.context : undefined,
      );
      expect(moved.state.preview).toBe(moved.preview);
    }
  });

  test('uses the end coordinate when the final move was not delivered', () => {
    const begun = begin();
    const ended = endAt(begun.state, 80, -2000);

    expect(ended.state.status).toBe('idle');
    expect(ended.preview).toBeNull();
    expect(ended.audition).toEqual({ type: 'stop', mode: 'finish' });
    expect(ended.commit).toMatchObject({
      command: {
        type: 'insert-notes',
        notes: [
          {
            pitch: start().pitch,
            start: 100,
            duration: 20,
            id: 'gesture-note',
          },
        ],
      },
      after: { selection: 'affected' },
    });
  });

  test('keeps the edit head for chord mode and advances to the note end for melody mode', () => {
    const held = endAt(begin(start({ headAfterInsert: 'hold' })).state, 80);
    const advanced = endAt(
      begin(start({ headAfterInsert: 'advance' })).state,
      80,
    );

    expect(held.commit?.after).toEqual({ selection: 'affected' });
    expect(advanced.commit?.after).toEqual({
      selection: 'affected',
      editHead: 120 as Tick,
    });
  });

  test('never advances the edit head for direct piano roll input', () => {
    const ended = endAt(
      begin(start({ source: 'roll', headAfterInsert: 'advance' })).state,
      80,
    );

    expect(ended.commit?.after).toEqual({ selection: 'affected' });
  });

  test('ignores another pointer and a repeated end', () => {
    const begun = begin();
    const otherPointer = endAt(begun.state, 80, 50, 8);
    const firstEnd = endAt(begun.state, 80);
    const repeatedEnd = endAt(firstEnd.state, 100);

    expect(otherPointer.state).toBe(begun.state);
    expect(otherPointer.commit).toBeNull();
    expect(otherPointer.audition).toBeNull();
    expect(firstEnd.commit).not.toBeNull();
    expect(repeatedEnd.state.status).toBe('idle');
    expect(repeatedEnd.commit).toBeNull();
    expect(repeatedEnd.audition).toBeNull();
  });

  test('preserves the active preview and context for ignored pointers and begins', () => {
    const begun = begin();
    const dragged = reduceGesture(
      begun.state,
      deepFreeze({
        type: 'move',
        pointerId: 7,
        point: { x: 60, y: 50 },
      }),
    );
    const active = dragged.state;
    if (active.status !== 'active') throw new Error('gesture should be active');

    const ignoredInputs: readonly GestureInput[] = [
      { type: 'move', pointerId: 8, point: { x: 100, y: 100 } },
      { type: 'end', pointerId: 8, point: { x: 100, y: 100 } },
      { type: 'begin', context: start({ pointerId: 8 }) },
    ];

    for (const input of ignoredInputs) {
      const ignored = reduceGesture(active, deepFreeze(input));
      expect(ignored.state).toBe(active);
      expect(ignored.state.status === 'active' && ignored.state.context).toBe(
        active.context,
      );
      expect(ignored.preview).toBe(active.preview);
      expect(ignored.commit).toBeNull();
      expect(ignored.audition).toBeNull();
    }
  });

  test('returns no output for pointer input while idle', () => {
    for (const input of [
      { type: 'move', pointerId: 7, point: { x: 90, y: 20 } },
      { type: 'end', pointerId: 7, point: { x: 90, y: 20 } },
    ] as const) {
      const result = reduceGesture(idle, deepFreeze(input));
      expect(result.state).toBe(idle);
      expect(result.commit).toBeNull();
      expect(result.audition).toBeNull();
    }
  });

  test('cuts audition without committing on every cancellation path', () => {
    const reasons = [
      'escape',
      'pointer-cancel',
      'capture-lost',
      'window-blur',
      'playback-start',
    ] as const;

    for (const reason of reasons) {
      const cancelled = reduceGesture(
        begin().state,
        deepFreeze({ type: 'cancel', reason }),
      );
      expect(cancelled.state.status).toBe('idle');
      expect(cancelled.preview).toBeNull();
      expect(cancelled.commit).toBeNull();
      expect(cancelled.audition).toEqual({ type: 'stop', mode: 'cut' });
    }

    const idleCancel = reduceGesture(idle, {
      type: 'cancel',
      reason: 'escape',
    });
    expect(idleCancel.state).toBe(idle);
    expect(idleCancel.audition).toBeNull();
  });

  test('commits at most once regardless of the number of moves', () => {
    let state = begin().state;
    for (let x = 41; x < 200; x += 1) {
      state = reduceGesture(state, {
        type: 'move',
        pointerId: 7,
        point: { x, y: x * -1 },
      }).state;
    }
    const firstEnd = endAt(state, 80);
    const secondEnd = endAt(firstEnd.state, 80);

    expect(firstEnd.commit).not.toBeNull();
    expect(secondEnd.commit).toBeNull();
  });

  test('produces matching pitch and timing across input sources while retaining Tonnetz coordinates', () => {
    const results = (['tonnetz', 'keyboard', 'roll'] as const).map((source) =>
      endAt(begin(start({ source, headAfterInsert: 'advance' })).state, 80),
    );
    const notes = results.map((result) => {
      const commit = result.commit;
      if (commit?.command.type !== 'insert-notes')
        throw new Error('gesture should produce an insert command');
      return commit.command.notes[0]!;
    });

    expect(
      notes.map(({ pitch, start: noteStart, duration }) => ({
        pitch,
        start: noteStart,
        duration,
      })),
    ).toEqual([
      { pitch: notes[0]!.pitch, start: 100, duration: 20 },
      { pitch: notes[0]!.pitch, start: 100, duration: 20 },
      { pitch: notes[0]!.pitch, start: 100, duration: 20 },
    ]);
    expect(notes[0]!.pitch.coord).toEqual({ u: 2, v: -1 });
  });

  test('uses the default length for clicks and a drag exactly at threshold', () => {
    const click = endAt(begin().state, 40);
    const threshold = endAt(begin().state, 44);

    expect(click.commit?.command).toMatchObject({
      type: 'insert-notes',
      notes: [{ duration: 80 }],
    });
    expect(threshold.commit?.command).toMatchObject({
      type: 'insert-notes',
      notes: [{ duration: 80 }],
    });
  });

  test('shows an invalid preview and does not commit a leftward drag', () => {
    const begun = begin();
    const moved = reduceGesture(
      begun.state,
      deepFreeze({
        type: 'move',
        pointerId: 7,
        point: { x: 30, y: 50 },
      }),
    );
    const ended = endAt(begun.state, 30);

    expect(moved.preview?.duration).toBeNull();
    expect(ended.commit).toBeNull();
    expect(ended.audition).toEqual({ type: 'stop', mode: 'finish' });
  });

  test('active begin and idle cancellation do not create edits', () => {
    const active = begin().state;
    const ignored = reduceGesture(
      active,
      deepFreeze({ type: 'begin', context: start({ pointerId: 8 }) }),
    );
    const noInput: GestureInput = {
      type: 'cancel',
      reason: 'playback-start',
    };
    const idleResult = reduceGesture(idle, noInput);

    expect(ignored.commit).toBeNull();
    expect(idleResult.commit).toBeNull();
  });
});
