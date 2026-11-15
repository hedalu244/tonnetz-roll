import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import { transposeNotes } from '../../src/application/interaction';
import {
  makeMidiNote,
  makeNoteId,
  makeTick,
  validateProject,
  type Note,
  type NoteId,
  type Tick,
} from '../../src/core/model';
import { pitchOffset } from '../../src/core/pitch';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import { DEFAULT_TONNETZ_HORIZONTAL } from '../../src/composition/defaults';
import {
  canUndo,
  commitEdit,
  createEditorState,
  redo,
  undo,
  type EditorSession,
} from '../../src/application/editor';
import type { EditCommand } from '../../src/core/edit';
import { createProject, deepFreeze } from '../fixtures/project';
import { expectEditGestureCommit } from '../fixtures/gesture';

function id(value: string): NoteId {
  const result = makeNoteId(value);
  if (!result.ok) throw new Error('fixture note ID is invalid');
  return result.value;
}

function tick(value: number): Tick {
  const result = makeTick(value);
  if (!result.ok) throw new Error('fixture tick is invalid');
  return result.value;
}

function editorSession(): EditorSession {
  return {
    editHead: tick(0),
    selection: [],
    timelineSelection: [],
    editTrackId: 'track-1' as EditorSession['editTrackId'],
    trackViews: {},
    headAfterInsert: 'drag-start',
    snapEnabled: true,
    followPlayback: true,
    loop: null,
    loopEnabled: false,
    metronomeEnabled: false,
    pasteToSourceTrack: false,
    velocityLaneVisible: false,
    velocityLaneMinimized: false,
    grid: { noteQuarters: 0.25, kind: 'straight', swing: 0 },
    viewport: {
      scrollTick: tick(0),
      pixelsPerTick: 1,
      pitchRowHeight: 10,
      scrollY: 0,
      tonnetzPanX: 0,
    },
  };
}

function insertedNote(index: number, coordinate: number): Note {
  const project = createProject();
  return {
    ...project.notes[0]!,
    id: id(`property-${index}`),
    start: tick(index * 17),
    pitch: {
      basisId: project.space.basis.id,
      coord: { u: coordinate, v: -coordinate },
    },
  };
}

function commandFor(
  operation: number,
  index: number,
  insertedIds: readonly NoteId[],
): EditCommand {
  if (operation === 0) {
    return { type: 'insert-notes', notes: [insertedNote(index, index + 1)] };
  }
  if (operation === 1) {
    const current = createProject().notes[0]!;
    return {
      type: 'replace-notes',
      notes: [
        {
          ...current,
          start: tick(index + 1),
          pitch: { ...current.pitch, coord: { u: index, v: index + 2 } },
        },
      ],
    };
  }
  if (operation === 2 && insertedIds.length > 0) {
    return { type: 'delete-notes', ids: [insertedIds[0]!] };
  }
  if (operation === 3) {
    const original = createProject().notes[0]!;
    return {
      type: 'insert-notes',
      notes: [{ ...original, id: id(`duplicate-${index}`) }],
    };
  }
  return { type: 'delete-notes', ids: [] };
}

describe('C04 edit properties', () => {
  test('undoing any valid scale-map replacement restores the original project', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            gap: fc.integer({ min: 0, max: 1000 }),
            fifths: fc.integer({ min: -7, max: 7 }),
            mode: fc.constantFrom('major' as const, 'minor' as const),
          }),
          { maxLength: 20 },
        ),
        (entries) => {
          const originalProject = deepFreeze(createProject({ scaleMap: [] }));
          const initial = createEditorState(
            originalProject,
            deepFreeze(editorSession()),
          );
          let at = 0;
          const scaleMap = entries.map(({ gap, fifths, mode }) => {
            at += gap + 1;
            return deepFreeze({
              at: tick(at),
              scale: { fifths, mode },
            });
          });
          const committed = commitEdit(
            initial,
            deepFreeze({ type: 'set-scale-map', scaleMap }),
            deepFreeze({}),
          );
          expect(committed.ok).toBe(true);
          if (!committed.ok) return;
          expect(undo(committed.value).project).toEqual(originalProject);
        },
      ),
      { numRuns: 100 },
    );
  });

  test('transposing by any supported semitone offset and back restores coordinates', () => {
    fc.assert(
      fc.property(fc.integer({ min: -12, max: 12 }), (semitones) => {
        const project = deepFreeze(createProject());
        const note = project.notes[0]!;
        const projection = {
          basisId: project.space.basis.id,
          horizontalForm: DEFAULT_TONNETZ_HORIZONTAL,
        };
        const midi = makeMidiNote(60);
        if (!midi.ok) throw new Error('generated MIDI note is invalid');
        const target = deepFreeze({ note, midi: midi.value });
        const context = deepFreeze({
          grid: gridMap(project, {
            noteQuarters: 0.25,
            kind: 'straight',
            swing: 0,
          }),
          minDuration: note.duration,
          headAfterInsert: 'drag-start' as const,
          headAfterEdit: 'position' as const,
          snapEnabled: true,
        });
        const offset = pitchOffset(project.space, semitones, projection);
        if (!offset.ok) throw new Error('pitch offset is unavailable');
        const moved = transposeNotes(
          [target],
          semitones,
          offset.value,
          context,
        );
        if (semitones === 0) {
          expect(moved).toBeNull();
          return;
        }
        if (moved?.kind !== 'edit' || moved.command.type !== 'replace-notes')
          throw new Error('transposed note was not produced');
        const reverseOffset = pitchOffset(
          project.space,
          -semitones,
          projection,
        );
        if (!reverseOffset.ok)
          throw new Error('reverse pitch offset is unavailable');
        const changedMidi = makeMidiNote(60 + semitones);
        if (!changedMidi.ok) throw new Error('transposed MIDI note is invalid');
        const restored = transposeNotes(
          [
            {
              note: moved.command.notes[0]!,
              midi: changedMidi.value,
            },
          ],
          -semitones,
          reverseOffset.value,
          context,
        );
        expect(expectEditGestureCommit(restored).command).toMatchObject({
          type: 'replace-notes',
          notes: [note],
        });
      }),
      { numRuns: 50 },
    );
  });

  test('undoing and redoing arbitrary valid operation sequences restores endpoints', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 3 }), { maxLength: 24 }),
        (operations) => {
          const initial = createEditorState(
            deepFreeze(createProject()),
            deepFreeze(editorSession()),
          );
          let current = initial;
          let insertedIds: NoteId[] = [];

          operations.forEach((operation, index) => {
            const command = deepFreeze(
              commandFor(operation, index, insertedIds),
            );
            if (operation === 0)
              insertedIds = [...insertedIds, id(`property-${index}`)];
            if (operation === 2 && insertedIds.length > 0)
              insertedIds = insertedIds.slice(1);
            const next = commitEdit(current, command, deepFreeze({}));
            expect(next.ok).toBe(true);
            if (!next.ok)
              throw new Error('generated edit command was rejected');
            current = next.value;
            const validated = validateProject(deepFreeze(current.project));
            expect(validated.ok).toBe(true);
          });

          const finalEndpoint = {
            project: current.project,
            session: current.session,
          };
          let rewound = current;
          while (canUndo(rewound)) rewound = undo(rewound);
          expect({
            project: rewound.project,
            session: rewound.session,
          }).toEqual({
            project: initial.project,
            session: initial.session,
          });

          let replayed = rewound;
          for (let index = 0; index < operations.length; index += 1) {
            const next = redo(replayed);
            if (next === replayed) break;
            replayed = next;
            expect(validateProject(deepFreeze(replayed.project)).ok).toBe(true);
          }
          expect({
            project: replayed.project,
            session: replayed.session,
          }).toEqual(finalEndpoint);
        },
      ),
      { numRuns: 100 },
    );
  });
});
