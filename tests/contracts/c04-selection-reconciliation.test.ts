import { describe, expect, test } from 'vitest';
import { reconcileSelections } from '../../src/application/editor';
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

describe('C04 editor selection reconciliation', () => {
  test('removes missing references and orders and deduplicates existing ones', () => {
    const project = deepFreeze(projectWithTimelinePoints());
    const previous = deepFreeze(session(project));
    const next = deepFreeze(
      session(project, {
        timelineSelection: [
          point('scale', 30),
          point('tempo', 0),
          point('meter', 0),
          point('tempo', 90),
          point('tempo', 0),
        ],
      }),
    );

    const result = reconcileSelections(previous, next, project);

    expect(result.timelineSelection).toEqual([
      point('tempo', 0),
      point('meter', 0),
      point('scale', 30),
    ]);
    expect(Object.isFrozen(previous.timelineSelection)).toBe(true);
    expect(Object.isFrozen(next.timelineSelection)).toBe(true);
  });

  test('clears timeline selection when note selection changes to nonempty', () => {
    const project = deepFreeze(projectWithTimelinePoints());
    const previous = deepFreeze(
      session(project, { timelineSelection: [point('tempo', 0)] }),
    );
    const next = deepFreeze(
      session(project, {
        selection: [project.notes[0]!.id],
        timelineSelection: [point('tempo', 0)],
      }),
    );

    expect(reconcileSelections(previous, next, project)).toMatchObject({
      selection: [project.notes[0]!.id],
      timelineSelection: [],
    });
  });

  test('clears note selection when timeline selection changes to nonempty', () => {
    const project = deepFreeze(projectWithTimelinePoints());
    const previous = deepFreeze(
      session(project, { selection: [project.notes[0]!.id] }),
    );
    const next = deepFreeze(
      session(project, {
        selection: [project.notes[0]!.id],
        timelineSelection: [point('meter', 0)],
      }),
    );

    expect(reconcileSelections(previous, next, project)).toMatchObject({
      selection: [],
      timelineSelection: [point('meter', 0)],
    });
  });

  test('clearing either selection alone preserves the other selection', () => {
    const project = deepFreeze(projectWithTimelinePoints());
    const noteId = project.notes[0]!.id;
    const previousNotes = deepFreeze(session(project, { selection: [noteId] }));
    const clearedNotes = deepFreeze(session(project));
    expect(reconcileSelections(previousNotes, clearedNotes, project)).toBe(
      clearedNotes,
    );

    const previousTimeline = deepFreeze(
      session(project, { timelineSelection: [point('tempo', 0)] }),
    );
    const clearedTimeline = deepFreeze(session(project));
    expect(
      reconcileSelections(previousTimeline, clearedTimeline, project),
    ).toBe(clearedTimeline);
  });

  test('returns the same reference when reconciliation changes nothing', () => {
    const project = deepFreeze(projectWithTimelinePoints());
    const previous = deepFreeze(session(project));
    const next = deepFreeze(
      session(project, { timelineSelection: [point('tempo', 0)] }),
    );

    expect(reconcileSelections(previous, next, project)).toBe(next);
  });
});
