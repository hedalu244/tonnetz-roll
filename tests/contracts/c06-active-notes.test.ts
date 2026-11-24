import { describe, expect, test } from 'vitest';
import type {
  Note,
  NoteId,
  PythagoreanMonzo,
  Tick,
  TickDuration,
} from '../../src/core/model';
import { activeNotesAt, lastNoteEnd } from '../../src/core/timeline';
import { createProject, deepFreeze } from '../fixtures/project';

function note(
  id: string,
  start: number,
  duration: number,
  pitch: PythagoreanMonzo = { two: 0, three: 0 },
): Note {
  const base = createProject().notes[0]!;
  return {
    ...base,
    id: id as NoteId,
    start: start as Tick,
    duration: duration as TickDuration,
    pitch,
  };
}

describe('C06 active notes', () => {
  test('includes note starts and excludes note ends', () => {
    const project = deepFreeze(
      createProject({
        notes: [note('first', 120, 240), note('second', 180, 300)],
      }),
    );

    expect(activeNotesAt(project, 119).map(({ id }) => id)).toEqual([]);
    expect(activeNotesAt(project, 120).map(({ id }) => id)).toEqual(['first']);
    expect(activeNotesAt(project, 180).map(({ id }) => id)).toEqual([
      'first',
      'second',
    ]);
    expect(activeNotesAt(project, 360).map(({ id }) => id)).toEqual(['second']);
  });

  test('keeps a same-pitch note active when its duplicate is removed', () => {
    const original = deepFreeze(
      createProject({ notes: [note('first', 0, 480), note('second', 0, 480)] }),
    );
    const remaining = deepFreeze({
      ...original,
      notes: original.notes.filter(({ id }) => id !== 'first'),
    });

    expect(activeNotesAt(original, 240).map(({ id }) => id)).toEqual([
      'first',
      'second',
    ]);
    expect(activeNotesAt(remaining, 240).map(({ id }) => id)).toEqual([
      'second',
    ]);
  });

  test('returns every note in a simultaneous chord in project order', () => {
    const project = deepFreeze(
      createProject({
        notes: [
          note('low', 240, 960, { two: -4, three: 3 }),
          note('middle', 240, 480),
          note('high', 240, 720, { two: 4, three: -3 }),
        ],
      }),
    );

    expect(activeNotesAt(project, 300).map(({ id }) => id)).toEqual([
      'low',
      'middle',
      'high',
    ]);
    expect(lastNoteEnd(project)).toBe(1200);
    expect(lastNoteEnd(deepFreeze(createProject({ notes: [] })))).toBe(0);
  });

  test('uses each notes array for its last end tick', () => {
    const first = deepFreeze(createProject({ notes: [note('first', 10, 20)] }));
    const second = deepFreeze(
      createProject({ notes: [note('second', 100, 50)] }),
    );

    expect(lastNoteEnd(first)).toBe(30);
    expect(lastNoteEnd(second)).toBe(150);
    expect(lastNoteEnd(deepFreeze(createProject({ notes: [] })))).toBe(0);
  });
});
