import { describe, expect, test } from 'vitest';
import type {
  Project,
  ScaleDefinition,
  ScalePoint,
  Tick,
} from '../../src/core/model';
import {
  scaleAt,
  scaleSegments,
  withScalePoint,
  withoutScalePoint,
} from '../../src/core/timeline';
import { createProject, deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';

const cMajor: ScaleDefinition = deepFreeze({ fifths: 0, mode: 'major' });
const gMajor: ScaleDefinition = deepFreeze({ fifths: 1, mode: 'major' });
const fMajor: ScaleDefinition = deepFreeze({ fifths: -1, mode: 'major' });

function tick(value: number): Tick {
  return value as Tick;
}

function point(at: number, scale: ScaleDefinition = gMajor): ScalePoint {
  return deepFreeze({ at: tick(at), scale });
}

function project(scaleMap: readonly ScalePoint[] = []): Project {
  return deepFreeze(createProject({ scaleMap }));
}

function invalidProject(scaleMap: readonly unknown[]): Project {
  return deepFreeze({
    ...createProject(),
    scaleMap,
  } as unknown as Project);
}

describe('C06 scale timeline', () => {
  test('uses defaults until an explicit scale point becomes active', () => {
    const empty = project();
    expect(scaleAt(empty, 0, timelineDefaults)).toEqual({
      ok: true,
      value: timelineDefaults.scale,
    });

    const changed = project([point(1920)]);
    expect(scaleAt(changed, 1919, timelineDefaults)).toEqual({
      ok: true,
      value: timelineDefaults.scale,
    });
    expect(scaleAt(changed, 1919.5, timelineDefaults)).toEqual({
      ok: true,
      value: timelineDefaults.scale,
    });
    expect(scaleAt(changed, 1920, timelineDefaults)).toEqual({
      ok: true,
      value: gMajor,
    });
    expect(scaleAt(changed, 1920.5, timelineDefaults)).toEqual({
      ok: true,
      value: gMajor,
    });
    expect(scaleAt(changed, 100_000, timelineDefaults)).toEqual({
      ok: true,
      value: gMajor,
    });
  });

  test('rejects invalid ticks before validating the scale map', () => {
    const invalidMap = invalidProject([point(100), point(50)]);
    for (const value of [-1, Number.NaN, Number.POSITIVE_INFINITY])
      expect(scaleAt(invalidMap, value, timelineDefaults)).toMatchObject({
        ok: false,
        error: { code: 'InvalidTick' },
      });
  });

  test('rejects unordered, duplicate, and invalid scale points', () => {
    const invalidScale = { fifths: 8, mode: 'major' };
    const cases = [
      invalidProject([point(100), point(50)]),
      invalidProject([point(100), point(100)]),
      invalidProject([{ at: tick(100), scale: invalidScale }]),
      invalidProject([{ at: tick(-1), scale: gMajor }]),
    ];

    for (const candidate of cases)
      expect(scaleAt(candidate, 0, timelineDefaults)).toMatchObject({
        ok: false,
        error: { code: 'InvalidScaleMap' },
      });
  });

  test('splits ranges at interior scale points and covers the half-open range', () => {
    const noChanges = scaleSegments(
      project(),
      tick(100),
      tick(500),
      timelineDefaults,
    );
    expect(noChanges).toEqual({
      ok: true,
      value: [{ from: tick(100), to: tick(500), scale: cMajor }],
    });

    const changed = project([point(0), point(200, fMajor), point(400, gMajor)]);
    const result = scaleSegments(
      changed,
      tick(100),
      tick(500),
      timelineDefaults,
    );
    expect(result).toEqual({
      ok: true,
      value: [
        { from: tick(100), to: tick(200), scale: gMajor },
        { from: tick(200), to: tick(400), scale: fMajor },
        { from: tick(400), to: tick(500), scale: gMajor },
      ],
    });
    if (result.ok) {
      expect(result.value[0]?.from).toBe(tick(100));
      expect(result.value.at(-1)?.to).toBe(tick(500));
      for (let index = 1; index < result.value.length; index += 1)
        expect(result.value[index - 1]?.to).toBe(result.value[index]?.from);
    }
  });

  test('handles changes on the range edges without empty segments', () => {
    const changed = project([point(100), point(500, fMajor)]);
    const result = scaleSegments(
      changed,
      tick(100),
      tick(500),
      timelineDefaults,
    );
    expect(result).toEqual({
      ok: true,
      value: [{ from: tick(100), to: tick(500), scale: gMajor }],
    });
    expect(
      scaleSegments(changed, tick(500), tick(500), timelineDefaults),
    ).toEqual({
      ok: true,
      value: [],
    });
    expect(
      scaleSegments(changed, tick(600), tick(500), timelineDefaults),
    ).toEqual({
      ok: true,
      value: [],
    });
  });

  test('keeps scale changes separate even when adjacent scales have equal values', () => {
    const changed = project([point(100, cMajor), point(200, cMajor)]);
    expect(
      scaleSegments(changed, tick(0), tick(300), timelineDefaults),
    ).toEqual({
      ok: true,
      value: [
        { from: tick(0), to: tick(100), scale: cMajor },
        { from: tick(100), to: tick(200), scale: cMajor },
        { from: tick(200), to: tick(300), scale: cMajor },
      ],
    });
  });

  test('adds, replaces, and removes points including tick zero', () => {
    const original = deepFreeze([point(0), point(200)]);
    const added = withScalePoint(original, point(100, fMajor));
    expect(added.map(({ at }) => at)).toEqual([tick(0), tick(100), tick(200)]);
    const replaced = withScalePoint(added, point(100, gMajor));
    expect(replaced.map(({ scale }) => scale)).toEqual([
      gMajor,
      gMajor,
      gMajor,
    ]);
    const removed = withoutScalePoint(replaced, tick(100));
    expect(removed.map(({ at }) => at)).toEqual([tick(0), tick(200)]);
    const withoutFirst = withoutScalePoint(removed, tick(0));
    expect(withoutFirst).toEqual([point(200)]);
    expect(Object.isFrozen(withoutFirst)).toBe(true);
    expect(original.map(({ at }) => at)).toEqual([tick(0), tick(200)]);
  });

  test('does not mutate a deeply frozen project', () => {
    const frozen = project([point(100), point(500, fMajor)]);
    const before = structuredClone(frozen);
    scaleAt(frozen, 250, timelineDefaults);
    scaleSegments(frozen, tick(100), tick(500), timelineDefaults);
    expect(frozen).toEqual(before);
  });
});
