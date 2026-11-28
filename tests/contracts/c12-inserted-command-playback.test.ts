import { describe, expect, test } from 'vitest';
import { createDefaultSession } from '../../src/composition/defaults';
import {
  makeAudioSeconds,
  makeMidiNote,
  makeVelocity,
} from '../../src/core/model';
import type { NoteId, Tick, TickDuration } from '../../src/core/model';
import type { MidiInputEvent } from '../../src/ports';
import {
  createRuntime,
  dispatch,
  FakeMidiInputPort,
} from '../fixtures/c12-runtime';
import { createProject, deepFreeze } from '../fixtures/project';

function midiEvent(
  type: 'note-on' | 'note-off',
  noteNumber: number,
): MidiInputEvent {
  const note = makeMidiNote(noteNumber);
  const velocity = makeVelocity(96);
  const receivedAt = makeAudioSeconds(type === 'note-on' ? 1 : 2);
  if (!note.ok || !velocity.ok || !receivedAt.ok)
    throw new Error('valid MIDI fixture');
  return type === 'note-on'
    ? {
        type,
        deviceId: 'device-a',
        channel: 0,
        note: note.value,
        velocity: velocity.value,
        receivedAt: receivedAt.value,
      }
    : {
        type,
        deviceId: 'device-a',
        channel: 0,
        note: note.value,
        receivedAt: receivedAt.value,
      };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

async function connect(
  midi: FakeMidiInputPort,
  editor: ReturnType<typeof createRuntime>,
): Promise<void> {
  dispatch(editor, { type: 'refresh-midi-devices' });
  await flush();
  dispatch(editor, { type: 'connect-midi-device', deviceId: 'device-a' });
  await flush();
}

async function playingEditor(editHead = 0) {
  const base = createProject();
  const project = deepFreeze({
    ...base,
    notes: base.notes.map((note) => ({
      ...note,
      duration: 3840 as TickDuration,
    })),
  });
  const session = deepFreeze({
    ...createDefaultSession(project),
    editHead: editHead as Tick,
    playFromInsertedNotes: true,
    seekPlaybackOnHeadMove: false,
    headAfterInsert: 'drag-end' as const,
  });
  const midi = new FakeMidiInputPort();
  const editor = createRuntime({ project, session }, undefined, {
    midiInput: midi,
  });
  await connect(midi, editor);
  dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
  await flush();
  return { editor, midi };
}

describe('C12 inserted command playback', () => {
  test('seeks once after all keys of a step-input chord are released and preserves the edit head rule', async () => {
    const { editor, midi } = await playingEditor();
    const before = editor.getSnapshot();
    const originalProject = before.editor.project;
    const initialX = before.scene.playHeadX;
    midi.emit(deepFreeze(midiEvent('note-on', 60)));
    midi.emit(deepFreeze(midiEvent('note-on', 64)));
    midi.emit(deepFreeze(midiEvent('note-off', 60)));
    midi.emit(deepFreeze(midiEvent('note-off', 64)));
    await flush();
    const afterFirstChord = editor.getSnapshot();
    const firstChordHead = afterFirstChord.scene.playHeadX;
    midi.emit(deepFreeze(midiEvent('note-on', 60)));
    midi.emit(deepFreeze(midiEvent('note-on', 64)));
    midi.emit(deepFreeze(midiEvent('note-off', 60)));
    midi.emit(deepFreeze(midiEvent('note-off', 64)));
    await flush();
    const after = editor.getSnapshot();
    expect(after.editor.project.notes).toHaveLength(
      originalProject.notes.length + 4,
    );
    expect(after.editor.session.editHead).toBe(480);
    expect(initialX).not.toBeNull();
    expect(firstChordHead).toBe(initialX);
    expect(after.scene.playHeadX).not.toBe(firstChordHead);
    expect(before.editor.project).toBe(originalProject);
    editor.dispose();
  });

  test('duplicate seeks from a command-created range', async () => {
    const { editor } = await playingEditor();
    const note = editor.getSnapshot().editor.project.notes[0];
    if (note === undefined) throw new Error('fixture note is required');
    dispatch(editor, { type: 'shortcut', command: 'select-all' });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    const before = editor.getSnapshot();
    dispatch(editor, { type: 'shortcut', command: 'duplicate' });
    const after = editor.getSnapshot();
    expect(after.scene.playHeadX).not.toBe(before.scene.playHeadX);
    expect(after.editor.project).not.toBe(before.editor.project);
    editor.dispose();
  });

  test('paste seeks to its inserted range when the playback head and edit head differ', async () => {
    const { editor } = await playingEditor();
    dispatch(editor, { type: 'shortcut', command: 'select-all' });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    const initialHead = editor.getSnapshot().scene.playHeadX;
    dispatch(editor, { type: 'shortcut', command: 'head-next-bar' });
    const moved = editor.getSnapshot();
    expect(moved.editor.session.editHead).toBe(3840);
    expect(moved.scene.playHeadX).toBe(initialHead);
    const originalProject = moved.editor.project;
    dispatch(editor, { type: 'shortcut', command: 'paste' });
    const after = editor.getSnapshot();
    expect(after.editor.project).not.toBe(originalProject);
    expect(after.scene.playHeadX).not.toBe(initialHead);
    editor.dispose();
  });

  test('does not seek for a non insertion edit while the preference is enabled', async () => {
    const { editor } = await playingEditor();
    const note = editor.getSnapshot().editor.project.notes[0];
    if (note === undefined) throw new Error('fixture note is required');
    dispatch(editor, { type: 'shortcut', command: 'select-all' });
    const before = editor.getSnapshot();
    dispatch(editor, { type: 'shortcut', command: 'transpose-up' });
    expect(editor.getSnapshot().scene.playHeadX).toBe(before.scene.playHeadX);
    expect(editor.getSnapshot().editor.project).not.toBe(before.editor.project);
    editor.dispose();
  });

  test('does not seek when split creates an internal note', async () => {
    const base = createProject();
    const project = deepFreeze({
      ...base,
      notes: [
        {
          ...base.notes[0]!,
          start: 3000 as Tick,
          duration: 1500 as TickDuration,
        },
      ],
    });
    const session = deepFreeze({
      ...createDefaultSession(project),
      selection: ['note-1' as NoteId],
      playFromInsertedNotes: true,
      seekPlaybackOnHeadMove: false,
    });
    const editor = createRuntime({ project, session });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flush();
    const initialHead = editor.getSnapshot().scene.playHeadX;
    dispatch(editor, { type: 'shortcut', command: 'head-next-bar' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(3840);
    expect(editor.getSnapshot().scene.playHeadX).toBe(initialHead);
    dispatch(editor, { type: 'shortcut', command: 'split-at-head' });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
    expect(editor.getSnapshot().scene.playHeadX).toBe(initialHead);
    editor.dispose();
  });

  test('does not seek when join replaces selected notes', async () => {
    const base = createProject();
    const project = deepFreeze({
      ...base,
      notes: [
        {
          ...base.notes[0]!,
          id: 'join-a' as NoteId,
          start: 0 as Tick,
          duration: 240 as TickDuration,
        },
        {
          ...base.notes[0]!,
          id: 'join-b' as NoteId,
          start: 240 as Tick,
          duration: 240 as TickDuration,
        },
      ],
    });
    const session = deepFreeze({
      ...createDefaultSession(project),
      selection: ['join-a' as NoteId, 'join-b' as NoteId],
      playFromInsertedNotes: true,
      seekPlaybackOnHeadMove: false,
    });
    const editor = createRuntime({ project, session });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flush();
    const initialHead = editor.getSnapshot().scene.playHeadX;
    dispatch(editor, { type: 'shortcut', command: 'join-selection' });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().scene.playHeadX).toBe(initialHead);
    editor.dispose();
  });

  test('keeps recording active and does not apply inserted-note seeking to recording MIDI', async () => {
    const project = createProject();
    const session = deepFreeze({
      ...createDefaultSession(project),
      playFromInsertedNotes: true,
      seekPlaybackOnHeadMove: false,
    });
    const midi = new FakeMidiInputPort();
    const editor = createRuntime({ project, session }, undefined, {
      midiInput: midi,
    });
    await connect(midi, editor);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flush();
    dispatch(editor, { type: 'shortcut', command: 'toggle-recording' });
    expect(editor.getSnapshot().recording).toBe(true);
    const initialHead = editor.getSnapshot().scene.playHeadX;
    midi.emit(deepFreeze(midiEvent('note-on', 60)));
    midi.emit(deepFreeze(midiEvent('note-off', 60)));
    await flush();
    const after = editor.getSnapshot();
    expect(after.recording).toBe(true);
    expect(after.editor.project.notes.length).toBeGreaterThan(1);
    expect(after.scene.playHeadX).toBe(initialHead);
    editor.dispose();
  });

  test('allows paste while recording without applying inserted-note seeking', async () => {
    const project = createProject();
    const session = deepFreeze({
      ...createDefaultSession(project),
      playFromInsertedNotes: true,
      seekPlaybackOnHeadMove: false,
      followPlayback: false,
    });
    const midi = new FakeMidiInputPort();
    const editor = createRuntime({ project, session }, undefined, {
      midiInput: midi,
    });
    await connect(midi, editor);
    dispatch(editor, { type: 'shortcut', command: 'select-all' });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flush();
    const originalHead = editor.getSnapshot().scene.playHeadX;
    dispatch(editor, { type: 'shortcut', command: 'toggle-recording' });
    expect(editor.getSnapshot().recording).toBe(true);
    dispatch(editor, { type: 'shortcut', command: 'head-next-bar' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(3840);
    expect(editor.getSnapshot().scene.playHeadX).toBe(originalHead);
    dispatch(editor, { type: 'shortcut', command: 'paste' });
    const after = editor.getSnapshot();
    expect(after.recording).toBe(true);
    expect(after.editor.project.notes).toHaveLength(project.notes.length + 1);
    expect(after.scene.playHeadX).toBe(originalHead);
    editor.dispose();
  });
});
