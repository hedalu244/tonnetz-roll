import { describe, expect, test } from 'vitest';
import {
  buildTonnetzShape,
  buildTonnetzTransform,
  coordToPoint,
  pointToLattice,
} from '../../src/core/geometry';
import type {
  TonnetzPreset,
  TonnetzShapePreferences,
} from '../../src/core/geometry';
import { createDefaultProject } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const space = deepFreeze(createDefaultProject().space);
const presets: readonly TonnetzPreset[] = [
  'orthogonal',
  'triangular',
  'wicki-hayden',
  'janko',
];
function shape(
  preferences: Partial<TonnetzShapePreferences> = {},
  targetSpace = space,
) {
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
  test('rejects unknown presets, unsupported tunings and values outside transform precision', () => {
    const preferences = deepFreeze({
      preset: 'orthogonal' as const,
      shear: 0,
      mirrored: false,
    });
    expect(
      buildTonnetzShape(
        space,
        deepFreeze({
          ...preferences,
          preset: 'unknown',
        }) as unknown as TonnetzShapePreferences,
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidShape' } });
    expect(
      buildTonnetzShape(
        space,
        deepFreeze({ ...preferences, shear: Number.MAX_VALUE }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'OutOfRange' } });
    if (space.tuning.kind !== 'equal-step') throw new Error('fixture tuning');
    expect(
      buildTonnetzShape(
        deepFreeze({
          ...space,
          tuning: { ...space.tuning, stepsPerPeriod: 19 },
        }),
        preferences,
      ),
    ).toMatchObject({ ok: false, error: { code: 'UnsupportedSpace' } });
    expect(
      buildTonnetzShape(
        deepFreeze({
          ...space,
          tuning: {
            ...space.tuning,
            periodRatio: { numerator: 0, denominator: 0 },
          },
        }),
        preferences,
      ),
    ).toMatchObject({ ok: false, error: { code: 'UnsupportedSpace' } });
  });
  test('preserves the existing orthogonal form and lattice edges', () => {
    expect(shape()).toEqual({
      horizontalForm: [4, -3],
      edges: [
        { u: 1, v: 0 },
        { u: 0, v: 1 },
        { u: 1, v: 1 },
      ],
      sizeScale: 1,
    });
  });
  test.each(presets)('%s preserves plane angles and round trips', (preset) => {
    const result = shape({ preset });
    const transform = buildTonnetzTransform(
      space,
      { horizontalForm: result.horizontalForm, horizontalScale: 1, originX: 0 },
      {
        referenceHz: space.tuning.originHz,
        referenceY: 0,
        pixelsPerOctave: 12,
      },
    );
    if (!transform.ok) throw new Error(transform.error.code);
    const vectors = result.edges.map((coord) =>
      coordToPoint(transform.value, coord),
    );
    const lengths = vectors.map(({ x, y }) => Math.hypot(x, y));
    const first = vectors[0]!;
    const second = vectors[1]!;
    expect(
      (first.x * second.x + first.y * second.y) / (lengths[0]! * lengths[1]!),
    ).toBeCloseTo(preset === 'orthogonal' ? 0 : 0.5, 10);
    if (preset !== 'orthogonal') {
      expect(lengths[0]).toBeCloseTo(lengths[1]!, 10);
      expect(lengths[1]).toBeCloseTo(lengths[2]!, 10);
    }
    const coord = deepFreeze({ u: -7, v: 11 });
    const back = pointToLattice(
      transform.value,
      coordToPoint(transform.value, coord),
    );
    expect(back.u).toBeCloseTo(coord.u, 10);
    expect(back.v).toBeCloseTo(coord.v, 10);
    expect(Object.isFrozen(result.edges[0])).toBe(true);
  });
  test.each(presets)(
    '%s shear preserves pitch and the unison period; mirroring reverses only X',
    (preset) => {
      const base = shape({ preset });
      const sheared = shape({ preset, shear: 1.25 });
      const mirrored = shape({ preset, shear: 1.25, mirrored: true });
      expect(sheared.horizontalForm[0] - base.horizontalForm[0]).toBeCloseTo(
        3.75,
        10,
      );
      expect(sheared.horizontalForm[1] - base.horizontalForm[1]).toBeCloseTo(
        5,
        10,
      );
      expect(
        4 * sheared.horizontalForm[0] - 3 * sheared.horizontalForm[1],
      ).toBeCloseTo(
        4 * base.horizontalForm[0] - 3 * base.horizontalForm[1],
        10,
      );
      expect(mirrored.horizontalForm).toEqual(
        sheared.horizontalForm.map((x) => -x),
      );
      expect(sheared.edges).toEqual(base.edges);
    },
  );
  test('shrinks Janko nodes to the two-row neighbor spacing', () => {
    expect(shape({ preset: 'janko' }).sizeScale).toBeCloseTo(0.4, 12);
    expect(shape({ preset: 'janko', shear: 1 }).sizeScale).toBeLessThanOrEqual(
      1,
    );
  });
  test.each([
    [12, 19],
    [19, 30],
    [-3, 4],
    [0, 1],
  ] as const)(
    'maps every preset into the %s,%s basis with a unimodular pair',
    (a, b) => {
      if (space.tuning.kind !== 'equal-step') throw new Error('fixture tuning');
      const targetSpace = deepFreeze({
        ...space,
        tuning: { ...space.tuning, generatorSteps: [a, b] as const },
      });
      const expected = [
        [3, 4],
        [7, 4],
        [2, 7],
        [2, 1],
      ];
      presets.forEach((preset, index) => {
        const result = shape({ preset }, targetSpace);
        const [first, second] = result.edges;
        expect(Math.abs(first.u * second.v - first.v * second.u)).toBe(1);
        expect([
          a * first.u + b * first.v,
          a * second.u + b * second.v,
        ]).toEqual(expected[index]);
      });
    },
  );
  test('rejects unsupported spaces and nonfinite shear without changing inputs', () => {
    const preferences = deepFreeze({
      preset: 'janko' as const,
      shear: Infinity,
      mirrored: false,
    });
    expect(buildTonnetzShape(space, preferences)).toMatchObject({
      ok: false,
      error: { code: 'InvalidShape' },
    });
    if (space.tuning.kind !== 'equal-step') throw new Error('fixture tuning');
    expect(
      buildTonnetzShape(
        deepFreeze({
          ...space,
          tuning: { ...space.tuning, generatorSteps: [5, 10] },
        }),
        deepFreeze({ ...preferences, shear: 0 }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'UnsupportedSpace' } });
    expect(preferences.shear).toBe(Infinity);
  });
});
