import { describe, expect, test } from 'vitest';
import type {
  EditorController,
  EditorIntent,
} from '../../src/application/interaction';
import type { PointerEditingPreferences } from '../../src/application/config';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import {
  makeAudioSeconds,
  makeDuration,
  makeMidiNote,
  makeNoteId,
  makeTick,
  makeVelocity,
  ok,
} from '../../src/core/model';
import type { Note, Project, Tick } from '../../src/core/model';
import { tickToX } from '../../src/core/geometry';
import { pitchFromMidi } from '../../src/core/midi';
import type {
  MidiInputEvent,
  MidiInputPort,
  AudioPort,
  TimerPort,
} from '../../src/ports';
import { createEditor } from '../../src/runtime';
import type { EditorInitialState } from '../../src/runtime';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_THEME_PRESETS,
  NOOP_CONFIG_STORAGE,
} from '../fixtures/settings';
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';
import {
  DEFAULT_TEST_FILE_PORT,
  UNUSED_MIDI_ENCODER,
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
} from '../fixtures/project-file';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import { timelineDefaults } from '../fixtures/timeline';
import { deepFreeze } from '../fixtures/project';
import { dispatchEditorIntent } from '../fixtures/editor-intent';

const SIZE = Object.freeze({ width: 1100, height: 640 });
const GRID = Object.freeze({
  noteQuarters: 0.25,
  kind: 'straight' as const,
  swing: 0,
});
const TIMERS: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
  onFrame: () => () => undefined,
});

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('runtime fixture value is invalid');
  return result.value;
}

class FakeMidiInput implements MidiInputPort {
  readonly listeners = new Set<(event: MidiInputEvent) => void>();

  async listDevices() {
    return ok(
      Object.freeze([Object.freeze({ id: 'device-a', name: 'Keyboard A' })]),
    );
  }

  async connect() {
    return ok(undefined);
  }

  subscribe(listener: (event: MidiInputEvent) => void) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  audioNow() {
    return required(makeAudioSeconds(0));
  }

  disconnect(): void {
    // Device disconnect does not remove the runtime's event subscription.
  }

  emit(event: MidiInputEvent): void {
    for (const listener of [...this.listeners]) listener(deepFreeze(event));
  }
}

function idleAudioPort(): AudioPort {
  const zero = makeAudioSeconds(0);
  if (!zero.ok) throw new Error('zero is a valid audio time');
  return Object.freeze({
    ensureReady: async () => ok(undefined),
    now: () => zero.value,
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  });
}

function createRuntime(
  options: {
    project?: Project;
    session?: Partial<EditorInitialState['session']>;
    midiInput?: MidiInputPort;
  } = {},
): EditorController {
  const project = options.project ?? createDefaultProject();
  const session = {
    ...createDefaultSession(project),
    headAfterInsert: 'drag-end' as const,
    grid: GRID,
    viewport: {
      ...createDefaultSession(project).viewport,
      pixelsPerTick: 1,
    },
    ...options.session,
  };
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session,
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
  let noteId = 0;
  let runId = 0;
  return createEditor(initial, {
    nextNoteId: () => `input-policy-note-${++noteId}`,
    nextTrackId: () => 'unused-track',
    nextRunId: () => `input-policy-run-${++runId}`,
    audio: idleAudioPort(),
    timers: TIMERS,
    autosave: NOOP_AUTOSAVE_PORT,
    files: DEFAULT_TEST_FILE_PORT,
    decodeMidi: () => ({
      ok: false,
      error: { code: 'InvalidFile', message: 'unused MIDI decoder' },
    }),
    decodeProject: UNUSED_PROJECT_DECODER,
    encodeProject: UNUSED_PROJECT_ENCODER,
    encodeMidi: UNUSED_MIDI_ENCODER,
    config: NOOP_CONFIG_STORAGE,
    midiInput: options.midiInput ?? NOOP_MIDI_INPUT_PORT,
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
  });
}

type TestPointerIntent =
  | (Omit<
      Extract<EditorIntent, { type: 'pointer-down' }>,
      'button' | 'buttons' | 'modifiers'
    > &
      Partial<
        Pick<
          Extract<EditorIntent, { type: 'pointer-down' }>,
          'button' | 'buttons' | 'modifiers'
        >
      >)
  | (Omit<
      Extract<EditorIntent, { type: 'pointer-move' }>,
      'buttons' | 'modifiers'
    > &
      Partial<
        Pick<
          Extract<EditorIntent, { type: 'pointer-move' }>,
          'buttons' | 'modifiers'
        >
      >)
  | (Omit<
      Extract<EditorIntent, { type: 'pointer-up' }>,
      'buttons' | 'modifiers'
    > &
      Partial<
        Pick<
          Extract<EditorIntent, { type: 'pointer-up' }>,
          'buttons' | 'modifiers'
        >
      >);

const NO_MODIFIERS = Object.freeze({
  ctrl: false,
  shift: false,
  alt: false,
  meta: false,
});

function dispatch(
  editor: EditorController,
  intent: EditorIntent | TestPointerIntent,
): void {
  if (intent.type === 'pointer-down') {
    dispatchEditorIntent(editor, {
      ...intent,
      button: intent.button ?? 'left',
      buttons: intent.buttons ?? 1,
      modifiers: intent.modifiers ?? NO_MODIFIERS,
    });
  } else if (intent.type === 'pointer-move') {
    dispatchEditorIntent(editor, {
      ...intent,
      buttons: intent.buttons ?? 1,
      modifiers: intent.modifiers ?? NO_MODIFIERS,
    });
  } else if (intent.type === 'pointer-up') {
    dispatchEditorIntent(editor, {
      ...intent,
      buttons: intent.buttons ?? 0,
      modifiers: intent.modifiers ?? NO_MODIFIERS,
    });
  } else {
    dispatchEditorIntent(editor, intent);
  }
}

function updateEditing(
  editor: EditorController,
  editing: Partial<PointerEditingPreferences>,
): void {
  dispatch(editor, {
    type: 'update-mouse',
    patch: deepFreeze({ editing }),
  });
}

function pointAt(
  editor: EditorController,
  tick: number,
  step = 0,
): Readonly<{ x: number; y: number }> {
  const scene = editor.getSnapshot().scene;
  const row = scene.pitchRows.find((candidate) => candidate.step === step);
  if (row === undefined) throw new Error('pitch row is unavailable');
  return Object.freeze({
    x: tickToX(scene.geometry.timeAxis, tick as Tick),
    y: row.y,
  });
}

function clickAt(editor: EditorController, tick: number, step = 0): void {
  const point = pointAt(editor, tick, step);
  dispatch(editor, {
    type: 'pointer-down',
    area: 'roll',
    point,
    pointerId: 71,
  });
  dispatch(editor, { type: 'pointer-up', point, pointerId: 71 });
}

function dragAt(
  editor: EditorController,
  startTick: number,
  endTick: number,
  startStep = 0,
  endStep = startStep,
): void {
  const start = pointAt(editor, startTick, startStep);
  const end = pointAt(editor, endTick, endStep);
  dispatch(editor, {
    type: 'pointer-down',
    area: 'roll',
    point: start,
    pointerId: 72,
  });
  dispatch(editor, { type: 'pointer-move', point: end, pointerId: 72 });
  dispatch(editor, { type: 'pointer-up', point: end, pointerId: 72 });
}

function noteAt(
  project: Project,
  id: string,
  start: number,
  duration: number,
  velocity = 96,
  midi = 60,
): Note {
  const noteNumber = required(makeMidiNote(midi));
  const projection = {
    basisId: project.space.basis.id,
    horizontalForm: [4, -3] as const,
  };
  const pitch = pitchFromMidi(
    project.space,
    noteNumber,
    DEFAULT_MIDI_REFERENCE,
    projection,
  );
  if (!pitch.ok) throw new Error('runtime fixture pitch is invalid');
  return deepFreeze({
    id: required(makeNoteId(id)),
    trackId: project.tracks[0]!.id,
    pitch: pitch.value,
    start: required(makeTick(start)),
    duration: required(makeDuration(duration)),
    velocity: required(makeVelocity(velocity)),
  });
}

function midiEvent(
  type: 'note-on' | 'note-off',
  noteNumber: number,
  velocityNumber = 96,
): MidiInputEvent {
  const note = required(makeMidiNote(noteNumber));
  const receivedAt = required(makeAudioSeconds(type === 'note-on' ? 10 : 20));
  if (type === 'note-on')
    return {
      type,
      deviceId: 'device-a',
      channel: 0,
      note,
      velocity: required(makeVelocity(velocityNumber)),
      receivedAt,
    };
  return {
    type,
    deviceId: 'device-a',
    channel: 0,
    note,
    receivedAt,
  };
}

describe('C12 input policy and memory', () => {
  test.each([
    { beats: { numerator: 1, denominator: 4 }, expected: 120 },
    { beats: { numerator: 3, denominator: 4 }, expected: 360 },
    { beats: { numerator: 1, denominator: 3 }, expected: 160 },
    { beats: { numerator: 2, denominator: 3 }, expected: 320 },
    { beats: { numerator: 1, denominator: 7 }, expected: 69 },
    { beats: { numerator: 1, denominator: 1_000 }, expected: 1 },
  ])('uses rounded m/n click length $expected ticks at PPQ 480', (testCase) => {
    const { expected, beats } = testCase;
    const project = { ...createDefaultProject(), ppq: 480 };
    const editor = createRuntime({ project });
    dispatch(editor, { type: 'set-snap-enabled', value: false });
    updateEditing(editor, { clickLength: { kind: 'fixed', beats } });
    clickAt(editor, 130);
    expect(editor.getSnapshot().editor.project.notes[0]?.duration).toBe(
      expected,
    );
    editor.dispose();
  });

  test('uses the drag endpoint grid rule even when fixed click length is selected', () => {
    const editor = createRuntime();
    updateEditing(editor, {
      clickLength: {
        kind: 'fixed',
        beats: { numerator: 1, denominator: 8 },
      },
    });
    dragAt(editor, 0, 250);
    expect(editor.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 0,
      duration: 240,
    });
    editor.dispose();
  });

  test('rejects a fixed click length that exceeds Duration range and notifies', () => {
    const project = { ...createDefaultProject(), ppq: 480 };
    const editor = createRuntime({ project });
    updateEditing(editor, {
      clickLength: {
        kind: 'fixed',
        beats: { numerator: Number.MAX_SAFE_INTEGER, denominator: 1 },
      },
    });
    clickAt(editor, 130);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(editor.getSnapshot().notices.at(-1)?.message).toBe(
      'duration は正の安全な整数である必要があります。',
    );
    editor.dispose();
  });

  test('rounds roll starts with the configured rule, bypasses snapping when off, and leaves indirect input on the edit head', () => {
    const nearest = createRuntime({
      project: { ...createDefaultProject(), ppq: 480 },
    });
    dispatch(nearest, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    updateEditing(nearest, { inputStartSnap: 'nearest' });
    clickAt(nearest, 300);
    expect(nearest.getSnapshot().editor.project.notes[0]?.start).toBe(480);
    nearest.dispose();

    const floor = createRuntime({
      project: { ...createDefaultProject(), ppq: 480 },
    });
    dispatch(floor, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    updateEditing(floor, { inputStartSnap: 'floor' });
    clickAt(floor, 300);
    expect(floor.getSnapshot().editor.project.notes[0]?.start).toBe(0);
    floor.dispose();

    const unsnapped = createRuntime({
      project: { ...createDefaultProject(), ppq: 480 },
    });
    dispatch(unsnapped, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    updateEditing(unsnapped, { inputStartSnap: 'nearest' });
    dispatch(unsnapped, { type: 'set-snap-enabled', value: false });
    clickAt(unsnapped, 300);
    expect(unsnapped.getSnapshot().editor.project.notes[0]?.start).toBe(300);
    unsnapped.dispose();

    const indirect = createRuntime({
      project: { ...createDefaultProject(), ppq: 480 },
      session: { editHead: 300 as Tick },
    });
    dispatch(indirect, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    updateEditing(indirect, { inputStartSnap: 'nearest' });
    const key = indirect
      .getSnapshot()
      .scene.keyboard.keys.find((candidate) => candidate.step === 0)!;
    const keyPoint = { x: key.rect.x + key.rect.width / 2, y: key.centerY };
    dispatch(indirect, {
      type: 'pointer-down',
      area: 'keyboard',
      point: keyPoint,
      pointerId: 73,
    });
    dispatch(indirect, { type: 'pointer-up', point: keyPoint, pointerId: 73 });
    expect(indirect.getSnapshot().editor.project.notes[0]?.start).toBe(300);
    indirect.dispose();
  });

  test('remembers committed input length and velocity across settings, while cancel and undo/redo do not rewrite memory', () => {
    const editor = createRuntime();
    updateEditing(editor, {
      clickLength: { kind: 'remember', from: 'input' },
      inputVelocityMode: 'remember',
      inputVelocity: 73,
    });
    clickAt(editor, 0);
    expect(editor.getSnapshot().editor.project.notes[0]).toMatchObject({
      duration: 240,
      velocity: 73,
    });

    updateEditing(editor, {
      clickLength: {
        kind: 'fixed',
        beats: { numerator: 1, denominator: 8 },
      },
    });
    dragAt(editor, 360, 720);
    expect(editor.getSnapshot().editor.project.notes[1]).toMatchObject({
      duration: 480,
      velocity: 73,
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: pointAt(editor, 240, 12),
      pointerId: 74,
    });
    dispatch(editor, { type: 'cancel-gesture', reason: 'pointer-cancel' });
    updateEditing(editor, {
      clickLength: { kind: 'remember', from: 'input' },
      inputVelocity: 91,
    });
    clickAt(editor, 120, 12);
    expect(editor.getSnapshot().editor.project.notes[2]).toMatchObject({
      duration: 480,
      velocity: 73,
    });

    updateEditing(editor, {
      clickLength: {
        kind: 'fixed',
        beats: { numerator: 1, denominator: 8 },
      },
      inputVelocityMode: 'fixed',
      inputVelocity: 80,
    });
    clickAt(editor, 0, 4);
    expect(editor.getSnapshot().editor.project.notes[3]).toMatchObject({
      duration: 120,
      velocity: 80,
    });
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    dispatch(editor, { type: 'shortcut', command: 'redo' });
    updateEditing(editor, {
      clickLength: { kind: 'remember', from: 'input' },
      inputVelocityMode: 'remember',
    });
    clickAt(editor, 480, 4);
    expect(editor.getSnapshot().editor.project.notes.at(-1)).toMatchObject({
      duration: 120,
      velocity: 80,
    });
    editor.dispose();
  });

  test('does not remember a complete duplicate and clears memory only when the Project is replaced', () => {
    const initial = createDefaultProject();
    const original = noteAt(initial, 'seed-note', 0, 240, 96);
    const project = { ...initial, notes: [original] };
    const editor = createRuntime({ project });
    updateEditing(editor, {
      clickLength: {
        kind: 'fixed',
        beats: { numerator: 1, denominator: 8 },
      },
      inputVelocityMode: 'fixed',
      inputVelocity: 80,
    });
    clickAt(editor, 480);
    expect(editor.getSnapshot().editor.project.notes[1]).toMatchObject({
      duration: 120,
      velocity: 80,
    });

    updateEditing(editor, {
      clickLength: {
        kind: 'fixed',
        beats: { numerator: 1, denominator: 4 },
      },
      inputVelocity: 96,
    });
    clickAt(editor, 0);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
    updateEditing(editor, {
      clickLength: { kind: 'remember', from: 'input' },
      inputVelocityMode: 'remember',
    });
    clickAt(editor, 360);
    expect(editor.getSnapshot().editor.project.notes.at(-1)).toMatchObject({
      duration: 120,
      velocity: 80,
    });

    dispatch(editor, { type: 'new-project' });
    dispatch(editor, { type: 'confirm-replace' });
    clickAt(editor, 0);
    expect(editor.getSnapshot().editor.project.notes[0]).toMatchObject({
      duration: 240,
      velocity: DEFAULT_APP_CONFIG.mouse.editing.inputVelocity,
    });
    editor.dispose();
  });

  test.each([
    { from: 'input' as const, expected: 240 },
    { from: 'resize' as const, expected: 480 },
  ])(
    'updates length memory from resize only when configured: $from',
    ({ from, expected }) => {
      const initial = createDefaultProject();
      const original = noteAt(initial, 'resize-note', 0, 240);
      const editor = createRuntime({
        project: { ...initial, notes: [original] },
      });
      updateEditing(editor, {
        clickLength: { kind: 'remember', from },
      });
      clickAt(editor, 0, 4);
      const scene = editor.getSnapshot().scene;
      const rect = scene.roll.notes.find(({ id }) => id === original.id)!;
      const start = {
        x: rect.rect.x + rect.rect.width - 1,
        y: rect.rect.y + rect.rect.height / 2,
      };
      const end = { ...start, x: start.x + 240 };
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point: start,
        pointerId: 75,
      });
      dispatch(editor, { type: 'pointer-move', point: end, pointerId: 75 });
      dispatch(editor, { type: 'pointer-up', point: end, pointerId: 75 });
      expect(
        editor
          .getSnapshot()
          .editor.project.notes.find(({ id }) => id === original.id)?.duration,
      ).toBe(480);
      clickAt(editor, 120, 12);
      expect(editor.getSnapshot().editor.project.notes.at(-1)?.duration).toBe(
        expected,
      );
      editor.dispose();
    },
  );

  test.each([
    { mode: 'grid' as const, clickLength: { kind: 'grid' as const } },
    {
      mode: 'fixed' as const,
      clickLength: {
        kind: 'fixed' as const,
        beats: { numerator: 1, denominator: 4 },
      },
    },
  ])('does not remember resize lengths in $mode mode', ({ clickLength }) => {
    const initial = createDefaultProject();
    const original = noteAt(initial, 'not-remembered-note', 0, 480);
    const editor = createRuntime({
      project: { ...initial, notes: [original] },
    });
    updateEditing(editor, { clickLength });
    clickAt(editor, 0, 4);

    const scene = editor.getSnapshot().scene;
    const rect = scene.roll.notes.find(({ id }) => id === original.id)!;
    const resizeStart = {
      x: rect.rect.x + rect.rect.width - 1,
      y: rect.rect.y + rect.rect.height / 2,
    };
    const resizeEnd = { ...resizeStart, x: resizeStart.x + 240 };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: resizeStart,
      pointerId: 79,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: resizeEnd,
      pointerId: 79,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: resizeEnd,
      pointerId: 79,
    });
    expect(
      editor
        .getSnapshot()
        .editor.project.notes.find(({ id }) => id === original.id)?.duration,
    ).toBe(720);
    updateEditing(editor, {
      clickLength: { kind: 'remember', from: 'input' },
    });
    clickAt(editor, 480, 4);
    expect(editor.getSnapshot().editor.project.notes.at(-1)?.duration).toBe(
      240,
    );
    editor.dispose();
  });

  test.each([
    { mode: 'grid' as const, clickLength: { kind: 'grid' as const } },
    {
      mode: 'fixed' as const,
      clickLength: {
        kind: 'fixed' as const,
        beats: { numerator: 1, denominator: 4 },
      },
    },
  ])('does not remember selection lengths in $mode mode', ({ clickLength }) => {
    const initial = createDefaultProject();
    const original = noteAt(initial, 'not-remembered-selection', 0, 480);
    const editor = createRuntime({
      project: { ...initial, notes: [original] },
    });
    updateEditing(editor, { clickLength });
    clickAt(editor, 0, 4);

    const rect = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === original.id)!;
    const center = {
      x: rect.rect.x + rect.rect.width / 2,
      y: rect.rect.y + rect.rect.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: center,
      pointerId: 80,
    });
    dispatch(editor, { type: 'pointer-up', point: center, pointerId: 80 });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      original.id,
    ]);

    updateEditing(editor, {
      clickLength: { kind: 'remember', from: 'input' },
    });
    clickAt(editor, 480, 4);
    expect(editor.getSnapshot().editor.project.notes.at(-1)?.duration).toBe(
      240,
    );
    editor.dispose();
  });

  test('remembers selected-note length only on a single replace click, not after a move', () => {
    const initial = createDefaultProject();
    const selected = noteAt(initial, 'selected-note', 0, 480);
    const editor = createRuntime({
      project: { ...initial, notes: [selected] },
    });
    updateEditing(editor, {
      clickLength: { kind: 'remember', from: 'selection' },
    });
    const scene = editor.getSnapshot().scene;
    const rect = scene.roll.notes.find(({ id }) => id === selected.id)!;
    const center = {
      x: rect.rect.x + rect.rect.width / 2,
      y: rect.rect.y + rect.rect.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: center,
      pointerId: 76,
    });
    dispatch(editor, { type: 'pointer-up', point: center, pointerId: 76 });
    clickAt(editor, 960);
    expect(editor.getSnapshot().editor.project.notes.at(-1)?.duration).toBe(
      480,
    );

    const movedScene = editor.getSnapshot().scene;
    const movedRect = movedScene.roll.notes.find(
      ({ id }) => id === selected.id,
    )!;
    const moveStart = {
      x: movedRect.rect.x + movedRect.rect.width / 2,
      y: movedRect.rect.y + movedRect.rect.height / 2,
    };
    const moveEnd = { ...moveStart, x: moveStart.x + 120 };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: moveStart,
      pointerId: 77,
    });
    dispatch(editor, { type: 'pointer-move', point: moveEnd, pointerId: 77 });
    dispatch(editor, { type: 'pointer-up', point: moveEnd, pointerId: 77 });
    clickAt(editor, 1920);
    expect(editor.getSnapshot().editor.project.notes.at(-1)?.duration).toBe(
      480,
    );
    editor.dispose();
  });

  test('remembers velocity from a changed stem drag and uses it for remember-mode input', () => {
    const initial = createDefaultProject();
    const original = noteAt(initial, 'velocity-note', 0, 240, 96);
    const editor = createRuntime({
      project: { ...initial, notes: [original] },
      session: { velocityLaneVisible: true, velocityLaneMinimized: false },
    });
    const stem = editor
      .getSnapshot()
      .scene.velocity?.stems.find(({ id }) => id === original.id);
    if (stem === undefined) throw new Error('velocity stem is unavailable');
    const point = { x: stem.x, y: stem.y };
    const endpoint = { x: point.x, y: point.y - 12 };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'velocity',
      point,
      pointerId: 78,
    });
    dispatch(editor, { type: 'pointer-move', point: endpoint, pointerId: 78 });
    dispatch(editor, { type: 'pointer-up', point: endpoint, pointerId: 78 });
    const rememberedVelocity =
      editor.getSnapshot().editor.project.notes[0]!.velocity;
    expect(rememberedVelocity).toBeGreaterThan(96);

    updateEditing(editor, {
      clickLength: { kind: 'remember', from: 'input' },
      inputVelocityMode: 'remember',
      inputVelocity: 50,
    });
    clickAt(editor, 960);
    expect(editor.getSnapshot().editor.project.notes.at(-1)?.velocity).toBe(
      rememberedVelocity,
    );
    editor.dispose();
  });

  test('remembers the earliest step-input note in Project order and its received velocity', async () => {
    const midiInput = new FakeMidiInput();
    const editor = createRuntime({ midiInput });
    dispatch(editor, { type: 'refresh-midi-devices' });
    await Promise.resolve();
    await Promise.resolve();
    dispatch(editor, { type: 'connect-midi-device', deviceId: 'device-a' });
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().midiInput.deviceId).toBe('device-a');
    midiInput.emit(midiEvent('note-on', 60, 100));
    expect(editor.getSnapshot().scene.roll.previews).toHaveLength(1);
    midiInput.emit(midiEvent('note-on', 64, 80));
    expect(editor.getSnapshot().scene.roll.previews).toHaveLength(2);
    midiInput.emit(midiEvent('note-off', 60));
    midiInput.emit(midiEvent('note-off', 64));
    const first = editor.getSnapshot().editor.project.notes[0];
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
    if (first === undefined) throw new Error('step input did not add notes');

    updateEditing(editor, {
      clickLength: { kind: 'remember', from: 'input' },
      inputVelocityMode: 'remember',
    });
    clickAt(editor, 360, 12);
    expect(editor.getSnapshot().editor.project.notes.at(-1)).toMatchObject({
      duration: 240,
      velocity: first.velocity,
    });
    editor.dispose();
  });

  test('forward-only roll input rejects a left reach without changing Project', () => {
    const editor = createRuntime();
    updateEditing(editor, { inputDirection: 'forward' });
    const start = pointAt(editor, 720);
    const end = pointAt(editor, 360);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 79,
    });
    dispatch(editor, { type: 'pointer-move', point: end, pointerId: 79 });
    dispatch(editor, { type: 'pointer-up', point: end, pointerId: 79 });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });
});
