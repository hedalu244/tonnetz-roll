import { describe, expect, test } from 'vitest';
import {
  gestureHead,
  gestureHiddenNoteIds,
  gestureVelocities,
  reduceGesture,
} from '../../src/application/interaction';
import type {
  GestureState,
  VelocityEditStart,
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

const project = createDefaultProject();
const area = deepFreeze({ x: 0, y: 10, width: 100, height: 127 });
const NO_MODIFIERS = Object.freeze({ ctrl: false, shift: false, alt: false });

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('velocity gesture fixture is invalid');
  return result.value;
}

function note(id: string, velocity: number): Note {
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

function start(
  targets: readonly Note[],
  point: Readonly<{ x: number; y: number }>,
  pointerId = 7,
): VelocityEditStart {
  return deepFreeze({
    kind: 'velocity',
    pointerId,
    startPoint: point,
    grabbedId: targets[0]!.id,
    targets,
    area,
  });
}

function begin(context: VelocityEditStart) {
  return reduceGesture({ status: 'idle' }, { type: 'begin', context });
}

function move(
  state: GestureState,
  pointerId: number,
  y: number,
  type: 'move' | 'end' = 'move',
) {
  return reduceGesture(state, {
    type,
    pointerId,
    point: { x: 5, y },
    modifiers: NO_MODIFIERS,
  });
}

describe('C05 velocity gesture', () => {
  test('reuses empty gesture outputs while idle', () => {
    const idle: GestureState = deepFreeze({ status: 'idle' });

    expect(gestureHiddenNoteIds(idle)).toBe(gestureHiddenNoteIds(idle));
    expect(gestureVelocities(idle)).toBe(gestureVelocities(idle));
  });

  test('edits velocities from the grabbed note and clamps multi-note offsets', () => {
    const targets = deepFreeze([
      note('grabbed', 40),
      note('middle', 55),
      note('high', 125),
    ]);
    const sourceBefore = structuredClone(targets);
    const begun = begin(start(targets, { x: 5, y: 57 }));
    expect(gestureVelocities(begun.state)).toEqual(
      new Map([
        ['grabbed', 80],
        ['middle', 95],
        ['high', 127],
      ]),
    );
    expect(gestureHead(begun.state)).toBeNull();

    const moved = move(begun.state, 7, area.y + area.height);
    expect(gestureVelocities(moved.state)).toEqual(
      new Map([
        ['grabbed', 1],
        ['middle', 16],
        ['high', 86],
      ]),
    );
    expect(gestureHead(moved.state)).toBeNull();

    const ended = move(moved.state, 7, area.y + area.height, 'end');
    expect(ended.commit?.command).toMatchObject({
      type: 'replace-notes',
      notes: [{ velocity: 1 }, { velocity: 16 }, { velocity: 86 }],
    });
    expect(ended.commit?.after).toEqual({
      selection: ['grabbed', 'middle', 'high'],
    });
    expect(ended.audition).toBeNull();
    expect(targets).toEqual(sourceBefore);
  });

  test('clamps pointer values and ignores a different pointer', () => {
    const targets = deepFreeze([note('grabbed', 64)]);
    const begun = begin(start(targets, { x: 5, y: area.y - 200 }, 11));
    expect(
      gestureVelocities(begun.state).get(required(makeNoteId('grabbed'))),
    ).toBe(127);

    const otherPointer = move(begun.state, 12, area.y + area.height + 200);
    expect(otherPointer.state).toBe(begun.state);
    expect(
      gestureVelocities(otherPointer.state).get(
        required(makeNoteId('grabbed')),
      ),
    ).toBe(127);

    const lower = move(begun.state, 11, area.y + area.height + 200);
    expect(
      gestureVelocities(lower.state).get(required(makeNoteId('grabbed'))),
    ).toBe(1);
  });

  test('does not commit unchanged values and cancel leaves source notes alone', () => {
    const unchanged = deepFreeze([note('same', 60)]);
    const unchangedPoint = { x: 5, y: area.y + 67 };
    const begun = begin(start(unchanged, unchangedPoint));
    const ended = move(begun.state, 7, unchangedPoint.y, 'end');
    expect(ended.commit).toBeNull();

    const changed = begin(start(unchanged, { x: 5, y: area.y }));
    const canceled = reduceGesture(changed.state, {
      type: 'cancel',
      reason: 'escape',
    });
    expect(canceled.commit).toBeNull();
    expect(canceled.audition).toBeNull();
    expect(canceled.state).toEqual({ status: 'idle' });
    expect(unchanged[0]?.velocity).toBe(60);
  });
});
