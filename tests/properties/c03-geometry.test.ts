import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import { makeBasisId, makeTick, type MusicalSpace } from '../../src/core/model';
import {
  buildTonnetzTransform,
  coordToPoint,
  log2HzToY,
  pointToLattice,
  tickToX,
  xToTick,
  type PitchAxis,
  type TimeAxis,
  type TonnetzLayout,
} from '../../src/core/geometry';
import { resolvePitch } from '../../src/core/pitch';
import { gridMap } from '../../src/core/timeline';
import { createDefaultProject } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const basisResult = makeBasisId('geometry-properties-basis');
if (!basisResult.ok) throw new Error('fixture basis ID is invalid');
const basisId = basisResult.value;

const basis = {
  id: basisId,
  generators: [
    { two: 0, three: 0 },
    { two: 1, three: 0 },
  ] as const,
};

const spaces: readonly MusicalSpace[] = [
  {
    basis,
    tuning: {
      kind: 'equal-step',
      originHz: 261.625565,
      periodRatio: { numerator: 2, denominator: 1 },
      stepsPerPeriod: 19,
      generatorSteps: [7, 11],
    },
  },
  {
    basis,
    tuning: {
      kind: 'generator-ratios',
      originHz: 261.625565,
      generators: [
        { numerator: 2, denominator: 1 },
        { numerator: 3, denominator: 2 },
      ],
    },
  },
];

const layout: TonnetzLayout = {
  horizontalForm: [4, -3],
  horizontalScale: 16,
  originX: 31,
};

const axis: PitchAxis = {
  referenceHz: 440,
  referenceY: 200,
  pixelsPerOctave: 192,
};

describe('C03 geometry properties', () => {
  test('round-trips coordinates in 19-EDO and generator-ratio spaces', () => {
    for (const space of spaces) {
      const result = buildTonnetzTransform(
        deepFreeze(space),
        deepFreeze(layout),
        deepFreeze(axis),
      );
      expect(result.ok).toBe(true);
      if (!result.ok) continue;

      fc.assert(
        fc.property(
          fc.integer({ min: -100, max: 100 }),
          fc.integer({ min: -100, max: 100 }),
          (u, v) => {
            const coord = deepFreeze({ u, v });
            const point = coordToPoint(result.value, coord);
            const recovered = pointToLattice(result.value, point);
            const resolved = resolvePitch(
              deepFreeze(space),
              deepFreeze({ basisId, coord }),
            );
            expect(recovered.u).toBeCloseTo(u, 9);
            expect(recovered.v).toBeCloseTo(v, 9);
            expect(resolved.ok).toBe(true);
            if (resolved.ok) {
              expect(point.y).toBeCloseTo(
                log2HzToY(axis, resolved.value.log2Hz),
                10,
              );
            }
          },
        ),
      );
    }
  });

  test('round-trips integral ticks with snapping disabled', () => {
    const origin = makeTick(400);
    if (!origin.ok) throw new Error('fixture tick is invalid');
    const timeAxis: TimeAxis = {
      originTick: origin.value,
      originX: 17.5,
      pixelsPerTick: 0.125,
    };
    const snap = deepFreeze({
      enabled: false,
      grid: gridMap(deepFreeze(createDefaultProject()), {
        noteQuarters: 1 / 960,
        kind: 'straight',
        swing: 0,
      }),
      rounding: 'nearest' as const,
    });

    fc.assert(
      fc.property(fc.integer({ min: 0, max: 1_000_000 }), (tickValue) => {
        const tick = makeTick(tickValue);
        expect(tick.ok).toBe(true);
        if (!tick.ok) return;
        expect(
          xToTick(
            deepFreeze(timeAxis),
            tickToX(deepFreeze(timeAxis), tick.value),
            snap,
          ),
        ).toBe(tick.value);
      }),
    );
  });
});
