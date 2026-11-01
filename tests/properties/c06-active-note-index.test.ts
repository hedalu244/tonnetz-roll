import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import type { Note, NoteId, Tick, TickDuration } from '../../src/core/model';
import { activeNotesAt, createActiveNoteIndex } from '../../src/core/timeline';
import { createProject, deepFreeze } from '../fixtures/project';

function note(id: string, start: number, duration: number): Note {
  return {
    ...createProject().notes[0]!,
    id: id as NoteId,
    start: start as Tick,
    duration: duration as TickDuration,
  };
}

describe('C06 active note index properties', () => {
  test('matches the linear query in project order for arbitrary ticks', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            start: fc.integer({ min: 0, max: 120_000 }),
            duration: fc.integer({ min: 1, max: 20_000 }),
          }),
          { maxLength: 80 },
        ),
        fc.integer({ min: -2_000, max: 140_000 }),
        (generated, tick) => {
          const notes = [
            note('long-span', 0, 100_000),
            note('same-start-short', 240, 120),
            note('same-start-long', 240, 4_000),
            ...generated.map(({ start, duration }, index) =>
              note(`generated-${index}`, start, duration),
            ),
          ];
          const project = deepFreeze(createProject({ notes }));
          const index = createActiveNoteIndex(project.notes);

          expect(index(tick)).toEqual(activeNotesAt(project, tick));
        },
      ),
    );
  });
});
