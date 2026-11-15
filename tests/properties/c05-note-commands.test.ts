import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import { applyEdit } from '../../src/core/edit';
import {
  makeDuration,
  makeMidiNote,
  makeNote,
  makeNoteId,
  makeTick,
  makeVelocity,
} from '../../src/core/model';
import { pitchFromMidi } from '../../src/core/pitch';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import {
  joinNotes,
  splitNotesAt,
  type NoteCommandContext,
} from '../../src/application/interaction';
import {
  createDefaultProject,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const project = deepFreeze(createDefaultProject());
const midi = makeMidiNote(60);
if (!midi.ok) throw new Error('fixture MIDI note is invalid');
const projection = {
  basisId: project.space.basis.id,
  horizontalForm: createDefaultViewConfig().tonnetzHorizontalForm,
};
const pitch = pitchFromMidi(
  project.space,
  midi.value,
  DEFAULT_MIDI_REFERENCE,
  projection,
);
if (!pitch.ok) throw new Error('fixture pitch is invalid');

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('note command property fixture is invalid');
  return result.value;
}

function context(): NoteCommandContext {
  return deepFreeze({
    grid: gridMap(project, {
      noteQuarters: 0.25,
      kind: 'straight',
      swing: 0,
    }),
    minDuration: required(makeDuration(1)),
    headAfterInsert: 'drag-start',
    headAfterEdit: 'position',
    snapEnabled: true,
  });
}

describe('C05 note command properties', () => {
  test('splitting and joining restores the original time and coordinate data', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 1000 }).chain((duration) =>
          fc.record({
            start: fc.integer({ min: 0, max: 5000 }),
            duration: fc.constant(duration),
            offset: fc.integer({ min: 1, max: duration - 1 }),
          }),
        ),
        ({ start, duration, offset }) => {
          const original = deepFreeze(
            required(
              makeNote(
                {
                  id: required(
                    makeNoteId(`source-${start}-${duration}-${offset}`),
                  ),
                  trackId: project.tracks[0]!.id,
                  pitch: pitch.value,
                  start: required(makeTick(start)),
                  duration: required(makeDuration(duration)),
                  velocity: required(makeVelocity(83)),
                },
                project,
              ),
            ),
          );
          const splitId = required(
            makeNoteId(`split-${start}-${duration}-${offset}`),
          );
          const split = splitNotesAt(
            deepFreeze([original]),
            required(makeTick(start + offset)),
            deepFreeze([splitId]),
          );
          if (split === null || split.kind !== 'edit') return false;
          const inserted = applyEdit(
            project,
            deepFreeze({ type: 'insert-notes', notes: [original] }),
          );
          if (!inserted.ok) return false;
          const divided = applyEdit(inserted.value.project, split.command);
          if (!divided.ok) return false;
          const pieces = divided.value.project.notes.filter(
            ({ id }) => id === original.id || id === splitId,
          );
          const joined = joinNotes(
            deepFreeze(pieces.map((note) => ({ note, midi: midi.value }))),
            context(),
          );
          if (joined === null || joined.kind !== 'edit') return false;
          const restored = applyEdit(divided.value.project, joined.command);
          if (!restored.ok) return false;
          const result = restored.value.project.notes.find(
            ({ id }) => id === original.id,
          );
          expect(result).toMatchObject({
            start: original.start,
            duration: original.duration,
            pitch: { coord: original.pitch.coord },
          });
          expect(restored.value.project.notes).toHaveLength(1);
          expect(Object.isFrozen(original)).toBe(true);
        },
      ),
    );
  });
});
