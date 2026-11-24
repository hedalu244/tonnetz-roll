import { describe, expect, test } from 'vitest';
import {
  makeDuration,
  makeTick,
  type MusicalSpace,
  type Tick,
} from '../../src/core/model';
import {
  buildPitchSystem,
  resolvePitch,
  type PitchSystemDefinition,
} from '../../src/core/pitch';
import {
  buildTonnetzTransform,
  nearestNodeDistance,
  pitchToPoint,
  log2HzToY,
  stepAtY,
  representativeProjection,
  spanFromDrag,
  tickToX,
  xToTick,
  yToLog2Hz,
  type DurationPolicy,
  type PitchAxis,
  type SnapPolicy,
  type TimeAxis,
  type TonnetzLayout,
} from '../../src/core/geometry';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import {
  createDefaultPitchSystem,
  createDefaultProject,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const gridProject = deepFreeze(createDefaultProject());
const anchor = 0 as Tick;

function gridTicks(ticks: number) {
  return gridMap(gridProject, {
    noteQuarters: ticks / gridProject.ppq,
    kind: 'straight',
    swing: 0,
  });
}

const space: MusicalSpace = {
  tuning: {
    kind: 'equal-step',
    originHz: 440,
    periodRatio: { numerator: 2, denominator: 1 },
    stepsPerPeriod: 12,
    generatorSteps: [12, 19],
  },
};

const axis: PitchAxis = {
  referenceHz: 440,
  referenceY: 120,
  pixelsPerOctave: 192,
};

const layout: TonnetzLayout = {
  horizontalForm: { two: 3.5, three: 4.5 },
  horizontalScale: 16,
  originX: 80,
  deformation: { mirrored: false, stretch: 1, shear: 0 },
};

const offSnap: SnapPolicy = {
  enabled: false,
  grid: gridTicks(120),
  rounding: 'nearest',
};

function makeDurationPolicy(
  overrides: Partial<DurationPolicy> = {},
): DurationPolicy {
  const clickDuration = makeDuration(96);
  const minDuration = makeDuration(10);
  if (!clickDuration.ok || !minDuration.ok)
    throw new Error('fixture duration is invalid');
  return {
    clickDuration: clickDuration.value,
    minDuration: minDuration.value,
    dragThresholdPx: 4,
    snap: offSnap,
    ...overrides,
  };
}

function requireTransform(
  targetSpace: MusicalSpace = space,
  targetLayout: TonnetzLayout = layout,
  targetAxis: PitchAxis = axis,
) {
  const result = buildTonnetzTransform(
    deepFreeze(targetSpace),
    deepFreeze(targetLayout),
    deepFreeze(targetAxis),
  );
  if (!result.ok)
    throw new Error(`fixture transform failed: ${result.error.code}`);
  return result.value;
}

describe('C03 geometry', () => {
  test('maps Y coordinates to the nearest system step and keeps ties on the lower row', () => {
    const system = createDefaultPitchSystem();
    const originY = log2HzToY(axis, Math.log2(system.originHz));
    const rowHeight = (axis.pixelsPerOctave * Math.log2(2)) / 12;
    const boundaryY = originY - rowHeight / 2;

    expect(stepAtY(deepFreeze(axis), system, originY)).toEqual({
      ok: true,
      value: 0,
    });
    expect(stepAtY(deepFreeze(axis), system, boundaryY)).toEqual({
      ok: true,
      value: 0,
    });
    expect(stepAtY(deepFreeze(axis), system, boundaryY - 0.001)).toEqual({
      ok: true,
      value: 1,
    });
  });

  test('rejects invalid axes, non-discrete systems, and steps outside the editable range', () => {
    const system = createDefaultPitchSystem();
    const stepRange = system.editableStepRange;
    const log2HzPerStep = system.log2HzPerStep;
    if (stepRange === null || log2HzPerStep === null)
      throw new Error('default pitch system is not discrete');
    const below = log2HzToY(
      axis,
      Math.log2(system.originHz) + (stepRange.min - 1) * log2HzPerStep,
    );
    expect(
      stepAtY(deepFreeze({ ...axis, pixelsPerOctave: 0 }), system, 0),
    ).toMatchObject({
      ok: false,
      error: { code: 'InvalidAxis' },
    });
    expect(stepAtY(deepFreeze(axis), system, below)).toMatchObject({
      ok: false,
      error: { code: 'OutOfRange' },
    });
    const nonDiscreteSpace: MusicalSpace = {
      ...space,
      tuning: {
        kind: 'generator-ratios',
        originHz: 440,
        generators: [
          { numerator: 2, denominator: 1 },
          { numerator: 3, denominator: 2 },
        ],
      },
    };
    const definition: PitchSystemDefinition = {
      nameReference: { frequencyHz: 440, classInPeriod: 9, octave: 4 },
      editableFrequencyRange: { minHz: 8, maxHz: 13000 },
    };
    const nonDiscrete = buildPitchSystem(
      deepFreeze(nonDiscreteSpace),
      deepFreeze(definition),
    );
    expect(nonDiscrete.ok).toBe(true);
    if (nonDiscrete.ok)
      expect(
        stepAtY(deepFreeze(axis), nonDiscrete.value, axis.referenceY),
      ).toMatchObject({
        ok: false,
        error: { code: 'NonDiscreteSystem' },
      });
  });
  test('maps editable system steps by their centers and assigns ties to the lower row', () => {
    const system = createDefaultPitchSystem();
    const frozenAxis = deepFreeze({ ...axis });
    const frozenSystem = deepFreeze(system);
    const originY = log2HzToY(frozenAxis, Math.log2(system.originHz));
    const rowHeight = frozenAxis.pixelsPerOctave * (system.log2HzPerStep ?? 0);
    const boundary = originY + rowHeight / 2;

    expect(stepAtY(frozenAxis, frozenSystem, originY)).toEqual({
      ok: true,
      value: 0,
    });
    expect(stepAtY(frozenAxis, frozenSystem, boundary - 0.001)).toEqual({
      ok: true,
      value: 0,
    });
    expect(stepAtY(frozenAxis, frozenSystem, boundary)).toEqual({
      ok: true,
      value: -1,
    });
    expect(stepAtY(frozenAxis, frozenSystem, boundary + 0.001)).toEqual({
      ok: true,
      value: -1,
    });
    const range = system.editableStepRange;
    if (range === null || system.log2HzPerStep === null)
      throw new Error('default pitch system is not discrete');
    const minimumY = log2HzToY(
      frozenAxis,
      Math.log2(system.originHz) + range.min * system.log2HzPerStep,
    );
    expect(stepAtY(frozenAxis, frozenSystem, minimumY)).toEqual({
      ok: true,
      value: range.min,
    });
    const maximumY = log2HzToY(
      frozenAxis,
      Math.log2(system.originHz) + range.max * system.log2HzPerStep,
    );
    expect(stepAtY(frozenAxis, frozenSystem, maximumY)).toEqual({
      ok: true,
      value: range.max,
    });
    const outsideRangeY = log2HzToY(
      frozenAxis,
      Math.log2(system.originHz) + (range.min - 1) * system.log2HzPerStep,
    );
    expect(stepAtY(frozenAxis, frozenSystem, outsideRangeY)).toMatchObject({
      ok: false,
      error: { code: 'OutOfRange' },
    });
    const aboveRangeY = log2HzToY(
      frozenAxis,
      Math.log2(system.originHz) + (range.max + 1) * system.log2HzPerStep,
    );
    expect(stepAtY(frozenAxis, frozenSystem, aboveRangeY)).toMatchObject({
      ok: false,
      error: { code: 'OutOfRange' },
    });
    expect(Object.isFrozen(frozenAxis)).toBe(true);
    expect(Object.isFrozen(frozenSystem)).toBe(true);
  });

  test('builds the initial screen basis vectors and matches equal-pitch Y coordinates', () => {
    const transform = requireTransform();
    const origin = pitchToPoint(transform, deepFreeze({ two: 0, three: 0 }));
    const two = pitchToPoint(transform, deepFreeze({ two: 1, three: 0 }));
    const three = pitchToPoint(transform, deepFreeze({ two: 0, three: 1 }));
    const fifth = pitchToPoint(transform, deepFreeze({ two: -1, three: 1 }));
    const samePitch = pitchToPoint(
      transform,
      deepFreeze({ two: 19, three: -12 }),
    );

    expect(two.x - origin.x).toBeCloseTo(56, 12);
    expect(two.y - origin.y).toBeCloseTo(-192, 12);
    expect(three.x - origin.x).toBeCloseTo(72, 12);
    expect(three.y - origin.y).toBeCloseTo(-304, 12);
    expect(fifth.x - origin.x).toBeCloseTo(16, 12);
    expect(fifth.y - origin.y).toBeCloseTo(-112, 12);
    expect(samePitch.y).toBeCloseTo(origin.y, 12);
  });

  test('applies mirror, horizontal stretch, and vertical shear to X only', () => {
    const mirrored = requireTransform(space, {
      ...layout,
      deformation: { mirrored: true, stretch: 1, shear: 0 },
    });
    const stretched = requireTransform(space, {
      ...layout,
      deformation: { mirrored: false, stretch: 2, shear: 0 },
    });
    const sheared = requireTransform(space, {
      ...layout,
      deformation: { mirrored: false, stretch: 1, shear: 0.5 },
    });
    const stretchedAndSheared = requireTransform(space, {
      ...layout,
      deformation: { mirrored: false, stretch: 2, shear: 0.5 },
    });
    const mirroredAndSheared = requireTransform(space, {
      ...layout,
      deformation: { mirrored: true, stretch: 1, shear: 0.5 },
    });
    expect(mirrored.twoVector).toEqual({ x: -56, y: -192 });
    expect(mirrored.threeVector).toEqual({ x: -72, y: -304 });
    expect(stretched.twoVector).toEqual({ x: 112, y: -192 });
    expect(stretched.threeVector).toEqual({ x: 144, y: -304 });
    expect(sheared.twoVector.x).toBeCloseTo(152, 12);
    expect(sheared.threeVector.x).toBeCloseTo(224, 12);
    expect(sheared.twoVector.y).toBeCloseTo(-192, 12);
    expect(sheared.threeVector.y).toBeCloseTo(-304, 12);
    expect(sheared.projection.horizontalForm).toEqual({
      two: 152,
      three: 224,
    });
    expect(stretchedAndSheared.twoVector.x).toBeCloseTo(304, 12);
    expect(stretchedAndSheared.threeVector.x).toBeCloseTo(448, 12);
    expect(mirroredAndSheared.twoVector.x).toBeCloseTo(40, 12);
  });

  test('rejects malformed Tonnetz deformation values as invalid layouts', () => {
    for (const deformation of [
      { mirrored: 0, stretch: 1, shear: 0 },
      { mirrored: false, stretch: 0, shear: 0 },
      { mirrored: false, stretch: 1, shear: Infinity },
    ]) {
      expect(
        buildTonnetzTransform(
          deepFreeze(space),
          deepFreeze({ ...layout, deformation }) as unknown as TonnetzLayout,
          deepFreeze(axis),
        ),
      ).toMatchObject({ ok: false, error: { code: 'InvalidLayout' } });
    }
  });

  test('measures the nearest lattice node distance from the screen basis', () => {
    expect(nearestNodeDistance(requireTransform())).toBeCloseTo(40, 12);
  });

  test('uses the shared logarithmic pitch axis for resolved pitches', () => {
    const transform = requireTransform();
    for (const pitch of [
      { two: -7, three: 5 },
      { two: 0, three: 0 },
      { two: 3, three: 8 },
      { two: 12, three: -9 },
    ]) {
      const resolved = resolvePitch(deepFreeze(space), deepFreeze(pitch));
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) continue;
      expect(pitchToPoint(transform, deepFreeze(pitch)).y).toBeCloseTo(
        log2HzToY(axis, resolved.value.log2Hz),
        11,
      );
    }
    const octaveY = log2HzToY(axis, Math.log2(880));
    expect(octaveY).toBe(axis.referenceY - axis.pixelsPerOctave);
    expect(yToLog2Hz(axis, octaveY)).toBeCloseTo(Math.log2(880), 12);
  });

  test('returns a scaled representative projection without the screen origin', () => {
    const first = representativeProjection(requireTransform());
    const second = representativeProjection(
      requireTransform(space, {
        ...layout,
        horizontalScale: 32,
        originX: -900,
      }),
    );
    expect(first).toEqual({ horizontalForm: { two: 56, three: 72 } });
    expect(second).toEqual({ horizontalForm: { two: 112, three: 144 } });
  });

  test('maps known exponent differences without an inverse coordinate API', () => {
    const transform = requireTransform();
    const origin = pitchToPoint(transform, deepFreeze({ two: 0, three: 0 }));
    const points = [
      pitchToPoint(transform, deepFreeze({ two: 1, three: 0 })),
      pitchToPoint(transform, deepFreeze({ two: 0, three: 1 })),
      pitchToPoint(transform, deepFreeze({ two: -1, three: 1 })),
    ];
    expect(points.map(({ x }) => x - origin.x)).toEqual([56, 72, 16]);
    expect(points[0]!.y - origin.y).toBeCloseTo(-192, 12);
    expect(points[1]!.y - origin.y).toBeCloseTo(-304, 12);
    expect(points[2]!.y - origin.y).toBeCloseTo(-112, 12);
  });

  test('converts time coordinates independently from Tonnetz horizontal scale', () => {
    const originTick = makeTick(240);
    const tick = makeTick(1200);
    if (!originTick.ok || !tick.ok) throw new Error('fixture tick is invalid');
    const timeAxis: TimeAxis = {
      originTick: originTick.value,
      originX: 50,
      pixelsPerTick: 0.25,
    };
    expect(tickToX(deepFreeze(timeAxis), tick.value)).toBe(290);
    expect(xToTick(deepFreeze(timeAxis), 290, deepFreeze(offSnap))).toBe(
      tick.value,
    );

    const duration = makeDurationPolicy();
    const atNormalZoom = spanFromDrag(
      48,
      0.25,
      anchor,
      deepFreeze(duration),
      false,
    );
    const atDoubleZoom = spanFromDrag(
      48,
      0.5,
      anchor,
      deepFreeze(duration),
      false,
    );
    expect(atNormalZoom).toEqual({
      direction: 'forward',
      duration: 192,
      dragged: true,
    });
    expect(atDoubleZoom).toEqual({
      direction: 'forward',
      duration: 96,
      dragged: true,
    });

    const lowHorizontal = representativeProjection(
      requireTransform(space, { ...layout, horizontalScale: 8 }),
    );
    const highHorizontal = representativeProjection(
      requireTransform(space, { ...layout, horizontalScale: 64 }),
    );
    expect(lowHorizontal.horizontalForm).not.toEqual(
      highHorizontal.horizontalForm,
    );
    expect(spanFromDrag(48, 0.25, anchor, deepFreeze(duration), false)).toEqual(
      atNormalZoom,
    );
    expect(gridTicks(240).cell).toBe(240);
  });

  test('returns direction, symmetric lengths, threshold clicks, and snapped durations', () => {
    const policy = makeDurationPolicy();
    expect(spanFromDrag(4, 2, anchor, deepFreeze(policy), false)).toEqual({
      direction: 'forward',
      duration: 96,
      dragged: false,
    });
    expect(spanFromDrag(-4, 2, anchor, deepFreeze(policy), false)).toEqual({
      direction: 'forward',
      duration: 96,
      dragged: false,
    });
    expect(spanFromDrag(4.01, 2, anchor, deepFreeze(policy), false)).toEqual({
      direction: 'forward',
      duration: 10,
      dragged: true,
    });
    expect(spanFromDrag(-4.01, 2, anchor, deepFreeze(policy), false)).toEqual({
      direction: 'backward',
      duration: 10,
      dragged: true,
    });
    expect(spanFromDrag(24, 2, anchor, deepFreeze(policy), false)).toEqual({
      direction: 'forward',
      duration: 12,
      dragged: true,
    });
    expect(spanFromDrag(-24, 2, anchor, deepFreeze(policy), false)).toEqual({
      direction: 'backward',
      duration: 12,
      dragged: true,
    });

    const snappedPolicy = makeDurationPolicy({
      snap: { enabled: true, grid: gridTicks(10), rounding: 'floor' },
    });
    expect(
      spanFromDrag(55, 1, anchor, deepFreeze(snappedPolicy), false),
    ).toEqual({
      direction: 'forward',
      duration: 60,
      dragged: true,
    });
    expect(
      spanFromDrag(-55, 1, 100 as Tick, deepFreeze(snappedPolicy), false),
    ).toEqual({
      direction: 'backward',
      duration: 60,
      dragged: true,
    });
    expect(
      spanFromDrag(5, 100, anchor, deepFreeze(snappedPolicy), false),
    ).toEqual({
      direction: 'forward',
      duration: 10,
      dragged: true,
    });

    const oneTickDuration = makeDuration(1);
    if (!oneTickDuration.ok) throw new Error('fixture duration is invalid');
    const oneTickPolicy = makeDurationPolicy({
      clickDuration: oneTickDuration.value,
      minDuration: oneTickDuration.value,
      dragThresholdPx: 0,
    });
    expect(
      spanFromDrag(1.49, 1, anchor, deepFreeze(oneTickPolicy), false).duration,
    ).toBe(1);
    expect(
      spanFromDrag(1.5, 1, anchor, deepFreeze(oneTickPolicy), false).duration,
    ).toBe(2);

    const draggedPolicy = makeDurationPolicy({
      snap: { enabled: true, grid: gridTicks(60), rounding: 'nearest' },
    });
    expect(spanFromDrag(0, 1, anchor, deepFreeze(draggedPolicy), true)).toEqual(
      {
        direction: 'forward',
        duration: 60,
        dragged: true,
      },
    );
    expect(spanFromDrag(3, 1, anchor, deepFreeze(draggedPolicy), true)).toEqual(
      {
        direction: 'forward',
        duration: 60,
        dragged: true,
      },
    );
    expect(
      spanFromDrag(-3, 1, anchor, deepFreeze(draggedPolicy), true),
    ).toEqual({
      direction: 'backward',
      duration: 60,
      dragged: true,
    });

    const oneTickMinimumPolicy = makeDurationPolicy({
      minDuration: oneTickDuration.value,
      snap: { enabled: false, grid: gridTicks(10), rounding: 'nearest' },
    });
    expect(
      spanFromDrag(0, 1, anchor, deepFreeze(oneTickMinimumPolicy), true),
    ).toEqual({
      direction: 'forward',
      duration: 1,
      dragged: true,
    });
  });

  test('uses the piano-roll anchor offset to end spans at the nearest grid line', () => {
    const clickDuration = makeDuration(120);
    const minDuration = makeDuration(1);
    if (!clickDuration.ok || !minDuration.ok)
      throw new Error('fixture duration is invalid');
    const policy = deepFreeze({
      clickDuration: clickDuration.value,
      minDuration: minDuration.value,
      dragThresholdPx: 4,
      snap: {
        enabled: true,
        grid: gridTicks(120),
        rounding: 'nearest' as const,
      },
    });
    const cases = deepFreeze([
      { dx: 100, direction: 'forward', duration: 240 },
      { dx: 70, direction: 'forward', duration: 240 },
      { dx: 69, direction: 'forward', duration: 120 },
      { dx: 11, direction: 'forward', duration: 120 },
      { dx: -50, direction: 'forward', duration: 120 },
      { dx: -109, direction: 'forward', duration: 120 },
      { dx: -110, direction: 'forward', duration: 120 },
      { dx: -111, direction: 'backward', duration: 120 },
      { dx: -200, direction: 'backward', duration: 120 },
      { dx: -291, direction: 'backward', duration: 240 },
    ] as const);

    for (const { dx, direction, duration } of cases) {
      expect(spanFromDrag(dx, 1, 240 as Tick, policy, false, 110)).toEqual({
        direction,
        duration,
        dragged: true,
      });
    }

    for (const dx of [4, -4]) {
      expect(spanFromDrag(dx, 1, 240 as Tick, policy, false, 110)).toEqual({
        direction: 'forward',
        duration: 120,
        dragged: false,
      });
    }
    for (const dx of [4.01, -4.01]) {
      expect(spanFromDrag(dx, 1, 240 as Tick, policy, false, 110)).toEqual({
        direction: 'forward',
        duration: 120,
        dragged: true,
      });
    }
    expect(spanFromDrag(0, 1, 240 as Tick, policy, true, 110)).toEqual({
      direction: 'forward',
      duration: 120,
      dragged: true,
    });

    const offSnapPolicy = deepFreeze({
      ...policy,
      snap: { ...policy.snap, enabled: false },
    });
    expect(
      spanFromDrag(100, 1, 240 as Tick, offSnapPolicy, false, 110),
    ).toEqual({ direction: 'forward', duration: 210, dragged: true });
    expect(
      spanFromDrag(-120, 1, 240 as Tick, offSnapPolicy, false, 110),
    ).toEqual({ direction: 'backward', duration: 10, dragged: true });
    expect(
      spanFromDrag(-110, 1, 240 as Tick, offSnapPolicy, false, 110),
    ).toEqual({ direction: 'forward', duration: 1, dragged: true });
    expect(
      spanFromDrag(12.5, 0.125, 240 as Tick, policy, false, 13.75),
    ).toEqual({ direction: 'forward', duration: 240, dragged: true });

    const swingPolicy = deepFreeze({
      ...policy,
      snap: {
        ...policy.snap,
        grid: gridMap(
          gridProject,
          deepFreeze({
            noteQuarters: 120 / gridProject.ppq,
            kind: 'swing' as const,
            swing: 0.75,
          }),
        ),
      },
    });
    for (const [reach, duration] of [
      [110, 180],
      [200, 180],
      [220, 240],
    ] as const) {
      expect(
        spanFromDrag(reach, 1, 240 as Tick, swingPolicy, false, 0),
      ).toEqual({ direction: 'forward', duration, dragged: true });
    }

    expect(spanFromDrag(100, 1, 240 as Tick, policy, false)).toEqual(
      spanFromDrag(100, 1, 240 as Tick, policy, false, 0),
    );
    for (const anchorOffsetPx of [Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        spanFromDrag(100, 1, 240 as Tick, policy, false, anchorOffsetPx),
      ).toEqual({ direction: 'forward', duration: 120, dragged: false });
    }
  });

  test('snaps around midpoints and tick boundaries, floors cells, and clamps negative ticks', () => {
    const zero = makeTick(0);
    if (!zero.ok) throw new Error('fixture tick is invalid');
    const timeAxis: TimeAxis = {
      originTick: zero.value,
      originX: 0,
      pixelsPerTick: 1,
    };
    const grid: SnapPolicy = {
      enabled: true,
      grid: gridTicks(10),
      rounding: 'nearest',
    };
    const floorGrid: SnapPolicy = { ...grid, rounding: 'floor' };

    expect(xToTick(deepFreeze(timeAxis), 5, deepFreeze(grid))).toBe(10);
    expect(xToTick(deepFreeze(timeAxis), 4.99, deepFreeze(grid))).toBe(0);
    expect(xToTick(deepFreeze(timeAxis), 23, deepFreeze(floorGrid))).toBe(20);
    expect(xToTick(deepFreeze(timeAxis), -3, deepFreeze(grid))).toBe(0);
    expect(xToTick(deepFreeze(timeAxis), 0.5, deepFreeze(offSnap))).toBe(1);
    expect(xToTick(deepFreeze(timeAxis), -0.5, deepFreeze(offSnap))).toBe(0);

    const fractional: SnapPolicy = {
      enabled: true,
      grid: gridTicks(0.6),
      rounding: 'nearest',
    };
    expect(xToTick(deepFreeze(timeAxis), 0.4, deepFreeze(fractional))).toBe(0);

    const nonIntegerGrid: SnapPolicy = {
      enabled: true,
      grid: gridTicks(2.35),
      rounding: 'nearest',
    };
    for (let multiple = 1; multiple <= 100; multiple += 1) {
      const expected = multiple * nonIntegerGrid.grid.cell;
      const snapped = xToTick(
        deepFreeze(timeAxis),
        expected,
        deepFreeze(nonIntegerGrid),
      );
      expect(Math.abs(snapped - expected)).toBeLessThanOrEqual(0.5);
    }
  });

  test('rejects invalid axes, layouts, and a nearly singular transform', () => {
    expect(
      buildTonnetzTransform(deepFreeze(space), deepFreeze(layout), {
        ...axis,
        pixelsPerOctave: 0,
      }),
    ).toMatchObject({ ok: false, error: { code: 'InvalidAxis' } });
    expect(
      buildTonnetzTransform(deepFreeze(space), deepFreeze(layout), {
        ...axis,
        pixelsPerOctave: -1,
      }),
    ).toMatchObject({ ok: false, error: { code: 'InvalidAxis' } });
    expect(
      buildTonnetzTransform(
        deepFreeze(space),
        {
          ...layout,
          horizontalScale: 0,
        },
        deepFreeze(axis),
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidLayout' } });
    expect(
      buildTonnetzTransform(
        deepFreeze(space),
        {
          ...layout,
          horizontalScale: -1,
        },
        deepFreeze(axis),
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidLayout' } });
    expect(
      buildTonnetzTransform(
        deepFreeze(space),
        {
          ...layout,
          horizontalForm: { two: 12, three: 19 },
        },
        deepFreeze(axis),
      ),
    ).toMatchObject({ ok: false, error: { code: 'DegenerateTransform' } });
  });

  test('does not mutate frozen inputs', () => {
    const frozenLayout = deepFreeze({ ...layout });
    const frozenAxis = deepFreeze({ ...axis });
    const frozenPitch = deepFreeze({ two: 2, three: -5 });
    const frozenSnap = deepFreeze({ ...offSnap });
    const frozenPolicy = deepFreeze(makeDurationPolicy());
    const zeroTick = makeTick(0);
    if (!zeroTick.ok) throw new Error('fixture tick is invalid');
    const transform = requireTransform();

    buildTonnetzTransform(deepFreeze(space), frozenLayout, frozenAxis);
    pitchToPoint(transform, frozenPitch);
    xToTick(
      deepFreeze({
        originTick: zeroTick.value,
        originX: 0,
        pixelsPerTick: 1,
      }),
      10,
      frozenSnap,
    );
    spanFromDrag(10, 1, anchor, frozenPolicy, false);

    expect(Object.isFrozen(frozenLayout)).toBe(true);
    expect(Object.isFrozen(frozenAxis)).toBe(true);
    expect(Object.isFrozen(frozenPitch)).toBe(true);
    expect(Object.isFrozen(frozenPolicy)).toBe(true);
  });
});
