import { describe, expect, test } from 'vitest';
import {
  buildTonnetzShape,
  buildTonnetzTransform,
  pitchToPoint,
} from '../../src/core/geometry';
import type {
  TonnetzPreset,
  TonnetzShape,
  TonnetzShapePreferences,
} from '../../src/core/geometry';
import type { MusicalSpace } from '../../src/core/model';
import { createDefaultSpace } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const space = deepFreeze(createDefaultSpace());
const presets: readonly TonnetzPreset[] = [
  'orthogonal',
  'triangular',
  'wicki-hayden',
  'janko',
];
const expected: Readonly<Record<TonnetzPreset, TonnetzShape>> = {
  orthogonal: {
    horizontalForm: { two: 3.5, three: 4.5 },
    edges: [
      { two: 5, three: -3 },
      { two: -6, three: 4 },
      { two: -1, three: 1 },
    ],
    sizeScale: 0.5,
  },
  triangular: {
    horizontalForm: { two: 7 / Math.sqrt(3), three: 8 / Math.sqrt(3) },
    edges: [
      { two: -1, three: 1 },
      { two: -6, three: 4 },
      { two: 5, three: -3 },
    ],
    sizeScale: Math.sqrt(37 / 3) / 5,
  },
  'wicki-hayden': {
    horizontalForm: { two: -2 * Math.sqrt(3), three: -Math.sqrt(3) },
    edges: [
      { two: -3, three: 2 },
      { two: -1, three: 1 },
      { two: 2, three: -1 },
    ],
    sizeScale: 1,
  },
  janko: {
    horizontalForm: { two: -2 * Math.sqrt(3), three: -3 * Math.sqrt(3) },
    edges: [
      { two: -3, three: 2 },
      { two: 8, three: -5 },
      { two: 11, three: -7 },
    ],
    sizeScale: 0.4,
  },
};

function shape(
  preferences: Partial<TonnetzShapePreferences> = {},
  targetSpace = space,
): TonnetzShape {
  const result = buildTonnetzShape(
    deepFreeze(targetSpace),
    deepFreeze({
      preset: 'orthogonal',
      shear: 0,
      mirrored: false,
      ...preferences,
    }),
  );
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

describe('C03 Tonnetz shapes', () => {
  test.each(presets)(
    '%s has its specified exponent form, edges, and scale',
    (preset) => {
      const result = shape({ preset });
      expect(result.horizontalForm.two).toBeCloseTo(
        expected[preset].horizontalForm.two,
        12,
      );
      expect(result.horizontalForm.three).toBeCloseTo(
        expected[preset].horizontalForm.three,
        12,
      );
      expect(result.edges).toEqual(expected[preset].edges);
      expect(result.sizeScale).toBeCloseTo(expected[preset].sizeScale, 12);
      expect(Object.isFrozen(result.edges[0])).toBe(true);
    },
  );

  test.each(presets)(
    '%s edges match their designed screen angles',
    (preset) => {
      const result = shape({ preset });
      const transform = buildTonnetzTransform(
        space,
        {
          horizontalForm: result.horizontalForm,
          horizontalScale: 1,
          originX: 0,
        },
        {
          referenceHz: space.tuning.originHz,
          referenceY: 0,
          pixelsPerOctave: 12,
        },
      );
      if (!transform.ok) throw new Error(transform.error.code);
      const vectors = result.edges.map((pitch) =>
        pitchToPoint(transform.value, pitch),
      );
      const lengths = vectors.map(({ x, y }) => Math.hypot(x, y));
      const dot = vectors[0]!.x * vectors[1]!.x + vectors[0]!.y * vectors[1]!.y;
      expect(dot / (lengths[0]! * lengths[1]!)).toBeCloseTo(
        preset === 'orthogonal' ? 0 : 0.5,
        10,
      );
      if (preset !== 'orthogonal') {
        expect(lengths[0]).toBeCloseTo(lengths[1]!, 10);
        expect(lengths[1]).toBeCloseTo(lengths[2]!, 10);
      }
    },
  );

  test.each(presets)(
    '%s shear preserves the unison period and mirroring reverses the projection',
    (preset) => {
      const base = shape({ preset });
      const sheared = shape({ preset, shear: 1.25 });
      const mirrored = shape({ preset, shear: 1.25, mirrored: true });
      expect(sheared.horizontalForm.two - base.horizontalForm.two).toBeCloseTo(
        15,
        12,
      );
      expect(
        sheared.horizontalForm.three - base.horizontalForm.three,
      ).toBeCloseTo(23.75, 12);
      expect(mirrored.horizontalForm.two).toBeCloseTo(
        -sheared.horizontalForm.two,
        12,
      );
      expect(mirrored.horizontalForm.three).toBeCloseTo(
        -sheared.horizontalForm.three,
        12,
      );
      expect(
        19 * sheared.horizontalForm.two - 12 * sheared.horizontalForm.three,
      ).toBeCloseTo(
        19 * base.horizontalForm.two - 12 * base.horizontalForm.three,
        12,
      );
      expect(sheared.edges).toEqual(base.edges);
    },
  );

  test('rejects spaces outside the supported 12-step full integer lattice', () => {
    const partial: MusicalSpace = {
      tuning: {
        kind: 'equal-step',
        originHz: 440,
        periodRatio: { numerator: 2, denominator: 1 },
        stepsPerPeriod: 12,
        generatorSteps: [5, 10],
      },
    };
    expect(
      buildTonnetzShape(
        deepFreeze(partial),
        deepFreeze({
          preset: 'orthogonal',
          shear: 0,
          mirrored: false,
        }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'UnsupportedSpace' } });
    const edo19: MusicalSpace = {
      tuning: {
        kind: 'equal-step',
        originHz: 440,
        periodRatio: { numerator: 2, denominator: 1 },
        stepsPerPeriod: 19,
        generatorSteps: [19, 30],
      },
    };
    expect(
      buildTonnetzShape(
        deepFreeze(edo19),
        deepFreeze({
          preset: 'orthogonal',
          shear: 0,
          mirrored: false,
        }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'UnsupportedSpace' } });
    const ratios = {
      tuning: {
        kind: 'generator-ratios' as const,
        originHz: 440,
        generators: [
          { numerator: 2, denominator: 1 },
          { numerator: 3, denominator: 1 },
        ] as const,
      },
    };
    expect(
      buildTonnetzShape(
        deepFreeze(ratios),
        deepFreeze({
          preset: 'orthogonal',
          shear: 0,
          mirrored: false,
        }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'UnsupportedSpace' } });

    if (space.tuning.kind !== 'equal-step') throw new Error('fixture tuning');
    const zeroPeriod: MusicalSpace = {
      tuning: {
        ...space.tuning,
        periodRatio: { numerator: 0, denominator: 0 },
      },
    };
    expect(
      buildTonnetzShape(
        deepFreeze(zeroPeriod),
        deepFreeze({ preset: 'orthogonal', shear: 0, mirrored: false }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'UnsupportedSpace' } });
  });

  test.each([
    {
      generatorSteps: [12, 19] as const,
      expected: [
        [3, 4],
        [7, 4],
        [2, 7],
        [2, 1],
      ] as const,
    },
    {
      generatorSteps: [19, 30] as const,
      expected: [
        [5, 6],
        [11, 6],
        [3, 11],
        [3, 2],
      ] as const,
    },
    {
      generatorSteps: [-3, 4] as const,
      expected: [
        [-27, 34],
        [7, 34],
        [17, 7],
        [17, -44],
      ] as const,
    },
    {
      generatorSteps: [0, 1] as const,
      expected: [
        [-3, 4],
        [1, 4],
        [2, 1],
        [2, -5],
      ] as const,
    },
  ])(
    'maps each preset monzo edge to its configured generator steps',
    ({ generatorSteps, expected: stepsByPreset }) => {
      if (space.tuning.kind !== 'equal-step') throw new Error('fixture tuning');
      const targetSpace: MusicalSpace = {
        tuning: { ...space.tuning, generatorSteps },
      };
      presets.forEach((preset, index) => {
        const result = shape({ preset }, targetSpace);
        expect(
          result.edges
            .slice(0, 2)
            .map(
              ({ two, three }) =>
                generatorSteps[0] * two + generatorSteps[1] * three,
            ),
        ).toEqual(stepsByPreset[index]);
      });
    },
  );

  test('rejects invalid shape settings and nonfinite geometry', () => {
    const preferences = deepFreeze({
      preset: 'janko' as const,
      shear: Infinity,
      mirrored: false,
    });
    expect(buildTonnetzShape(space, preferences)).toMatchObject({
      ok: false,
      error: { code: 'InvalidShape' },
    });
    expect(preferences.shear).toBe(Infinity);
    expect(
      buildTonnetzShape(
        space,
        deepFreeze({
          preset: 'orthogonal',
          shear: Number.MAX_VALUE,
          mirrored: false,
        }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'OutOfRange' } });
    expect(
      buildTonnetzShape(
        space,
        deepFreeze({
          preset: 'unknown',
          shear: 0,
          mirrored: false,
        }) as unknown as TonnetzShapePreferences,
      ),
    ).toMatchObject({
      ok: false,
      error: { code: 'InvalidShape' },
    });
  });
});
