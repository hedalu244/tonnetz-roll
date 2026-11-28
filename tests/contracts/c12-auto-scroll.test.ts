import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import type { EditorController } from '../../src/application/interaction';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
  createDefaultPitchSystem,
} from '../../src/composition/defaults';
import { makeAudioSeconds, ok } from '../../src/core/model';
import { pitchToMidi } from '../../src/core/midi';
import type { Note, Project, Tick, TickDuration } from '../../src/core/model';
import type { AudioPort, TimerPort } from '../../src/ports';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import { editableNoteRects } from '../../src/application/scene';
import { dispatchEditorIntent } from '../fixtures/editor-intent';
import { defaultResolvedTonnetzShape } from '../fixtures/tonnetz-shapes';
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
      pitch: { two: 0, three: 0 },
      start: start as Tick,
      duration: 240 as TickDuration,
      velocity: 96 as Note['velocity'],
    })),
  });
}

function runtime(
  project: Project,
  timers: ManualTimerPort,
  mouse: typeof DEFAULT_APP_CONFIG.mouse = DEFAULT_APP_CONFIG.mouse,
): EditorController {
  const time = makeAudioSeconds(0);
  if (!time.ok) throw new Error('zero is a valid audio time');
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: {
      ...createDefaultSession(project),
      velocityLaneVisible: false,
      velocityLaneMinimized: false,
      snapEnabled: false,
    },
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition: DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: SIZE,
    config: { ...DEFAULT_APP_CONFIG, mouse },
    initialNotices: [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
    initialFile: null,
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
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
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
  test('does not scroll before the drag threshold and respects the move switch', () => {
    const disabledTimers = new ManualTimerPort();
    const disabledMouse = deepFreeze({
      ...DEFAULT_APP_CONFIG.mouse,
      navigation: {
        ...DEFAULT_APP_CONFIG.mouse.navigation,
        autoScroll: {
          ...DEFAULT_APP_CONFIG.mouse.navigation.autoScroll,
          move: false,
        },
      },
    });
    const disabled = runtime(
      projectWithNotes([240]),
      disabledTimers,
      disabledMouse,
    );
    const point = noteCenter(disabled, 'auto-note-0');
    dispatchEditorIntent(disabled, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 10,
    });
    expect(disabledTimers.frames).toHaveLength(0);
    dispatchEditorIntent(disabled, {
      type: 'pointer-up',
      point,
      pointerId: 10,
      modifiers: NO_MODIFIERS,
    });
    disabled.dispose();

    const timers = new ManualTimerPort();
    const editor = runtime(projectWithNotes([240]), timers);
    const roll = editor.getSnapshot().scene.geometry.layout.roll;
    const start = { x: roll.x + roll.width - 1, y: roll.y + roll.height / 2 };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 11,
      button: 'right',
    });
    timers.fireFrames(3);
    expect(editor.getSnapshot().editor.session.viewport.scrollTick).toBe(0);
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: { x: start.x - 20, y: start.y },
      pointerId: 11,
      modifiers: NO_MODIFIERS,
    });
    timers.fireFrames();
    expect(
      editor.getSnapshot().editor.session.viewport.scrollTick,
    ).toBeGreaterThan(0);
    editor.dispose();
  });

  test('resize, marquee, and time-range switches control only their operation', () => {
    const resizeTimers = new ManualTimerPort();
    const resizeMouse = deepFreeze({
      ...DEFAULT_APP_CONFIG.mouse,
      navigation: {
        ...DEFAULT_APP_CONFIG.mouse.navigation,
        autoScroll: {
          ...DEFAULT_APP_CONFIG.mouse.navigation.autoScroll,
          resize: false,
        },
      },
    });
    const resizeEditor = runtime(
      projectWithNotes([240]),
      resizeTimers,
      resizeMouse,
    );
    const resizeNote = resizeEditor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === 'auto-note-0');
    if (resizeNote === undefined)
      throw new Error('resize target is not visible');
    const resizePoint = {
      x: resizeNote.rect.x + resizeNote.rect.width - 2,
      y: resizeNote.rect.y + resizeNote.rect.height / 2,
    };
    dispatchEditorIntent(resizeEditor, {
      type: 'pointer-down',
      area: 'roll',
      point: resizePoint,
      pointerId: 16,
    });
    expect(resizeTimers.frames).toHaveLength(0);
    resizeEditor.dispose();

    const marqueeTimers = new ManualTimerPort();
    const marqueeMouse = deepFreeze({
      ...DEFAULT_APP_CONFIG.mouse,
      navigation: {
        ...DEFAULT_APP_CONFIG.mouse.navigation,
        autoScroll: {
          ...DEFAULT_APP_CONFIG.mouse.navigation.autoScroll,
          marquee: false,
        },
      },
    });
    const marqueeEditor = runtime(
      projectWithNotes([]),
      marqueeTimers,
      marqueeMouse,
    );
    const roll = marqueeEditor.getSnapshot().scene.geometry.layout.roll;
    const marqueePoint = { x: roll.x + 10, y: roll.y + roll.height / 2 };
    dispatchEditorIntent(marqueeEditor, {
      type: 'pointer-down',
      area: 'roll',
      point: marqueePoint,
      pointerId: 17,
      button: 'right',
    });
    expect(marqueeTimers.frames).toHaveLength(0);
    marqueeEditor.dispose();

    const rangeTimers = new ManualTimerPort();
    const rangeMouse = deepFreeze({
      ...DEFAULT_APP_CONFIG.mouse,
      navigation: {
        ...DEFAULT_APP_CONFIG.mouse.navigation,
        autoScroll: {
          ...DEFAULT_APP_CONFIG.mouse.navigation.autoScroll,
          timeRange: false,
        },
      },
    });
    const rangeEditor = runtime(projectWithNotes([]), rangeTimers, rangeMouse);
    const rangeScene = rangeEditor.getSnapshot().scene;
    const rangePoint = {
      x: rangeScene.geometry.layout.roll.x + 10,
      y: rangeScene.geometry.layout.ruler.y + 4,
    };
    dispatchEditorIntent(rangeEditor, {
      type: 'pointer-down',
      area: 'ruler',
      point: rangePoint,
      pointerId: 18,
      modifiers: { ...NO_MODIFIERS, ctrl: true },
    });
    expect(rangeTimers.frames).toHaveLength(0);
    rangeEditor.dispose();
  });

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
      tonnetzShape: defaultResolvedTonnetzShape(),
      noteEditing: DEFAULT_APP_CONFIG.mouse.editing,
      pitchSystem: createDefaultPitchSystem(
        editor.getSnapshot().editor.project.space,
      ),
      size: SIZE,
      layoutPreferences: DEFAULT_APP_CONFIG.layout,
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
    const autoInputMouse = deepFreeze({
      ...DEFAULT_APP_CONFIG.mouse,
      navigation: {
        ...DEFAULT_APP_CONFIG.mouse.navigation,
        autoScroll: {
          ...DEFAULT_APP_CONFIG.mouse.navigation.autoScroll,
          input: true,
        },
      },
    });
    const inputEditor = runtime(
      projectWithNotes([]),
      inputTimers,
      autoInputMouse,
    );
    const inputKey = inputEditor
      .getSnapshot()
      .scene.keyboard.keys.find((candidate) => candidate.step === 0);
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

  test('direct input scrolls horizontally and commits its accumulated endpoint', () => {
    const disabledTimers = new ManualTimerPort();
    const disabled = runtime(projectWithNotes([15_000]), disabledTimers);
    const disabledScene = disabled.getSnapshot().scene;
    const disabledRoll = disabledScene.geometry.layout.roll;
    const disabledKey = disabledScene.keyboard.keys.find(
      (candidate) => candidate.step === 0,
    );
    if (disabledKey === undefined)
      throw new Error('MIDI 60 row is not visible');
    const disabledPoint = {
      x: disabledRoll.x + 40,
      y: disabledKey.centerY,
    };
    dispatchEditorIntent(disabled, {
      type: 'pointer-down',
      area: 'roll',
      point: disabledPoint,
      pointerId: 111,
    });
    expect(disabledTimers.frames).toHaveLength(0);
    dispatchEditorIntent(disabled, {
      type: 'pointer-up',
      point: disabledPoint,
      pointerId: 111,
      modifiers: NO_MODIFIERS,
    });
    disabled.dispose();

    const timers = new ManualTimerPort();
    const mouse = deepFreeze({
      ...DEFAULT_APP_CONFIG.mouse,
      navigation: {
        ...DEFAULT_APP_CONFIG.mouse.navigation,
        autoScroll: {
          ...DEFAULT_APP_CONFIG.mouse.navigation.autoScroll,
          input: true,
          marginPx: 28,
          maxSpeedPxPerFrame: 8,
        },
      },
    });
    const editor = runtime(projectWithNotes([15_000]), timers, mouse);
    const scene = editor.getSnapshot().scene;
    expect(scene.geometry.layout.roll).toEqual({
      x: 536,
      y: 72,
      width: 552,
      height: 556,
    });
    const start = { x: 576, y: 220 };
    const edge = { x: 1087, y: 220 };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 12,
    });
    expect(timers.frames).toHaveLength(1);
    expect(editor.getSnapshot().editor.session.viewport.scrollTick).toBe(0);
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: edge,
      pointerId: 12,
      modifiers: NO_MODIFIERS,
    });
    timers.fireFrames(4);
    const viewport = editor.getSnapshot().editor.session.viewport;
    expect(viewport.scrollTick).toBe(248);
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: edge,
      pointerId: 12,
      modifiers: NO_MODIFIERS,
    });
    const created = editor
      .getSnapshot()
      .editor.project.notes.find(({ id }) => id === 'auto-created-note');
    if (created === undefined)
      throw new Error('direct input was not committed');
    expect(created.start + created.duration).toBe(4656);
    editor.dispose();
  });

  test('direct input scrolls vertically only with pitch tracking and commits that pitch', () => {
    const fixedTimers = new ManualTimerPort();
    const fixedMouse = deepFreeze({
      ...DEFAULT_APP_CONFIG.mouse,
      editing: {
        ...DEFAULT_APP_CONFIG.mouse.editing,
        inputPitch: 'start' as const,
      },
      navigation: {
        ...DEFAULT_APP_CONFIG.mouse.navigation,
        autoScroll: {
          ...DEFAULT_APP_CONFIG.mouse.navigation.autoScroll,
          input: true,
        },
      },
    });
    const fixedEditor = runtime(
      projectWithNotes([15_000]),
      fixedTimers,
      fixedMouse,
    );
    const fixedScene = fixedEditor.getSnapshot().scene;
    const fixedRoll = fixedScene.geometry.layout.roll;
    const fixedKey = fixedScene.keyboard.keys.find(
      (candidate) => candidate.step === 0,
    );
    if (fixedKey === undefined) throw new Error('MIDI 60 row is not visible');
    const fixedStart = {
      x: fixedRoll.x + fixedRoll.width - 100,
      y: fixedKey.centerY,
    };
    const fixedScrollY =
      fixedEditor.getSnapshot().editor.session.viewport.scrollY;
    const fixedEdge = {
      x: fixedRoll.x + fixedRoll.width - 1,
      y: fixedRoll.y + fixedRoll.height - 1,
    };
    dispatchEditorIntent(fixedEditor, {
      type: 'pointer-down',
      area: 'roll',
      point: fixedStart,
      pointerId: 151,
    });
    dispatchEditorIntent(fixedEditor, {
      type: 'pointer-move',
      point: fixedEdge,
      pointerId: 151,
      modifiers: NO_MODIFIERS,
    });
    fixedTimers.fireFrames(4);
    expect(fixedEditor.getSnapshot().editor.session.viewport.scrollY).toBe(
      fixedScrollY,
    );
    dispatchEditorIntent(fixedEditor, {
      type: 'pointer-up',
      point: fixedEdge,
      pointerId: 151,
      modifiers: NO_MODIFIERS,
    });
    const fixedNote = fixedEditor
      .getSnapshot()
      .editor.project.notes.find(({ id }) => id === 'auto-created-note');
    if (fixedNote === undefined)
      throw new Error('direct input was not committed');
    const fixedMidi = pitchToMidi(
      fixedEditor.getSnapshot().editor.project.space,
      fixedNote.pitch,
      DEFAULT_MIDI_REFERENCE,
    );
    if (!fixedMidi.ok)
      throw new Error('input pitch could not be mapped to MIDI');
    expect(fixedMidi.value).toBe(60);
    fixedEditor.dispose();

    const timers = new ManualTimerPort();
    const mouse = deepFreeze({
      ...DEFAULT_APP_CONFIG.mouse,
      editing: {
        ...DEFAULT_APP_CONFIG.mouse.editing,
        inputPitch: 'end' as const,
      },
      navigation: {
        ...DEFAULT_APP_CONFIG.mouse.navigation,
        autoScroll: {
          ...DEFAULT_APP_CONFIG.mouse.navigation.autoScroll,
          input: true,
        },
      },
    });
    const editor = runtime(projectWithNotes([15_000]), timers, mouse);
    const scene = editor.getSnapshot().scene;
    const roll = scene.geometry.layout.roll;
    const key = scene.keyboard.keys.find((candidate) => candidate.step === 0);
    if (key === undefined) throw new Error('MIDI 60 row is not visible');
    const startAtEdge = {
      x: roll.x + roll.width - 100,
      y: key.centerY,
    };
    const initialScrollY = editor.getSnapshot().editor.session.viewport.scrollY;
    const edge = {
      x: roll.x + roll.width - 1,
      y: roll.y + roll.height - 1,
    };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: startAtEdge,
      pointerId: 15,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: edge,
      pointerId: 15,
      modifiers: NO_MODIFIERS,
    });
    timers.fireFrames(4);
    const viewport = editor.getSnapshot().editor.session.viewport;
    expect(viewport.scrollY).toBeGreaterThan(initialScrollY);
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: edge,
      pointerId: 15,
      modifiers: NO_MODIFIERS,
    });
    const created = editor
      .getSnapshot()
      .editor.project.notes.find(({ id }) => id === 'auto-created-note');
    if (created === undefined)
      throw new Error('direct input was not committed');
    const midi = pitchToMidi(
      editor.getSnapshot().editor.project.space,
      created.pitch,
      DEFAULT_MIDI_REFERENCE,
    );
    if (!midi.ok) throw new Error('input pitch could not be mapped to MIDI');
    expect(midi.value).toBe(33);
    editor.dispose();
  });

  test('time range scrolls across the full timeline and renders in the viewport', () => {
    const timers = new ManualTimerPort();
    const editor = runtime(projectWithNotes([7000]), timers);
    const scene = editor.getSnapshot().scene;
    const roll = scene.geometry.layout.roll;
    const ruler = scene.geometry.layout.ruler;
    const start = { x: roll.x + 5, y: ruler.y + ruler.height / 2 };
    const edge = {
      x: roll.x + roll.width - 1,
      y: start.y,
    };
    const modifiers = { ...NO_MODIFIERS, ctrl: true };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 13,
      modifiers,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: edge,
      pointerId: 13,
      modifiers,
    });
    timers.fireFrames(500);
    expect(
      editor.getSnapshot().editor.session.viewport.scrollTick,
    ).toBeGreaterThan(0);
    const rect = editor.getSnapshot().scene.roll.marquee;
    if (rect === null) throw new Error('time range drawing is missing');
    expect(rect.x + rect.width).toBe(edge.x);
    dispatchEditorIntent(editor, {
      type: 'pointer-up',
      point: edge,
      pointerId: 13,
      modifiers,
    });
    expect(editor.getSnapshot().editor.session.selection).toContain(
      'auto-note-0',
    );
    editor.dispose();
    // 曲の全体を1フレームずつ描くので、全件の並列実行では既定の5秒を超えることがある。
  }, 30_000);

  test('uses configured margin and speed and caps the margin at half the viewport', () => {
    const timers = new ManualTimerPort();
    const mouse = deepFreeze({
      ...DEFAULT_APP_CONFIG.mouse,
      navigation: {
        ...DEFAULT_APP_CONFIG.mouse.navigation,
        autoScroll: {
          ...DEFAULT_APP_CONFIG.mouse.navigation.autoScroll,
          marginPx: 1000,
          maxSpeedPxPerFrame: 4,
        },
      },
    });
    const editor = runtime(projectWithNotes([240]), timers, mouse);
    const scene = editor.getSnapshot().scene;
    expect(scene.geometry.layout.roll).toEqual({
      x: 536,
      y: 72,
      width: 552,
      height: 556,
    });
    const note = scene.roll.notes.find(({ id }) => id === 'auto-note-0');
    if (note === undefined) throw new Error('move target is not visible');
    const start = {
      x: note.rect.x + note.rect.width / 2,
      y: note.rect.y + note.rect.height / 2,
    };
    const roll = scene.geometry.layout.roll;
    const edge = { x: roll.x + roll.width - 1, y: start.y };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 14,
    });
    dispatchEditorIntent(editor, {
      type: 'pointer-move',
      point: edge,
      pointerId: 14,
      modifiers: NO_MODIFIERS,
    });
    timers.fireFrames();
    expect(editor.getSnapshot().editor.session.viewport.scrollTick).toBe(32);
    editor.dispose();
  });
});
