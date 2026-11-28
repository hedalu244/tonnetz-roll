import { describe, expect, test } from 'vitest';
import {
  makeDuration,
  makeNoteId,
  makeTick,
  type Note,
  type NoteId,
  type ScalePoint,
  type Tick,
  type Track,
  type TrackId,
} from '../../src/core/model';
import { applyEdit } from '../../src/core/edit';
import type { EditCommand } from '../../src/core/edit';
import { resolvePitch } from '../../src/core/pitch';
import {
  canRedo,
  canUndo,
  commitEdit,
  createEditorState,
  redo,
  undo,
  type EditorSession,
  type TimelinePointRef,
} from '../../src/application/editor';
import { createProject, deepFreeze } from '../fixtures/project';

function brandedId(value: string): NoteId {
  const result = makeNoteId(value);
  if (!result.ok) throw new Error('fixture note ID is invalid');
  return result.value;
}

function brandedTick(value: number): Tick {
  const result = makeTick(value);
  if (!result.ok) throw new Error('fixture tick is invalid');
  return result.value;
}

function timelinePoint(
  lane: TimelinePointRef['lane'],
  at: number,
): TimelinePointRef {
  return Object.freeze({ lane, at: brandedTick(at) });
}

function brandedDuration(value: number): Note['duration'] {
  const result = makeDuration(value);
  if (!result.ok) throw new Error('fixture duration is invalid');
  return result.value;
}

function note(overrides: Partial<Note> = {}): Note {
  return {
    ...createProject().notes[0]!,
    id: brandedId('new-note'),
    ...overrides,
  };
}

function session(overrides: Partial<EditorSession> = {}): EditorSession {
  return {
    editHead: brandedTick(10),
    selection: [brandedId('note-1')],
    timelineSelection: [],
    editTrackId: 'track-1' as EditorSession['editTrackId'],
    trackViews: {},
    headAfterInsert: 'drag-start',
    snapEnabled: true,
    followPlayback: true,
    barNavigationFromPlaybackHead: false,
    seekPlaybackOnHeadMove: false,
    playFromInsertedNotes: false,
    loop: null,
    loopEnabled: false,
    metronomeEnabled: false,
    pasteToSourceTrack: false,
    velocityLaneVisible: false,
    velocityLaneMinimized: false,
    grid: { noteQuarters: 0.25, kind: 'straight', swing: 0 },
    viewport: {
      scrollTick: brandedTick(0),
      pixelsPerTick: 2,
      pitchRowHeight: 12,
      scrollY: 0,
      tonnetzPanX: 0,
    },
    ...overrides,
  };
}

describe('C04 edit and editor', () => {
  test('applies compound commands in order and stores one undo entry', () => {
    const project = deepFreeze(createProject());
    const original = project.notes[0]!;
    const inserted = note({ id: brandedId('compound-inserted') });
    const command = deepFreeze({
      type: 'compound' as const,
      commands: [
        {
          type: 'replace-notes' as const,
          notes: [{ ...original, start: brandedTick(240) }],
        },
        { type: 'insert-notes' as const, notes: [inserted] },
      ],
    });
    const result = applyEdit(project, command);
    const committed = commitEdit(
      createEditorState(project, session()),
      command,
      { selection: [original.id, inserted.id] },
    );

    expect(result).toMatchObject({
      ok: true,
      value: {
        changed: true,
        affectedIds: [original.id, inserted.id],
        project: { notes: [{ start: 240 }, inserted] },
      },
    });
    expect(committed.ok && committed.value.history.past).toHaveLength(1);
    if (committed.ok) {
      const restored = undo(committed.value);
      expect(restored.project).toEqual(project);
      expect(redo(restored).project).toEqual(committed.value.project);
    }
  });

  test('rejects a compound failure without exposing earlier intermediate edits', () => {
    const project = deepFreeze(createProject());
    const original = project.notes[0]!;
    const result = applyEdit(
      project,
      deepFreeze({
        type: 'compound',
        commands: [
          {
            type: 'replace-notes',
            notes: [{ ...original, start: brandedTick(240) }],
          },
          { type: 'delete-notes', ids: [brandedId('missing-note')] },
        ],
      }),
    );

    expect(result).toMatchObject({ ok: false, error: { code: 'UnknownNote' } });
    expect(project.notes[0]).toEqual(original);
  });

  test('rejects nested compound commands', () => {
    const project = deepFreeze(createProject());
    // 型では作れない値を実行時に拒否することを確かめる。
    const command = deepFreeze({
      type: 'compound',
      commands: [
        {
          type: 'compound',
          commands: [{ type: 'delete-notes', ids: [project.notes[0]!.id] }],
        },
      ],
    }) as unknown as EditCommand;
    const result = applyEdit(project, command);

    expect(result).toMatchObject({
      ok: false,
      error: { code: 'NestedCompound' },
    });
    expect(project.notes).toHaveLength(1);
  });

  test('treats an empty compound command as unchanged', () => {
    const project = deepFreeze(createProject());
    expect(
      applyEdit(project, deepFreeze({ type: 'compound', commands: [] })),
    ).toEqual({
      ok: true,
      value: { project, changed: false, affectedIds: [] },
    });
  });

  test('inserts validated notes and preserves distinct lattice coordinates', () => {
    const project = deepFreeze(createProject());
    const first = note({
      id: brandedId('first'),
      pitch: { two: 5 * 2 - 6 * 0, three: -3 * 2 + 4 * 0 },
    });
    const otherCoordinate = note({
      id: brandedId('other-coordinate'),
      pitch: { two: 5 * 6 - 6 * -7, three: -3 * 6 + 4 * -7 },
    });
    expect(resolvePitch(project.space, first.pitch)).toMatchObject({
      ok: true,
      value: { stepFromOrigin: 14 },
    });
    expect(resolvePitch(project.space, otherCoordinate.pitch)).toMatchObject({
      ok: true,
      value: { stepFromOrigin: 14 },
    });
    const result = applyEdit(
      project,
      deepFreeze({ type: 'insert-notes', notes: [first, otherCoordinate] }),
    );

    expect(result).toMatchObject({ ok: true });
    if (result.ok) {
      expect(result.value.changed).toBe(true);
      expect(result.value.project.notes).toHaveLength(3);
      expect(result.value.project.notes.slice(1)).toEqual([
        first,
        otherCoordinate,
      ]);
      expect(result.value.affectedIds).toEqual([first.id, otherCoordinate.id]);
    }
    expect(project.notes).toHaveLength(1);
  });

  test('rejects duplicate IDs and invalid notes atomically', () => {
    const project = deepFreeze(createProject());
    const duplicate = applyEdit(
      project,
      deepFreeze({
        type: 'insert-notes',
        notes: [note({ id: brandedId('note-1') })],
      }),
    );
    const invalid = applyEdit(
      project,
      deepFreeze({
        type: 'insert-notes',
        notes: [
          note({ id: brandedId('valid-first') }),
          note({ velocity: 0 as Note['velocity'] }),
        ],
      }),
    );

    expect(duplicate).toMatchObject({
      ok: false,
      error: { code: 'DuplicateNoteId', noteId: 'note-1' },
    });
    expect(invalid).toMatchObject({
      ok: false,
      error: { code: 'InvalidNote', noteId: 'new-note' },
    });
    expect(project.notes).toHaveLength(1);
  });

  test('deduplicates exact notes and reports the retained IDs', () => {
    const project = deepFreeze(createProject());
    const duplicate = note({ id: brandedId('new-id') });
    const result = applyEdit(
      project,
      deepFreeze({ type: 'insert-notes', notes: [duplicate] }),
    );
    const sameCommand = applyEdit(
      project,
      deepFreeze({
        type: 'insert-notes',
        notes: [duplicate, note({ id: brandedId('second-id') })],
      }),
    );
    const duplicateWithinCommand = applyEdit(
      project,
      deepFreeze({
        type: 'insert-notes',
        notes: [
          note({ id: brandedId('first-new'), start: brandedTick(300) }),
          note({ id: brandedId('second-new'), start: brandedTick(300) }),
        ],
      }),
    );

    expect(result).toEqual({
      ok: true,
      value: {
        project,
        changed: false,
        affectedIds: [brandedId('note-1')],
      },
    });
    expect(result.ok && result.value.project).toBe(project);
    expect(sameCommand).toMatchObject({
      ok: true,
      value: { changed: false, affectedIds: ['note-1'] },
    });
    expect(duplicateWithinCommand).toMatchObject({
      ok: true,
      value: { changed: true, affectedIds: ['first-new'] },
    });
    expect(
      duplicateWithinCommand.ok && duplicateWithinCommand.value.project.notes,
    ).toHaveLength(2);
  });

  test('deletes and replaces by ID, rejecting any missing ID without changes', () => {
    const project = deepFreeze(
      createProject({
        notes: [
          ...createProject().notes,
          note({ id: brandedId('note-2'), start: brandedTick(500) }),
        ],
      }),
    );
    const missingDelete = applyEdit(
      project,
      deepFreeze({
        type: 'delete-notes',
        ids: [brandedId('note-2'), brandedId('missing')],
      }),
    );
    const deleted = applyEdit(
      project,
      deepFreeze({ type: 'delete-notes', ids: [brandedId('note-2')] }),
    );
    const replacement = note({
      id: brandedId('note-1'),
      start: brandedTick(50),
      pitch: { two: 5 * 3 - 6 * -2, three: -3 * 3 + 4 * -2 },
    });
    const replaced = applyEdit(
      project,
      deepFreeze({ type: 'replace-notes', notes: [replacement] }),
    );
    const unchangedReplace = applyEdit(
      project,
      deepFreeze({
        type: 'replace-notes',
        notes: [project.notes[0]!],
      }),
    );
    const missingReplace = applyEdit(
      project,
      deepFreeze({
        type: 'replace-notes',
        notes: [note({ id: brandedId('missing') })],
      }),
    );

    expect(missingDelete).toMatchObject({
      ok: false,
      error: { code: 'UnknownNote', noteId: 'missing' },
    });
    expect(project.notes.map(({ id }) => id)).toEqual(['note-1', 'note-2']);
    expect(deleted).toMatchObject({
      ok: true,
      value: { changed: true, affectedIds: ['note-2'] },
    });
    expect(
      deleted.ok && deleted.value.project.notes.map(({ id }) => id),
    ).toEqual(['note-1']);
    expect(replaced).toMatchObject({
      ok: true,
      value: { changed: true, affectedIds: ['note-1'] },
    });
    expect(replaced.ok && replaced.value.project.notes[0]).toEqual(replacement);
    expect(unchangedReplace).toEqual({
      ok: true,
      value: {
        project,
        changed: false,
        affectedIds: [brandedId('note-1')],
      },
    });
    expect(missingReplace).toMatchObject({
      ok: false,
      error: { code: 'UnknownNote', noteId: 'missing' },
    });
    expect(project.notes[0]?.start).toBe(0);
  });

  test('commits once and undo/redo restores notes, selection, and edit head', () => {
    const initial = createEditorState(
      deepFreeze(createProject()),
      deepFreeze(session()),
    );
    expect(Object.isFrozen(initial.session.grid)).toBe(true);
    const added = note({
      id: brandedId('added'),
      start: brandedTick(20),
      duration: brandedDuration(30),
      pitch: { two: 5 * 2 - 6 * 1, three: -3 * 2 + 4 * 1 },
    });
    const committed = commitEdit(
      initial,
      deepFreeze({ type: 'insert-notes', notes: [added] }),
      deepFreeze({ selection: 'affected', editHead: brandedTick(50) }),
    );

    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(canUndo(committed.value)).toBe(true);
    expect(canRedo(committed.value)).toBe(false);
    expect(committed.value.project.notes[1]).toEqual(added);
    expect(committed.value.session.selection).toEqual([added.id]);
    expect(committed.value.session.editHead).toBe(50);

    const undone = undo(committed.value);
    expect(undone.project).toEqual(initial.project);
    expect(undone.session.selection).toEqual(initial.session.selection);
    expect(undone.session.editHead).toBe(initial.session.editHead);
    expect(undone.session.viewport).toEqual(committed.value.session.viewport);
    expect(canUndo(undone)).toBe(false);
    expect(canRedo(undone)).toBe(true);

    const redone = redo(undone);
    expect(redone.project).toEqual(committed.value.project);
    expect(redone.project.notes[1]?.id).toBe(added.id);
    expect(redone.project.notes[1]?.pitch).toEqual({
      two: 5 * 2 - 6 * 1,
      three: -3 * 2 + 4 * 1,
    });
    expect(redone.session.selection).toEqual(committed.value.session.selection);
    expect(redone.session.editHead).toBe(committed.value.session.editHead);
    expect(canUndo(redone)).toBe(true);
    expect(canRedo(redone)).toBe(false);
  });

  test('a fresh edit after undo clears redo and removes deleted IDs from selection', () => {
    const initial = createEditorState(
      deepFreeze(createProject()),
      deepFreeze(session()),
    );
    const inserted = commitEdit(
      initial,
      deepFreeze({
        type: 'insert-notes',
        notes: [note({ id: brandedId('first'), start: brandedTick(1) })],
      }),
      deepFreeze({ selection: 'affected' }),
    );
    expect(inserted.ok).toBe(true);
    if (!inserted.ok) return;
    const undone = undo(inserted.value);
    expect(canRedo(undone)).toBe(true);

    const replacement = commitEdit(
      undone,
      deepFreeze({
        type: 'replace-notes',
        notes: [
          note({
            id: brandedId('note-1'),
            start: brandedTick(5),
          }),
        ],
      }),
      deepFreeze({}),
    );
    expect(replacement.ok).toBe(true);
    if (!replacement.ok) return;
    expect(canRedo(replacement.value)).toBe(false);

    const selected = createEditorState(
      deepFreeze(createProject()),
      deepFreeze(session({ selection: [brandedId('note-1')] })),
    );
    const deleted = commitEdit(
      selected,
      deepFreeze({ type: 'delete-notes', ids: [brandedId('note-1')] }),
      deepFreeze({}),
    );
    expect(deleted.ok && deleted.value.session.selection).toEqual([]);
    expect(
      undo(deleted.ok ? deleted.value : selected).session.selection,
    ).toEqual([brandedId('note-1')]);
  });

  test('a duplicate insert updates selection and head without changing history', () => {
    const initial = createEditorState(
      deepFreeze(createProject()),
      deepFreeze(session()),
    );
    const changed = commitEdit(
      initial,
      deepFreeze({
        type: 'insert-notes',
        notes: [
          note({
            id: brandedId('first'),
            start: brandedTick(400),
          }),
        ],
      }),
      deepFreeze({}),
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    const undone = undo(changed.value);
    expect(canRedo(undone)).toBe(true);

    const duplicate = note({
      id: brandedId('duplicate'),
      start: brandedTick(0),
      duration: initial.project.notes[0]!.duration,
      pitch: initial.project.notes[0]!.pitch,
      velocity: initial.project.notes[0]!.velocity,
      trackId: initial.project.notes[0]!.trackId,
    });
    const selected = commitEdit(
      undone,
      deepFreeze({ type: 'insert-notes', notes: [duplicate] }),
      deepFreeze({ selection: 'affected', editHead: brandedTick(240) }),
    );

    expect(selected.ok).toBe(true);
    if (selected.ok) {
      expect(selected.value.project).toBe(undone.project);
      expect(selected.value.session.selection).toEqual([brandedId('note-1')]);
      expect(selected.value.session.editHead).toBe(240);
      expect(canRedo(selected.value)).toBe(true);
    }
    expect(undo(initial)).toBe(initial);
    expect(redo(initial)).toBe(initial);
  });

  test('add-affected keeps selection order, deduplicates, and restores through history', () => {
    const project = deepFreeze(
      createProject({
        notes: [
          ...createProject().notes,
          note({ id: brandedId('note-2'), start: brandedTick(600) }),
        ],
      }),
    );
    const firstId = brandedId('note-1');
    const secondId = brandedId('note-2');
    const initial = createEditorState(
      project,
      deepFreeze(session({ selection: [secondId, firstId] })),
    );
    const inserted = note({
      id: brandedId('add-affected-new'),
      start: brandedTick(900),
    });
    const command = deepFreeze({
      type: 'insert-notes' as const,
      notes: [inserted],
    });
    const patch = deepFreeze({ selection: 'add-affected' as const });
    const committed = commitEdit(initial, command, patch);

    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.value.session.selection).toEqual([
      secondId,
      firstId,
      inserted.id,
    ]);
    expect(undo(committed.value).session.selection).toEqual([
      secondId,
      firstId,
    ]);
    expect(redo(undo(committed.value)).session.selection).toEqual([
      secondId,
      firstId,
      inserted.id,
    ]);
    expect(command).toEqual({ type: 'insert-notes', notes: [inserted] });
    expect(patch).toEqual({ selection: 'add-affected' });

    const duplicate = deepFreeze({
      type: 'insert-notes' as const,
      notes: [note({ id: brandedId('duplicate-note-1') })],
    });
    const priorSelection = createEditorState(
      project,
      deepFreeze(session({ selection: [secondId] })),
    );
    const duplicateCommit = commitEdit(priorSelection, duplicate, patch);
    expect(
      duplicateCommit.ok && duplicateCommit.value.session.selection,
    ).toEqual([secondId, firstId]);

    const alreadySelected = createEditorState(
      project,
      deepFreeze(session({ selection: [firstId] })),
    );
    const deduplicated = commitEdit(alreadySelected, duplicate, patch);
    expect(deduplicated.ok && deduplicated.value.session.selection).toEqual([
      firstId,
    ]);
  });

  test('set-tracks rejects invalid changes atomically', () => {
    const project = deepFreeze(createProject());
    const original = project.tracks[0]!;
    const replacement: Track = {
      id: 'replacement' as TrackId,
      name: 'Replacement',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const invalidTracks: readonly (readonly Track[])[] = [
      [],
      [original, original],
      [replacement],
      [original],
      [{ ...original, midiChannel: 16 }],
      [{ ...original, color: null } as unknown as Track],
    ];
    const deletedIds = [[], [], [], [original.id], [], []] as const;

    invalidTracks.forEach((tracks, index) => {
      const result = applyEdit(
        project,
        deepFreeze({
          type: 'set-tracks',
          tracks,
          deletedIds: deletedIds[index] ?? [],
        }),
      );
      expect(result).toMatchObject({
        ok: false,
        error: { code: 'InvalidTrack' },
      });
      if (!result.ok) expect(result.error).not.toHaveProperty('noteId');
    });

    const unknownDelete = applyEdit(
      project,
      deepFreeze({
        type: 'set-tracks',
        tracks: [original],
        deletedIds: ['missing' as TrackId],
      }),
    );
    expect(unknownDelete).toMatchObject({
      ok: false,
      error: { code: 'InvalidTrack' },
    });
  });

  test('allows changing another track in a project with an empty track name', () => {
    const firstTrack = { ...createProject().tracks[0]!, name: '' };
    const secondTrack: Track = {
      id: 'track-2' as TrackId,
      name: 'Track 2',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [],
    };
    const project = deepFreeze(
      createProject({ tracks: [firstTrack, secondTrack] }),
    );
    const result = applyEdit(
      project,
      deepFreeze({
        type: 'set-tracks',
        tracks: [project.tracks[0]!, { ...project.tracks[1]!, midiChannel: 2 }],
        deletedIds: [],
      }),
    );

    expect(result).toMatchObject({ ok: true, value: { changed: true } });
    if (result.ok) {
      expect(result.value.project.tracks[0]?.name).toBe('');
      expect(result.value.project.tracks[1]?.midiChannel).toBe(2);
    }
  });

  test('set-tracks removes deleted-track notes without changing frozen input', () => {
    const project = deepFreeze(createProject());
    const input = deepFreeze({
      type: 'set-tracks' as const,
      tracks: [
        {
          id: 'replacement' as TrackId,
          name: 'Replacement',
          midiChannel: 1,
          color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
          passthrough: [],
        },
      ],
      deletedIds: [project.tracks[0]!.id],
    });
    const before = structuredClone(input);
    const result = applyEdit(project, input);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.changed).toBe(true);
      expect(result.value.project.tracks).toEqual(input.tracks);
      expect(result.value.project.notes).toEqual([]);
      expect(result.value.affectedIds).toEqual([]);
    }
    expect(input).toEqual(before);
    expect(project.tracks).toHaveLength(1);
    expect(project.notes).toHaveLength(1);
  });

  test('deleting a track removes its passthrough events and Undo restores them', () => {
    const base = createProject();
    const second: Track = {
      id: 'track-2' as TrackId,
      name: 'Second',
      midiChannel: 1,
      color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
      passthrough: [
        {
          tick: brandedTick(120),
          event: { type: 'programChange', channel: 1, programNumber: 40 },
        },
      ],
    };
    const project = deepFreeze(
      createProject({ tracks: [...base.tracks, second] }),
    );
    const state = createEditorState(project, session());
    const deleted = commitEdit(
      state,
      deepFreeze({
        type: 'set-tracks',
        tracks: [project.tracks[0]!],
        deletedIds: [second.id],
      }),
      {},
    );

    expect(deleted.ok).toBe(true);
    if (!deleted.ok) return;
    expect(deleted.value.project.tracks).toEqual([project.tracks[0]]);
    const restored = undo(deleted.value);
    expect(restored.project.tracks).toEqual(project.tracks);
    expect(restored.project.tracks[1]?.passthrough).toEqual(second.passthrough);
  });

  test('set-tracks reports identical track content as unchanged', () => {
    const project = deepFreeze(createProject());
    const result = applyEdit(
      project,
      deepFreeze({
        type: 'set-tracks',
        tracks: [...project.tracks],
        deletedIds: [],
      }),
    );

    expect(result).toEqual({
      ok: true,
      value: { project, changed: false, affectedIds: [] },
    });
  });

  test('set-tracks owns a normalized color and treats equivalent hues as unchanged', () => {
    const project = deepFreeze(
      createProject({
        tracks: [
          {
            ...createProject().tracks[0]!,
            color: { l: 0.5, c: 0.2, h: 0, alpha: 1 },
          },
        ],
      }),
    );
    const equivalent = deepFreeze({
      ...project.tracks[0]!,
      color: { l: 0.5, c: 0.2, h: 360, alpha: 1 },
    });
    const unchanged = applyEdit(
      project,
      deepFreeze({
        type: 'set-tracks',
        tracks: [equivalent],
        deletedIds: [],
      }),
    );
    expect(unchanged).toMatchObject({
      ok: true,
      value: { project, changed: false },
    });

    const replacement = deepFreeze({
      ...project.tracks[0]!,
      color: { l: 0.7, c: 0.25, h: -30, alpha: 0.8 },
    });
    const changed = applyEdit(
      project,
      deepFreeze({
        type: 'set-tracks',
        tracks: [replacement],
        deletedIds: [],
      }),
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    const ownedColor = changed.value.project.tracks[0]?.color;
    expect(ownedColor).toEqual({ l: 0.7, c: 0.25, h: 330, alpha: 0.8 });
    expect(ownedColor).not.toBe(replacement.color);
    expect(Object.isFrozen(ownedColor)).toBe(true);
  });

  test('set-tracks detects passthrough changes and keeps the supplied array', () => {
    const project = deepFreeze(createProject());
    const passthrough = [
      {
        tick: brandedTick(24),
        event: { type: 'marker', text: 'kept' },
      },
    ];
    const result = applyEdit(
      project,
      deepFreeze({
        type: 'set-tracks',
        tracks: [{ ...project.tracks[0]!, passthrough }],
        deletedIds: [],
      }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.changed).toBe(true);
    expect(result.value.project.tracks[0]?.passthrough).toEqual(passthrough);
    expect(result.value.project.tracks[0]?.passthrough).toBe(passthrough);
  });

  test('sets validated time maps without moving notes', () => {
    const project = deepFreeze(createProject());
    const noteBefore = project.notes[0]!;
    const tempo = applyEdit(
      project,
      deepFreeze({
        type: 'set-tempo-map',
        tempoMap: [
          ...project.tempoMap,
          { at: brandedTick(1920), microsecondsPerQuarter: 400_000 },
        ],
      }),
    );
    const meter = applyEdit(
      project,
      deepFreeze({
        type: 'set-meter-map',
        meterMap: [
          ...project.meterMap,
          { at: brandedTick(3840), numerator: 3, denominator: 4 },
        ],
      }),
    );

    expect(tempo).toMatchObject({
      ok: true,
      value: {
        changed: true,
        affectedIds: [],
        project: {
          tempoMap: [
            { at: 0, microsecondsPerQuarter: 500_000 },
            { at: 1920, microsecondsPerQuarter: 400_000 },
          ],
        },
      },
    });
    expect(meter).toMatchObject({
      ok: true,
      value: {
        changed: true,
        affectedIds: [],
        project: {
          meterMap: [
            { at: 0, numerator: 4, denominator: 4 },
            { at: 3840, numerator: 3, denominator: 4 },
          ],
        },
      },
    });
    expect(tempo.ok && tempo.value.project.notes[0]).toEqual(noteBefore);
    expect(meter.ok && meter.value.project.notes[0]).toEqual(noteBefore);
  });

  test('rejects invalid time maps atomically and reports identical maps unchanged', () => {
    const project = deepFreeze(createProject());
    const invalidTempo = applyEdit(
      project,
      deepFreeze({
        type: 'set-tempo-map',
        tempoMap: [
          ...project.tempoMap,
          { at: brandedTick(1920), microsecondsPerQuarter: 0 },
        ],
      }),
    );
    const invalidMeter = applyEdit(
      project,
      deepFreeze({
        type: 'set-meter-map',
        meterMap: [
          ...project.meterMap,
          { at: brandedTick(1920), numerator: 3, denominator: 3 },
        ],
      }),
    );
    const unchangedTempo = applyEdit(
      project,
      deepFreeze({ type: 'set-tempo-map', tempoMap: project.tempoMap }),
    );
    const unchangedMeter = applyEdit(
      project,
      deepFreeze({ type: 'set-meter-map', meterMap: project.meterMap }),
    );

    expect(invalidTempo).toMatchObject({
      ok: false,
      error: { code: 'InvalidTimeMap' },
    });
    expect(invalidMeter).toMatchObject({
      ok: false,
      error: { code: 'InvalidTimeMap' },
    });
    expect(unchangedTempo).toEqual({
      ok: true,
      value: { project, changed: false, affectedIds: [] },
    });
    expect(unchangedMeter).toEqual({
      ok: true,
      value: { project, changed: false, affectedIds: [] },
    });
  });

  test('replaces scale maps atomically, including explicit defaults', () => {
    const project = deepFreeze(createProject({ scaleMap: [] }));
    const explicitDefault: readonly ScalePoint[] = deepFreeze([
      { at: brandedTick(0), scale: { fifths: 0, mode: 'major' } },
    ]);
    const added = applyEdit(
      project,
      deepFreeze({ type: 'set-scale-map', scaleMap: explicitDefault }),
    );
    expect(added).toMatchObject({
      ok: true,
      value: {
        changed: true,
        affectedIds: [],
        project: { scaleMap: explicitDefault },
      },
    });
    if (!added.ok) return;

    const replacedMap: readonly ScalePoint[] = deepFreeze([
      { at: brandedTick(0), scale: { fifths: 1, mode: 'minor' } },
      { at: brandedTick(480), scale: { fifths: -2, mode: 'major' } },
    ]);
    const replaced = applyEdit(
      added.value.project,
      deepFreeze({ type: 'set-scale-map', scaleMap: replacedMap }),
    );
    expect(replaced).toMatchObject({
      ok: true,
      value: {
        changed: true,
        affectedIds: [],
        project: { scaleMap: replacedMap },
      },
    });
    if (!replaced.ok) return;

    const deleted = applyEdit(
      replaced.value.project,
      deepFreeze({ type: 'set-scale-map', scaleMap: [] }),
    );
    expect(deleted).toMatchObject({
      ok: true,
      value: { changed: true, affectedIds: [], project: { scaleMap: [] } },
    });
    expect(project.scaleMap).toEqual([]);
  });

  test('rejects invalid scale maps unchanged and compares explicit event values', () => {
    const project = deepFreeze(createProject({ scaleMap: [] }));
    const invalid = applyEdit(
      project,
      deepFreeze({
        type: 'set-scale-map',
        scaleMap: [
          { at: brandedTick(480), scale: { fifths: 0, mode: 'major' } },
          { at: brandedTick(480), scale: { fifths: 1, mode: 'major' } },
        ],
      }),
    );
    const explicitDefault = deepFreeze({
      type: 'set-scale-map' as const,
      scaleMap: [
        { at: brandedTick(0), scale: { fifths: 0, mode: 'major' as const } },
      ],
    });
    const addedDefault = applyEdit(project, explicitDefault);
    const sameContent = addedDefault.ok
      ? applyEdit(
          addedDefault.value.project,
          deepFreeze({ ...explicitDefault }),
        )
      : addedDefault;

    expect(invalid).toMatchObject({
      ok: false,
      error: { code: 'InvalidTimeMap', message: '変化点が不正です。' },
    });
    expect(project.scaleMap).toEqual([]);
    expect(addedDefault).toMatchObject({
      ok: true,
      value: {
        changed: true,
        project: { scaleMap: explicitDefault.scaleMap },
      },
    });
    expect(sameContent).toEqual({
      ok: true,
      value: {
        project: addedDefault.ok ? addedDefault.value.project : project,
        changed: false,
        affectedIds: [],
      },
    });
  });

  test('commits scale changes without changing notes or session and restores empty maps', () => {
    const project = deepFreeze(createProject({ scaleMap: [] }));
    const initialSession = deepFreeze(session());
    const initial = createEditorState(project, initialSession);
    const scaleMap: readonly ScalePoint[] = deepFreeze([
      { at: brandedTick(0), scale: { fifths: 0, mode: 'major' } },
      { at: brandedTick(777), scale: { fifths: 3, mode: 'minor' } },
    ]);
    const command = deepFreeze({ type: 'set-scale-map' as const, scaleMap });
    const committed = commitEdit(initial, command, deepFreeze({}));
    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.value.history.past).toHaveLength(1);
    expect(committed.value.project.scaleMap).toEqual(scaleMap);
    expect(committed.value.project.notes).toBe(project.notes);
    expect(committed.value.session).toEqual(initialSession);

    const unchanged = commitEdit(committed.value, command, deepFreeze({}));
    expect(unchanged.ok).toBe(true);
    if (unchanged.ok) {
      expect(unchanged.value).toBe(committed.value);
      expect(unchanged.value.history.past).toHaveLength(1);
    }

    const restored = undo(committed.value);
    expect(restored.project.scaleMap).toEqual([]);
    expect(restored.project.notes).toBe(project.notes);
    expect(restored.session).toEqual(initialSession);
    expect(canRedo(restored)).toBe(true);
    const replayed = redo(restored);
    expect(replayed.project.scaleMap).toEqual(scaleMap);
    expect(replayed.project.notes).toBe(project.notes);
    expect(replayed.session).toEqual(initialSession);
  });

  test('commitEdit applies explicit, affected, and preserved timeline selections', () => {
    const project = deepFreeze(
      createProject({
        tempoMap: [
          { at: brandedTick(0), microsecondsPerQuarter: 500_000 },
          { at: brandedTick(120), microsecondsPerQuarter: 400_000 },
          { at: brandedTick(240), microsecondsPerQuarter: 600_000 },
        ],
      }),
    );
    const initial = createEditorState(
      project,
      deepFreeze(session({ timelineSelection: [timelinePoint('tempo', 120)] })),
    );
    const explicit = commitEdit(
      initial,
      deepFreeze({ type: 'set-tempo-map', tempoMap: project.tempoMap }),
      deepFreeze({
        selection: [],
        timelineSelection: [timelinePoint('tempo', 240)],
      }),
    );
    const affected = commitEdit(
      initial,
      deepFreeze({
        type: 'insert-notes',
        notes: [note({ id: brandedId('timeline-affected-note') })],
      }),
      deepFreeze({ selection: 'affected' }),
    );
    const preserved = commitEdit(
      initial,
      deepFreeze({
        type: 'insert-notes',
        notes: [note({ id: brandedId('timeline-preserved-note') })],
      }),
      deepFreeze({ selection: 'add-affected' }),
    );

    expect(explicit.ok && explicit.value.session.timelineSelection).toEqual([
      timelinePoint('tempo', 240),
    ]);
    expect(affected.ok && affected.value.session.timelineSelection).toEqual([]);
    expect(preserved.ok && preserved.value.session.timelineSelection).toEqual([
      timelinePoint('tempo', 120),
    ]);
  });

  test('commitEdit removes timeline references deleted by a time-map edit', () => {
    const project = deepFreeze(
      createProject({
        tempoMap: [
          { at: brandedTick(0), microsecondsPerQuarter: 500_000 },
          { at: brandedTick(120), microsecondsPerQuarter: 400_000 },
        ],
      }),
    );
    const initial = createEditorState(
      project,
      deepFreeze(session({ timelineSelection: [timelinePoint('tempo', 120)] })),
    );
    const committed = commitEdit(
      initial,
      deepFreeze({
        type: 'set-tempo-map',
        tempoMap: [project.tempoMap[0]!],
      }),
      deepFreeze({}),
    );

    expect(committed.ok && committed.value.session.timelineSelection).toEqual(
      [],
    );
  });

  test('undo and redo restore timeline selection before and after the edit', () => {
    const project = deepFreeze(createProject());
    const before = timelinePoint('tempo', 0);
    const after = timelinePoint('meter', 120);
    const initial = createEditorState(
      project,
      deepFreeze(session({ timelineSelection: [before] })),
    );
    const committed = commitEdit(
      initial,
      deepFreeze({
        type: 'set-meter-map',
        meterMap: [
          ...project.meterMap,
          { at: brandedTick(120), numerator: 3, denominator: 4 },
        ],
      }),
      deepFreeze({ timelineSelection: [after] }),
    );

    expect(committed.ok).toBe(true);
    if (!committed.ok) return;
    expect(committed.value.session.timelineSelection).toEqual([after]);
    expect(undo(committed.value).session.timelineSelection).toEqual([before]);
    expect(redo(undo(committed.value)).session.timelineSelection).toEqual([
      after,
    ]);
  });

  test('a selection-only commit does not add edit history', () => {
    const project = deepFreeze(createProject());
    const initial = createEditorState(
      project,
      deepFreeze(session({ timelineSelection: [timelinePoint('tempo', 0)] })),
    );
    const selected = commitEdit(
      initial,
      deepFreeze({ type: 'set-tempo-map', tempoMap: project.tempoMap }),
      deepFreeze({ timelineSelection: [timelinePoint('meter', 0)] }),
    );

    expect(selected.ok).toBe(true);
    if (!selected.ok) return;
    expect(selected.value.session.timelineSelection).toEqual([
      timelinePoint('meter', 0),
    ]);
    expect(selected.value.history).toBe(initial.history);
    expect(canUndo(selected.value)).toBe(false);
  });

  test('applies scale-map commands inside a compound edit', () => {
    const project = deepFreeze(createProject({ scaleMap: [] }));
    const scaleMap: readonly ScalePoint[] = deepFreeze([
      { at: brandedTick(321), scale: { fifths: -3, mode: 'minor' } },
    ]);
    const result = applyEdit(
      project,
      deepFreeze({
        type: 'compound',
        commands: [{ type: 'set-scale-map', scaleMap }],
      }),
    );

    expect(result).toMatchObject({
      ok: true,
      value: { changed: true, project: { scaleMap }, affectedIds: [] },
    });
    expect(project.scaleMap).toEqual([]);
  });
});
