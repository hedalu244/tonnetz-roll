import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import { NOOP_MIDI_INPUT_PORT } from '../fixtures/midi-input';
import type { AudioPort, TimerPort } from '../../src/ports';
import type { EditorController } from '../../src/application/interaction';
import {
  dispatchEditorIntent,
  type EditorIntentInput,
} from '../fixtures/editor-intent';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type {
  Note,
  NoteId,
  Tick,
  TickDuration,
  Velocity,
} from '../../src/core/model';
import { deepFreeze } from '../fixtures/project';
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_RESOLVED_APPEARANCE,
  NOOP_CONFIG_STORAGE,
} from '../fixtures/settings';
import {
  DEFAULT_TEST_FILE_PORT,
  UNUSED_MIDI_ENCODER,
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
} from '../fixtures/project-file';

const SIZE = Object.freeze({ width: 1100, height: 640 });

function createRuntime(
  overrides: Partial<EditorInitialState> = {},
): EditorController {
  const project = overrides.project ?? createDefaultProject();
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    appearance: DEFAULT_RESOLVED_APPEARANCE,
    createNewProject: createDefaultProject,
    session: overrides.session ?? createDefaultSession(project),
    view: overrides.view ?? createDefaultViewConfig(),
    interaction: overrides.interaction ?? createDefaultInteractionConfig(),
    audio: overrides.audio ?? createDefaultAudioConfig(),
    midiReference: overrides.midiReference ?? DEFAULT_MIDI_REFERENCE,
    size: overrides.size ?? SIZE,
    config: overrides.config ?? DEFAULT_APP_CONFIG,
    initialNotices: overrides.initialNotices ?? [],
    autosaveDelayMs: overrides.autosaveDelayMs ?? TEST_AUTOSAVE_DELAY_MS,
    recovered: overrides.recovered ?? null,
  });
  const zero = makeAudioSeconds(0);
  if (!zero.ok) throw new Error('zero is a valid audio time');
  const audio: AudioPort = {
    ensureReady: async () => ok(undefined),
    now: () => zero.value,
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
  const timers: TimerPort = Object.freeze({
    every: () => () => undefined,
    after: () => () => undefined,
    onFrame: () => () => undefined,
  });
  return createEditor(initial, {
    nextNoteId: () => 'unused-note',
    nextTrackId: () => 'unused-track',
    nextRunId: () => 'time-map-run',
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

function dispatch(editor: EditorController, intent: EditorIntentInput): void {
  dispatchEditorIntent(editor, intent);
}

describe('C12 time-map editing', () => {
  test('does not create change points or history when setting active values', () => {
    const project = createDefaultProject();
    const editor = createRuntime({
      session: {
        ...createDefaultSession(project),
        editHead: 5000 as Tick,
      },
    });
    const before = editor.getSnapshot();
    expect(before.headTempo).toEqual({ bpm: 120, isChangePoint: false });
    expect(before.headMeter).toEqual({
      numerator: 4,
      denominator: 4,
      isChangePoint: false,
    });

    dispatch(editor, { type: 'set-tempo-at-head', bpm: 120 });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 4,
      denominator: 4,
    });

    expect(editor.getSnapshot().editor.project.tempoMap).toEqual(
      project.tempoMap,
    );
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().editor.history).toBe(before.editor.history);
    expect(editor.getSnapshot().editor.project.meterMap).toEqual(
      project.meterMap,
    );
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    expect(editor.getSnapshot().dirty).toBe(false);
    editor.dispose();
  });

  test('adds and replaces tempo events at the head, then undo returns to unspecified', () => {
    const editor = createRuntime({
      session: {
        ...createDefaultSession(createDefaultProject()),
        editHead: 480 as Tick,
      },
    });

    expect(editor.getSnapshot().headTempo).toEqual({
      bpm: 120,
      isChangePoint: false,
    });
    dispatch(editor, { type: 'set-tempo-at-head', bpm: 90 });
    expect(editor.getSnapshot().editor.project.tempoMap).toHaveLength(1);
    expect(editor.getSnapshot().editor.project.tempoMap[0]).toEqual({
      at: 480,
      microsecondsPerQuarter: 60_000_000 / 90,
    });
    expect(editor.getSnapshot().headTempo).toEqual({
      bpm: 90,
      isChangePoint: true,
    });
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    expect(editor.getSnapshot().dirty).toBe(true);

    dispatch(editor, { type: 'set-tempo-at-head', bpm: 100 });
    expect(editor.getSnapshot().editor.project.tempoMap).toHaveLength(1);
    expect(editor.getSnapshot().headTempo.bpm).toBe(100);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(2);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().headTempo.bpm).toBe(90);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);
    expect(editor.getSnapshot().dirty).toBe(false);

    dispatch(editor, { type: 'set-tempo-at-head', bpm: 90 });
    dispatch(editor, { type: 'shortcut', command: 'head-start' });
    const mark = editor
      .getSnapshot()
      .scene.ruler.marks.find(
        ({ kind, tick }) => kind === 'tempo' && tick === 480,
      );
    if (mark === undefined) throw new Error('tempo mark is not visible');
    const ruler = editor.getSnapshot().scene.geometry.layout.ruler;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: { x: mark.x + 20, y: ruler.y + 5 },
      pointerId: 1,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(480);
    expect(editor.getSnapshot().headTempo.bpm).toBe(90);
    dispatch(editor, { type: 'delete-tempo-at-head' });
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);
    expect(editor.getSnapshot().headTempo).toEqual({
      bpm: 120,
      isChangePoint: false,
    });
    editor.dispose();
  });

  test('places meter events on the preceding default bar line', () => {
    const project = createDefaultProject();
    const editor = createRuntime({
      session: {
        ...createDefaultSession(project),
        editHead: 5000 as Tick,
      },
    });

    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 3,
      denominator: 4,
    });
    expect(editor.getSnapshot().editor.project.meterMap[0]).toEqual({
      at: 3840,
      numerator: 3,
      denominator: 4,
    });
    expect(editor.getSnapshot().headMeter).toEqual({
      numerator: 3,
      denominator: 4,
      isChangePoint: true,
    });
    dispatch(editor, { type: 'shortcut', command: 'head-start' });
    expect(editor.getSnapshot().headMeter.isChangePoint).toBe(false);
    const meterMark = editor
      .getSnapshot()
      .scene.ruler.marks.find(
        ({ kind, tick }) => kind === 'meter' && tick === 3840,
      );
    if (meterMark === undefined) throw new Error('meter mark is not visible');
    const ruler = editor.getSnapshot().scene.geometry.layout.ruler;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: { x: meterMark.x + 20, y: ruler.y + 10 },
      pointerId: 3,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(3840);
    expect(editor.getSnapshot().headMeter.isChangePoint).toBe(true);
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 5,
      denominator: 8,
    });
    expect(editor.getSnapshot().editor.project.meterMap).toHaveLength(1);
    expect(editor.getSnapshot().editor.project.meterMap[0]).toMatchObject({
      numerator: 5,
      denominator: 8,
    });
    dispatch(editor, { type: 'delete-meter-at-head' });
    expect(editor.getSnapshot().editor.project.meterMap).toHaveLength(0);
    expect(editor.getSnapshot().headMeter).toMatchObject({
      numerator: 4,
      denominator: 4,
      isChangePoint: false,
    });

    dispatch(editor, { type: 'shortcut', command: 'head-start' });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 5,
      denominator: 4,
    });
    dispatch(editor, { type: 'delete-meter-at-head' });
    expect(editor.getSnapshot().editor.project.meterMap).toHaveLength(1);
    expect(editor.getSnapshot().editor.project.meterMap[0]).toMatchObject({
      at: 0,
      numerator: 5,
      denominator: 4,
    });
    expect(editor.getSnapshot().editor.history.past).toHaveLength(4);
    editor.dispose();
  });

  test('notifies invalid values, allows playback edits, and ignores edits during a gesture', async () => {
    const base = createDefaultProject();
    const project = deepFreeze({
      ...base,
      notes: [
        {
          id: 'time-map-note' as NoteId,
          trackId: base.tracks[0]!.id,
          pitch: {
            basisId: base.space.basis.id,
            coord: { u: 0, v: 0 },
          },
          start: 0 as Tick,
          duration: 480 as TickDuration,
          velocity: 96 as Velocity,
        } satisfies Note,
      ],
    });
    const editor = createRuntime({ project });
    dispatch(editor, { type: 'set-tempo-at-head', bpm: 19 });
    dispatch(editor, { type: 'set-tempo-at-head', bpm: 301 });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 33,
      denominator: 4,
    });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 3,
      denominator: 3,
    });
    expect(editor.getSnapshot().editor.project).toBe(project);
    expect(editor.getSnapshot().notices).toHaveLength(4);

    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60);
    if (key === undefined) throw new Error('keyboard key is not visible');
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: {
        x: key.centerRect.x + key.centerRect.width / 2,
        y: key.centerRect.y + key.centerRect.height / 2,
      },
      pointerId: 2,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    const gestureProject = editor.getSnapshot().editor.project;
    dispatch(editor, { type: 'set-tempo-at-head', bpm: 90 });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 3,
      denominator: 4,
    });
    expect(editor.getSnapshot().editor.project).toBe(gestureProject);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().playing).toBe(true);
    const playingProject = editor.getSnapshot().editor.project;
    dispatch(editor, { type: 'set-tempo-at-head', bpm: 90 });
    dispatch(editor, {
      type: 'set-meter-at-head',
      numerator: 3,
      denominator: 4,
    });
    expect(editor.getSnapshot().editor.project).not.toBe(playingProject);
    expect(editor.getSnapshot().editor.project.tempoMap).not.toEqual(
      playingProject.tempoMap,
    );
    expect(editor.getSnapshot().editor.project.meterMap).not.toEqual(
      playingProject.meterMap,
    );
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().notices).toHaveLength(4);
    editor.dispose();
  });
});
