import { describe, expect, test } from 'vitest';
import {
  allTimelinePoints,
  moveTimelinePoints,
  reconcileTimelineSelection,
  removeTimelinePoints,
  sameTimelinePointValue,
  timelineLaneCommand,
  timelinePointDeletionCommands,
  timelineValueAt,
  withTimelinePointValue,
} from '../../src/application/editor';
import type {
  EditorSession,
  TimelinePointRef,
} from '../../src/application/editor';
import type { Project, Tick } from '../../src/core/model';
import { createDefaultSession } from '../../src/composition/defaults';
import { createProject, deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';

function point(lane: TimelinePointRef['lane'], at: number): TimelinePointRef {
  return Object.freeze({ lane, at: at as Tick });
}

function projectWithTimelinePoints(): Project {
  return createProject({
    scaleMap: [{ at: 30 as Tick, scale: { fifths: 0, mode: 'major' } }],
  });
}

function session(
  project: Project,
  overrides: Partial<EditorSession> = {},
): EditorSession {
  return {
    ...createDefaultSession(project),
    ...overrides,
  };
}

describe('C04 timeline selection reconciliation', () => {
  test('removes missing references and orders and deduplicates existing ones', () => {
    const project = deepFreeze(projectWithTimelinePoints());
    const noteSelection = [project.notes[0]!.id];
    const next = deepFreeze(
      session(project, {
        selection: noteSelection,
        timelineSelection: [
          point('scale', 30),
          point('tempo', 0),
          point('meter', 0),
          point('tempo', 90),
          point('tempo', 0),
        ],
      }),
    );

    const result = reconcileTimelineSelection(
      next,
      project,
      deepFreeze(['tempo', 'meter', 'scale'] as const),
    );

    expect(result.selection).toBe(next.selection);
    expect(result.timelineSelection).toEqual([
      point('tempo', 0),
      point('meter', 0),
      point('scale', 30),
    ]);
    expect(Object.isFrozen(next.timelineSelection)).toBe(true);
  });

  test('retains both selections and returns the same session reference', () => {
    const project = deepFreeze(projectWithTimelinePoints());
    const next = deepFreeze(
      session(project, {
        selection: [project.notes[0]!.id],
        timelineSelection: [point('tempo', 0)],
      }),
    );

    expect(
      reconcileTimelineSelection(
        next,
        project,
        deepFreeze(['tempo', 'meter', 'scale']),
      ),
    ).toBe(next);
    expect(next.selection).toEqual([project.notes[0]!.id]);
    expect(next.timelineSelection).toEqual([point('tempo', 0)]);
  });

  test('returns the same reference when reconciliation changes nothing', () => {
    const project = deepFreeze(projectWithTimelinePoints());
    const next = deepFreeze(session(project));

    expect(
      reconcileTimelineSelection(
        next,
        project,
        deepFreeze(['tempo', 'meter', 'scale']),
      ),
    ).toBe(next);
  });

  test('removes references in hidden lanes and preserves same reference when visible', () => {
    const project = deepFreeze(projectWithTimelinePoints());
    const withHiddenPoints = deepFreeze(
      session(project, {
        timelineSelection: [point('tempo', 0), point('scale', 30)],
      }),
    );
    const meterOnly = deepFreeze(
      session(project, { timelineSelection: [point('meter', 0)] }),
    );

    expect(
      reconcileTimelineSelection(
        withHiddenPoints,
        project,
        deepFreeze(['meter']),
      ).timelineSelection,
    ).toEqual([]);
    expect(
      reconcileTimelineSelection(meterOnly, project, deepFreeze(['meter'])),
    ).toBe(meterOnly);
  });

  test('lists all points in lane order and ascending tick order', () => {
    const project = deepFreeze(
      createProject({
        tempoMap: [
          { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
          { at: 20 as Tick, microsecondsPerQuarter: 400_000 },
        ],
        meterMap: [
          { at: 0 as Tick, numerator: 4, denominator: 4 },
          { at: 30 as Tick, numerator: 3, denominator: 4 },
        ],
        scaleMap: [{ at: 15 as Tick, scale: { fifths: 2, mode: 'minor' } }],
      }),
    );

    expect(
      allTimelinePoints(project, deepFreeze(['tempo', 'meter', 'scale'])),
    ).toEqual([
      point('tempo', 0),
      point('tempo', 20),
      point('meter', 0),
      point('meter', 30),
      point('scale', 15),
    ]);
    expect(allTimelinePoints(project, deepFreeze(['scale', 'tempo']))).toEqual([
      point('tempo', 0),
      point('tempo', 20),
      point('scale', 15),
    ]);
  });

  test('moves and copies selected values while replacing destination ticks', () => {
    const maps = deepFreeze({
      tempoMap: [
        { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
        { at: 120 as Tick, microsecondsPerQuarter: 400_000 },
        { at: 240 as Tick, microsecondsPerQuarter: 300_000 },
      ],
      meterMap: [
        { at: 0 as Tick, numerator: 4, denominator: 4 },
        { at: 120 as Tick, numerator: 3, denominator: 4 },
      ],
      scaleMap: [
        { at: 30 as Tick, scale: { fifths: 0, mode: 'major' as const } },
      ],
    });
    const selected = [point('tempo', 120), point('meter', 0)];
    const moved = moveTimelinePoints(maps, selected, 120, false);

    expect(moved.tempoMap).toEqual([
      { at: 0, microsecondsPerQuarter: 500_000 },
      { at: 240, microsecondsPerQuarter: 400_000 },
    ]);
    expect(moved.meterMap).toEqual([{ at: 120, numerator: 4, denominator: 4 }]);
    expect(moved.scaleMap).toBe(maps.scaleMap);
    expect(maps.tempoMap[1]?.at).toBe(120);

    const copied = moveTimelinePoints(maps, selected, 120, true);
    expect(copied.tempoMap).toEqual([
      { at: 0, microsecondsPerQuarter: 500_000 },
      { at: 120, microsecondsPerQuarter: 400_000 },
      { at: 240, microsecondsPerQuarter: 400_000 },
    ]);
    expect(copied.meterMap).toEqual([
      { at: 0, numerator: 4, denominator: 4 },
      { at: 120, numerator: 4, denominator: 4 },
    ]);
    expect(copied.scaleMap).toBe(maps.scaleMap);

    const sourceWinsCopyCollision = moveTimelinePoints(
      maps,
      [point('tempo', 120)],
      0,
      true,
    );
    expect(sourceWinsCopyCollision.tempoMap).toEqual([
      { at: 0, microsecondsPerQuarter: 500_000 },
      { at: 120, microsecondsPerQuarter: 400_000 },
      { at: 240, microsecondsPerQuarter: 300_000 },
    ]);
    expect(sourceWinsCopyCollision).not.toBe(maps);
    expect(moveTimelinePoints(maps, selected, 0, false)).toBe(maps);
  });

  test('builds deletion commands only for lanes with selected points', () => {
    const project = deepFreeze(
      createProject({
        tempoMap: [
          { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
          { at: 20 as Tick, microsecondsPerQuarter: 400_000 },
        ],
        meterMap: [{ at: 0 as Tick, numerator: 4, denominator: 4 }],
        scaleMap: [
          { at: 10 as Tick, scale: { fifths: 1, mode: 'major' } },
          { at: 20 as Tick, scale: { fifths: 2, mode: 'minor' } },
        ],
      }),
    );

    expect(
      timelinePointDeletionCommands(project, [
        point('tempo', 20),
        point('scale', 10),
        point('meter', 100),
      ]),
    ).toEqual([
      {
        type: 'set-tempo-map',
        tempoMap: [{ at: 0, microsecondsPerQuarter: 500_000 }],
      },
      {
        type: 'set-scale-map',
        scaleMap: [{ at: 20, scale: { fifths: 2, mode: 'minor' } }],
      },
    ]);
  });

  test('removes interior, tick-zero, and final points without mutating maps', () => {
    const maps = deepFreeze({
      tempoMap: [
        { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
        { at: 10 as Tick, microsecondsPerQuarter: 400_000 },
        { at: 20 as Tick, microsecondsPerQuarter: 300_000 },
      ],
      meterMap: [
        { at: 0 as Tick, numerator: 4, denominator: 4 },
        { at: 10 as Tick, numerator: 3, denominator: 4 },
        { at: 20 as Tick, numerator: 5, denominator: 8 },
      ],
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: 0, mode: 'major' as const } },
        { at: 10 as Tick, scale: { fifths: 1, mode: 'major' as const } },
        { at: 20 as Tick, scale: { fifths: -1, mode: 'minor' as const } },
      ],
    });
    const original = structuredClone(maps);

    const withoutInterior = removeTimelinePoints(
      maps,
      deepFreeze([point('tempo', 10), point('meter', 10), point('scale', 10)]),
    );
    expect(withoutInterior.tempoMap.map(({ at }) => at)).toEqual([0, 20]);
    expect(withoutInterior.meterMap.map(({ at }) => at)).toEqual([0, 20]);
    expect(withoutInterior.scaleMap.map(({ at }) => at)).toEqual([0, 20]);

    const withoutZero = removeTimelinePoints(
      deepFreeze(withoutInterior),
      deepFreeze([point('tempo', 0), point('meter', 0), point('scale', 0)]),
    );
    expect(withoutZero.tempoMap.map(({ at }) => at)).toEqual([20]);
    expect(withoutZero.meterMap.map(({ at }) => at)).toEqual([20]);
    expect(withoutZero.scaleMap.map(({ at }) => at)).toEqual([20]);

    const empty = removeTimelinePoints(
      deepFreeze(withoutZero),
      deepFreeze([point('tempo', 20), point('meter', 20), point('scale', 20)]),
    );
    expect(empty.tempoMap).toEqual([]);
    expect(empty.meterMap).toEqual([]);
    expect(empty.scaleMap).toEqual([]);
    expect(Object.isFrozen(empty.tempoMap)).toBe(true);
    expect(maps).toEqual(original);
  });

  test('reads explicit, inherited, and default timeline values', () => {
    const project = deepFreeze(
      createProject({
        tempoMap: [{ at: 20 as Tick, microsecondsPerQuarter: 400_000 }],
        meterMap: [{ at: 20 as Tick, numerator: 3, denominator: 4 }],
        scaleMap: [{ at: 20 as Tick, scale: { fifths: 2, mode: 'minor' } }],
      }),
    );
    const defaults = deepFreeze(timelineDefaults);

    expect(timelineValueAt(project, 'tempo', 20 as Tick, defaults)).toEqual({
      lane: 'tempo',
      bpm: 150,
    });
    expect(timelineValueAt(project, 'tempo', 30 as Tick, defaults)).toEqual({
      lane: 'tempo',
      bpm: 150,
    });
    expect(timelineValueAt(project, 'tempo', 10 as Tick, defaults)).toEqual({
      lane: 'tempo',
      bpm: 120,
    });
    expect(timelineValueAt(project, 'meter', 20 as Tick, defaults)).toEqual({
      lane: 'meter',
      numerator: 3,
      denominator: 4,
    });
    expect(timelineValueAt(project, 'meter', 30 as Tick, defaults)).toEqual({
      lane: 'meter',
      numerator: 3,
      denominator: 4,
    });
    expect(timelineValueAt(project, 'meter', 10 as Tick, defaults)).toEqual({
      lane: 'meter',
      numerator: 4,
      denominator: 4,
    });
    expect(timelineValueAt(project, 'scale', 20 as Tick, defaults)).toEqual({
      lane: 'scale',
      scale: { fifths: 2, mode: 'minor' },
    });
    expect(timelineValueAt(project, 'scale', 30 as Tick, defaults)).toEqual({
      lane: 'scale',
      scale: { fifths: 2, mode: 'minor' },
    });
    expect(timelineValueAt(project, 'scale', 10 as Tick, defaults)).toEqual({
      lane: 'scale',
      scale: { fifths: 0, mode: 'major' },
    });
  });

  test('adds and replaces a point while preserving the other lane maps', () => {
    const maps = deepFreeze({
      tempoMap: [
        { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
        { at: 30 as Tick, microsecondsPerQuarter: 400_000 },
      ],
      meterMap: [{ at: 0 as Tick, numerator: 4, denominator: 4 }],
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: 0, mode: 'major' as const } },
      ],
    });

    const added = withTimelinePointValue(
      maps,
      20 as Tick,
      deepFreeze({ lane: 'tempo', bpm: 120 }),
    );
    expect(added.tempoMap).toEqual([
      { at: 0, microsecondsPerQuarter: 500_000 },
      { at: 20, microsecondsPerQuarter: 500_000 },
      { at: 30, microsecondsPerQuarter: 400_000 },
    ]);
    expect(added.meterMap).toBe(maps.meterMap);
    expect(added.scaleMap).toBe(maps.scaleMap);

    const replaced = withTimelinePointValue(
      maps,
      30 as Tick,
      deepFreeze({ lane: 'tempo', bpm: 60 }),
    );
    expect(replaced.tempoMap).toEqual([
      { at: 0, microsecondsPerQuarter: 500_000 },
      { at: 30, microsecondsPerQuarter: 1_000_000 },
    ]);
    expect(replaced.meterMap).toBe(maps.meterMap);
    expect(replaced.scaleMap).toBe(maps.scaleMap);
    expect(maps.tempoMap[1]?.microsecondsPerQuarter).toBe(400_000);
  });

  test('compares timeline values by lane and value', () => {
    expect(
      sameTimelinePointValue(
        deepFreeze({ lane: 'tempo', bpm: 120 }),
        deepFreeze({ lane: 'tempo', bpm: 120 }),
      ),
    ).toBe(true);
    expect(
      sameTimelinePointValue(
        deepFreeze({ lane: 'meter', numerator: 3, denominator: 4 }),
        deepFreeze({ lane: 'meter', numerator: 3, denominator: 8 }),
      ),
    ).toBe(false);
    expect(
      sameTimelinePointValue(
        deepFreeze({ lane: 'scale', scale: { fifths: 2, mode: 'minor' } }),
        deepFreeze({ lane: 'scale', scale: { fifths: 2, mode: 'major' } }),
      ),
    ).toBe(false);
    expect(
      sameTimelinePointValue(
        deepFreeze({ lane: 'tempo', bpm: 120 }),
        deepFreeze({ lane: 'meter', numerator: 4, denominator: 4 }),
      ),
    ).toBe(false);
  });

  test('builds map commands for each timeline lane', () => {
    const maps = deepFreeze({
      tempoMap: [{ at: 12 as Tick, microsecondsPerQuarter: 400_000 }],
      meterMap: [{ at: 24 as Tick, numerator: 3, denominator: 4 }],
      scaleMap: [
        { at: 36 as Tick, scale: { fifths: -2, mode: 'minor' as const } },
      ],
    });

    expect(timelineLaneCommand('tempo', maps)).toEqual({
      type: 'set-tempo-map',
      tempoMap: maps.tempoMap,
    });
    expect(timelineLaneCommand('meter', maps)).toEqual({
      type: 'set-meter-map',
      meterMap: maps.meterMap,
    });
    expect(timelineLaneCommand('scale', maps)).toEqual({
      type: 'set-scale-map',
      scaleMap: maps.scaleMap,
    });
  });
});
