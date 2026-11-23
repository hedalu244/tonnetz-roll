import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import {
  createDefaultProject,
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import { makeAudioSeconds, makeNoteId, ok } from '../../src/core/model';
import type {
  Note,
  NoteId,
  Project,
  Track,
  TrackId,
} from '../../src/core/model';
import type { EditorController } from '../../src/application/interaction';
import {
  dispatchEditorIntent,
  type EditorIntentInput,
} from '../fixtures/editor-intent';
import type { AudioPort, TimerPort } from '../../src/ports';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import { deepFreeze } from '../fixtures/project';
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_THEME_PRESETS,
  NOOP_CONFIG_STORAGE,
} from '../fixtures/settings';
import {
  DEFAULT_TEST_FILE_PORT,
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
  UNUSED_MIDI_ENCODER,
} from '../fixtures/project-file';

const SIZE = Object.freeze({ width: 1100, height: 640 });
const TRACK_ONE = 'track-1' as TrackId;
const TRACK_TWO = 'track-2' as TrackId;
const TRACK_THREE = 'track-3' as TrackId;
const DRUMS = 'drums' as TrackId;

function noteId(value: string): NoteId {
  const result = makeNoteId(value);
  if (!result.ok) throw new Error('fixture note ID is invalid');
  return result.value;
}

function track(id: TrackId, midiChannel = 0): Track {
  return {
    id,
    name: String(id),
    midiChannel,
    color: { l: 0.72, c: 0.17, h: 145, alpha: 1 },
    passthrough: [],
  };
}

function projectWithTracks(): Project {
  const base = createDefaultProject();
  const tracks = [
    track(TRACK_ONE),
    track(TRACK_TWO, 1),
    track(TRACK_THREE, 2),
    track(DRUMS, 9),
  ];
  const note = (id: string, trackId: TrackId, start: number): Note => ({
    id: noteId(id),
    trackId,
    pitch: {
      basisId: base.space.basis.id,
      coord: { u: 0, v: 0 },
    },
    start: start as Note['start'],
    duration: 240 as Note['duration'],
    velocity: 96 as Note['velocity'],
  });
  return deepFreeze({
    ...base,
    tracks,
    notes: [
      note('one-note', TRACK_ONE, 0),
      note('two-note', TRACK_TWO, 480),
      note('three-note', TRACK_THREE, 960),
    ],
  });
}

function editorFor(project = projectWithTracks()): EditorController {
  let id = 0;
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: createDefaultSession(project),
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition: DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: SIZE,
    config: DEFAULT_APP_CONFIG,
    initialNotices: [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
  });
  const audio: AudioPort = {
    ensureReady: async () => ok(undefined),
    now: () => {
      const result = makeAudioSeconds(0);
      if (!result.ok) throw new Error('zero is a valid audio time');
      return result.value;
    },
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
  const timers: TimerPort = {
    every: () => () => undefined,
    after: () => () => undefined,
    onFrame: () => () => undefined,
  };
  return createEditor(initial, {
    nextNoteId: () => `inserted-${++id}`,
    nextTrackId: () => `added-track-${++id}`,
    nextRunId: () => 'tracks-run',
    audio,
    timers,
    autosave: NOOP_AUTOSAVE_PORT,
    files: DEFAULT_TEST_FILE_PORT,
    decodeMidi: () => ({
      ok: false,
      error: { code: 'InvalidFile', message: 'unused' },
    }),
    decodeProject: UNUSED_PROJECT_DECODER,
    encodeProject: UNUSED_PROJECT_ENCODER,
    encodeMidi: UNUSED_MIDI_ENCODER,
    config: NOOP_CONFIG_STORAGE,
    midiInput: NOOP_MIDI_INPUT_PORT,
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
  });
}

function dispatch(editor: EditorController, intent: EditorIntentInput): void {
  dispatchEditorIntent(editor, intent);
}

function notePoint(editor: EditorController, id: string) {
  const note = editor
    .getSnapshot()
    .scene.roll.notes.find((candidate) => candidate.id === id);
  if (note === undefined) throw new Error(`note ${id} is not visible`);
  return {
    x: note.rect.x + note.rect.width / 2,
    y: note.rect.y + note.rect.height / 2,
  };
}

function clickRoll(
  editor: EditorController,
  point: Readonly<{ x: number; y: number }>,
) {
  dispatch(editor, { type: 'pointer-down', area: 'roll', point, pointerId: 1 });
  dispatch(editor, { type: 'pointer-up', point, pointerId: 1 });
}

describe('C12 tracks', () => {
  test('pressing a locked non-target note inputs on the edit target', () => {
    const editor = editorFor();
    const point = notePoint(editor, 'two-note');

    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 1,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, { type: 'pointer-up', point, pointerId: 1 });

    const inserted = editor
      .getSnapshot()
      .editor.project.notes.find(({ id }) => id === 'inserted-1');
    expect(inserted?.trackId).toBe(TRACK_ONE);
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(TRACK_ONE);
    editor.dispose();
  });

  test('unlocking permits selection; locking, hiding, and changing target prune it', () => {
    const editor = editorFor();
    const point = notePoint(editor, 'two-note');
    dispatch(editor, {
      type: 'set-track-view',
      trackId: TRACK_TWO,
      changes: { locked: false },
    });
    expect(editor.getSnapshot().trackRows[1]?.visible).toBe(true);
    clickRoll(editor, point);
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      noteId('two-note'),
    ]);

    dispatch(editor, {
      type: 'set-track-view',
      trackId: TRACK_TWO,
      changes: { locked: true },
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    dispatch(editor, {
      type: 'set-track-view',
      trackId: TRACK_TWO,
      changes: { locked: false },
    });
    clickRoll(editor, point);
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      noteId('two-note'),
    ]);
    dispatch(editor, {
      type: 'set-track-view',
      trackId: TRACK_TWO,
      changes: { visible: false },
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(
      editor.getSnapshot().scene.roll.notes.some(({ id }) => id === 'two-note'),
    ).toBe(false);

    dispatch(editor, { type: 'set-edit-track', trackId: TRACK_TWO });
    expect(
      editor.getSnapshot().scene.roll.notes.some(({ id }) => id === 'two-note'),
    ).toBe(true);
    expect(
      editor.getSnapshot().scene.roll.notes.find(({ id }) => id === 'two-note')
        ?.editable,
    ).toBe(true);
    clickRoll(editor, notePoint(editor, 'two-note'));
    dispatch(editor, { type: 'set-edit-track', trackId: TRACK_ONE });
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    editor.dispose();
  });

  test('show-only, show-all, and exclusive solo do not add history', () => {
    const editor = editorFor();
    const history = editor.getSnapshot().editor.history;
    dispatch(editor, { type: 'show-only-track', trackId: TRACK_TWO });
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(TRACK_TWO);
    expect(
      editor.getSnapshot().trackRows.map(({ visible }) => visible),
    ).toEqual([false, true, false, false]);
    dispatch(editor, { type: 'show-all-tracks' });
    expect(
      editor.getSnapshot().trackRows.map(({ visible }) => visible),
    ).toEqual([true, true, true, true]);

    dispatch(editor, { type: 'set-track-solo-exclusive', trackId: TRACK_TWO });
    expect(editor.getSnapshot().trackRows.map(({ soloed }) => soloed)).toEqual([
      false,
      true,
      false,
      false,
    ]);
    dispatch(editor, { type: 'set-track-solo-exclusive', trackId: TRACK_TWO });
    expect(editor.getSnapshot().trackRows.map(({ soloed }) => soloed)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(editor.getSnapshot().editor.history).toBe(history);
    editor.dispose();
  });

  test('ignores percussion intents and cycles pitched tracks with bounded shortcuts', () => {
    const editor = editorFor();
    const history = editor.getSnapshot().editor.history;
    dispatch(editor, { type: 'set-edit-track', trackId: DRUMS });
    dispatch(editor, {
      type: 'set-track-view',
      trackId: DRUMS,
      changes: { muted: true, locked: false },
    });
    dispatch(editor, { type: 'set-track-solo-exclusive', trackId: DRUMS });
    dispatch(editor, { type: 'show-only-track', trackId: DRUMS });
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(TRACK_ONE);
    expect(editor.getSnapshot().trackRows[3]).toMatchObject({
      visible: true,
      locked: true,
      muted: false,
      soloed: false,
    });

    dispatch(editor, { type: 'shortcut', command: 'previous-edit-track' });
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(TRACK_ONE);
    dispatch(editor, { type: 'shortcut', command: 'next-edit-track' });
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(TRACK_TWO);
    dispatch(editor, { type: 'shortcut', command: 'next-edit-track' });
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(TRACK_THREE);
    dispatch(editor, { type: 'shortcut', command: 'next-edit-track' });
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(TRACK_THREE);
    dispatch(editor, { type: 'shortcut', command: 'previous-edit-track' });
    expect(editor.getSnapshot().editor.session.editTrackId).toBe(TRACK_TWO);
    dispatch(editor, { type: 'shortcut', command: 'toggle-edit-track-mute' });
    expect(editor.getSnapshot().trackRows[1]?.muted).toBe(true);
    dispatch(editor, { type: 'shortcut', command: 'toggle-edit-track-solo' });
    expect(editor.getSnapshot().trackRows[1]?.soloed).toBe(true);
    expect(editor.getSnapshot().editor.history).toBe(history);
    editor.dispose();
  });

  test('undo filters a restored selection through the current track locks', () => {
    const editor = editorFor();
    dispatch(editor, {
      type: 'set-track-view',
      trackId: TRACK_TWO,
      changes: { locked: false },
    });
    clickRoll(editor, notePoint(editor, 'two-note'));
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      noteId('two-note'),
    ]);

    clickRoll(editor, notePoint(editor, 'three-note'));
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    dispatch(editor, {
      type: 'set-track-view',
      trackId: TRACK_TWO,
      changes: { locked: true },
    });
    dispatch(editor, { type: 'shortcut', command: 'undo' });

    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(3);
    editor.dispose();
  });
});
