import { describe, expect, test } from 'vitest';
import {
  makeDuration,
  makeNoteId,
  makeTick,
  makeVelocity,
  type Tick,
} from '../../src/core/model';
import { type DurationPolicy } from '../../src/core/geometry';
import { representGridStep, resolvePitch } from '../../src/core/pitch';
import { createDefaultPitchSystem } from '../../src/composition/defaults';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import {
  gestureHead,
  gesturePreviews,
  reduceGesture as reduceGestureCore,
  type GestureInput,
  type NoteInputStart,
  type GestureState,
} from '../../src/application/interaction';
import { createProject, deepFreeze } from '../fixtures/project';
import { createPitchSystemFixture } from '../fixtures/pitch';
import { expectEditGestureCommit, gestureOptions } from '../fixtures/gesture';
import type { GestureOptions } from '../../src/application/config';

const gestureProject = deepFreeze(createProject());

function gridTicks(ticks: number) {
  return gridMap(gestureProject, {
    noteQuarters: ticks / gestureProject.ppq,
    kind: 'straight',
    swing: 0,
  });
}

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('gesture fixture value is invalid');
  return result.value;
}

const policy: DurationPolicy = deepFreeze({
  clickDuration: required(makeDuration(80)),
  minDuration: required(makeDuration(1)),
  dragThresholdPx: 4,
  snap: { enabled: false, grid: gridTicks(10), rounding: 'nearest' },
});

const pianoRollPolicy: DurationPolicy = deepFreeze({
  ...policy,
  clickDuration: required(makeDuration(120)),
  snap: { enabled: true, grid: gridTicks(120), rounding: 'nearest' },
});

function start(overrides: Partial<NoteInputStart> = {}): NoteInputStart {
  const project = createProject();
  const context = {
    kind: 'input' as const,
    pointerId: 7,
    startPoint: { x: 40, y: 50 },
    pitch: {
      basisId: project.space.basis.id,
      coord: { u: 2, v: -1 },
    },
    anchor: required(makeTick(100)),
    anchorOffsetPx: 0,
    trackId: project.tracks[0]!.id,
    velocity: required(makeVelocity(96)),
    noteId: required(makeNoteId('gesture-note')),
    pixelsPerTick: 2,
    durationPolicy: policy,
    headAfterInsert: 'drag-start' as const,
    afterInputSelection: 'replace' as const,
    direction: 'both' as const,
    pitchTracking: null,
    options: gestureOptions({
      snap: overrides.durationPolicy?.snap.enabled ?? policy.snap.enabled,
    }),
    ...overrides,
  };
  return { ...context, options: overrides.options ?? context.options };
}

function inputPitchTracking(): NonNullable<NoteInputStart['pitchTracking']> {
  const project = createProject();
  const pitchSystem = createDefaultPitchSystem(project.space);
  return {
    pitchAxis: {
      referenceHz: pitchSystem.originHz,
      referenceY: 100,
      pixelsPerOctave: 120,
    },
    pitchSystem,
    space: project.space,
    projection: {
      basisId: project.space.basis.id,
      horizontalForm: [4, -3],
    },
  };
}

function pianoRollStart(
  pressedX: number,
  anchor = 240,
  headAfterInsert: NoteInputStart['headAfterInsert'] = 'drag-start',
): NoteInputStart {
  return deepFreeze(
    start({
      startPoint: { x: pressedX, y: 50 },
      anchor: required(makeTick(anchor)),
      anchorOffsetPx: pressedX - anchor,
      pixelsPerTick: 1,
      durationPolicy: pianoRollPolicy,
      headAfterInsert,
    }),
  );
}

function moveAt(
  state: GestureState,
  x: number,
  options: GestureOptions = activeOptions(state),
) {
  return reduceGesture(state, {
    type: 'move',
    pointerId: 7,
    point: { x, y: 50 },
    options,
  });
}

type TestGestureInput =
  | Extract<GestureInput, { type: 'begin' | 'cancel' }>
  | (Omit<Extract<GestureInput, { type: 'move' }>, 'options'> & {
      options?: Extract<GestureInput, { type: 'move' }>['options'];
    })
  | (Omit<Extract<GestureInput, { type: 'end' }>, 'options'> & {
      options?: Extract<GestureInput, { type: 'end' }>['options'];
    });

function activeOptions(state: GestureState) {
  if (state.status !== 'active') return gestureOptions();
  if (state.kind === 'input')
    return gestureOptions({
      ...state.context.options,
      snap: state.context.durationPolicy.snap.enabled,
    });
  if (state.kind === 'note-edit')
    return state.context.kind === 'move'
      ? state.context.options
      : gestureOptions();
  if (state.kind === 'marquee' || state.kind === 'time-range')
    return state.context.options;
  return gestureOptions();
}

function reduceGesture(
  state: GestureState,
  input: TestGestureInput,
): ReturnType<typeof reduceGestureCore> {
  const normalized =
    input.type === 'move' || input.type === 'end'
      ? {
          ...input,
          options: input.options ?? activeOptions(state),
        }
      : input;
  return reduceGestureCore(state, deepFreeze(normalized));
}

const idle: GestureState = Object.freeze({ status: 'idle' });

function gesturePreview(state: GestureState) {
  return gesturePreviews(state)[0] ?? null;
}

function begin(context = start()) {
  return reduceGesture(idle, deepFreeze({ type: 'begin', context }));
}

function endAt(state: GestureState, x: number, y = 50, pointerId = 7) {
  return reduceGesture(state, {
    type: 'end',
    pointerId,
    point: { x, y },
    options: activeOptions(state),
  });
}

describe('C05 gesture', () => {
  test('copies input tracking coordinates and freezes the snapshot', () => {
    const baseTracking = inputPitchTracking();
    const pitchAxis = { ...baseTracking.pitchAxis };
    const pitchSystem = {
      ...baseTracking.pitchSystem,
      editableStepRange: {
        ...baseTracking.pitchSystem.editableStepRange!,
      },
    };
    const tracking = {
      ...baseTracking,
      pitchAxis,
      pitchSystem,
    };
    const source = start({
      options: gestureOptions({ snap: true }),
      pitchTracking: tracking,
      afterInputSelection: 'add',
    });
    const begun = reduceGestureCore(idle, { type: 'begin', context: source });
    if (begun.state.status !== 'active' || begun.state.kind !== 'input')
      throw new Error('input gesture should be active');
    expect(begun.state.context.options).toEqual(source.options);
    expect(begun.state.context.options).not.toBe(source.options);
    expect(Object.isFrozen(begun.state.context.options)).toBe(true);
    expect(begun.state.context.afterInputSelection).toBe('add');
    expect(begun.state.context.pitchTracking).not.toBe(tracking);
    expect(begun.state.context.pitchTracking?.pitchAxis).not.toBe(
      tracking.pitchAxis,
    );
    expect(begun.state.context.pitchTracking?.pitchSystem).not.toBe(
      tracking.pitchSystem,
    );
    expect(begun.state.context.pitchTracking?.space).toBe(tracking.space);
    expect(begun.state.context.pitchTracking?.projection).toBe(
      tracking.projection,
    );
    expect(Object.isFrozen(begun.state.context.pitchTracking)).toBe(true);
    expect(Object.isFrozen(begun.state.context.pitchTracking?.pitchAxis)).toBe(
      true,
    );
    expect(
      Object.isFrozen(begun.state.context.pitchTracking?.pitchSystem),
    ).toBe(true);

    const snapshot = begun.state.context.pitchTracking;
    pitchAxis.referenceY += 10;
    pitchSystem.editableStepRange.max += 1;
    expect(snapshot?.pitchAxis.referenceY).toBe(100);
    expect(snapshot?.pitchSystem.editableStepRange?.max).toBe(67);
  });

  test('tracks direct input pitch, auditions only changes, and resolves release coordinates', () => {
    const tracking = deepFreeze(inputPitchTracking());
    const begun = begin(
      start({
        pitchTracking: tracking,
        pitch: {
          basisId: tracking.space.basis.id,
          coord: { u: 0, v: 0 },
        },
      }),
    );
    const moved = reduceGesture(begun.state, {
      type: 'move',
      pointerId: 7,
      point: { x: 60, y: 90 },
    });
    expect(moved.audition).toMatchObject({ type: 'start', velocity: 96 });
    if (moved.state.status !== 'active' || moved.state.kind !== 'input')
      throw new Error('input gesture should remain active');
    expect(
      resolvePitch(tracking.space, moved.state.preview.pitch),
    ).toMatchObject({ ok: true, value: { stepFromOrigin: 1 } });

    const samePitch = reduceGesture(moved.state, {
      type: 'move',
      pointerId: 7,
      point: { x: 70, y: 90 },
    });
    expect(samePitch.audition).toBeNull();
    const boundary = reduceGesture(samePitch.state, {
      type: 'move',
      pointerId: 7,
      point: { x: 80, y: 95 },
    });
    if (boundary.state.status !== 'active' || boundary.state.kind !== 'input')
      throw new Error('input gesture should remain active');
    expect(
      resolvePitch(tracking.space, boundary.state.preview.pitch),
    ).toMatchObject({ ok: true, value: { stepFromOrigin: 0 } });
    expect(boundary.audition).toMatchObject({ type: 'start' });

    const outside = reduceGesture(boundary.state, {
      type: 'move',
      pointerId: 7,
      point: { x: 90, y: 5000 },
    });
    if (outside.state.status !== 'active' || outside.state.kind !== 'input')
      throw new Error('input gesture should remain active');
    expect(outside.state.preview.pitch).toEqual(boundary.state.preview.pitch);
    expect(outside.audition).toBeNull();

    const released = endAt(begun.state, 100, 80);
    const releasedCommit = expectEditGestureCommit(released.commit);
    expect(releasedCommit.command).toMatchObject({
      type: 'insert-notes',
      notes: [{ pitch: expect.any(Object) }],
    });
    if (releasedCommit.command.type !== 'insert-notes')
      throw new Error('release should commit a note');
    expect(
      resolvePitch(tracking.space, releasedCommit.command.notes[0]!.pitch),
    ).toMatchObject({ ok: true, value: { stepFromOrigin: 2 } });
    expect(released.audition).toEqual({ type: 'stop', mode: 'finish' });
  });

  test('tracks a 19 equal-step pitch row through the captured pitch system', () => {
    const { space, projection, system } = createPitchSystemFixture({
      stepsPerPeriod: 19,
    });
    if (system.log2HzPerStep === null)
      throw new Error('19 equal-step fixture must have a row size');
    const tracking = deepFreeze({
      pitchAxis: {
        referenceHz: system.originHz,
        referenceY: 100,
        pixelsPerOctave: 120,
      },
      pitchSystem: system,
      space,
      projection,
    });
    const origin = required(representGridStep(space, 0, projection));
    const begun = begin(start({ pitch: origin, pitchTracking: tracking }));
    const moved = reduceGesture(begun.state, {
      type: 'move',
      pointerId: 7,
      point: { x: 60, y: 100 - 120 * system.log2HzPerStep },
    });
    if (moved.state.status !== 'active' || moved.state.kind !== 'input')
      throw new Error('input gesture should remain active');
    expect(resolvePitch(space, moved.state.preview.pitch)).toMatchObject({
      ok: true,
      value: { stepFromOrigin: 1 },
    });
  });

  test('captures begin values and starts audition with a default length preview', () => {
    const firstPoint = { x: 40, y: 50 };
    const context = { ...start(), startPoint: firstPoint };
    const begun = reduceGestureCore(idle, { type: 'begin', context });

    firstPoint.x = 900;
    context.anchor = required(makeTick(500));
    context.pitch = {
      basisId: context.pitch.basisId,
      coord: { u: 9, v: 9 },
    };
    const ended = endAt(begun.state, 80);

    expect(begun.state.status).toBe('active');
    expect(gesturePreview(begun.state)).toEqual({
      trackId: 'track-1',
      pitch: { basisId: 'basis-1', coord: { u: 2, v: -1 } },
      direction: 'forward',
      start: 100,
      duration: 80,
      velocity: 96,
      sourcePoint: { x: 40, y: 50 },
    });
    expect(begun.audition).toMatchObject({
      type: 'start',
      pitch: { coord: { u: 2, v: -1 } },
    });
    expect(begun.commit).toBeNull();
    expect(expectEditGestureCommit(ended.commit).command).toMatchObject({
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
    expect(gesturePreview(second.state)).toBe(gesturePreview(begun.state));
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

    expect(gesturePreview(moved.state)).toEqual({
      trackId: start().trackId,
      pitch: start().pitch,
      direction: 'forward',
      start: 100,
      duration: 10,
      velocity: 96,
      sourcePoint: { x: 40, y: 50 },
    });
    expect(moved.audition).toBeNull();
    expect(moved.state.status).toBe('active');
    if (moved.state.status === 'active' && moved.state.kind === 'input') {
      expect(moved.state.context).toBe(
        begun.state.status === 'active' ? begun.state.context : undefined,
      );
      expect(moved.state.preview).toBe(gesturePreview(moved.state));
    }
  });

  test('temporarily disables input snapping while Alt is held', () => {
    const snappedStart = start({
      durationPolicy: deepFreeze({
        ...policy,
        snap: { ...policy.snap, enabled: true },
      }),
    });
    const begun = begin(snappedStart);
    const snapped = reduceGesture(begun.state, {
      type: 'move',
      pointerId: 7,
      point: { x: 70, y: 50 },
      options: gestureOptions({ snap: true }),
    });
    const unsnapped = reduceGesture(begun.state, {
      type: 'move',
      pointerId: 7,
      point: { x: 70, y: 50 },
      options: gestureOptions({ snap: false }),
    });
    expect(gesturePreview(snapped.state)?.duration).toBe(20);
    expect(gesturePreview(unsnapped.state)?.duration).toBe(15);
  });

  test('semantic snap options force snapping on and off against the captured base', () => {
    const begun = begin(start({ durationPolicy: policy }));
    const forcedOn = reduceGesture(begun.state, {
      type: 'move',
      pointerId: 7,
      point: { x: 77, y: 50 },
      options: gestureOptions({ snap: true }),
    });
    expect(gesturePreview(forcedOn.state)?.duration).toBe(20);
    const forcedOff = reduceGesture(forcedOn.state, {
      type: 'move',
      pointerId: 7,
      point: { x: 77, y: 50 },
      options: gestureOptions({ snap: false }),
    });
    expect(gesturePreview(forcedOff.state)?.duration).toBe(19);
    const restored = reduceGesture(forcedOff.state, {
      type: 'end',
      pointerId: 7,
      point: { x: 77, y: 50 },
      options: gestureOptions({ snap: true }),
    });
    expect(expectEditGestureCommit(restored.commit).command).toMatchObject({
      type: 'insert-notes',
      notes: [{ duration: 20 }],
    });
  });

  test('uses the end coordinate when the final move was not delivered', () => {
    const begun = begin();
    const ended = endAt(begun.state, 80, -2000);

    expect(ended.state.status).toBe('idle');
    expect(gesturePreview(ended.state)).toBeNull();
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
      after: { selection: 'affected', editHead: 100 as Tick },
    });
  });

  test.each([
    {
      source: 'tonnetz',
      gesture: 'click',
      anchor: 100,
      endX: 40,
      noteStart: 100,
      duration: 80,
      endpoint: 180,
    },
    {
      source: 'keyboard',
      gesture: 'click',
      anchor: 100,
      endX: 40,
      noteStart: 100,
      duration: 80,
      endpoint: 180,
    },
    {
      source: 'roll',
      gesture: 'click',
      anchor: 160,
      endX: 40,
      noteStart: 160,
      duration: 80,
      endpoint: 240,
    },
    {
      source: 'tonnetz',
      gesture: 'right drag',
      anchor: 100,
      endX: 80,
      noteStart: 100,
      duration: 20,
      endpoint: 120,
    },
    {
      source: 'keyboard',
      gesture: 'right drag',
      anchor: 100,
      endX: 80,
      noteStart: 100,
      duration: 20,
      endpoint: 120,
    },
    {
      source: 'roll',
      gesture: 'right drag',
      anchor: 160,
      endX: 80,
      noteStart: 160,
      duration: 20,
      endpoint: 180,
    },
    {
      source: 'tonnetz',
      gesture: 'left drag',
      anchor: 100,
      endX: 20,
      noteStart: 90,
      duration: 10,
      endpoint: 90,
    },
    {
      source: 'keyboard',
      gesture: 'left drag',
      anchor: 100,
      endX: 20,
      noteStart: 90,
      duration: 10,
      endpoint: 90,
    },
    {
      source: 'roll',
      gesture: 'left drag',
      anchor: 200,
      endX: 20,
      noteStart: 190,
      duration: 10,
      endpoint: 190,
    },
  ] as const)(
    '$source $gesture keeps one anchor for preview head and commit settings',
    ({ anchor, endX, noteStart, duration, endpoint }) => {
      const actual = (['drag-start', 'drag-end'] as const).map(
        (headAfterInsert) => {
          const begun = begin({
            ...start({ anchor: required(makeTick(anchor)), headAfterInsert }),
          });
          expect(gestureHead(begun.state)).toBe(anchor);
          const active =
            endX === 40
              ? begun.state
              : reduceGesture(
                  begun.state,
                  deepFreeze({
                    type: 'move',
                    pointerId: 7,
                    point: { x: endX, y: 50 },
                  }),
                ).state;
          expect(gestureHead(active)).toBe(
            headAfterInsert === 'drag-end' && endX !== 40 ? endpoint : anchor,
          );
          const ended = endAt(active, endX);
          const editCommit = expectEditGestureCommit(ended.commit);
          expect(editCommit.command).toMatchObject({
            type: 'insert-notes',
            notes: [{ start: noteStart, duration }],
          });
          return editCommit.after;
        },
      );

      expect(actual).toEqual([
        { selection: 'affected', editHead: anchor as Tick },
        { selection: 'affected', editHead: endpoint as Tick },
      ]);
    },
  );

  test('ignores another pointer and a repeated end during a backward drag', () => {
    const begun = begin();
    const moved = reduceGesture(
      begun.state,
      deepFreeze({ type: 'move', pointerId: 7, point: { x: 20, y: 50 } }),
    );
    const otherPointer = endAt(moved.state, 80, 50, 8);
    const firstEnd = endAt(moved.state, 20);
    const repeatedEnd = endAt(firstEnd.state, 100);

    expect(otherPointer.state).toBe(moved.state);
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
      {
        type: 'move',
        pointerId: 8,
        point: { x: 100, y: 100 },
        options: gestureOptions({ snap: false }),
      },
      {
        type: 'end',
        pointerId: 8,
        point: { x: 100, y: 100 },
        options: gestureOptions({ snap: false }),
      },
      { type: 'begin', context: start({ pointerId: 8 }) },
    ];

    for (const input of ignoredInputs) {
      const ignored = reduceGesture(active, deepFreeze(input));
      expect(ignored.state).toBe(active);
      expect(ignored.state.status === 'active' && ignored.state.context).toBe(
        active.context,
      );
      expect(gesturePreview(ignored.state)).toBe(gesturePreview(active));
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
      'right-button',
    ] as const;

    for (const reason of reasons) {
      const begun = begin();
      const backwardPreview = reduceGesture(
        begun.state,
        deepFreeze({
          type: 'move',
          pointerId: 7,
          point: { x: 20, y: 50 },
        }),
      );
      const cancelled = reduceGesture(
        backwardPreview.state,
        deepFreeze({ type: 'cancel', reason }),
      );
      expect(cancelled.state.status).toBe('idle');
      expect(gestureHead(cancelled.state)).toBeNull();
      expect(gesturePreview(cancelled.state)).toBeNull();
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

  test('uses clickDuration for clicks and a drag exactly at threshold', () => {
    const click = endAt(begin().state, 40);
    const threshold = endAt(begin().state, 44);
    const backwardThreshold = endAt(begin().state, 36);
    const justBeyond = reduceGesture(
      begin({ ...start({ headAfterInsert: 'drag-end' }) }).state,
      deepFreeze({ type: 'move', pointerId: 7, point: { x: 44.01, y: 50 } }),
    );

    expect(gestureHead(begin().state)).toBe(100);
    expect(
      gestureHead(
        reduceGesture(
          begin({ ...start({ headAfterInsert: 'drag-end' }) }).state,
          deepFreeze({ type: 'move', pointerId: 7, point: { x: 44, y: 50 } }),
        ).state,
      ),
    ).toBe(100);
    expect(gestureHead(justBeyond.state)).toBe(102);

    expect(expectEditGestureCommit(click.commit).command).toMatchObject({
      type: 'insert-notes',
      notes: [{ duration: 80 }],
    });
    expect(expectEditGestureCommit(threshold.commit).command).toMatchObject({
      type: 'insert-notes',
      notes: [{ duration: 80 }],
    });
    expect(
      expectEditGestureCommit(backwardThreshold.commit).command,
    ).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 100, duration: 80 }],
    });
  });

  test('keeps a drag after returning inside the threshold and leaves drag-end at its endpoint', () => {
    const context = start({
      durationPolicy: {
        ...policy,
        snap: { enabled: true, grid: gridTicks(12), rounding: 'nearest' },
      },
      headAfterInsert: 'drag-end',
    });
    const begun = begin(context);
    const crossed = reduceGesture(
      begun.state,
      deepFreeze({ type: 'move', pointerId: 7, point: { x: 45, y: 50 } }),
    );
    const returned = reduceGesture(
      crossed.state,
      deepFreeze({ type: 'move', pointerId: 7, point: { x: 43, y: 50 } }),
    );
    const ended = reduceGesture(
      returned.state,
      deepFreeze({ type: 'end', pointerId: 7, point: { x: 43, y: 50 } }),
    );

    expect(gesturePreview(returned.state)).toMatchObject({
      direction: 'forward',
      start: 100,
      duration: 12,
    });
    expect(gestureHead(returned.state)).toBe(112);
    const endedCommit = expectEditGestureCommit(ended.commit);
    expect(endedCommit.command).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 100, duration: 12 }],
    });
    expect(endedCommit.after.editHead).toBe(112);
  });

  test('keeps backward direction after returning inside the threshold', () => {
    const context = start({
      durationPolicy: {
        ...policy,
        snap: { enabled: true, grid: gridTicks(12), rounding: 'nearest' },
      },
    });
    const begun = begin(context);
    const crossed = reduceGesture(
      begun.state,
      deepFreeze({ type: 'move', pointerId: 7, point: { x: 35, y: 50 } }),
    );
    const returned = reduceGesture(
      crossed.state,
      deepFreeze({ type: 'move', pointerId: 7, point: { x: 37, y: 50 } }),
    );
    const ended = reduceGesture(
      returned.state,
      deepFreeze({ type: 'end', pointerId: 7, point: { x: 37, y: 50 } }),
    );

    expect(gesturePreview(returned.state)).toMatchObject({
      direction: 'backward',
      start: 88,
      duration: 12,
    });
    expect(expectEditGestureCommit(ended.commit).command).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 88, duration: 12 }],
    });
  });

  test('uses the pressed time as note off during a leftward drag', () => {
    const begun = begin();
    const moved = reduceGesture(
      begun.state,
      deepFreeze({
        type: 'move',
        pointerId: 7,
        point: { x: 20, y: 50 },
      }),
    );
    const ended = endAt(begun.state, 20);

    expect(gesturePreview(moved.state)).toMatchObject({
      direction: 'backward',
      start: 90,
      duration: 10,
    });
    expect(expectEditGestureCommit(ended.commit).command).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 90, duration: 10 }],
    });
    expect(ended.audition).toEqual({ type: 'stop', mode: 'finish' });
  });

  test('clips a backward note at zero and rejects a clipped span below its minimum', () => {
    const clipped = endAt(
      begin(start({ anchor: required(makeTick(5)) })).state,
      -20,
    );
    expect(expectEditGestureCommit(clipped.commit).command).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 0, duration: 5 }],
    });

    const tooShortContext = start({
      anchor: required(makeTick(5)),
      durationPolicy: {
        ...policy,
        minDuration: required(makeDuration(6)),
      },
    });
    const tooShort = reduceGesture(
      begin(tooShortContext).state,
      deepFreeze({ type: 'move', pointerId: 7, point: { x: -20, y: 50 } }),
    );
    expect(gesturePreview(tooShort.state)).toMatchObject({
      direction: 'backward',
      start: 5,
      duration: null,
    });
    expect(gestureHead(tooShort.state)).toBe(5);
    const tooShortCommit = endAt(begin(tooShortContext).state, -20);
    expect(tooShortCommit.commit).toBeNull();

    const zeroContext = start({ anchor: required(makeTick(0)) });
    const atZero = reduceGesture(
      begin(zeroContext).state,
      deepFreeze({ type: 'move', pointerId: 7, point: { x: -20, y: 50 } }),
    );
    expect(gesturePreview(atZero.state)).toMatchObject({
      start: 0,
      duration: null,
    });
    expect(gestureHead(atZero.state)).toBe(0);
    const zeroCommit = endAt(begin(zeroContext).state, -20);
    expect(zeroCommit.commit).toBeNull();

    const zeroDragged = reduceGesture(
      begin(zeroContext).state,
      deepFreeze({ type: 'move', pointerId: 7, point: { x: 35, y: 50 } }),
    );
    const zeroNegativeEnd = reduceGesture(
      zeroDragged.state,
      deepFreeze({ type: 'end', pointerId: 7, point: { x: 37, y: 50 } }),
    );
    const zeroAtAnchorEnd = reduceGesture(
      zeroDragged.state,
      deepFreeze({ type: 'end', pointerId: 7, point: { x: 40, y: 50 } }),
    );
    expect(zeroNegativeEnd.commit).toBeNull();
    expect(
      expectEditGestureCommit(zeroAtAnchorEnd.commit).command,
    ).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 0, duration: 1 }],
    });
  });

  test('updates the preview when drag direction changes and commits only on end', () => {
    const begun = begin();
    const right = reduceGesture(
      begun.state,
      deepFreeze({ type: 'move', pointerId: 7, point: { x: 60, y: 50 } }),
    );
    const left = reduceGesture(
      right.state,
      deepFreeze({ type: 'move', pointerId: 7, point: { x: 20, y: 50 } }),
    );
    const ended = endAt(left.state, 20);

    expect(gesturePreview(right.state)).toMatchObject({
      direction: 'forward',
      start: 100,
    });
    expect(gesturePreview(left.state)).toMatchObject({
      direction: 'backward',
      start: 90,
    });
    expect(right.commit).toBeNull();
    expect(left.commit).toBeNull();
    expect(expectEditGestureCommit(ended.commit).command).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 90, duration: 10 }],
    });
    expect(endAt(ended.state, 20).commit).toBeNull();
  });

  test('forward-only input rejects backward reach and accepts clicks and returned reach', () => {
    const begun = begin(start({ direction: 'forward' }));
    const left = moveAt(begun.state, 20);
    expect(gesturePreview(left.state)).toMatchObject({
      direction: 'backward',
      start: 100,
      duration: null,
    });
    expect(endAt(left.state, 20).commit).toBeNull();

    const returned = moveAt(left.state, 60);
    expect(gesturePreview(returned.state)).toMatchObject({
      direction: 'forward',
      start: 100,
      duration: 10,
    });
    expect(
      expectEditGestureCommit(endAt(returned.state, 60).commit).command,
    ).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 100, duration: 10 }],
    });
    expect(
      expectEditGestureCommit(
        endAt(begin(start({ direction: 'forward' })).state, 40).commit,
      ).command,
    ).toMatchObject({ type: 'insert-notes' });
  });

  test('active begin and idle cancellation do not create edits', () => {
    const active = begin().state;
    const ignored = reduceGesture(
      active,
      deepFreeze({ type: 'begin', context: start({ pointerId: 8 }) }),
    );
    const noInput: GestureInput = {
      type: 'cancel',
      reason: 'escape',
    };
    const idleResult = reduceGesture(idle, noInput);

    expect(ignored.commit).toBeNull();
    expect(idleResult.commit).toBeNull();
  });

  test('piano-roll input keeps the anchor and follows the pointer endpoint', () => {
    for (const pressedX of [241, 300, 359]) {
      const begun = begin(pianoRollStart(pressedX));
      const moved = moveAt(begun.state, 450);
      const ended = endAt(moved.state, 450);

      expect(gesturePreview(moved.state)).toMatchObject({
        direction: 'forward',
        start: 240,
        duration: 240,
      });
      expect(expectEditGestureCommit(ended.commit).command).toMatchObject({
        type: 'insert-notes',
        notes: [{ start: 240, duration: 240 }],
      });
    }

    const begun = begin(pianoRollStart(350, 240, 'drag-end'));
    const positions = [300, 239, 59, 350] as const;
    const expected = [
      { direction: 'forward', start: 240, duration: 120, head: 360 },
      { direction: 'backward', start: 120, duration: 120, head: 120 },
      { direction: 'backward', start: 0, duration: 240, head: 0 },
      { direction: 'forward', start: 240, duration: 120, head: 360 },
    ] as const;
    let state = begun.state;
    for (const [index, x] of positions.entries()) {
      state = moveAt(state, x).state;
      const expectation = expected[index];
      expect(gesturePreview(state)).toMatchObject({
        direction: expectation?.direction,
        start: expectation?.start,
        duration: expectation?.duration,
      });
      expect(gestureHead(state)).toBe(expectation?.head);
    }
    const ended = endAt(state, 350);
    expect(expectEditGestureCommit(ended.commit).command).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 240, duration: 120 }],
    });

    let startHeadState = begin(pianoRollStart(350)).state;
    for (const x of positions) {
      startHeadState = moveAt(startHeadState, x).state;
      expect(gestureHead(startHeadState)).toBe(240);
    }
  });

  test('piano-roll threshold, zero clipping, and Alt use the pointer offset', () => {
    const click = begin(pianoRollStart(350));
    const clicked = moveAt(click.state, 352);
    const clickCommit = endAt(clicked.state, 352);
    expect(gesturePreview(clicked.state)).toMatchObject({
      direction: 'forward',
      start: 240,
      duration: 120,
    });
    expect(expectEditGestureCommit(clickCommit.commit).command).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 240, duration: 120 }],
    });

    const zero = begin(pianoRollStart(50, 0));
    const invalid = moveAt(zero.state, -10);
    expect(gesturePreview(invalid.state)).toMatchObject({
      direction: 'backward',
      start: 0,
      duration: null,
    });
    expect(endAt(invalid.state, -10).commit).toBeNull();
    const returned = moveAt(invalid.state, 30);
    expect(gesturePreview(returned.state)).toMatchObject({
      direction: 'forward',
      start: 0,
      duration: 120,
    });
    expect(
      expectEditGestureCommit(endAt(returned.state, 30).commit).command,
    ).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 0, duration: 120 }],
    });

    const backward = begin(pianoRollStart(350));
    const farLeft = moveAt(backward.state, -50);
    expect(
      expectEditGestureCommit(endAt(farLeft.state, -50).commit).command,
    ).toMatchObject({
      type: 'insert-notes',
      notes: [{ start: 0, duration: 240 }],
    });

    const alt = begin(pianoRollStart(350));
    const altForward = moveAt(alt.state, 300, gestureOptions({ snap: false }));
    expect(gesturePreview(altForward.state)).toMatchObject({
      direction: 'forward',
      start: 240,
      duration: 60,
    });
    const altBackward = moveAt(
      altForward.state,
      230,
      gestureOptions({ snap: false }),
    );
    expect(gesturePreview(altBackward.state)).toMatchObject({
      direction: 'backward',
      start: 230,
      duration: 10,
    });
    const snappedAgain = moveAt(altBackward.state, 230);
    expect(gesturePreview(snappedAgain.state)).toMatchObject({
      direction: 'backward',
      start: 120,
      duration: 120,
    });
  });
});
