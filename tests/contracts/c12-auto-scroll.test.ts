import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import { NOOP_MIDI_INPUT_PORT } from '../fixtures/midi-input';
import type { EditorController } from '../../src/application/interaction';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type { Note, Project, Tick, TickDuration } from '../../src/core/model';
import type { AudioPort, TimerPort } from '../../src/ports';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import { editableNoteRects } from '../../src/application/scene';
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
const NO_MODIFIERS = Object.freeze({ ctrl: false, shift: false, alt: false });

type FrameTask = { callback: () => void; active: boolean };

class ManualTimerPort implements TimerPort {
  readonly frames: FrameTask[] = [];

  every(): () => void {
    return () => undefined;
  }

  after(): () => void {
    return () => undefined;
  }

  onFrame(callback: () => void): () => void {
    const task = { callback, active: true };
    this.frames.push(task);
    return () => {
      task.active = false;
    };
  }

  fireFrames(count = 1): void {
    for (let index = 0; index < count; index += 1) {
      for (const task of [...this.frames]) if (task.active) task.callback();
    }
  }
}

function projectWithNotes(starts: readonly number[]): Project {
  const project = createDefaultProject();
  const trackId = project.tracks[0]?.id;
  if (trackId === undefined)
    throw new Error('auto-scroll fixture has no track');
  return deepFreeze({
    ...project,
    notes: starts.map((start, index): Note => ({
      id: `auto-note-${index}` as Note['id'],
      trackId,
      pitch: { basisId: project.space.basis.id, coord: { u: 0, v: 0 } },
      start: start as Tick,
      duration: 240 as TickDuration,
      velocity: 96 as Note['velocity'],
    })),
  });
}

function runtime(project: Project, timers: ManualTimerPort): EditorController {
  const time = makeAudioSeconds(0);
  if (!time.ok) throw new Error('zero is a valid audio time');
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: {
      ...createDefaultSession(project),
      snapEnabled: false,
    },
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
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
    nextNoteId: () => 'auto-created-note',
    nextTrackId: () => 'auto-created-track',
    nextRunId: () => 'auto-scroll-run',
    audio,
    timers,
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
  });
}

function noteCenter(editor: EditorController, id: string) {
  const note = editor
    .getSnapshot()
    .scene.roll.notes.find((item) => item.id === id);
  if (note === undefined) throw new Error('auto-scroll note is not visible');
  return {
    x: note.rect.x + note.rect.width / 2,
    y: note.rect.y + note.rect.height / 2,
  };
}

describe('C12 auto-scroll', () => {
  test('moves while the pointer is still and includes the scrolled distance in the edit', () => {
    const timers = new ManualTimerPort();
    const editor = runtime(projectWithNotes([240]), timers);
    const originalPoint = noteCenter(editor, 'auto-note-0');
    const original = editor.getSnapshot().editor.project.notes[0];
    if (original === undefined) throw new Error('auto-scroll note is missing');
    const roll = editor.getSnapshot().scene.geometry.layout.roll;
    const edgePoint = { x: roll.x + roll.width - 1, y: originalPoint.y };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: originalPoint,
      pointerId: 1,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: edgePoint,
      pointerId: 1,
      modifiers: NO_MODIFIERS,
    });
    expect(timers.frames).toHaveLength(1);
    timers.fireFrames(2);
    const scrollTick = editor.getSnapshot().editor.session.viewport.scrollTick;
    expect(scrollTick).toBeGreaterThan(0);
    const expectedDelta = Math.floor(
      (edgePoint.x - originalPoint.x) /
        editor.getSnapshot().scene.geometry.timeAxis.pixelsPerTick +
        scrollTick +
        0.5,
    );

    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: edgePoint,
      pointerId: 1,
      modifiers: NO_MODIFIERS,
    });
    const moved = editor.getSnapshot().editor.project.notes[0];
    expect(moved?.start).toBe(original.start + expectedDelta);
    expect(timers.frames[0]?.active).toBe(false);
    const viewport = editor.getSnapshot().editor.session.viewport;
    timers.fireFrames(2);
    expect(editor.getSnapshot().editor.session.viewport).toBe(viewport);
    editor.dispose();
  });

  test('Escape stops auto-scroll and keeps the viewport position', () => {
    const timers = new ManualTimerPort();
    const editor = runtime(projectWithNotes([240]), timers);
    const point = noteCenter(editor, 'auto-note-0');
    const roll = editor.getSnapshot().scene.geometry.layout.roll;
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 2,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: { x: roll.x + roll.width - 1, y: point.y },
      pointerId: 2,
      modifiers: NO_MODIFIERS,
    });
    timers.fireFrames();
    const viewport = editor.getSnapshot().editor.session.viewport;
    expect(viewport.scrollTick).toBeGreaterThan(0);

    dispatchEditorIntent(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().editor.session.viewport).toBe(viewport);
    expect(timers.frames[0]?.active).toBe(false);
    timers.fireFrames(2);
    expect(editor.getSnapshot().editor.session.viewport).toBe(viewport);
    editor.dispose();
  });

  test('selects notes absent from the initial visible range and does not auto-scroll input', () => {
    const timers = new ManualTimerPort();
    const editor = runtime(projectWithNotes([6000]), timers);
    const start = editor.getSnapshot().scene.geometry.layout.roll;
    expect(
      editor
        .getSnapshot()
        .scene.roll.notes.some((note) => note.id === 'auto-note-0'),
    ).toBe(false);
    const candidate = editableNoteRects({
      project: editor.getSnapshot().editor.project,
      session: editor.getSnapshot().editor.session,
      view: createDefaultViewConfig(),
      noteEditing: DEFAULT_APP_CONFIG.mouse.editing,
      midiReference: DEFAULT_MIDI_REFERENCE,
      size: SIZE,
    }).find(({ id }) => id === 'auto-note-0');
    if (candidate === undefined)
      throw new Error('auto-scroll note candidate is missing');
    const point = {
      x: start.x + start.width - 1,
      y: candidate.rect.y + candidate.rect.height / 2 - 10,
    };
    const endPoint = { x: point.x, y: point.y + 20 };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 3,
      button: 'right',
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: endPoint,
      pointerId: 3,
      modifiers: NO_MODIFIERS,
    });
    timers.fireFrames(16);
    expect(
      editor
        .getSnapshot()
        .scene.roll.notes.find((note) => note.id === 'auto-note-0')?.selected,
    ).toBe(true);
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: endPoint,
      pointerId: 3,
      modifiers: NO_MODIFIERS,
    });
    editor.dispose();

    const inputTimers = new ManualTimerPort();
    const inputEditor = runtime(projectWithNotes([]), inputTimers);
    const inputKey = inputEditor
      .getSnapshot()
      .scene.keyboard.keys.find((candidate) => candidate.midi === 60);
    if (inputKey === undefined)
      throw new Error('auto-scroll keyboard fixture is missing');
    const inputPoint = {
      x: inputKey.centerRect.x + inputKey.centerRect.width / 2,
      y: inputKey.centerY,
    };
    dispatchEditorIntent(inputEditor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: inputPoint,
      pointerId: 4,
    });
    expect(inputTimers.frames).toHaveLength(0);
    inputTimers.fireFrames(3);
    expect(inputEditor.getSnapshot().editor.session.viewport.scrollTick).toBe(
      0,
    );
    dispatchEditorIntent(inputEditor, {
      type: 'pointer-up',
      point: inputPoint,
      pointerId: 4,
      modifiers: NO_MODIFIERS,
    });
    inputEditor.dispose();
  });
});
