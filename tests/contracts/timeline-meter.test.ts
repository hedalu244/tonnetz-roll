import { describe, expect, test } from 'vitest';
import type { MeterPoint, TempoPoint, Tick } from '../../src/core/model';
import { makeTick } from '../../src/core/model';
import {
  barBeatAt,
  barLineAfter,
  barLineAtOrBefore,
  barLineBefore,
  timeGridLines,
  meterAt,
  tempoAt,
  withMeterPoint,
  withTempoPoint,
  withoutMeterPoint,
  withoutTempoPoint,
} from '../../src/core/timeline';
import { createProject, deepFreeze } from '../fixtures/project';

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
    expect(withoutTempoPoint(tempoMap, tick(0))).toEqual(tempoMap);
    expect(withoutMeterPoint(meterMap, tick(0))).toEqual(meterMap);
    expect(tempoMap).toEqual(originalTempo);
    expect(meterMap).toEqual(originalMeter);
    expect(Object.isFrozen(tempoReplaced)).toBe(true);
    expect(Object.isFrozen(tempoReplaced[0])).toBe(true);
    expect(Object.isFrozen(meterReplaced)).toBe(true);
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
});
