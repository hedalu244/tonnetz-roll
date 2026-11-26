import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import {
  makeMidiNote,
  type MusicalSpace,
  type RepresentativeProjection,
} from '../../src/core/model';
import {
  intervalFromName,
  nameInterval,
  closeFifthChain,
  fifthChainRange,
  representGridStep,
  resolvePitch,
  stepOffset,
} from '../../src/core/pitch';
import { pitchFromMidi, pitchToMidi } from '../../src/core/midi';
import { deepFreeze } from '../fixtures/project';
import { createPitchSystemFixture } from '../fixtures/pitch';

const reference = deepFreeze({ note: 69, hz: 440, toleranceSemitones: 1e-10 });
const initialSpace: MusicalSpace = deepFreeze({
  tuning: {
    kind: 'equal-step',
    originHz: 440,
    periodRatio: { numerator: 2, denominator: 1 },
    stepsPerPeriod: 12,
    generatorSteps: [12, 19],
  },
});

const initialProjection: RepresentativeProjection = deepFreeze({
  horizontalForm: { two: 3.5, three: 4.5 },
});

function mapPitch(
  space: MusicalSpace,
  step: number,
  projection: RepresentativeProjection,
) {
  return representGridStep(deepFreeze(space), step, deepFreeze(projection));
}

describe('C02 pitch properties', () => {
  test('interval names round trip safe monzos from -200 to 200', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -200, max: 200 }),
        fc.integer({ min: -200, max: 200 }),
        (two, three) => {
          const monzo = deepFreeze({ two, three });
          const name = nameInterval(monzo);
          expect(name.ok).toBe(true);
          if (!name.ok) return;
          expect(intervalFromName(deepFreeze(name.value))).toEqual({
            ok: true,
            value: monzo,
          });
        },
      ),
    );
  });

  test('closing any equal-step pitch preserves its discrete pitch and lands in the requested chain', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          [12, 19, 12] as const,
          [17, 27, 17] as const,
          [19, 30, 19] as const,
          [31, 49, 31] as const,
          [-17, 27, 17] as const,
          [24, 38, 12] as const,
          [5, 7, 5] as const,
        ),
        fc.integer({ min: -1000, max: 1000 }),
        fc.integer({ min: -1000, max: 1000 }),
        fc.integer({ min: -20, max: 20 }),
        ([a, b, stepsPerPeriod], two, three, start) => {
          const space = deepFreeze({
            tuning: {
              kind: 'equal-step' as const,
              originHz: 440,
              periodRatio: { numerator: 2, denominator: 1 },
              stepsPerPeriod,
              generatorSteps: [a, b] as const,
            },
          });
          const pitch = deepFreeze({ two, three });
          const inputBefore = { ...pitch };
          const result = closeFifthChain(space, pitch, start);
          expect(result.ok).toBe(true);
          expect(pitch).toEqual(inputBefore);
          if (!result.ok) return;
          const range = fifthChainRange(space);
          expect(range.ok).toBe(true);
          if (!range.ok) return;
          expect(result.value.three).toBeGreaterThanOrEqual(start);
          expect(result.value.three).toBeLessThan(start + range.value.length);
          expect(
            a * (result.value.two - two) + b * (result.value.three - three),
          ).toBe(0);
          expect(closeFifthChain(space, result.value, start)).toEqual(result);
        },
      ),
    );
  });

  test('upward interval names from degree two round trip', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 50 }),
        fc.integer({ min: -100, max: 100 }),
        (number, alteration) => {
          const name = deepFreeze({
            direction: 'up' as const,
            number,
            alteration,
          });
          const interval = intervalFromName(name);
          expect(interval.ok).toBe(true);
          if (!interval.ok) return;
          expect(nameInterval(deepFreeze(interval.value))).toEqual({
            ok: true,
            value: name,
          });
        },
      ),
    );
  });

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
        const pitch = offset.value;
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
            two: positive.value.two === 0 ? 0 : -positive.value.two,
            three: positive.value.three === 0 ? 0 : -positive.value.three,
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
          fc.pre(Math.abs(19 * p - 12 * q) > 1e-6);
          const projection = deepFreeze({
            horizontalForm: { two: p, three: q },
          });
          const result = mapPitch(initialSpace, step, projection);
          expect(result.ok).toBe(true);
          if (!result.ok) return;

          const resolved = resolvePitch(deepFreeze(initialSpace), result.value);
          expect(resolved).toMatchObject({
            ok: true,
            value: { stepFromOrigin: step },
          });
          const cycle = { two: 19, three: -12 };
          const chosenX = p * result.value.two + q * result.value.three;
          for (const offset of [-2, -1, 1, 2]) {
            const candidateX =
              p * (result.value.two + offset * cycle.two) +
              q * (result.value.three + offset * cycle.three);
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
          fc.pre(Math.abs(19 * p - 12 * q) > 1e-6);
          const first = mapPitch(initialSpace, step, {
            horizontalForm: { two: p, three: q },
          });
          const scaled = mapPitch(initialSpace, step, {
            horizontalForm: { two: scale * p, three: scale * q },
          });
          expect(first).toEqual(scaled);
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
        (two1, three1, two2, three2) => {
          const monzo1 = { two: two1, three: three1 };
          const monzo2 = { two: two2, three: three2 };
          const sum = { two: two1 + two2, three: three1 + three2 };
          const frequency = (
            monzo: Readonly<{ two: number; three: number }>,
          ): number => {
            const result = resolvePitch(
              deepFreeze(pureSpace),
              deepFreeze(monzo),
            );
            expect(result.ok).toBe(true);
            if (!result.ok) return Number.NaN;
            return result.value.frequencyHz;
          };
          const left = frequency(sum) * frequency({ two: 0, three: 0 });
          const right = frequency(monzo1) * frequency(monzo2);
          expect(
            Math.abs(left - right) / Math.max(1, Math.abs(right)),
          ).toBeLessThan(1e-12);
        },
      ),
    );
  });
});
