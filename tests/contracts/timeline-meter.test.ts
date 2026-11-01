import { describe, expect, test } from 'vitest';
import type { Tick } from '../../src/core/model';
import { makeTick } from '../../src/core/model';
import {
  barBeatAt,
  barLineAfter,
  barLineBefore,
  timeGridLines,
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
