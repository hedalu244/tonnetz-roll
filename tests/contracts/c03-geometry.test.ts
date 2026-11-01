import { describe, expect, test } from 'vitest';
import {
  makeBasisId,
  makeDuration,
  makeTick,
  type MusicalSpace,
  type Tick,
} from '../../src/core/model';
import {
  buildTonnetzTransform,
  coordToPoint,
  log2HzToY,
  pointToLattice,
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
import { resolvePitch } from '../../src/core/pitch';
import { gridMap } from '../../src/core/timeline';
import { createDefaultProject } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const basisResult = makeBasisId('geometry-basis');
if (!basisResult.ok) throw new Error('fixture basis ID is invalid');
const basisId = basisResult.value;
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
  basis: {
    id: basisId,
    generators: [
      { two: -2, three: 1 },
      { two: 2, three: -1 },
    ],
  },
  tuning: {
    kind: 'equal-step',
    originHz: 440,
    periodRatio: { numerator: 2, denominator: 1 },
    stepsPerPeriod: 12,
    generatorSteps: [3, 4],
  },
};

const axis: PitchAxis = {
  referenceHz: 440,
  referenceY: 120,
  pixelsPerOctave: 192,
};

const layout: TonnetzLayout = {
  horizontalForm: [4, -3],
  horizontalScale: 16,
  originX: 80,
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
  test('builds the initial screen basis vectors and matches equal-pitch Y coordinates', () => {
    const transform = requireTransform();
    const origin = coordToPoint(transform, deepFreeze({ u: 0, v: 0 }));
    const shortThird = coordToPoint(transform, deepFreeze({ u: 1, v: 0 }));
    const longThird = coordToPoint(transform, deepFreeze({ u: 0, v: 1 }));
    const samePitch = coordToPoint(transform, deepFreeze({ u: 4, v: -3 }));

    expect(shortThird.x - origin.x).toBeCloseTo(64, 12);
    expect(shortThird.y - origin.y).toBeCloseTo(-48, 12);
    expect(longThird.x - origin.x).toBeCloseTo(-48, 12);
    expect(longThird.y - origin.y).toBeCloseTo(-64, 12);
    expect(samePitch.y).toBeCloseTo(origin.y, 12);
  });

  test('uses the shared logarithmic pitch axis for resolved pitches', () => {
    const transform = requireTransform();
    for (const coord of [
      { u: -7, v: 5 },
      { u: 0, v: 0 },
      { u: 3, v: 8 },
      { u: 12, v: -9 },
    ]) {
      const resolved = resolvePitch(
        deepFreeze(space),
        deepFreeze({ basisId, coord }),
      );
      expect(resolved.ok).toBe(true);
      if (!resolved.ok) continue;
      expect(coordToPoint(transform, deepFreeze(coord)).y).toBeCloseTo(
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
    expect(first).toEqual({ basisId, horizontalForm: [64, -48] });
    expect(second).toEqual({ basisId, horizontalForm: [128, -96] });
  });

  test('round-trips real lattice coordinates through the display transform', () => {
    const transform = requireTransform();
    const coord = deepFreeze({ u: -17.25, v: 8.5 });
    const point = coordToPoint(transform, coord);
    const recovered = pointToLattice(transform, point);
    expect(recovered.u).toBeCloseTo(coord.u, 11);
    expect(recovered.v).toBeCloseTo(coord.v, 11);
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
          horizontalForm: [3, 4],
        },
        deepFreeze(axis),
      ),
    ).toMatchObject({ ok: false, error: { code: 'DegenerateTransform' } });
  });

  test('does not mutate frozen inputs', () => {
    const frozenLayout = deepFreeze({ ...layout });
    const frozenAxis = deepFreeze({ ...axis });
    const frozenCoord = deepFreeze({ u: 2, v: -5 });
    const frozenPoint = deepFreeze({ x: 10, y: 20 });
    const frozenSnap = deepFreeze({ ...offSnap });
    const frozenPolicy = deepFreeze(makeDurationPolicy());
    const zeroTick = makeTick(0);
    if (!zeroTick.ok) throw new Error('fixture tick is invalid');
    const transform = requireTransform();

    buildTonnetzTransform(deepFreeze(space), frozenLayout, frozenAxis);
    coordToPoint(transform, frozenCoord);
    pointToLattice(transform, frozenPoint);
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
    expect(Object.isFrozen(frozenCoord)).toBe(true);
    expect(Object.isFrozen(frozenPoint)).toBe(true);
    expect(Object.isFrozen(frozenPolicy)).toBe(true);
  });
});
