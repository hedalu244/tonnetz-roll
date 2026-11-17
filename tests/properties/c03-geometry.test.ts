import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import {
  makeBasisId,
  makeDuration,
  makeTick,
  type MusicalSpace,
} from '../../src/core/model';
import {
  buildTonnetzTransform,
  coordToPoint,
  log2HzToY,
  pointToLattice,
  tickToX,
  xToTick,
  spanFromDrag,
  stepAtY,
  type DurationPolicy,
  type PitchAxis,
  type TimeAxis,
  type TonnetzLayout,
} from '../../src/core/geometry';
import { resolvePitch } from '../../src/core/pitch';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import {
  createDefaultPitchSystem,
  createDefaultProject,
} from '../../src/composition/defaults';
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

const gridProject = deepFreeze(createDefaultProject());

function durationPolicy(cell: number): DurationPolicy {
  const clickDuration = makeDuration(cell);
  const minDuration = makeDuration(1);
  if (!clickDuration.ok || !minDuration.ok)
    throw new Error('property duration is invalid');
  return deepFreeze({
    clickDuration: clickDuration.value,
    minDuration: minDuration.value,
    dragThresholdPx: 4,
    snap: {
      enabled: true,
      grid: gridMap(
        gridProject,
        deepFreeze({
          noteQuarters: cell / gridProject.ppq,
          kind: 'straight' as const,
          swing: 0,
        }),
      ),
      rounding: 'nearest' as const,
    },
  });
}

describe('C03 geometry properties', () => {
  test('stepAtY returns each editable row from its center', () => {
    const system = createDefaultPitchSystem();
    const pitchAxis = deepFreeze(axis);
    const log2HzPerStep = system.log2HzPerStep;
    const stepRange = system.editableStepRange;
    if (log2HzPerStep === null || stepRange === null)
      throw new Error('default pitch system is not discrete');
    fc.assert(
      fc.property(
        fc.integer({ min: stepRange.min, max: stepRange.max }),
        (step) => {
          const log2Hz = Math.log2(system.originHz) + step * log2HzPerStep;
          const y = log2HzToY(pitchAxis, log2Hz);
          expect(stepAtY(pitchAxis, system, y)).toEqual({
            ok: true,
            value: step,
          });
        },
      ),
    );
  });

  test('stepAtY assigns every half-step boundary to the lower row', () => {
    const system = createDefaultPitchSystem();
    const pitchAxis = deepFreeze({
      referenceHz: 440,
      referenceY: 1000,
      pixelsPerOctave: 192,
    });
    const log2HzPerStep = system.log2HzPerStep;
    const stepRange = system.editableStepRange;
    if (log2HzPerStep === null || stepRange === null)
      throw new Error('default pitch system is not discrete');

    for (
      let lowerStep = stepRange.min;
      lowerStep < stepRange.max;
      lowerStep++
    ) {
      const boundaryLog2Hz =
        Math.log2(system.originHz) + (lowerStep + 0.5) * log2HzPerStep;
      const boundaryY =
        pitchAxis.referenceY -
        pitchAxis.pixelsPerOctave *
          (boundaryLog2Hz - Math.log2(pitchAxis.referenceHz));
      expect(stepAtY(pitchAxis, system, boundaryY)).toEqual({
        ok: true,
        value: lowerStep,
      });
      expect(stepAtY(pitchAxis, system, boundaryY - 0.001)).toEqual({
        ok: true,
        value: lowerStep + 1,
      });
      expect(stepAtY(pitchAxis, system, boundaryY + 0.001)).toEqual({
        ok: true,
        value: lowerStep,
      });
    }
  });

  test('direct piano-roll spans follow the pointer and ignore the pressed offset', () => {
    const inputArbitrary = fc
      .record({
        cell: fc.constantFrom(60, 120, 240),
        multiplier: fc.integer({ min: 1, max: 50 }),
      })
      .chain(({ cell, multiplier }) =>
        fc.record({
          cell: fc.constant(cell),
          anchorValue: fc.constant(cell * multiplier),
          offset: fc.integer({ min: 0, max: cell - 1 }),
          pointer: fc.integer({ min: 0, max: 50_000 }),
        }),
      );

    fc.assert(
      fc.property(inputArbitrary, ({ cell, anchorValue, offset, pointer }) => {
        const anchor = makeTick(anchorValue);
        if (!anchor.ok) throw new Error('property anchor is invalid');
        const policy = durationPolicy(cell);
        const input = deepFreeze({
          dx: pointer - (anchorValue + offset),
          anchor: anchor.value,
          anchorOffsetPx: offset,
          policy,
        });
        const span = spanFromDrag(
          input.dx,
          1,
          input.anchor,
          input.policy,
          true,
          input.anchorOffsetPx,
        );
        const end =
          span.direction === 'forward'
            ? anchorValue + span.duration
            : anchorValue - span.duration;

        expect(span.direction === 'forward').toBe(pointer >= anchorValue);
        expect(span.duration % cell).toBe(0);
        expect(
          span.duration === cell || Math.abs(end - pointer) <= cell / 2,
        ).toBe(true);
      }),
    );

    const offsetInvariantArbitrary = fc
      .record({
        cell: fc.constantFrom(60, 120, 240),
        multiplier: fc.integer({ min: 1, max: 50 }),
      })
      .chain(({ cell, multiplier }) =>
        fc.record({
          cell: fc.constant(cell),
          anchorValue: fc.constant(cell * multiplier),
          firstOffset: fc.integer({ min: 0, max: cell - 1 }),
          secondOffset: fc.integer({ min: 0, max: cell - 1 }),
          pointer: fc.integer({ min: 0, max: 50_000 }),
        }),
      );
    fc.assert(
      fc.property(
        offsetInvariantArbitrary,
        ({ cell, anchorValue, firstOffset, secondOffset, pointer }) => {
          const anchor = makeTick(anchorValue);
          if (!anchor.ok) throw new Error('property anchor is invalid');
          const policy = durationPolicy(cell);
          const firstInput = deepFreeze({
            dx: pointer - (anchorValue + firstOffset),
            anchor: anchor.value,
            anchorOffsetPx: firstOffset,
            policy,
          });
          const secondInput = deepFreeze({
            dx: pointer - (anchorValue + secondOffset),
            anchor: anchor.value,
            anchorOffsetPx: secondOffset,
            policy,
          });
          expect(
            spanFromDrag(
              firstInput.dx,
              1,
              firstInput.anchor,
              firstInput.policy,
              true,
              firstInput.anchorOffsetPx,
            ),
          ).toEqual(
            spanFromDrag(
              secondInput.dx,
              1,
              secondInput.anchor,
              secondInput.policy,
              true,
              secondInput.anchorOffsetPx,
            ),
          );
        },
      ),
    );
  });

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
