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
import { expectEditGestureCommit } from '../fixtures/gesture';
import { gestureOptions } from '../fixtures/gesture';

const project = createDefaultProject();
const area = deepFreeze({ x: 0, y: 10, width: 100, height: 127 });
const OPTIONS = gestureOptions();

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
    options: OPTIONS,
  });
}

describe('C05 velocity gesture', () => {
  test('reuses empty gesture outputs while idle', () => {
    const idle: GestureState = deepFreeze({ status: 'idle' });

    expect(gestureHiddenNoteIds(idle)).toBe(gestureHiddenNoteIds(idle));
    expect(gestureVelocities(idle)).toBe(gestureVelocities(idle));
  });

  test('applies the pointer Y difference to selected velocity offsets', () => {
    const targets = deepFreeze([
      note('grabbed', 40),
      note('middle', 55),
      note('high', 125),
    ]);
    const sourceBefore = structuredClone(targets);
    for (const startY of [17, 300]) {
      const begun = begin(start(targets, { x: 5, y: startY }));
      expect(gestureVelocities(begun.state)).toEqual(
        new Map([
          ['grabbed', 40],
          ['middle', 55],
          ['high', 125],
        ]),
      );
      expect(begun.commit).toBeNull();
      expect(gestureHead(begun.state)).toBeNull();

      const raised = move(begun.state, 7, startY - 40);
      expect(gestureVelocities(raised.state)).toEqual(
        new Map([
          ['grabbed', 80],
          ['middle', 95],
          ['high', 127],
        ]),
      );

      const lowered = move(begun.state, 7, startY + 39);
      expect(gestureVelocities(lowered.state)).toEqual(
        new Map([
          ['grabbed', 1],
          ['middle', 16],
          ['high', 86],
        ]),
      );

      const returned = move(begun.state, 7, startY);
      expect(gestureVelocities(returned.state)).toEqual(
        new Map([
          ['grabbed', 40],
          ['middle', 55],
          ['high', 125],
        ]),
      );
      const ended = move(returned.state, 7, startY, 'end');
      expect(ended.commit).toBeNull();
      expect(ended.audition).toBeNull();
    }
    expect(targets).toEqual(sourceBefore);
  });

  test('clamps the grabbed note at both ends outside the lane and ignores another pointer', () => {
    const targets = deepFreeze([note('grabbed', 64)]);
    const begun = begin(start(targets, { x: 5, y: 60 }, 11));
    expect(
      gestureVelocities(begun.state).get(required(makeNoteId('grabbed'))),
    ).toBe(64);

    const otherPointer = move(begun.state, 12, -1000);
    expect(otherPointer.state).toBe(begun.state);
    expect(
      gestureVelocities(otherPointer.state).get(
        required(makeNoteId('grabbed')),
      ),
    ).toBe(64);

    const upper = move(begun.state, 11, -1000);
    expect(
      gestureVelocities(upper.state).get(required(makeNoteId('grabbed'))),
    ).toBe(127);
    const lower = move(begun.state, 11, 1000);
    expect(
      gestureVelocities(lower.state).get(required(makeNoteId('grabbed'))),
    ).toBe(1);
  });

  test('commits the end coordinate without an intermediate move', () => {
    const targets = deepFreeze([note('same', 60)]);
    const begun = begin(start(targets, { x: 5, y: 200 }));
    const ended = move(begun.state, 7, 180, 'end');
    const commit = expectEditGestureCommit(ended.commit);
    expect(commit.command).toMatchObject({
      type: 'replace-notes',
      notes: [{ velocity: 80 }],
    });
    expect(commit.after).toEqual({});
    expect(gestureHead(ended.state)).toBeNull();
    expect(ended.audition).toBeNull();
  });

  test('cancel leaves frozen source notes unchanged and does not commit', () => {
    const targets = deepFreeze([note('same', 60)]);
    const sourceBefore = structuredClone(targets);
    const changed = begin(start(targets, { x: 5, y: 100 }));
    const canceled = reduceGesture(changed.state, {
      type: 'cancel',
      reason: 'escape',
    });
    expect(canceled.commit).toBeNull();
    expect(canceled.audition).toBeNull();
    expect(canceled.state).toEqual({ status: 'idle' });
    expect(targets).toEqual(sourceBefore);
  });
});
