import { describe, expect, test } from 'vitest';
import {
  allTimelinePoints,
  moveTimelinePoints,
  reconcileTimelineSelection,
  timelinePointDeletionCommands,
} from '../../src/application/editor';
import type {
  EditorSession,
  TimelinePointRef,
} from '../../src/application/editor';
import type { Project, Tick } from '../../src/core/model';
import { createDefaultSession } from '../../src/composition/defaults';
import { createProject, deepFreeze } from '../fixtures/project';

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
});
