import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import {
  makeBasisId,
  makeMidiNote,
  type BasisId,
  type LatticeCoord,
  type MusicalSpace,
  type RepresentativeProjection,
} from '../../src/core/model';
import {
  representGridStep,
  resolvePitch,
  stepOffset,
} from '../../src/core/pitch';
import { pitchFromMidi, pitchToMidi } from '../../src/core/midi';
import { deepFreeze } from '../fixtures/project';
import { createPitchSystemFixture } from '../fixtures/pitch';

function requireBasisId(value: string): BasisId {
  const result = makeBasisId(value);
  if (!result.ok) throw new Error('fixture basis ID is invalid');
  return result.value;
}

const originalBasisId = requireBasisId('property-basis');
const transformedBasisId = requireBasisId('transformed-basis');

const reference = deepFreeze({ note: 69, hz: 440, toleranceSemitones: 1e-10 });
const initialSpace: MusicalSpace = deepFreeze({
  basis: {
    id: originalBasisId,
    generators: [
      { two: 1, three: 0 },
      { two: 0, three: 1 },
    ],
  },
  tuning: {
    kind: 'equal-step',
    originHz: 440,
    periodRatio: { numerator: 2, denominator: 1 },
    stepsPerPeriod: 12,
    generatorSteps: [3, 4],
  },
});

const initialProjection: RepresentativeProjection = deepFreeze({
  basisId: originalBasisId,
  horizontalForm: [4, -3],
});

function mapPitch(
  space: MusicalSpace,
  step: number,
  projection: RepresentativeProjection,
) {
  return representGridStep(deepFreeze(space), step, deepFreeze(projection));
}

type Matrix = readonly [number, number, number, number];

function makeUnimodularMatrix(operations: readonly number[]): Matrix {
  let [a, b, c, d] = [1, 0, 0, 1];
  for (let index = 0; index < operations.length; index += 2) {
    const operation = operations[index];
    const amount = operations[index + 1];
    if (operation === undefined || amount === undefined) continue;
    if (operation === 0) {
      const previousA = a;
      const previousC = c;
      a = b;
      b = previousA;
      c = d;
      d = previousC;
    } else if (operation === 1) {
      b += amount * a;
      d += amount * c;
    } else if (operation === 2) {
      a = -a;
      c = -c;
    }
  }
  return [a, b, c, d];
}

function transformedSpace(matrix: Matrix): MusicalSpace {
  const [a, b, c, d] = matrix;
  const [oldA, oldB] =
    initialSpace.tuning.kind === 'equal-step'
      ? initialSpace.tuning.generatorSteps
      : [0, 0];
  return deepFreeze({
    basis: {
      id: transformedBasisId,
      generators: [
        { two: a, three: c },
        { two: b, three: d },
      ],
    },
    tuning: {
      kind: 'equal-step',
      originHz: 440,
      periodRatio: { numerator: 2, denominator: 1 },
      stepsPerPeriod: 12,
      generatorSteps: [a * oldA + c * oldB, b * oldA + d * oldB],
    },
  });
}

function transformedProjection(matrix: Matrix): RepresentativeProjection {
  const [a, b, c, d] = matrix;
  return deepFreeze({
    basisId: transformedBasisId,
    horizontalForm: [4 * a - 3 * c, 4 * b - 3 * d],
  });
}

function inverseTransform(matrix: Matrix, coord: LatticeCoord): LatticeCoord {
  const [a, b, c, d] = matrix;
  const determinant = a * d - b * c;
  return {
    u: (d * coord.u - b * coord.v) / determinant || 0,
    v: (-c * coord.u + a * coord.v) / determinant || 0,
  };
}

describe('C02 pitch properties', () => {
  test('step offsets resolve to the requested equal-step interval', () => {
    const fixture = createPitchSystemFixture({ stepsPerPeriod: 19 });
    fc.assert(
      fc.property(fc.integer({ min: -200, max: 200 }), (steps) => {
        const offset = stepOffset(
          deepFreeze(fixture.space),
          steps,
          deepFreeze(fixture.projection),
        );
        expect(offset.ok).toBe(true);
        if (!offset.ok) return;
        const pitch = {
          basisId: fixture.space.basis.id,
          coord: offset.value,
        };
        const resolved = resolvePitch(
          deepFreeze(fixture.space),
          deepFreeze(pitch),
        );
        expect(resolved).toMatchObject({
          ok: true,
          value: { stepFromOrigin: steps },
        });
      }),
    );
  });

  test('pitch offsets reverse to the exact negative lattice vector', () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 127 }), (semitones) => {
        const positive = stepOffset(
          deepFreeze(initialSpace),
          semitones,
          deepFreeze(initialProjection),
        );
        const negative = stepOffset(
          deepFreeze(initialSpace),
          -semitones,
          deepFreeze(initialProjection),
        );
        expect(positive.ok).toBe(true);
        expect(negative.ok).toBe(true);
        if (positive.ok && negative.ok)
          expect(negative.value).toEqual({
            u: -positive.value.u,
            v: -positive.value.v,
          });
      }),
    );
  });

  test('round-trips all standard MIDI notes', () => {
    for (let noteNumber = 0; noteNumber <= 127; noteNumber += 1) {
      const note = makeMidiNote(noteNumber);
      expect(note.ok).toBe(true);
      if (!note.ok) continue;
      const pitch = pitchFromMidi(
        deepFreeze(initialSpace),
        note.value,
        reference,
        deepFreeze(initialProjection),
      );
      expect(pitch.ok).toBe(true);
      if (!pitch.ok) continue;
      expect(
        pitchToMidi(deepFreeze(initialSpace), pitch.value, reference),
      ).toEqual({
        ok: true,
        value: note.value,
      });
    }
  });

  test('returns a minimum-X representative among nearby period translations', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -500, max: 500 }),
        fc.integer({ min: -20, max: 20 }),
        fc.integer({ min: -20, max: 20 }),
        (step, p, q) => {
          fc.pre(Math.abs(4 * p - 3 * q) > 1e-6);
          const projection = deepFreeze({
            basisId: originalBasisId,
            horizontalForm: [p, q] as const,
          });
          const result = mapPitch(initialSpace, step, projection);
          expect(result.ok).toBe(true);
          if (!result.ok) return;

          const resolved = resolvePitch(deepFreeze(initialSpace), result.value);
          expect(resolved).toMatchObject({
            ok: true,
            value: { stepFromOrigin: step },
          });
          const cycle = { u: 4, v: -3 };
          const chosenX = p * result.value.coord.u + q * result.value.coord.v;
          for (const offset of [-2, -1, 1, 2]) {
            const candidateX =
              p * (result.value.coord.u + offset * cycle.u) +
              q * (result.value.coord.v + offset * cycle.v);
            expect(Math.abs(chosenX)).toBeLessThanOrEqual(
              Math.abs(candidateX) + 1e-9,
            );
          }
        },
      ),
    );
  });

  test('is invariant under positive horizontal scaling', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -500, max: 500 }),
        fc.integer({ min: -20, max: 20 }),
        fc.integer({ min: -20, max: 20 }),
        fc.integer({ min: 1, max: 50 }),
        (step, p, q, scale) => {
          fc.pre(Math.abs(4 * p - 3 * q) > 1e-6);
          const first = mapPitch(initialSpace, step, {
            basisId: originalBasisId,
            horizontalForm: [p, q],
          });
          const scaled = mapPitch(initialSpace, step, {
            basisId: originalBasisId,
            horizontalForm: [scale * p, scale * q],
          });
          expect(first).toEqual(scaled);
        },
      ),
    );
  });

  test('transforms representatives contravariantly under unimodular basis changes', () => {
    fc.assert(
      fc.property(
        fc
          .array(
            fc.tuple(
              fc.integer({ min: 0, max: 2 }),
              fc.integer({ min: -2, max: 2 }),
            ),
            {
              minLength: 1,
              maxLength: 8,
            },
          )
          .map((pairs) => pairs.flat()),
        fc.integer({ min: -100, max: 100 }),
        (operations, step) => {
          const matrix = makeUnimodularMatrix(operations);
          const original = mapPitch(initialSpace, step, initialProjection);
          const transformed = mapPitch(
            transformedSpace(matrix),
            step,
            transformedProjection(matrix),
          );
          expect(original.ok).toBe(true);
          expect(transformed.ok).toBe(true);
          if (!original.ok || !transformed.ok) return;
          expect(transformed.value.coord).toEqual(
            inverseTransform(matrix, original.value.coord),
          );
        },
      ),
    );
  });

  test('frequency is multiplicative in lattice coordinates', () => {
    const pureSpace: MusicalSpace = deepFreeze({
      ...initialSpace,
      tuning: {
        kind: 'generator-ratios',
        originHz: 100,
        generators: [
          { numerator: 2, denominator: 1 },
          { numerator: 3, denominator: 1 },
        ],
      },
    });
    fc.assert(
      fc.property(
        fc.integer({ min: -8, max: 8 }),
        fc.integer({ min: -8, max: 8 }),
        fc.integer({ min: -8, max: 8 }),
        fc.integer({ min: -8, max: 8 }),
        (u1, v1, u2, v2) => {
          const coord1 = { u: u1, v: v1 };
          const coord2 = { u: u2, v: v2 };
          const sum = { u: u1 + u2, v: v1 + v2 };
          const frequency = (coord: LatticeCoord): number => {
            const result = resolvePitch(
              deepFreeze(pureSpace),
              deepFreeze({ basisId: originalBasisId, coord }),
            );
            expect(result.ok).toBe(true);
            if (!result.ok) return Number.NaN;
            return result.value.frequencyHz;
          };
          const left = frequency(sum) * frequency({ u: 0, v: 0 });
          const right = frequency(coord1) * frequency(coord2);
          expect(
            Math.abs(left - right) / Math.max(1, Math.abs(right)),
          ).toBeLessThan(1e-12);
        },
      ),
    );
  });
});
