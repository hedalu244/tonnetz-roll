import { describe, expect, test } from 'vitest';
import {
  gestureHead,
  gestureVelocities,
  reduceGesture,
} from '../../src/application/interaction';
import type {
  GestureState,
  VelocityCurveStart,
  VelocityCurveStem,
} from '../../src/application/interaction';
import {
  makeDuration,
  makeMidiNote,
  makeNote,
  makeNoteId,
  makeTick,
  makeVelocity,
} from '../../src/core/model';
import type { Note } from '../../src/core/model';
import { pitchFromMidi } from '../../src/core/pitch';
import {
  createDefaultProject,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import { expectEditGestureCommit } from '../fixtures/gesture';
import { gestureOptions } from '../fixtures/gesture';

const project = createDefaultProject();
const area = deepFreeze({ x: 0, y: 10, width: 100, height: 127 });

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('velocity curve fixture is invalid');
  return result.value;
}

function note(id: string, velocity = 96): Note {
  const view = createDefaultViewConfig();
  const pitch = required(
    pitchFromMidi(
      project.space,
      required(makeMidiNote(60)),
      DEFAULT_MIDI_REFERENCE,
      {
        basisId: project.space.basis.id,
        horizontalForm: view.tonnetzHorizontalForm,
      },
    ),
  );
  return required(
    makeNote(
      {
        id: required(makeNoteId(id)),
        trackId: project.tracks[0]!.id,
        pitch,
        start: required(makeTick(0)),
        duration: required(makeDuration(240)),
        velocity: required(makeVelocity(velocity)),
      },
      project,
    ),
  );
}

function curve(
  stems: readonly VelocityCurveStem[],
  startPoint: Readonly<{ x: number; y: number }>,
  pointerId = 7,
  curveArea = area,
): VelocityCurveStart {
  return deepFreeze({
    kind: 'velocity-curve',
    pointerId,
    startPoint,
    stems,
    area: curveArea,
  });
}

function begin(context: VelocityCurveStart) {
  return reduceGesture(
    { status: 'idle' },
    deepFreeze({ type: 'begin', context }),
  );
}

function point(
  state: GestureState,
  pointerId: number,
  nextPoint: Readonly<{ x: number; y: number }>,
  type: 'move' | 'end' = 'move',
) {
  return reduceGesture(
    state,
    deepFreeze({
      type,
      pointerId,
      point: nextPoint,
      options: gestureOptions(),
    }),
  );
}

function stem(x: number, id: string, velocity = 96): VelocityCurveStem {
  return deepFreeze({ x, note: note(id, velocity) });
}

describe('C05 velocity curve gesture', () => {
  test('does not overwrite on press or on release at the same X', () => {
    const context = curve([stem(10, 'first')], { x: 10, y: 100 });
    const inputBefore = structuredClone(context);
    const begun = begin(context);
    const ended = point(begun.state, 7, context.startPoint, 'end');

    expect(begun.audition).toBeNull();
    expect(gestureVelocities(begun.state)).toEqual(new Map());
    expect(ended.commit).toBeNull();
    expect(ended.audition).toBeNull();
    expect(context).toEqual(inputBefore);
  });

  test('snapshots and freezes the start point, area, and stem entries', () => {
    const context = curve([stem(10, 'first')], { x: 0, y: 127 });
    const begun = begin(context);
    if (
      begun.state.status !== 'active' ||
      begun.state.kind !== 'velocity-curve'
    )
      throw new Error('velocity curve did not begin');

    expect(begun.state.context).not.toBe(context);
    expect(begun.state.context.startPoint).not.toBe(context.startPoint);
    expect(begun.state.context.area).not.toBe(context.area);
    expect(begun.state.context.stems).not.toBe(context.stems);
    expect(begun.state.context.stems[0]).not.toBe(context.stems[0]);
    expect(Object.isFrozen(begun.state.context.startPoint)).toBe(true);
    expect(Object.isFrozen(begun.state.context.area)).toBe(true);
    expect(Object.isFrozen(begun.state.context.stems)).toBe(true);
    expect(Object.isFrozen(begun.state.context.stems[0])).toBe(true);
  });

  test('fills gaps between pointer events and interpolates each crossed stem', () => {
    const context = curve(
      [stem(10, 'ten'), stem(20, 'twenty'), stem(30, 'thirty')],
      { x: 0, y: 127 },
    );
    const begun = begin(context);
    const moved = point(begun.state, 7, { x: 100, y: 27 });

    expect(gestureVelocities(moved.state)).toEqual(
      new Map([
        ['ten', 20],
        ['twenty', 30],
        ['thirty', 40],
      ]),
    );
  });

  test('adds a stem only once the line reaches its X', () => {
    const context = curve(
      [
        stem(10, 'ten'),
        stem(20, 'twenty'),
        stem(30, 'thirty'),
        stem(50, 'fifty'),
      ],
      { x: 0, y: 127 },
    );
    const begun = begin(context);
    const beforeFifty = point(begun.state, 7, { x: 40, y: 87 });
    expect(
      gestureVelocities(beforeFifty.state).has(required(makeNoteId('fifty'))),
    ).toBe(false);

    const atFifty = point(beforeFifty.state, 7, { x: 60, y: 67 });
    expect(
      gestureVelocities(atFifty.state).get(required(makeNoteId('fifty'))),
    ).toBe(60);
  });

  test('includes stems at both segment endpoints', () => {
    const context = curve([stem(0, 'start'), stem(100, 'end')], {
      x: 0,
      y: 80,
    });
    const moved = point(begin(context).state, 7, { x: 100, y: 120 });

    expect([...gestureVelocities(moved.state).keys()]).toEqual([
      required(makeNoteId('start')),
      required(makeNoteId('end')),
    ]);
  });

  test('ignores vertical movement and crosses all stems sharing an X', () => {
    const vertical = curve([stem(20, 'vertical')], { x: 20, y: 127 });
    const verticalStart = begin(vertical);
    const unmovedX = point(verticalStart.state, 7, { x: 20, y: 10 });
    expect(gestureVelocities(unmovedX.state).size).toBe(0);

    const chord = curve([stem(20, 'chord-a'), stem(20, 'chord-b')], {
      x: 0,
      y: 127,
    });
    const crossed = point(begin(chord).state, 7, { x: 40, y: 87 });
    expect(gestureVelocities(crossed.state)).toEqual(
      new Map([
        ['chord-a', 30],
        ['chord-b', 30],
      ]),
    );
  });

  test('uses a later value when the line returns across the same stem', () => {
    const context = curve([stem(20, 'middle')], { x: 0, y: 127 });
    const first = point(begin(context).state, 7, { x: 40, y: 87 });
    const returned = point(first.state, 7, { x: 0, y: 107 });

    expect(
      gestureVelocities(first.state).get(required(makeNoteId('middle'))),
    ).toBe(30);
    expect(
      gestureVelocities(returned.state).get(required(makeNoteId('middle'))),
    ).toBe(40);
  });

  test('processes the final segment on end and commits once without audition', () => {
    const context = curve([stem(10, 'ten'), stem(20, 'twenty')], {
      x: 0,
      y: 127,
    });
    const begun = begin(context);
    expect(gestureHead(begun.state)).toBeNull();
    const ended = point(begun.state, 7, { x: 100, y: 27 }, 'end');

    const commit = expectEditGestureCommit(ended.commit);
    expect(commit.command).toMatchObject({
      type: 'replace-notes',
      notes: [
        { id: 'ten', velocity: 20 },
        { id: 'twenty', velocity: 30 },
      ],
    });
    expect(commit.after).toEqual({});
    expect(gestureHead(ended.state)).toBeNull();
    expect(ended.audition).toBeNull();
  });

  test('clamps values above and below the lane', () => {
    const high = curve([stem(5, 'high')], { x: 0, y: -100 });
    const highResult = point(begin(high).state, 7, { x: 10, y: -100 });
    expect(
      gestureVelocities(highResult.state).get(required(makeNoteId('high'))),
    ).toBe(127);

    const low = curve([stem(5, 'low')], { x: 0, y: 200 });
    const lowResult = point(begin(low).state, 7, { x: 10, y: 200 });
    expect(
      gestureVelocities(lowResult.state).get(required(makeNoteId('low'))),
    ).toBe(1);
  });

  test('omits unchanged stems and does not commit when every value is unchanged', () => {
    const unchanged = curve([stem(10, 'unchanged', 20)], {
      x: 0,
      y: 127,
    });
    const unchangedBegin = begin(unchanged);
    const unchangedMove = point(unchangedBegin.state, 7, { x: 20, y: 107 });
    expect(gestureVelocities(unchangedMove.state)).toBe(
      gestureVelocities(unchangedBegin.state),
    );
    expect(
      point(unchangedMove.state, 7, { x: 20, y: 107 }, 'end').commit,
    ).toBeNull();

    const mixed = curve([stem(10, 'same', 20), stem(20, 'changed', 96)], {
      x: 0,
      y: 127,
    });
    const result = point(begin(mixed).state, 7, { x: 20, y: 107 }, 'end');
    expect(expectEditGestureCommit(result.commit).command).toMatchObject({
      type: 'replace-notes',
      notes: [{ id: 'changed', velocity: 30 }],
    });
  });

  test('keeps the velocity map reference when no new value is added', () => {
    const context = curve([stem(50, 'not-reached')], { x: 0, y: 127 });
    const begun = begin(context);
    const moved = point(begun.state, 7, { x: 20, y: 107 });
    expect(gestureVelocities(moved.state)).toBe(gestureVelocities(begun.state));
  });

  test('ignores another pointer and cancellation never commits', () => {
    const context = curve([stem(10, 'first')], { x: 0, y: 127 }, 7);
    const begun = begin(context);
    const ignored = point(begun.state, 8, { x: 20, y: 107 });
    expect(ignored.state).toBe(begun.state);

    const moved = point(begun.state, 7, { x: 20, y: 107 });
    const canceled = reduceGesture(moved.state, {
      type: 'cancel',
      reason: 'escape',
    });
    expect(canceled.state).toEqual({ status: 'idle' });
    expect(canceled.commit).toBeNull();
    expect(canceled.audition).toBeNull();
  });

  test('returns the same map for invalid segments and invalid lane heights', () => {
    const context = curve([stem(10, 'first')], { x: 0, y: 127 });
    const begun = begin(context);
    const invalidPoints = [
      { x: Number.NaN, y: 100 },
      { x: 10, y: Number.POSITIVE_INFINITY },
      { x: Number.NEGATIVE_INFINITY, y: 100 },
    ];
    for (const invalidPoint of invalidPoints) {
      const moved = point(begun.state, 7, invalidPoint);
      expect(gestureVelocities(moved.state)).toBe(
        gestureVelocities(begun.state),
      );
    }
    for (const height of [0, Number.NaN, Number.POSITIVE_INFINITY]) {
      const invalidLane = curve(
        [stem(10, `height-${height}`)],
        { x: 0, y: 127 },
        7,
        { ...area, height },
      );
      const invalidStart = begin(invalidLane);
      const moved = point(invalidStart.state, 7, { x: 20, y: 107 });
      expect(gestureVelocities(moved.state)).toBe(
        gestureVelocities(invalidStart.state),
      );
    }
  });
});
