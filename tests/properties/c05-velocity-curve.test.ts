import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import {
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
import { gestureOptions } from '../fixtures/gesture';

const project = createDefaultProject();
const area = deepFreeze({ x: 0, y: 10, width: 100, height: 127 });
const options = gestureOptions();

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('velocity curve property fixture is invalid');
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

function curve(
  stems: readonly VelocityCurveStem[],
  startPoint: Readonly<{ x: number; y: number }>,
): VelocityCurveStart {
  return deepFreeze({
    kind: 'velocity-curve',
    pointerId: 9,
    startPoint,
    stems,
    area,
  });
}

function begin(context: VelocityCurveStart): GestureState {
  return reduceGesture(
    { status: 'idle' },
    deepFreeze({ type: 'begin', context }),
  ).state;
}

function move(
  state: GestureState,
  point: Readonly<{ x: number; y: number }>,
): GestureState {
  return reduceGesture(
    state,
    deepFreeze({
      type: 'move',
      pointerId: 9,
      point,
      options,
    }),
  ).state;
}

describe('C05 velocity curve properties', () => {
  test('crosses exactly the stems in the polyline X range and commits no others', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 100 }), {
          minLength: 2,
          maxLength: 8,
        }),
        fc.uniqueArray(fc.integer({ min: 0, max: 100 }), {
          minLength: 1,
          maxLength: 20,
        }),
        (xs, stemXs) => {
          const points = xs.map((x, index) => ({
            x,
            y: 20 + ((index * 17) % 41),
          }));
          const stems = stemXs.map((x, index) => ({
            x,
            note: note(`range-${index}`, 64),
          }));
          const context = curve(stems, points[0]!);
          const before = structuredClone(context);
          let state = begin(context);
          for (const point of points.slice(1)) state = move(state, point);

          const minX = Math.min(...xs);
          const maxX = Math.max(...xs);
          const expected =
            minX === maxX
              ? []
              : stems
                  .filter(({ x }) => x >= minX && x <= maxX)
                  .map(({ note: source }) => source.id)
                  .sort();
          const actual = [...gestureVelocities(state).keys()].sort();
          expect(actual).toEqual(expected);

          const ended = reduceGesture(
            state,
            deepFreeze({
              type: 'end',
              pointerId: 9,
              point: points.at(-1)!,
              options,
            }),
          );
          const committed =
            ended.commit?.kind === 'edit' &&
            ended.commit.command.type === 'replace-notes'
              ? ended.commit.command.notes.map(({ id }) => id).sort()
              : [];
          expect(committed).toEqual(expected);
          expect(context).toEqual(before);
        },
      ),
    );
  });

  test('splitting a line segment preserves crossed stems and values within one', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 30 }),
        fc.integer({ min: 70, max: 100 }),
        fc.integer({ min: 20, max: 60 }),
        fc.integer({ min: 20, max: 60 }),
        fc.uniqueArray(fc.integer({ min: 1, max: 100 }), {
          minLength: 1,
          maxLength: 20,
        }),
        (fromX, toX, fromY, toY, positions) => {
          const stems = positions.map((position, index) => ({
            x: fromX + ((toX - fromX) * position) / 101,
            note: note(`split-${index}`, 64),
          }));
          const start = { x: fromX, y: fromY };
          const end = { x: toX, y: toY };
          const middle = {
            x: (fromX + toX) / 2,
            y: (fromY + toY) / 2,
          };
          const context = curve(stems, start);

          const whole = gestureVelocities(move(begin(context), end));
          const dividedState = move(move(begin(context), middle), end);
          const divided = gestureVelocities(dividedState);
          expect([...divided.keys()].sort()).toEqual([...whole.keys()].sort());
          for (const [id, value] of whole) {
            expect(
              Math.abs(value - (divided.get(id) ?? value)),
            ).toBeLessThanOrEqual(1);
          }
        },
      ),
    );
  });
});
