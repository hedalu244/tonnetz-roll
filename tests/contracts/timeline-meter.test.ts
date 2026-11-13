import { describe, expect, test } from 'vitest';
import type { MeterPoint, TempoPoint, Tick } from '../../src/core/model';
import { makeTick } from '../../src/core/model';
import {
  barBeatAt as barBeatAtApi,
  barLineAfter as barLineAfterApi,
  barLineAtOrBefore as barLineAtOrBeforeApi,
  barLineBefore as barLineBeforeApi,
  timeGridLines as timeGridLinesApi,
  gridLinesIn,
  meterAt as meterAtApi,
  longestBarTicks,
  tempoAt as tempoAtApi,
  effectiveMeterMap,
  lastChangePointAtOrBefore,
  meterLengths,
  withMeterPoint,
  withTempoPoint,
  withoutMeterPoint,
  withoutTempoPoint,
} from '../../src/core/timeline';
import { createProject, deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';
import { gridMapWithDefaults } from '../fixtures/timeline';

const tempoAt = (project: Parameters<typeof tempoAtApi>[0], tick: number) =>
  tempoAtApi(project, tick, timelineDefaults);
const meterAt = (project: Parameters<typeof meterAtApi>[0], tick: number) =>
  meterAtApi(project, tick, timelineDefaults);
const barBeatAt = (project: Parameters<typeof barBeatAtApi>[0], tick: number) =>
  barBeatAtApi(project, tick, timelineDefaults);
const barLineAtOrBefore = (
  project: Parameters<typeof barLineAtOrBeforeApi>[0],
  tick: Tick,
) => barLineAtOrBeforeApi(project, tick, timelineDefaults);
const barLineBefore = (
  project: Parameters<typeof barLineBeforeApi>[0],
  tick: Tick,
) => barLineBeforeApi(project, tick, timelineDefaults);
const barLineAfter = (
  project: Parameters<typeof barLineAfterApi>[0],
  tick: Tick,
) => barLineAfterApi(project, tick, timelineDefaults);
const timeGridLines = (
  project: Parameters<typeof timeGridLinesApi>[0],
  from: number,
  to: number,
) => timeGridLinesApi(project, from, to, timelineDefaults);

function projectWithMeter(
  ppq: number,
  meterMap: readonly Readonly<{
    at: number;
    numerator: number;
    denominator: number;
  }>[],
) {
  return deepFreeze(
    createProject({
      ppq,
      meterMap: meterMap.map((point) => ({
        ...point,
        at: point.at as Tick,
      })),
    }),
  );
}

function tick(value: number): Tick {
  const result = makeTick(value);
  if (!result.ok) throw new Error('fixture tick is invalid');
  return result.value;
}

describe('timeline meter positions', () => {
  test('finds the last explicit change point at or before a tick', () => {
    const points = deepFreeze([
      { at: tick(10), numerator: 3, denominator: 4 },
      { at: tick(20), numerator: 5, denominator: 8 },
    ] satisfies readonly MeterPoint[]);

    expect(lastChangePointAtOrBefore([], 10)).toBeUndefined();
    expect(lastChangePointAtOrBefore(points, 9)).toBeUndefined();
    expect(lastChangePointAtOrBefore(points, 10)).toBe(points[0]);
    expect(lastChangePointAtOrBefore(points, 25)).toBe(points[1]);
  });

  test('calculates beat and bar lengths from PPQ and meter', () => {
    expect(meterLengths(480, { numerator: 7, denominator: 8 })).toEqual({
      beatTicks: 240,
      barTicks: 1680,
    });
    expect(meterLengths(960, { numerator: 3, denominator: 4 })).toEqual({
      beatTicks: 960,
      barTicks: 2880,
    });
  });

  test('finds the longest bar length in a meter map', () => {
    const meterMap = deepFreeze([
      { at: tick(0), numerator: 4, denominator: 4 },
      { at: tick(3840), numerator: 7, denominator: 8 },
    ] satisfies readonly MeterPoint[]);

    expect(longestBarTicks(960, [])).toBe(0);
    expect(longestBarTicks(960, meterMap)).toBe(3840);
  });

  test('finds the active tempo and meter points and an inclusive bar line', () => {
    const project = deepFreeze(
      createProject({
        tempoMap: [
          { at: tick(0), microsecondsPerQuarter: 500_000 },
          { at: tick(3840), microsecondsPerQuarter: 400_000 },
        ],
        meterMap: [
          { at: tick(0), numerator: 4, denominator: 4 },
          { at: tick(3840), numerator: 3, denominator: 4 },
        ],
      }),
    );

    expect(tempoAt(project, 3839)).toEqual(project.tempoMap[0]);
    expect(tempoAt(project, 3840)).toEqual(project.tempoMap[1]);
    expect(meterAt(project, 3839)).toEqual(project.meterMap[0]);
    expect(meterAt(project, 3840)).toEqual(project.meterMap[1]);
    expect(barLineAtOrBefore(project, tick(0))).toBe(0);
    expect(barLineAtOrBefore(project, tick(3840))).toBe(3840);
    expect(barLineAtOrBefore(project, tick(5000))).toBe(3840);
  });

  test('inserts, replaces and removes map points without changing frozen input', () => {
    const tempoMap = deepFreeze([
      { at: tick(0), microsecondsPerQuarter: 500_000 },
      { at: tick(3840), microsecondsPerQuarter: 400_000 },
    ] satisfies readonly TempoPoint[]);
    const meterMap = deepFreeze([
      { at: tick(0), numerator: 4, denominator: 4 },
      { at: tick(3840), numerator: 3, denominator: 4 },
    ] satisfies readonly MeterPoint[]);
    const originalTempo = structuredClone(tempoMap);
    const originalMeter = structuredClone(meterMap);
    const tempoInserted = withTempoPoint(tempoMap, {
      at: tick(1920),
      microsecondsPerQuarter: 600_000,
    });
    const tempoReplaced = withTempoPoint(tempoInserted, {
      at: tick(3840),
      microsecondsPerQuarter: 300_000,
    });
    const meterInserted = withMeterPoint(meterMap, {
      at: tick(1920),
      numerator: 5,
      denominator: 8,
    });
    const meterReplaced = withMeterPoint(meterInserted, {
      at: tick(3840),
      numerator: 6,
      denominator: 8,
    });

    expect(tempoReplaced.map(({ at }) => at)).toEqual([0, 1920, 3840]);
    expect(tempoReplaced[2]?.microsecondsPerQuarter).toBe(300_000);
    expect(withoutTempoPoint(tempoReplaced, tick(1920))).toEqual([
      tempoMap[0],
      { at: tick(3840), microsecondsPerQuarter: 300_000 },
    ]);
    expect(meterReplaced.map(({ at }) => at)).toEqual([0, 1920, 3840]);
    expect(meterReplaced[2]).toEqual({
      at: tick(3840),
      numerator: 6,
      denominator: 8,
    });
    expect(withoutMeterPoint(meterReplaced, tick(1920))).toEqual([
      meterMap[0],
      { at: tick(3840), numerator: 6, denominator: 8 },
    ]);
    expect(withoutTempoPoint(tempoMap, tick(0))).toEqual([
      { at: tick(3840), microsecondsPerQuarter: 400_000 },
    ]);
    expect(withoutMeterPoint(meterMap, tick(0))).toEqual([
      { at: tick(3840), numerator: 3, denominator: 4 },
    ]);
    expect(withoutTempoPoint(deepFreeze([tempoMap[0]!]), tick(0))).toEqual([]);
    expect(withoutMeterPoint(deepFreeze([meterMap[0]!]), tick(0))).toEqual([]);
    expect(tempoMap).toEqual(originalTempo);
    expect(meterMap).toEqual(originalMeter);
    expect(Object.isFrozen(tempoReplaced)).toBe(true);
    expect(Object.isFrozen(tempoReplaced[0])).toBe(true);
    expect(Object.isFrozen(meterReplaced)).toBe(true);
  });

  test('adds and removes points from empty maps', () => {
    const tempoAdded = withTempoPoint([], {
      at: tick(480),
      microsecondsPerQuarter: 400_000,
    });
    const meterAdded = withMeterPoint([], {
      at: tick(480),
      numerator: 3,
      denominator: 4,
    });
    expect(tempoAdded).toEqual([{ at: 480, microsecondsPerQuarter: 400_000 }]);
    expect(meterAdded).toEqual([{ at: 480, numerator: 3, denominator: 4 }]);
    expect(withoutTempoPoint(tempoAdded, tick(480))).toEqual([]);
    expect(withoutMeterPoint(meterAdded, tick(480))).toEqual([]);
  });

  test('finds the strict previous and next bar lines across meter changes', () => {
    const project = projectWithMeter(960, [
      { at: 0, numerator: 4, denominator: 4 },
      { at: 3840, numerator: 3, denominator: 4 },
    ]);

    expect(barLineBefore(project, tick(0))).toBe(0);
    expect(barLineBefore(project, tick(500))).toBe(0);
    expect(barLineBefore(project, tick(3840))).toBe(0);
    expect(barLineBefore(project, tick(5000))).toBe(3840);
    expect(barLineAfter(project, tick(0))).toBe(3840);
    expect(barLineAfter(project, tick(3840))).toBe(6720);
    expect(barLineAfter(project, tick(5000))).toBe(6720);
    expect(Object.isFrozen(project)).toBe(true);
  });

  test('ends a partial bar at the next meter change', () => {
    const project = projectWithMeter(960, [
      { at: 0, numerator: 4, denominator: 4 },
      { at: 2000, numerator: 3, denominator: 4 },
    ]);

    expect(barLineAfter(project, tick(1000))).toBe(2000);
    const midBarChange = projectWithMeter(960, [
      { at: 0, numerator: 4, denominator: 4 },
      { at: 5000, numerator: 3, denominator: 4 },
    ]);
    expect(barLineBefore(midBarChange, tick(5000))).toBe(3840);
    expect(barLineAtOrBefore(midBarChange, tick(5000))).toBe(5000);
  });

  test('locates bars and beats in 4/4, 3/4 and 6/8', () => {
    const fourFour = projectWithMeter(960, [
      { at: 0, numerator: 4, denominator: 4 },
    ]);
    expect(barBeatAt(fourFour, 0)).toEqual({
      bar: 1,
      beat: 1,
      tickInBeat: 0,
    });
    expect(barBeatAt(fourFour, 960)).toEqual({
      bar: 1,
      beat: 2,
      tickInBeat: 0,
    });
    expect(barBeatAt(fourFour, 3840)).toEqual({
      bar: 2,
      beat: 1,
      tickInBeat: 0,
    });

    const threeFour = projectWithMeter(960, [
      { at: 0, numerator: 3, denominator: 4 },
    ]);
    expect(barBeatAt(threeFour, 2880)).toEqual({
      bar: 2,
      beat: 1,
      tickInBeat: 0,
    });

    const sixEight = projectWithMeter(960, [
      { at: 0, numerator: 6, denominator: 8 },
    ]);
    expect(barBeatAt(sixEight, 2400)).toEqual({
      bar: 1,
      beat: 6,
      tickInBeat: 0,
    });
    expect(barBeatAt(sixEight, 2880)).toEqual({
      bar: 2,
      beat: 1,
      tickInBeat: 0,
    });
  });

  test('starts a new numbered bar at a meter point, including mid-bar changes', () => {
    const project = projectWithMeter(960, [
      { at: 0, numerator: 4, denominator: 4 },
      { at: 5760, numerator: 3, denominator: 4 },
    ]);
    expect(barBeatAt(project, 5760)).toEqual({
      bar: 3,
      beat: 1,
      tickInBeat: 0,
    });
    expect(barBeatAt(project, 8640)).toEqual({
      bar: 4,
      beat: 1,
      tickInBeat: 0,
    });

    const midBar = projectWithMeter(960, [
      { at: 0, numerator: 4, denominator: 4 },
      { at: 1920, numerator: 3, denominator: 4 },
    ]);
    expect(barBeatAt(midBar, 1919)).toEqual({
      bar: 1,
      beat: 2,
      tickInBeat: 959,
    });
    expect(barBeatAt(midBar, 1920)).toEqual({
      bar: 2,
      beat: 1,
      tickInBeat: 0,
    });
  });

  test('calculates fractional beat boundaries from the meter segment origin', () => {
    const project = projectWithMeter(1001, [
      { at: 0, numerator: 3, denominator: 8 },
    ]);

    expect(timeGridLines(project, 0, 1600)).toEqual([
      { tick: 0, kind: 'bar', bar: 1, beat: 1 },
      { tick: 501, kind: 'beat', bar: 1, beat: 2 },
      { tick: 1001, kind: 'beat', bar: 1, beat: 3 },
      { tick: 1502, kind: 'bar', bar: 2, beat: 1 },
    ]);
    expect(timeGridLines(project, 500.5, 1501.5)).toEqual([
      { tick: 501, kind: 'beat', bar: 1, beat: 2 },
      { tick: 1001, kind: 'beat', bar: 1, beat: 3 },
    ]);
  });

  test('emits each bar head once and keeps the range half-open', () => {
    const project = projectWithMeter(960, [
      { at: 0, numerator: 4, denominator: 4 },
    ]);

    expect(timeGridLines(project, 0, 3840)).toEqual([
      { tick: 0, kind: 'bar', bar: 1, beat: 1 },
      { tick: 960, kind: 'beat', bar: 1, beat: 2 },
      { tick: 1920, kind: 'beat', bar: 1, beat: 3 },
      { tick: 2880, kind: 'beat', bar: 1, beat: 4 },
    ]);
  });

  test('derives default and delayed meter segments without changing the project', () => {
    const empty = deepFreeze(createProject({ meterMap: [] }));
    const derived = effectiveMeterMap(empty, timelineDefaults);
    expect(derived).toEqual([{ at: 0, numerator: 4, denominator: 4 }]);
    expect(barLineAtOrBefore(empty, tick(3839))).toBe(0);
    expect(barLineAtOrBefore(empty, tick(3840))).toBe(3840);
    expect(
      timeGridLines(empty, 0, 3841).map(({ tick: at, kind }) => [at, kind]),
    ).toEqual([
      [0, 'bar'],
      [960, 'beat'],
      [1920, 'beat'],
      [2880, 'beat'],
      [3840, 'bar'],
    ]);

    const delayed = projectWithMeter(960, [
      { at: 3840, numerator: 3, denominator: 4 },
    ]);
    expect(barBeatAt(delayed, 3839)).toEqual({
      bar: 1,
      beat: 4,
      tickInBeat: 959,
    });
    expect(barBeatAt(delayed, 3840)).toEqual({
      bar: 2,
      beat: 1,
      tickInBeat: 0,
    });
    expect(barBeatAt(delayed, 6720)).toEqual({
      bar: 3,
      beat: 1,
      tickInBeat: 0,
    });
    const timeBars = timeGridLines(delayed, 0, 6721)
      .filter(({ kind }) => kind === 'bar')
      .map(({ tick: at }) => at);
    const gridBars = gridLinesIn(
      gridMapWithDefaults(delayed, {
        noteQuarters: 4,
        kind: 'straight',
        swing: 0,
      }),
      0,
      6721,
    );
    expect(timeBars).toEqual([0, 3840, 6720]);
    expect(gridBars).toEqual(timeBars);
    expect(empty.meterMap).toEqual([]);
  });

  test('reuses a meter map that already starts at zero', () => {
    const project = projectWithMeter(960, [
      { at: 0, numerator: 4, denominator: 4 },
    ]);
    expect(effectiveMeterMap(project, timelineDefaults)).toBe(project.meterMap);
  });
});
