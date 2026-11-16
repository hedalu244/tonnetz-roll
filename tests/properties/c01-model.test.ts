import fc from 'fast-check';
import { expect, test } from 'vitest';
import { validateProject } from '../../src/core/model';
import { deepFreeze } from '../fixtures/project';

const ratioArbitrary = fc.constantFrom(
  { numerator: 2, denominator: 1 },
  { numerator: 3, denominator: 2 },
  { numerator: 5, denominator: 4 },
);

const tuningArbitrary = fc.oneof(
  fc
    .record({
      originHz: fc
        .integer({ min: 1, max: 2000000 })
        .map((value) => value / 1000),
      stepsPerPeriod: fc.integer({ min: 1, max: 96 }),
      firstStep: fc.integer({ min: -100, max: 100 }),
      secondStep: fc.integer({ min: -100, max: 100 }),
    })
    .filter(({ firstStep, secondStep }) => firstStep !== 0 || secondStep !== 0)
    .map(({ originHz, stepsPerPeriod, firstStep, secondStep }) => ({
      kind: 'equal-step' as const,
      originHz,
      periodRatio: { numerator: 2, denominator: 1 },
      stepsPerPeriod,
      generatorSteps: [firstStep, secondStep] as [number, number],
    })),
  fc
    .record({
      originHz: fc
        .integer({ min: 1, max: 2000000 })
        .map((value) => value / 1000),
      firstGenerator: ratioArbitrary,
      secondGenerator: ratioArbitrary,
    })
    .map(({ originHz, firstGenerator, secondGenerator }) => ({
      kind: 'generator-ratios' as const,
      originHz,
      generators: [firstGenerator, secondGenerator] as [
        typeof firstGenerator,
        typeof secondGenerator,
      ],
    })),
);

const projectArbitrary = fc
  .record({
    title: fc.string(),
    ppq: fc.integer({ min: 1, max: 32767 }),
    tuning: tuningArbitrary,
    noteValues: fc.array(
      fc.record({
        start: fc.integer({ min: 0, max: 1000000000 }),
        duration: fc.integer({ min: 1, max: 10000 }),
        u: fc.integer({ min: -100000, max: 100000 }),
        v: fc.integer({ min: -100000, max: 100000 }),
        velocity: fc.integer({ min: 1, max: 127 }),
      }),
      { maxLength: 8 },
    ),
  })
  .map(({ title, ppq, tuning, noteValues }) => ({
    schemaVersion: 0,
    title,
    ppq,
    space: {
      basis: {
        id: 'basis-property',
        generators: [
          { two: 1, three: 0 },
          { two: 0, three: 1 },
        ],
      },
      tuning,
    },
    tracks: [
      {
        id: 'track-property',
        name: 'Property track',
        midiChannel: 0,
        color: { l: 0.72, c: 0.17, h: 145, alpha: 1 },
        passthrough: [],
      },
    ],
    conductorEvents: [],
    notes: noteValues.map((value, index) => ({
      id: `note-${index}`,
      trackId: 'track-property',
      pitch: {
        basisId: 'basis-property',
        coord: { u: value.u, v: value.v },
      },
      start: value.start,
      duration: value.duration,
      velocity: value.velocity,
    })),
    tempoMap: [{ at: 0, microsecondsPerQuarter: 500000 }],
    meterMap: [{ at: 0, numerator: 4, denominator: 4 }],
    scaleMap: [],
  }));

test('any generated valid project validates to an equal independent value', () => {
  fc.assert(
    fc.property(projectArbitrary, (generatedProject) => {
      const input = deepFreeze(generatedProject);
      const result = validateProject(input);

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(input);
        expect(result.value).not.toBe(input);
      }
    }),
  );
});
