import { describe, expect, test } from 'vitest';
import type { MeterPoint, Project, Tick } from '../../src/core/model';
import {
  gridCellAt,
  gridLineAfter,
  gridLineAt,
  gridLineBefore,
  gridLinesIn,
  gridMap as gridMapApi,
  type GridMap,
  gridSpanNear,
  gridShiftNear,
  gridShiftAtLeast,
  gridSteps,
  isValidGridSpec,
  type GridSpec,
} from '../../src/core/timeline';
import { createDefaultProject } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';

const gridMap = (project: Project, grid: GridSpec): GridMap =>
  gridMapApi(project, grid, timelineDefaults);

function projectWith(
  ppq: number,
  meter: readonly Readonly<{
    at: number;
    numerator: number;
    denominator: number;
  }>[],
): Project {
  return deepFreeze({
    ...createDefaultProject(),
    ppq,
    meterMap: meter.map((point) => ({
      ...point,
      at: point.at as Tick,
    })) as readonly MeterPoint[],
  });
}

function spec(
  noteQuarters: number,
  kind: GridSpec['kind'] = 'straight',
  swing = 0,
): GridSpec {
  return deepFreeze({ noteQuarters, kind, swing });
}

function lines(project: Project, grid: GridSpec, toTick: number) {
  return gridLinesIn(gridMap(project, grid), 0, toTick);
}

describe('timeline grid', () => {
  const fourFour = projectWith(960, [{ at: 0, numerator: 4, denominator: 4 }]);

  test('builds straight, triplet, and swing grids from bar starts', () => {
    expect(lines(fourFour, spec(0.25), 3841)).toEqual([
      0, 240, 480, 720, 960, 1200, 1440, 1680, 1920, 2160, 2400, 2640, 2880,
      3120, 3360, 3600, 3840,
    ]);
    expect(lines(fourFour, spec(0.5, 'triplet'), 3841)).toEqual([
      0, 320, 640, 960, 1280, 1600, 1920, 2240, 2560, 2880, 3200, 3520, 3840,
    ]);
    expect(lines(fourFour, spec(0.5, 'swing', 2 / 3), 1921)).toEqual([
      0, 640, 960, 1600, 1920,
    ]);
  });

  test('places swing lines by their ratio within each two-cell pair', () => {
    const ppq480 = projectWith(480, [{ at: 0, numerator: 4, denominator: 4 }]);

    expect(lines(ppq480, spec(0.5, 'swing', 0.5), 721)).toEqual([
      0, 240, 480, 720,
    ]);
    expect(lines(ppq480, spec(0.5, 'swing', 2 / 3), 801)).toEqual([
      0, 320, 480, 800,
    ]);
    expect(lines(ppq480, spec(0.5, 'swing', 0.75), 841)).toEqual([
      0, 360, 480, 840,
    ]);
  });

  test('counts overlapping swing lines once and keeps endpoint cells positive', () => {
    const ppq480 = projectWith(480, [{ at: 0, numerator: 4, denominator: 4 }]);
    for (const swing of [0, 1]) {
      const map = gridMap(ppq480, spec(0.5, 'swing', swing));
      expect(lines(ppq480, spec(0.5, 'swing', swing), 961)).toEqual([
        0, 480, 960,
      ]);
      expect(gridLineAt(map, 1, 'nearest')).toBe(0);
      expect(gridLineBefore(map, 480 as Tick)).toBe(0);
      expect(gridLineAfter(map, 0 as Tick)).toBe(480);
      expect(gridLineAfter(map, 480 as Tick)).toBe(960);
      expect(gridCellAt(map, 0 as Tick)).toBe(480);
      expect(gridSteps(map, 0 as Tick, 1)).toBe(480);
      expect(gridSteps(map, 480 as Tick, 1)).toBe(960);
      expect(gridShiftAtLeast(map, 0 as Tick, 1)).toBe(480);
      expect(gridShiftNear(map, 0 as Tick, 300, 1)).toBe(480);
      expect(gridSpanNear(map, 0 as Tick, 0, 1)).toBe(480);
    }
  });

  test('omits a swing line that lands on a partial-bar boundary', () => {
    const sevenSixteenths = projectWith(480, [
      { at: 0, numerator: 7, denominator: 16 },
    ]);
    const map = gridMap(sevenSixteenths, spec(0.5, 'swing', 0.75));

    expect(gridLinesIn(map, 0, 840)).toEqual([0, 360, 480]);
    expect(gridLinesIn(map, 840, 841)).toEqual([840]);
  });

  test('includes an early swing line near a partial-bar end', () => {
    const changedMeter = projectWith(480, [
      { at: 0, numerator: 4, denominator: 4 },
      { at: 700, numerator: 3, denominator: 4 },
    ]);
    const map = gridMap(changedMeter, spec(0.5, 'swing', 0.25));

    expect(gridLinesIn(map, 0, 700)).toEqual([0, 120, 480, 600]);
    expect(gridLinesIn(map, 700, 701)).toEqual([700]);
  });

  test('uses each meter segment as the origin for bars and partial bars', () => {
    const fiveEight = projectWith(960, [
      { at: 0, numerator: 5, denominator: 8 },
    ]);
    const threeFour = projectWith(960, [
      { at: 0, numerator: 3, denominator: 4 },
    ]);
    const changed = projectWith(960, [
      { at: 0, numerator: 4, denominator: 4 },
      { at: 3840, numerator: 3, denominator: 4 },
    ]);

    expect(lines(fiveEight, spec(1), 3840)).toEqual([0, 960, 1920, 2400, 3360]);
    expect(lines(threeFour, spec(4), 7000)).toEqual([0, 2880, 5760]);
    expect(lines(changed, spec(0.25), 4321)).toEqual([
      0, 240, 480, 720, 960, 1200, 1440, 1680, 1920, 2160, 2400, 2640, 2880,
      3120, 3360, 3600, 3840, 4080, 4320,
    ]);
  });

  test('uses default meter segments for an empty and delayed meter map', () => {
    const empty = projectWith(960, []);
    const delayed = projectWith(960, [
      { at: 3840, numerator: 3, denominator: 4 },
    ]);
    const bars = (project: Project) =>
      gridLinesIn(gridMap(project, spec(4)), 0, 7681);

    expect(bars(empty)).toEqual([0, 3840, 7680]);
    expect(bars(delayed)).toEqual([0, 3840, 6720]);
  });

  test('keeps a delayed swing line inside its measure', () => {
    const threeFour = projectWith(960, [
      { at: 0, numerator: 3, denominator: 4 },
    ]);

    expect(lines(threeFour, spec(2, 'swing', 0.75), 8641)).toEqual([
      0, 2880, 5760, 8640,
    ]);
  });

  test('finds rounded, preceding, following, and containing grid lines', () => {
    const map = gridMap(fourFour, spec(0.25));
    expect(gridLineAt(map, 239, 'floor')).toBe(0);
    expect(gridLineAt(map, 239, 'nearest')).toBe(240);
    expect(gridLineAt(map, 120, 'nearest')).toBe(240);
    expect(gridLineAt(map, 240, 'nearest')).toBe(240);
    expect(gridLineBefore(map, 0 as Tick)).toBe(0);
    expect(gridLineBefore(map, 240 as Tick)).toBe(0);
    expect(gridLineAfter(map, 240 as Tick)).toBe(480);
  });

  test('compares triplet lines by their rounded tick positions', () => {
    const triplet = gridMap(
      projectWith(100, [{ at: 0, numerator: 4, denominator: 4 }]),
      spec(0.5, 'triplet'),
    );

    expect(gridLineAt(triplet, 33, 'floor')).toBe(33);
    expect(gridCellAt(triplet, 33 as Tick)).toBe(34);
    expect(gridSteps(triplet, 33 as Tick, 1)).toBe(67);
  });

  test('steps from the current line while keeping its offset and chooses nearby spans', () => {
    const map = gridMap(fourFour, spec(0.25));

    expect(gridSteps(map, 480 as Tick, 2)).toBe(960);
    expect(gridSteps(map, 510 as Tick, 2)).toBe(990);
    expect(gridSteps(map, 30 as Tick, -1)).toBeNull();
    expect(gridSpanNear(map, 480 as Tick, 300, 1)).toBe(240);
    expect(gridSpanNear(map, 480 as Tick, 360, 1)).toBe(480);
    expect(gridSpanNear(map, 480 as Tick, 300, -1)).toBe(240);
    expect(gridSpanNear(map, 480 as Tick, 360, -1)).toBe(480);
    expect(gridSpanNear(map, 480 as Tick, 0, 1)).toBe(240);
    expect(gridSpanNear(map, 0 as Tick, 100, -1)).toBe(240);
    expect(gridSpanNear(map, 30 as Tick, 500, -1)).toBe(30);
  });

  test('finds the nearest grid shift while preserving off-grid offsets and bounds', () => {
    const map = gridMap(fourFour, spec(0.25));
    expect(gridShiftNear(map, 510 as Tick, 250, -510)).toBe(240);
    expect(gridShiftNear(map, 510 as Tick, 360, -510)).toBe(480);
    expect(gridShiftNear(map, 510 as Tick, -100, -510)).toBe(0);
    expect(gridShiftNear(map, 510 as Tick, -240, -50)).toBe(0);
    expect(gridShiftNear(map, 30 as Tick, -240, -30)).toBe(0);

    const swing = gridMap(fourFour, spec(0.5, 'swing', 2 / 3));
    expect(gridShiftNear(swing, 100 as Tick, 800, -100)).toBe(960);
  });

  test('finds the smallest positive grid shift that reaches a distance', () => {
    const map = gridMap(fourFour, spec(0.25));
    expect(gridShiftAtLeast(map, 120 as Tick, 0)).toBe(240);
    expect(gridShiftAtLeast(map, 120 as Tick, 240)).toBe(240);
    expect(gridShiftAtLeast(map, 120 as Tick, 250)).toBe(480);
  });

  test('validates grid specs', () => {
    expect(isValidGridSpec(spec(0.25))).toBe(true);
    expect(isValidGridSpec(spec(0, 'straight'))).toBe(false);
    expect(
      isValidGridSpec(
        deepFreeze({ noteQuarters: 0.25, kind: 'dotted', swing: 0 }),
      ),
    ).toBe(false);
    expect(isValidGridSpec(spec(0.25, 'swing', -0.01))).toBe(false);
    expect(isValidGridSpec(spec(0.25, 'swing', 1.01))).toBe(false);
    expect(isValidGridSpec(spec(0.25, 'swing', 0))).toBe(true);
    expect(isValidGridSpec(spec(0.25, 'swing', 1))).toBe(true);
  });
});
