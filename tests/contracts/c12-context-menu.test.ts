import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import type { EditorController } from '../../src/application/interaction';
import type { AudioPort, TimerPort } from '../../src/ports';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type { Note, Project, Tick, TickDuration } from '../../src/core/model';
import { dispatchEditorIntent } from '../fixtures/editor-intent';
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
  UNUSED_MIDI_ENCODER,
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
} from '../fixtures/project-file';

const SIZE = Object.freeze({ width: 1100, height: 640 });
const TIMER_PORT: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
  onFrame: () => () => undefined,
});

function projectWithNotes(): Project {
  const project = createDefaultProject();
  const trackId = project.tracks[0]?.id;
  if (trackId === undefined)
    throw new Error('context menu fixture has no track');
  const makeNote = (id: string, start: number): Note => ({
    id: id as Note['id'],
    trackId,
    pitch: { basisId: project.space.basis.id, coord: { u: 0, v: 0 } },
    start: start as Tick,
    duration: 240 as TickDuration,
    velocity: 96 as Note['velocity'],
  });
  return deepFreeze({
    ...project,
    notes: [makeNote('context-note-a', 0), makeNote('context-note-b', 480)],
  });
}

function runtime(selection: readonly string[] = []): EditorController {
  const project = projectWithNotes();
  const time = makeAudioSeconds(0);
  if (!time.ok) throw new Error('zero is a valid audio time');
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: {
      ...createDefaultSession(project),
      selection: selection as Note['id'][],
    },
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
    now: () => time.value,
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
  return createEditor(initial, {
    nextNoteId: () => 'context-created-note',
    nextTrackId: () => 'context-created-track',
    nextRunId: () => 'context-run',
    audio,
    timers: TIMER_PORT,
    autosave: NOOP_AUTOSAVE_PORT,
    files: DEFAULT_TEST_FILE_PORT,
    decodeMidi: () => ({
      ok: false,
      error: { code: 'InvalidFile', message: 'unused decoder' },
    }),
    decodeProject: UNUSED_PROJECT_DECODER,
    encodeProject: UNUSED_PROJECT_ENCODER,
    encodeMidi: UNUSED_MIDI_ENCODER,
    config: NOOP_CONFIG_STORAGE,
    midiInput: NOOP_MIDI_INPUT_PORT,
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
  });
}

function noteCenter(editor: EditorController, id: string) {
  const note = editor
    .getSnapshot()
    .scene.roll.notes.find((item) => item.id === id);
  if (note === undefined) throw new Error('context menu note is not visible');
  return {
    x: note.rect.x + note.rect.width / 2,
    y: note.rect.y + note.rect.height / 2,
  };
}

describe('C12 context menu selection', () => {
  test('selects an editable unselected note before opening the menu and keeps selection on background', () => {
    const editor = runtime(['context-note-b']);
    const note = noteCenter(editor, 'context-note-a');
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: note,
      pointerId: 1,
      button: 'right',
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: note,
      pointerId: 1,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'context-note-a',
    ]);
    expect(editor.getSnapshot().contextMenu?.targetId).toBe('context-note-a');
    expect(editor.getSnapshot().contextMenu?.point).not.toBe(note);
    expect(Object.isFrozen(editor.getSnapshot().contextMenu?.point)).toBe(true);

    const roll = editor.getSnapshot().scene.geometry.layout.roll;
    const background = { x: roll.x + roll.width - 8, y: note.y };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: background,
      pointerId: 2,
      button: 'right',
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: background,
      pointerId: 2,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'context-note-a',
    ]);
    expect(editor.getSnapshot().contextMenu?.targetId).toBeNull();
    editor.dispose();
  });

  test('keeps a selected note selection unchanged when its menu is opened', () => {
    const editor = runtime(['context-note-a', 'context-note-b']);
    const point = noteCenter(editor, 'context-note-a');
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 3,
      button: 'right',
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 3,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'context-note-a',
      'context-note-b',
    ]);
    expect(editor.getSnapshot().contextMenu?.targetId).toBe('context-note-a');
    editor.dispose();
  });
});
