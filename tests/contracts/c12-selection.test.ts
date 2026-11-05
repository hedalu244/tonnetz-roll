import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import { NOOP_MIDI_INPUT_PORT } from '../fixtures/midi-input';
import type {
  EditorController,
  GestureModifiers,
} from '../../src/application/interaction';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type {
  Note,
  NoteId,
  Project,
  Tick,
  TickDuration,
  TrackId,
} from '../../src/core/model';
import { tickToX } from '../../src/core/geometry';
import type { AudioPort, TimerPort } from '../../src/ports';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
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
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
  UNUSED_MIDI_ENCODER,
} from '../fixtures/project-file';

const SIZE = Object.freeze({ width: 1100, height: 640 });
const LOCKED_TRACK = 'locked-track' as TrackId;

const NO_MODIFIERS: GestureModifiers = Object.freeze({
  ctrl: false,
  shift: false,
  alt: false,
  meta: false,
});

const TIMER_PORT: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
  onFrame: () => () => undefined,
});

function createProjectWithNotes(): Project {
  const base = createDefaultProject();
  const makeNote = (
    id: string,
    start: number,
    trackId = base.tracks[0]!.id,
  ): Note => ({
    id: id as NoteId,
    trackId,
    pitch: { basisId: base.space.basis.id, coord: { u: 0, v: 0 } },
    start: start as Tick,
    duration: 240 as TickDuration,
    velocity: 96 as Note['velocity'],
  });
  return deepFreeze({
    ...base,
    tracks: [
      ...base.tracks,
      {
        id: LOCKED_TRACK,
        name: 'Locked',
        midiChannel: 1,
        colorIndex: 1,
        color: null,
        passthrough: [],
      },
    ],
    notes: [
      makeNote('selection-first', 240),
      makeNote('selection-second', 720),
      makeNote('selection-locked', 1200, LOCKED_TRACK),
    ],
  });
}

function createRuntime(): EditorController {
  const project = createProjectWithNotes();
  const baseSession = createDefaultSession(project);
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: {
      ...baseSession,
      editHead: 900 as Tick,
      trackViews: {
        [LOCKED_TRACK]: {
          visible: true,
          locked: true,
          muted: false,
          soloed: false,
        },
      },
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
  const audioTime = makeAudioSeconds(0);
  if (!audioTime.ok) throw new Error('zero is a valid audio time');
  const audio: AudioPort = {
    ensureReady: async () => ok(undefined),
    now: () => audioTime.value,
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
  return createEditor(initial, {
    nextNoteId: () => 'unused-selection-note',
    nextTrackId: () => 'unused-selection-track',
    nextRunId: () => 'selection-run',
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
  });
}

function noteFor(editor: EditorController, id: string) {
  const note = editor
    .getSnapshot()
    .scene.roll.notes.find((candidate) => candidate.id === id);
  if (note === undefined) throw new Error(`note ${id} is not visible`);
  return note;
}

function center(
  rect: Readonly<{ x: number; y: number; width: number; height: number }>,
) {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

function clickNote(
  editor: EditorController,
  id: string,
  modifiers: GestureModifiers = NO_MODIFIERS,
): void {
  const point = center(noteFor(editor, id).rect);
  dispatchEditorIntent(editor, {
    type: 'pointer-down',
    area: 'roll',
    point,
    pointerId: 11,
    button: 'left',
    modifiers,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-up',
    point,
    pointerId: 11,
    modifiers,
  });
}

function rangeAround(
  editor: EditorController,
  id: string,
  button: 'left' | 'right',
  modifiers: GestureModifiers = NO_MODIFIERS,
): void {
  const { rect } = noteFor(editor, id);
  const start = { x: rect.x - 3, y: rect.y - 3 };
  const end = {
    x: rect.x + rect.width + 3,
    y: rect.y + rect.height + 3,
  };
  dispatchEditorIntent(editor, {
    type: 'pointer-down',
    area: 'roll',
    point: start,
    pointerId: 12,
    button,
    modifiers,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-move',
    point: end,
    pointerId: 12,
    modifiers,
  });
  dispatchEditorIntent(editor, {
    type: 'pointer-up',
    point: end,
    pointerId: 12,
    modifiers,
  });
}

describe('C12 selection runtime', () => {
  test('Ctrl-clicking the keyboard selects editable notes at that MIDI pitch and Shift adds them', () => {
    const editor = createRuntime();
    clickNote(editor, 'selection-second');
    const before = editor.getSnapshot();
    const key = before.scene.keyboard.keys.find(({ midi }) => midi === 60);
    if (key === undefined) throw new Error('MIDI 60 key is not visible');
    const point = center(key.rect);

    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 20,
      modifiers: { ...NO_MODIFIERS, ctrl: true, shift: true },
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 20,
      modifiers: { ...NO_MODIFIERS, ctrl: true, shift: true },
    });

    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
      'selection-first',
    ]);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    editor.dispose();
  });

  test('Ctrl-dragging the ruler selects time overlaps without moving the head and Escape restores selection', () => {
    const editor = createRuntime();
    clickNote(editor, 'selection-first');
    const before = editor.getSnapshot();
    const axis = before.scene.geometry.timeAxis;
    const start = {
      x: tickToX(axis, 0 as Tick),
      y: before.scene.geometry.layout.ruler.y + 4,
    };
    const end = {
      x: tickToX(axis, 1100 as Tick),
      y: start.y,
    };
    const modifiers = { ...NO_MODIFIERS, ctrl: true };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 21,
      modifiers,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 21,
      modifiers,
    });

    expect(editor.getSnapshot().scene.roll.marquee).toMatchObject({
      y: before.scene.geometry.layout.roll.y,
      height: before.scene.geometry.layout.roll.height,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
    ]);
    expect(
      editor
        .getSnapshot()
        .scene.roll.notes.filter(({ selected }) => selected)
        .map(({ id }) => id),
    ).toEqual(['selection-first', 'selection-second']);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );

    dispatchEditorIntent(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().scene.roll.marquee).toBeNull();
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
    ]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );

    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 22,
      modifiers,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 22,
      modifiers,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 22,
      modifiers,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('toggles notes with Shift and Ctrl clicks and leaves the edit head unchanged', () => {
    const editor = createRuntime();
    const initialHead = editor.getSnapshot().editor.session.editHead;
    clickNote(editor, 'selection-first');
    clickNote(editor, 'selection-second', { ...NO_MODIFIERS, shift: true });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
      'selection-second',
    ]);

    clickNote(editor, 'selection-first', { ...NO_MODIFIERS, ctrl: true });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.session.editHead).toBe(initialHead);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('Ctrl-clicking an empty cell starts a marquee without inserting a note', () => {
    const editor = createRuntime();
    const beforeNotes = editor.getSnapshot().editor.project.notes;
    const first = noteFor(editor, 'selection-first');
    const point = {
      x: first.rect.x + first.rect.width + 12,
      y: first.rect.y + first.rect.height / 2,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 13,
      button: 'left',
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 13,
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });

    expect(editor.getSnapshot().editor.project.notes).toBe(beforeNotes);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    editor.dispose();
  });

  test('right drag and Ctrl-left drag select notes while keeping changes transient until end', () => {
    const editor = createRuntime();
    clickNote(editor, 'selection-first');
    const before = editor.getSnapshot();
    const target = noteFor(editor, 'selection-second');
    const start = { x: target.rect.x - 3, y: target.rect.y - 3 };
    const end = {
      x: target.rect.x + target.rect.width + 3,
      y: target.rect.y + target.rect.height + 3,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 14,
      button: 'right',
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 14,
      modifiers: NO_MODIFIERS,
    });

    const selecting = editor.getSnapshot();
    expect(selecting.editor.session.selection).toEqual(['selection-first']);
    expect(
      selecting.scene.roll.notes.find(({ id }) => id === 'selection-second')
        ?.selected,
    ).toBe(true);
    expect(selecting.scene.roll.marquee).not.toBeNull();
    expect(selecting.editor.history.past).toHaveLength(0);
    expect(selecting.editor.session.editHead).toBe(
      before.editor.session.editHead,
    );

    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 14,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
    ]);

    const firstTarget = noteFor(editor, 'selection-first');
    const emptyPoint = {
      x: firstTarget.rect.x - 3,
      y: firstTarget.rect.y - 3,
    };
    const firstEnd = {
      x: firstTarget.rect.x + firstTarget.rect.width + 3,
      y: firstTarget.rect.y + firstTarget.rect.height + 3,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: emptyPoint,
      pointerId: 15,
      button: 'left',
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: firstEnd,
      pointerId: 15,
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: firstEnd,
      pointerId: 15,
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
    ]);
    editor.dispose();
  });

  test('right click selects its menu target without changing history or head', () => {
    const editor = createRuntime();
    clickNote(editor, 'selection-first');
    const before = editor.getSnapshot();
    const point = center(noteFor(editor, 'selection-second').rect);
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 16,
      button: 'right',
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point,
      pointerId: 16,
      modifiers: NO_MODIFIERS,
    });

    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.history).toBe(before.editor.history);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );
    editor.dispose();
  });

  test('marquee cancel restores the previous selection without history or head movement', () => {
    const editor = createRuntime();
    clickNote(editor, 'selection-first');
    const before = editor.getSnapshot();
    const target = noteFor(editor, 'selection-second');
    const start = { x: target.rect.x - 3, y: target.rect.y - 3 };
    const end = {
      x: target.rect.x + target.rect.width + 3,
      y: target.rect.y + target.rect.height + 3,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 17,
      button: 'right',
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 17,
      modifiers: NO_MODIFIERS,
    });
    expect(
      editor
        .getSnapshot()
        .scene.roll.notes.find(({ id }) => id === 'selection-second')?.selected,
    ).toBe(true);
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
    ]);

    dispatchEditorIntent(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
    ]);
    expect(editor.getSnapshot().scene.roll.marquee).toBeNull();
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    expect(editor.getSnapshot().editor.session.editHead).toBe(
      before.editor.session.editHead,
    );
    editor.dispose();
  });

  test('marquee and select-all exclude locked notes and select-all keeps project order', () => {
    const editor = createRuntime();
    const bounds = editor.getSnapshot().scene.geometry.layout.roll;
    const start = { x: bounds.x + 2, y: bounds.y + 2 };
    const end = {
      x: bounds.x + bounds.width - 2,
      y: bounds.y + bounds.height - 2,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 18,
      button: 'right',
      modifiers: NO_MODIFIERS,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 18,
      modifiers: NO_MODIFIERS,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.project.notes[2]?.id).toBe(
      'selection-locked',
    );

    dispatchEditorIntent(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    dispatchEditorIntent(editor, { type: 'shortcut', command: 'select-all' });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-first',
      'selection-second',
    ]);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('allows range selection while playback is active', async () => {
    const editor = createRuntime();
    dispatchEditorIntent(editor, {
      type: 'shortcut',
      command: 'toggle-playback',
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().playing).toBe(true);

    rangeAround(editor, 'selection-second', 'right');
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      'selection-second',
    ]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });
});
