import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import { NOOP_MIDI_INPUT_PORT } from '../fixtures/midi-input';
import type {
  LatticeCoord,
  Note,
  NoteId,
  Project,
  Tick,
  TickDuration,
  Velocity,
} from '../../src/core/model';
import { makeAudioSeconds, ok } from '../../src/core/model';
import { representativeProjection, tickToX } from '../../src/core/geometry';
import { pitchFromMidi } from '../../src/core/pitch';
import { hitTest } from '../../src/application/scene';
import type { EditorController } from '../../src/application/interaction';
import {
  dispatchEditorIntent,
  type EditorIntentInput,
} from '../fixtures/editor-intent';
import type { AudioPort, TimerPort } from '../../src/ports';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import {
  createDefaultInteractionConfig,
  createDefaultAudioConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import { mapGestureScope, mapPointerContext } from '../fixtures/mouse-bindings';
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

function idleAudioPort(): AudioPort {
  const initialTime = makeAudioSeconds(0);
  if (!initialTime.ok) throw new Error('zero is a valid audio time');
  return {
    ensureReady: async () => ok(undefined),
    now: () => initialTime.value,
    schedule: () => ok(undefined),
    cancelRun: () => undefined,
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
}

const IDLE_TIMERS: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
  onFrame: () => () => undefined,
});

function createRuntime(
  overrides: Partial<EditorInitialState> = {},
  idFactory: () => string = (() => {
    let next = 0;
    return () => `runtime-note-${++next}`;
  })(),
): EditorController {
  const project = overrides.project ?? createDefaultProject();
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: overrides.session ?? createDefaultSession(project),
    view: overrides.view ?? createDefaultViewConfig(),
    interaction: overrides.interaction ?? createDefaultInteractionConfig(),
    audio: overrides.audio ?? createDefaultAudioConfig(),
    midiReference: overrides.midiReference ?? DEFAULT_MIDI_REFERENCE,
    size: overrides.size ?? SIZE,
    config: overrides.config ?? DEFAULT_APP_CONFIG,
    initialNotices: overrides.initialNotices ?? [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
  });
  return createEditor(initial, {
    nextNoteId: idFactory,
    nextTrackId: () => 'unused-track-id',
    nextRunId: () => 'runtime-run',
    audio: idleAudioPort(),
    timers: IDLE_TIMERS,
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

function noteFor(
  project: Project,
  id: string,
  coord: LatticeCoord,
  overrides: Partial<Note> = {},
): Note {
  return {
    id: id as NoteId,
    trackId: project.tracks[0]!.id,
    pitch: { basisId: project.space.basis.id, coord },
    start: 0 as Tick,
    duration: 240 as TickDuration,
    velocity: 96 as Velocity,
    ...overrides,
  };
}

function finishPointer(
  editor: EditorController,
  area: 'tonnetz' | 'keyboard' | 'roll',
  point: Readonly<{ x: number; y: number }>,
  pointerId = 7,
): void {
  dispatchEditorIntent(editor, {
    type: 'pointer-down',
    area,
    point,
    pointerId,
  });
  dispatchEditorIntent(editor, { type: 'pointer-up', pointerId, point });
}

function dispatch(editor: EditorController, intent: EditorIntentInput): void {
  dispatchEditorIntent(editor, intent);
}

describe('C12 runtime', () => {
  test('re-evaluates an active note preview when modifiers change without pointer motion', () => {
    const project = createDefaultProject();
    const session = createDefaultSession(project);
    const editor = createRuntime({
      project,
      session: {
        ...session,
        viewport: { ...session.viewport, pixelsPerTick: 1 },
      },
    });
    const scene = editor.getSnapshot().scene;
    const row = scene.pitchRows.find(({ midi }) => midi === 60)!;
    const point = {
      x: tickToX(scene.geometry.timeAxis, 243 as Tick),
      y: row.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 231,
      button: 'left',
      buttons: 1,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    const lastPoint = {
      x: tickToX(scene.geometry.timeAxis, 486 as Tick),
      y: point.y,
    };
    dispatch(editor, {
      type: 'pointer-move',
      point: lastPoint,
      pointerId: 231,
      buttons: 1,
    });
    const snappedWidth =
      editor.getSnapshot().scene.roll.previews[0]?.rect.width;
    expect(snappedWidth).toBe(240);

    dispatch(editor, {
      type: 'pointer-modifiers',
      modifiers: { ctrl: false, shift: false, alt: true, meta: false },
    });
    const unsnappedWidth =
      editor.getSnapshot().scene.roll.previews[0]?.rect.width;
    expect(unsnappedWidth).toBe(246);
    expect(unsnappedWidth).not.toBe(snappedWidth);
    dispatch(editor, {
      type: 'pointer-modifiers',
      modifiers: { ctrl: false, shift: false, alt: false, meta: false },
    });
    expect(editor.getSnapshot().scene.roll.previews[0]?.rect.width).toBe(
      snappedWidth,
    );
    dispatch(editor, {
      type: 'pointer-up',
      point: lastPoint,
      pointerId: 231,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 240,
      duration: 240,
    });
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    editor.dispose();
  });

  test('a fresh same-pointer down discards a missed old release before the next gesture', () => {
    const project = createDefaultProject();
    const session = createDefaultSession(project);
    const editor = createRuntime({
      project,
      session: {
        ...session,
        viewport: { ...session.viewport, pixelsPerTick: 1 },
      },
    });
    const scene = editor.getSnapshot().scene;
    const row = scene.pitchRows.find(({ midi }) => midi === 60)!;
    const firstPoint = {
      x: tickToX(scene.geometry.timeAxis, 243 as Tick),
      y: row.y,
    };
    const secondPoint = {
      x: tickToX(scene.geometry.timeAxis, 483 as Tick),
      y: row.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: firstPoint,
      pointerId: 232,
      button: 'left',
      buttons: 1,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);

    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: secondPoint,
      pointerId: 232,
      button: 'left',
      buttons: 1,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, {
      type: 'pointer-up',
      point: secondPoint,
      pointerId: 232,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().editor.project.notes[0]?.start).toBe(480);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    editor.dispose();
  });

  test('starts a configured time-marker drag scrub at threshold and restores its origin on cancel', () => {
    const base = createDefaultProject();
    const project = {
      ...base,
      notes: [noteFor(base, 'marker-scrub', { u: 0, v: 0 })],
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 500_000 }],
    };
    const markerBindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'time-marker',
      (binding) =>
        binding.modifiers.length === 1 && binding.modifiers[0] === 'shift'
          ? null
          : binding,
    );
    const bindings = mapPointerContext(
      markerBindings,
      'time-marker',
      (binding) =>
        binding.trigger.kind === 'click' && binding.modifiers.length === 0
          ? { ...binding, exact: true }
          : binding,
    ).concat([
      {
        contexts: ['time-marker'] as const,
        trigger: { kind: 'drag' as const, button: 'left' as const },
        modifiers: ['shift' as const],
        action: { kind: 'head-scrub' as const },
      },
    ]);
    const editor = createRuntime({
      project,
      session: { ...createDefaultSession(project), editHead: 960 as Tick },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const scene = editor.getSnapshot().scene;
    const marker = scene.ruler.marks.find(({ tick }) => tick === 0);
    if (marker === undefined) throw new Error('Timeline marker is missing');
    const point = {
      x: marker.x + 10,
      y: scene.geometry.layout.ruler.y + 5,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 129,
      button: 'left',
      buttons: 1,
      modifiers: { shift: true },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 80, y: point.y },
      pointerId: 129,
      buttons: 0,
      modifiers: { shift: true },
    });
    expect(editor.getSnapshot().editor.session.editHead).not.toBe(960);
    expect(editor.getSnapshot().gestureActive).toBe(false);

    const origin = editor.getSnapshot().editor.session.editHead;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 130,
      button: 'left',
      buttons: 1,
      modifiers: { shift: true },
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 80, y: point.y },
      pointerId: 130,
      buttons: 1,
      modifiers: { shift: true },
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(origin);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    editor.dispose();
  });

  test('moves the head to the start, end, and neighboring bars without history', async () => {
    const empty = createRuntime();
    dispatch(empty, { type: 'shortcut', command: 'head-end' });
    expect(empty.getSnapshot().editor.session.editHead).toBe(0);
    expect(empty.getSnapshot().editor.history.past).toHaveLength(0);
    empty.dispose();

    const project = createDefaultProject();
    const note = noteFor(
      project,
      'head-navigation',
      { u: 0, v: 0 },
      {
        start: 40_000 as Tick,
        duration: 240 as TickDuration,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [note] },
      session: {
        ...createDefaultSession(project),
        editHead: 3_900 as Tick,
      },
    });
    const initialHistory = editor.getSnapshot().editor.history;
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(3_840);
    dispatch(editor, { type: 'shortcut', command: 'head-next-bar' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(7_680);
    dispatch(editor, { type: 'shortcut', command: 'head-end' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(40_240);
    expect(
      editor.getSnapshot().editor.session.viewport.scrollTick,
    ).toBeGreaterThan(0);
    dispatch(editor, { type: 'shortcut', command: 'head-start' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);
    expect(editor.getSnapshot().editor.history).toBe(initialHistory);

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().playing).toBe(true);
    dispatch(editor, { type: 'shortcut', command: 'head-start' });
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);

    dispatch(editor, { type: 'shortcut', command: 'seek-next-grid' });
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    expect(editor.getSnapshot().editor.history).toBe(initialHistory);
    editor.dispose();
  });

  test('scrubs the edit head with nearest snapping without adding history', () => {
    const editor = createRuntime();
    const initial = editor.getSnapshot();
    const { timeAxis, layout } = initial.scene.geometry;
    const rulerY = layout.ruler.y + layout.ruler.height / 2;
    const pressPoint = {
      x: tickToX(timeAxis, 250 as Tick),
      y: rulerY,
    };

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: pressPoint,
      pointerId: 5,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);

    const at240 = editor.getSnapshot();
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 5,
      point: { x: tickToX(timeAxis, 275 as Tick), y: rulerY },
    });
    expect(editor.getSnapshot()).toBe(at240);

    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 8,
      point: { x: tickToX(timeAxis, 480 as Tick), y: rulerY },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 5,
      point: { x: tickToX(timeAxis, 360 as Tick), y: rulerY },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(480);

    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 5,
      point: { x: tickToX(timeAxis, 480 as Tick), y: rulerY },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(480);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('ends head scrubbing when its button is released while another button remains and restores on cancel', () => {
    const editor = createRuntime();
    const initial = editor.getSnapshot();
    const { timeAxis, layout } = initial.scene.geometry;
    const y = layout.ruler.y + layout.ruler.height / 2;
    const pointAt = (tick: number) => ({
      x: tickToX(timeAxis, tick as Tick),
      y,
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: pointAt(480),
      pointerId: 6,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: pointAt(720),
      pointerId: 6,
      buttons: 5,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: pointAt(960),
      pointerId: 6,
      buttons: 4,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(960);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    dispatch(editor, {
      type: 'pointer-move',
      point: pointAt(1200),
      pointerId: 6,
      buttons: 4,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(960);

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: pointAt(480),
      pointerId: 7,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: pointAt(720),
      pointerId: 7,
      buttons: 1,
    });
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(960);
    expect(editor.getSnapshot().gestureActive).toBe(false);

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: pointAt(480),
      pointerId: 8,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: pointAt(720),
      pointerId: 8,
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: pointAt(720),
      pointerId: 8,
      button: 'right',
      buttons: 3,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(960);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    editor.dispose();
  });

  test('cancels head scrubbing on a right-button increase reported by pointer-move', () => {
    const project = createDefaultProject();
    const editor = createRuntime({
      session: { ...createDefaultSession(project), editHead: 600 as Tick },
    });
    const scene = editor.getSnapshot().scene;
    const pointAt = (tick: number) => ({
      x: tickToX(scene.geometry.timeAxis, tick as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: pointAt(240),
      pointerId: 131,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: pointAt(720),
      pointerId: 131,
      buttons: 3,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(600);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    dispatch(editor, {
      type: 'pointer-up',
      point: pointAt(720),
      pointerId: 131,
      buttons: 2,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: pointAt(720),
      pointerId: 131,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(600);
    editor.dispose();
  });

  test('sets a loop with a ruler right-drag, previews it, and clears it on click', () => {
    const editor = createRuntime();
    const scene = editor.getSnapshot().scene;
    const { timeAxis, layout } = scene.geometry;
    const y = layout.ruler.y + layout.ruler.height / 2;
    const start = { x: tickToX(timeAxis, 240 as Tick), y };
    const end = { x: tickToX(timeAxis, 960 as Tick), y };

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 41,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-move', pointerId: 41, point: end });
    expect(editor.getSnapshot().scene.ruler.loop).toEqual({
      x: start.x,
      width: end.x - start.x,
      enabled: true,
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 41, point: end });
    expect(editor.getSnapshot().editor.session.loop).toEqual({
      start: 240,
      end: 960,
    });
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);

    const previewStart = { x: tickToX(timeAxis, 1200 as Tick), y };
    const previewEnd = { x: tickToX(timeAxis, 1920 as Tick), y };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: previewStart,
      pointerId: 42,
      button: 'right',
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 42,
      point: previewEnd,
    });
    dispatch(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().editor.session.loop).toEqual({
      start: 240,
      end: 960,
    });
    expect(editor.getSnapshot().gestureActive).toBe(false);

    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(false);
    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);

    const click = { x: tickToX(timeAxis, 480 as Tick), y };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: click,
      pointerId: 43,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 43, point: click });
    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);
    editor.dispose();
  });

  test('keeps the owner gesture when a second mouse button is pressed and ends on owner release', () => {
    const editor = createRuntime();
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 120,
      y: scene.geometry.layout.roll.y + 80,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 88,
      button: 'right',
      buttons: 2,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 24, y: point.y + 12 },
      pointerId: 88,
      buttons: 2,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 24, y: point.y + 12 },
      pointerId: 88,
      buttons: 3,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);

    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 88,
      buttons: 1,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 88,
      buttons: 0,
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 89,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 89,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    editor.dispose();
  });

  test('ends a gesture when move observes the owner button released', () => {
    const editor = createRuntime();
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 140,
      y: scene.geometry.layout.roll.y + 90,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 90,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point,
      pointerId: 90,
      buttons: 0,
    });

    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 90,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    editor.dispose();
  });

  test('uses the resolved wheel source once and keeps viewport changes out of history', () => {
    const project = createDefaultProject();
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) => (binding.trigger.kind === 'wheel' ? null : binding),
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'wheel', source: 'y-or-x' },
        modifiers: [],
        action: { kind: 'pan', axis: 'time' },
      },
    ]);
    const editor = createRuntime({
      session: {
        ...createDefaultSession(project),
        viewport: {
          ...createDefaultSession(project).viewport,
          scrollTick: 1_000 as Tick,
          pixelsPerTick: 0.25,
        },
      },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const before = editor.getSnapshot().editor;
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 100,
      y: scene.geometry.layout.roll.y + 100,
    };
    dispatch(editor, {
      type: 'pointer-wheel',
      area: 'roll',
      point,
      deltaX: 20,
      deltaY: 40,
      modifiers: {},
    });
    const after = editor.getSnapshot().editor;
    expect(after.session.viewport.scrollTick).not.toBe(
      before.session.viewport.scrollTick,
    );
    expect(after.session.viewport.scrollTick).toBe(1_160);
    expect(after.session.viewport.scrollY).toBe(
      before.session.viewport.scrollY,
    );
    expect(after.history).toBe(before.history);
    editor.dispose();

    const xyBindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) => (binding.trigger.kind === 'wheel' ? null : binding),
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'wheel', source: 'xy' },
        modifiers: [],
        action: { kind: 'pan', axis: 'both' },
      },
    ]);
    const xyEditor = createRuntime({
      session: {
        ...createDefaultSession(project),
        viewport: {
          ...createDefaultSession(project).viewport,
          scrollTick: 1_000 as Tick,
          pixelsPerTick: 0.25,
        },
      },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings: xyBindings },
      },
    });
    const xyBeforeEditor = xyEditor.getSnapshot().editor;
    const xyBefore = xyBeforeEditor.session.viewport;
    dispatch(xyEditor, {
      type: 'pointer-wheel',
      area: 'roll',
      point,
      deltaX: 20,
      deltaY: -40,
      modifiers: {},
    });
    const xyAfter = xyEditor.getSnapshot().editor.session.viewport;
    expect(xyAfter.scrollTick).toBe(1_080);
    expect(xyAfter.scrollY).not.toBe(xyBefore.scrollY);
    expect(xyEditor.getSnapshot().editor.history).toBe(xyBeforeEditor.history);
    xyEditor.dispose();

    const zoomEditor = createRuntime({
      session: {
        ...createDefaultSession(project),
        viewport: {
          ...createDefaultSession(project).viewport,
          scrollTick: 1_000 as Tick,
        },
      },
    });
    const zoomBefore = zoomEditor.getSnapshot().editor;
    dispatch(zoomEditor, {
      type: 'pointer-wheel',
      area: 'roll',
      point,
      deltaX: 0,
      deltaY: -40,
      modifiers: { ctrl: true },
    });
    expect(
      zoomEditor.getSnapshot().editor.session.viewport.pixelsPerTick,
    ).not.toBe(zoomBefore.session.viewport.pixelsPerTick);
    expect(zoomEditor.getSnapshot().editor.history).toBe(zoomBefore.history);
    zoomEditor.dispose();
  });

  test('keeps wheel source, Tonnetz wheel direction, and active-gesture blocking exact', () => {
    const editor = createRuntime();
    const initial = editor.getSnapshot();
    const node = initial.scene.tonnetz.nodes[0];
    if (node === undefined) throw new Error('Tonnetz node is missing');
    const before = initial.editor.session.viewport;
    dispatch(editor, {
      type: 'pointer-wheel',
      area: 'tonnetz',
      point: node.center,
      deltaX: 20,
      deltaY: 0,
      modifiers: {},
    });
    expect(editor.getSnapshot().editor.session.viewport.tonnetzPanX).toBe(
      before.tonnetzPanX - 20,
    );
    const shifted = editor.getSnapshot().editor.session.viewport;
    dispatch(editor, {
      type: 'pointer-wheel',
      area: 'tonnetz',
      point: node.center,
      deltaX: 0,
      deltaY: 40,
      modifiers: { shift: true },
    });
    expect(editor.getSnapshot().editor.session.viewport.tonnetzPanX).toBe(
      shifted.tonnetzPanX - 40,
    );

    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60);
    if (key === undefined) throw new Error('Keyboard key is missing');
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + 2, y: key.centerY },
      pointerId: 125,
      button: 'left',
      buttons: 1,
    });
    const duringGesture = editor.getSnapshot().editor.session.viewport;
    const roll = editor.getSnapshot().scene.geometry.layout.roll;
    dispatch(editor, {
      type: 'pointer-wheel',
      area: 'roll',
      point: { x: roll.x + 20, y: roll.y + 20 },
      deltaX: 0,
      deltaY: 40,
      modifiers: {},
    });
    expect(editor.getSnapshot().editor.session.viewport).toEqual(duringGesture);
    dispatch(editor, {
      type: 'cancel-gesture',
      reason: 'escape',
    });
    editor.dispose();
  });

  test('opens the resolved menu on click release and keeps the first click target for double-click', () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'double-target',
      { u: 0, v: 0 },
      {
        start: 480 as Tick,
        duration: 240 as TickDuration,
      },
    );
    const secondNote = noteFor(
      project,
      'second-target',
      { u: 0, v: 0 },
      {
        start: 960 as Tick,
        duration: 240 as TickDuration,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [note, secondNote] },
    });
    const scene = editor.getSnapshot().scene;
    const target = scene.roll.notes.find(({ id }) => id === note.id);
    if (target === undefined)
      throw new Error('double-click note is not visible');
    const point = {
      x: target.rect.x + target.rect.width / 2,
      y: target.rect.y + target.rect.height / 2,
    };
    const secondTarget = scene.roll.notes.find(
      ({ id }) => id === secondNote.id,
    );
    if (secondTarget === undefined)
      throw new Error('second double-click note is not visible');
    const secondPoint = {
      x: secondTarget.rect.x + secondTarget.rect.width / 2,
      y: secondTarget.rect.y + secondTarget.rect.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 91,
      button: 'right',
      buttons: 2,
    });
    expect(editor.getSnapshot().contextMenu).toBeNull();
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 91,
      buttons: 0,
    });
    expect(editor.getSnapshot().contextMenu).toEqual({
      point,
      targetId: note.id,
    });
    dispatch(editor, { type: 'close-context-menu' });
    expect(editor.getSnapshot().contextMenu).toBeNull();

    for (const detail of [1, 2]) {
      const pointerId = 91;
      const clickPoint = detail === 1 ? point : secondPoint;
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point: clickPoint,
        pointerId,
        button: 'left',
        buttons: 1,
      });
      dispatch(editor, {
        type: 'pointer-up',
        point: clickPoint,
        pointerId,
        buttons: 0,
      });
      dispatch(editor, {
        type: 'pointer-click-count',
        area: 'roll',
        point: clickPoint,
        pointerId,
        button: 'left',
        detail,
        modifiers: {},
      });
    }
    expect(
      editor.getSnapshot().editor.project.notes.map(({ id }) => id),
    ).toEqual([secondNote.id]);
    for (const detail of [3, 4]) {
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point: secondPoint,
        pointerId: 91,
        button: 'left',
        buttons: 1,
      });
      dispatch(editor, {
        type: 'pointer-up',
        point: secondPoint,
        pointerId: 91,
        buttons: 0,
      });
      dispatch(editor, {
        type: 'pointer-click-count',
        area: 'roll',
        point: secondPoint,
        pointerId: 91,
        button: 'left',
        detail,
        modifiers: {},
      });
    }
    dispatch(editor, {
      type: 'pointer-click-count',
      area: 'roll',
      point: secondPoint,
      pointerId: 91,
      button: 'left',
      detail: 4,
      modifiers: {},
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    editor.dispose();

    const emptyEditor = createRuntime();
    const emptyScene = emptyEditor.getSnapshot().scene;
    const emptyPoint = {
      x: emptyScene.geometry.layout.roll.x + 80,
      y: emptyScene.geometry.layout.roll.y + 50,
    };
    for (const detail of [1, 2]) {
      const pointerId = 100;
      dispatch(emptyEditor, {
        type: 'pointer-down',
        area: 'roll',
        point: emptyPoint,
        pointerId,
        button: 'left',
        buttons: 1,
      });
      dispatch(emptyEditor, {
        type: 'pointer-up',
        point: emptyPoint,
        pointerId,
        buttons: 0,
      });
      dispatch(emptyEditor, {
        type: 'pointer-click-count',
        area: 'roll',
        point: emptyPoint,
        pointerId,
        button: 'left',
        detail,
        modifiers: {},
      });
    }
    expect(emptyEditor.getSnapshot().editor.project.notes).toHaveLength(1);
    emptyEditor.dispose();
  });

  test('resolves double-click from the first press modifiers', () => {
    const project = createDefaultProject();
    const target = noteFor(
      project,
      'first-modifier-target',
      { u: 0, v: 0 },
      {
        start: 480 as Tick,
      },
    );
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'note-body',
      (binding) =>
        binding.trigger.kind === 'double-click' &&
        binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['note-body'],
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: ['ctrl'],
        action: { kind: 'menu' },
      },
    ]);
    const editor = createRuntime({
      project: { ...project, notes: [target] },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const rendered = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === target.id);
    if (rendered === undefined)
      throw new Error('modifier target is not visible');
    const point = {
      x: rendered.rect.x + rendered.rect.width / 2,
      y: rendered.rect.y + rendered.rect.height / 2,
    };
    for (const [index, ctrl] of [true, false].entries()) {
      const pointerId = 110;
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        buttons: 1,
        modifiers: { ctrl },
      });
      dispatch(editor, { type: 'pointer-up', point, pointerId, buttons: 0 });
      dispatch(editor, {
        type: 'pointer-click-count',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        detail: index + 1,
        modifiers: { ctrl },
      });
    }
    expect(editor.getSnapshot().contextMenu).toEqual({
      point,
      targetId: target.id,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    editor.dispose();
  });

  test('resolves a double-click from the first press key snapshot', () => {
    const project = createDefaultProject();
    const target = noteFor(
      project,
      'first-key-target',
      { u: 0, v: 0 },
      { start: 480 as Tick },
    );
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'note-body',
      (binding) =>
        binding.trigger.kind === 'double-click' &&
        binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['note-body'],
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: [],
        key: 'Space',
        action: { kind: 'menu' },
      },
    ]);
    const editor = createRuntime({
      project: { ...project, notes: [target] },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const rendered = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === target.id);
    if (rendered === undefined)
      throw new Error('keyed double-click target is not visible');
    const point = {
      x: rendered.rect.x + rendered.rect.width / 2,
      y: rendered.rect.y + rendered.rect.height / 2,
    };
    for (const [index, keys] of [['Space'], []].entries()) {
      const pointerId = 243;
      const modifiers = {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        ...(keys.length ? { keys } : {}),
      };
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        buttons: 1,
        modifiers,
      });
      dispatch(editor, {
        type: 'pointer-up',
        point,
        pointerId,
        buttons: 0,
        modifiers,
      });
      dispatch(editor, {
        type: 'pointer-click-count',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        detail: index + 1,
        modifiers,
      });
    }
    expect(editor.getSnapshot().contextMenu).toEqual({
      point,
      targetId: target.id,
    });
    editor.dispose();
  });

  test('consumes the modifier chosen by a double-click before resolving input helpers', () => {
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'click' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'double-click', button: 'left' },
        modifiers: ['shift'],
        action: { kind: 'input-note' },
      },
    ]);
    const gestureModifiers = [
      ...DEFAULT_APP_CONFIG.mouse.gestureModifiers,
      {
        scopes: ['input'] as const,
        modifiers: ['shift' as const],
        effect: { kind: 'snap' as const, value: 'off' as const },
      },
    ];
    const editor = createRuntime({
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: {
          ...DEFAULT_APP_CONFIG.mouse,
          bindings,
          gestureModifiers,
        },
      },
    });
    const scene = editor.getSnapshot().scene;
    const row = scene.pitchRows.find(({ midi }) => midi === 60);
    if (row === undefined) throw new Error('MIDI 60 row is not visible');
    const point = {
      x: tickToX(scene.geometry.timeAxis, 243 as Tick),
      y: row.y,
    };
    for (const [index, pointerId] of [124, 124].entries()) {
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        buttons: 1,
        modifiers: { shift: true },
      });
      dispatch(editor, { type: 'pointer-up', point, pointerId, buttons: 0 });
      dispatch(editor, {
        type: 'pointer-click-count',
        area: 'roll',
        point,
        pointerId,
        button: 'left',
        detail: index + 1,
        modifiers: { shift: true },
      });
    }
    expect(editor.getSnapshot().editor.project.notes[0]?.start).toBe(240);
    editor.dispose();
  });

  test('consumes the resolved single-click modifier before resolving input helpers', () => {
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'click' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'click', button: 'left' },
        modifiers: ['shift'],
        action: { kind: 'input-note' },
      },
    ]);
    const gestureModifiers = [
      ...DEFAULT_APP_CONFIG.mouse.gestureModifiers,
      {
        scopes: ['input'] as const,
        modifiers: ['shift' as const],
        effect: { kind: 'snap' as const, value: 'off' as const },
      },
    ];
    const editor = createRuntime({
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: {
          ...DEFAULT_APP_CONFIG.mouse,
          bindings,
          gestureModifiers,
        },
      },
    });
    const scene = editor.getSnapshot().scene;
    const row = scene.pitchRows.find(({ midi }) => midi === 60);
    if (row === undefined) throw new Error('MIDI 60 row is not visible');
    const point = {
      x: tickToX(scene.geometry.timeAxis, 243 as Tick),
      y: row.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 126,
      button: 'left',
      buttons: 1,
      modifiers: { shift: true },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 126,
      buttons: 0,
      modifiers: { shift: true },
    });
    expect(editor.getSnapshot().editor.project.notes[0]?.start).toBe(240);
    editor.dispose();
  });

  test('does not resolve a second click after its press dragged', () => {
    const project = createDefaultProject();
    const firstNote = noteFor(
      project,
      'click-first',
      { u: 0, v: 0 },
      {
        start: 480 as Tick,
      },
    );
    const secondNote = noteFor(
      project,
      'drag-second',
      { u: 0, v: 0 },
      {
        start: 960 as Tick,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [firstNote, secondNote] },
    });
    const notes = editor.getSnapshot().scene.roll.notes;
    const firstRect = notes.find(({ id }) => id === firstNote.id)?.rect;
    const secondRect = notes.find(({ id }) => id === secondNote.id)?.rect;
    if (firstRect === undefined || secondRect === undefined)
      throw new Error('double-click fixtures are not visible');
    const centerOf = (rect: typeof firstRect) => ({
      x: rect.x + rect.width / 2,
      y: rect.y + rect.height / 2,
    });
    const firstPoint = centerOf(firstRect);
    const secondPoint = centerOf(secondRect);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: firstPoint,
      pointerId: 130,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: firstPoint,
      pointerId: 130,
      buttons: 0,
    });
    dispatch(editor, {
      type: 'pointer-click-count',
      area: 'roll',
      point: firstPoint,
      pointerId: 130,
      button: 'left',
      detail: 1,
      modifiers: {},
    });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: secondPoint,
      pointerId: 130,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: secondPoint.x + 80, y: secondPoint.y },
      pointerId: 130,
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: secondPoint.x + 80, y: secondPoint.y },
      pointerId: 130,
      buttons: 0,
    });
    dispatch(editor, {
      type: 'pointer-click-count',
      area: 'roll',
      point: secondPoint,
      pointerId: 130,
      button: 'left',
      detail: 2,
      modifiers: {},
    });
    expect(
      editor
        .getSnapshot()
        .editor.project.notes.some(({ id }) => id === firstNote.id),
    ).toBe(true);
    editor.dispose();
  });

  test('calculates drag zoom from its starting viewport and keeps the zoom on cancel', () => {
    const project = createDefaultProject();
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        action: { kind: 'zoom', axis: 'time', inputAxis: 'x' },
      },
    ]);
    const session = createDefaultSession(project);
    const config = {
      ...DEFAULT_APP_CONFIG,
      mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
    };
    const editor = createRuntime({
      session: {
        ...session,
        viewport: { ...session.viewport, scrollTick: 1_000 as Tick },
      },
      config,
    });
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 80,
      y: scene.geometry.layout.roll.y + 80,
    };
    const initial = editor.getSnapshot().editor;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 120,
      button: 'left',
      buttons: 1,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 100, y: point.y },
      pointerId: 120,
      buttons: 1,
    });
    const preview = editor.getSnapshot().editor.session.viewport;
    expect(preview.pixelsPerTick).toBeCloseTo(
      initial.session.viewport.pixelsPerTick * 1.2,
      10,
    );
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 100, y: point.y },
      pointerId: 120,
      buttons: 1,
    });
    expect(editor.getSnapshot().editor.session.viewport).toEqual(preview);
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 100, y: point.y },
      pointerId: 120,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.history).toBe(initial.history);
    expect(editor.getSnapshot().gestureActive).toBe(false);

    const direct = createRuntime({
      session: {
        ...session,
        viewport: { ...session.viewport, scrollTick: 1_000 as Tick },
      },
      config,
    });
    const directScene = direct.getSnapshot().scene;
    const directPoint = {
      x: directScene.geometry.layout.roll.x + 80,
      y: directScene.geometry.layout.roll.y + 80,
    };
    dispatch(direct, {
      type: 'pointer-down',
      area: 'roll',
      point: directPoint,
      pointerId: 124,
      button: 'left',
      buttons: 1,
    });
    dispatch(direct, {
      type: 'pointer-move',
      point: { x: directPoint.x + 100, y: directPoint.y },
      pointerId: 124,
      buttons: 1,
    });
    expect(direct.getSnapshot().editor.session.viewport).toEqual(preview);
    direct.dispose();

    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 121,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 40, y: point.y },
      pointerId: 121,
      buttons: 1,
    });
    const beforeCancel = editor.getSnapshot().editor.session.viewport;
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.session.viewport).toEqual(beforeCancel);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().editor.history).toBe(initial.history);
    editor.dispose();
  });

  test('calculates drag pan from its starting viewport without creating history', () => {
    const project = createDefaultProject();
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        action: { kind: 'pan', axis: 'time' },
      },
    ]);
    const session = createDefaultSession(project);
    const editor = createRuntime({
      session: {
        ...session,
        viewport: { ...session.viewport, scrollTick: 1_000 as Tick },
      },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 80,
      y: scene.geometry.layout.roll.y + 80,
    };
    const initial = editor.getSnapshot().editor;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 122,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 80, y: point.y },
      pointerId: 122,
      buttons: 1,
    });
    const preview = editor.getSnapshot().editor.session.viewport;
    expect(preview.scrollTick).not.toBe(initial.session.viewport.scrollTick);
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 80, y: point.y },
      pointerId: 122,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.history).toBe(initial.history);
    editor.dispose();
  });

  test('resolves a keyed drag and re-evaluates consumed and available keys during note movement', () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'keyed-move',
      { u: 0, v: 0 },
      {
        start: 480 as Tick,
      },
    );
    const session = createDefaultSession({ ...project, notes: [note] });
    const bindings = mapPointerContext(
      mapPointerContext(
        DEFAULT_APP_CONFIG.mouse.bindings,
        'roll-empty',
        (binding) =>
          binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
            ? null
            : binding,
      ),
      'note-body',
      (binding) =>
        binding.trigger.kind === 'drag' &&
        binding.trigger.button === 'left' &&
        binding.action.kind === 'move-note'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        key: 'Space',
        action: { kind: 'pan', axis: 'time' },
      },
      {
        contexts: ['note-body'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        key: 'Space',
        action: { kind: 'move-note' },
      },
    ]);
    const gestureModifiers = [
      ...mapGestureScope(
        DEFAULT_APP_CONFIG.mouse.gestureModifiers,
        'move',
        (binding) => binding,
      ),
      {
        scopes: ['move'] as const,
        modifiers: [],
        key: 'Space',
        effect: { kind: 'duplicate' as const },
      },
      {
        scopes: ['move'] as const,
        modifiers: [],
        key: 'r',
        effect: { kind: 'duplicate' as const },
      },
    ];
    const keyedConfig = {
      ...DEFAULT_APP_CONFIG,
      mouse: {
        ...DEFAULT_APP_CONFIG.mouse,
        bindings,
        gestureModifiers,
      },
    };
    const editor = createRuntime({
      project: { ...project, notes: [note] },
      session: { ...session, selection: [note.id] },
      config: keyedConfig,
    });
    const emptyScene = editor.getSnapshot().scene;
    const roll = emptyScene.geometry.layout.roll;
    const panPoint = { x: roll.x + 80, y: roll.y + 80 };
    const beforePan = editor.getSnapshot().editor.session.viewport.scrollTick;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: panPoint,
      pointerId: 240,
      button: 'left',
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: [' '],
      },
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: panPoint.x - 40, y: panPoint.y },
      pointerId: 240,
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    expect(editor.getSnapshot().editor.session.viewport.scrollTick).not.toBe(
      beforePan,
    );
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: panPoint.x - 40, y: panPoint.y },
      pointerId: 240,
      buttons: 0,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });

    const movedScene = editor.getSnapshot().scene;
    const rendered = movedScene.roll.notes.find(({ id }) => id === note.id);
    if (rendered === undefined) throw new Error('keyed note is not visible');
    const notePoint = {
      x: rendered.rect.x + rendered.rect.width / 2,
      y: rendered.rect.y + rendered.rect.height / 2,
    };
    const dragTo = { x: notePoint.x + 32, y: notePoint.y };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: notePoint,
      pointerId: 241,
      button: 'left',
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: dragTo,
      pointerId: 241,
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    dispatch(editor, {
      type: 'pointer-modifiers',
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space', 'r'],
      },
    });
    dispatch(editor, {
      type: 'pointer-modifiers',
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: dragTo,
      pointerId: 241,
      buttons: 0,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);

    const latest = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === note.id);
    if (latest === undefined) throw new Error('moved note is not visible');
    const latestPoint = {
      x: latest.rect.x + latest.rect.width / 2,
      y: latest.rect.y + latest.rect.height / 2,
    };
    const latestDragTo = { x: latestPoint.x + 32, y: latestPoint.y };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: latestPoint,
      pointerId: 242,
      button: 'left',
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space'],
      },
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: latestDragTo,
      pointerId: 242,
      buttons: 1,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space', 'r'],
      },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: latestDragTo,
      pointerId: 242,
      buttons: 0,
      modifiers: {
        ctrl: false,
        shift: false,
        alt: false,
        meta: false,
        keys: ['Space', 'r'],
      },
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
    editor.dispose();
  });

  test('applies the next pan delta immediately after clamping at the time origin', () => {
    const base = createDefaultProject();
    const project = {
      ...base,
      notes: [
        noteFor(base, 'far-note', { u: 0, v: 0 }, { start: 50_000 as Tick }),
      ],
    };
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        action: { kind: 'pan', axis: 'time' },
      },
    ]);
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        viewport: {
          ...createDefaultSession(project).viewport,
          pixelsPerTick: 0.25,
        },
      },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 80,
      y: scene.geometry.layout.roll.y + 80,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 123,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 80, y: point.y },
      pointerId: 123,
      buttons: 1,
    });
    expect(editor.getSnapshot().editor.session.viewport.scrollTick).toBe(0);
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 75, y: point.y },
      pointerId: 123,
      buttons: 1,
    });
    expect(editor.getSnapshot().editor.session.viewport.scrollTick).toBe(20);
    dispatch(editor, {
      type: 'cancel-gesture',
      reason: 'escape',
    });
    editor.dispose();
  });

  test('keeps whole-song looping off after a ruler right-click', () => {
    const project = createDefaultProject();
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        loop: { start: 240 as Tick, end: 960 as Tick },
        loopEnabled: false,
      },
    });
    const scene = editor.getSnapshot().scene;
    const click = {
      x: tickToX(scene.geometry.timeAxis, 480 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: click,
      pointerId: 48,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 48, point: click });

    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(false);
    editor.dispose();
  });

  test('toggles whole-song looping without storing or showing a range', () => {
    const editor = createRuntime();

    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });

    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);
    expect(editor.getSnapshot().scene.ruler.loop).toBeNull();

    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });

    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(false);
    editor.dispose();
  });

  test('keeps whole-song looping on after a ruler right-click', () => {
    const editor = createRuntime();
    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    const scene = editor.getSnapshot().scene;
    const click = {
      x: tickToX(scene.geometry.timeAxis, 480 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: click,
      pointerId: 47,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 47, point: click });

    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);
    editor.dispose();
  });

  test('replaces whole-song looping with a range after a ruler right-drag', () => {
    const editor = createRuntime();
    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    const scene = editor.getSnapshot().scene;
    const y =
      scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2;
    const start = { x: tickToX(scene.geometry.timeAxis, 240 as Tick), y };
    const end = { x: tickToX(scene.geometry.timeAxis, 960 as Tick), y };

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 48,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-move', pointerId: 48, point: end });
    dispatch(editor, { type: 'pointer-up', pointerId: 48, point: end });

    expect(editor.getSnapshot().editor.session.loop).toEqual({
      start: 240,
      end: 960,
    });
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);
    editor.dispose();
  });

  test.each([true, false])(
    'toggles an existing loop without changing its range from %s',
    (loopEnabled) => {
      const project = { ...createDefaultProject(), ppq: 480 };
      const loop = { start: 240 as Tick, end: 960 as Tick };
      const editor = createRuntime({
        project,
        session: {
          ...createDefaultSession(project),
          loop,
          loopEnabled,
        },
      });

      dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });

      const snapshot = editor.getSnapshot();
      expect(snapshot.editor.session.loop).toEqual(loop);
      expect(snapshot.editor.session.loopEnabled).toBe(!loopEnabled);
      expect(snapshot.scene.ruler.loop?.enabled).toBe(!loopEnabled);
      editor.dispose();
    },
  );

  test('does not add loop changes to editor history', () => {
    const editor = createRuntime();
    const history = editor.getSnapshot().editor.history;

    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });

    expect(editor.getSnapshot().editor.history).toBe(history);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('commits a loop range after previewing it during playback', async () => {
    const project = createDefaultProject();
    const note = noteFor(project, 'loop-playback-lock', { u: 0, v: 0 });
    const editor = createRuntime({ project: { ...project, notes: [note] } });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().playing).toBe(true);

    const scene = editor.getSnapshot().scene;
    const start = {
      x: tickToX(scene.geometry.timeAxis, 240 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    const end = {
      x: tickToX(scene.geometry.timeAxis, 960 as Tick),
      y: start.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 44,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-move', pointerId: 44, point: end });
    const preview = editor.getSnapshot();
    expect(preview.gestureActive).toBe(true);
    expect(preview.editor.session.loop).toBeNull();
    expect(preview.scene.ruler.loop).toEqual({
      x: start.x,
      width: end.x - start.x,
      enabled: true,
    });

    dispatch(editor, { type: 'pointer-up', pointerId: 44, point: end });
    expect(editor.getSnapshot().editor.session.loop).toEqual({
      start: 240,
      end: 960,
    });
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('cancels a loop-range preview during playback without changing the session', async () => {
    const project = createDefaultProject();
    const note = noteFor(project, 'loop-cancel-playback', { u: 0, v: 0 });
    const originalLoop = { start: 240 as Tick, end: 960 as Tick };
    const editor = createRuntime({
      project: { ...project, notes: [note] },
      session: {
        ...createDefaultSession(project),
        loop: originalLoop,
        loopEnabled: true,
      },
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();

    const scene = editor.getSnapshot().scene;
    const start = {
      x: tickToX(scene.geometry.timeAxis, 1200 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    const end = {
      x: tickToX(scene.geometry.timeAxis, 1920 as Tick),
      y: start.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 45,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-move', pointerId: 45, point: end });
    dispatch(editor, { type: 'shortcut', command: 'cancel' });

    expect(editor.getSnapshot().editor.session.loop).toEqual(originalLoop);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('clears a loop with a ruler right-click during playback', async () => {
    const project = createDefaultProject();
    const note = noteFor(project, 'loop-clear-playback', { u: 0, v: 0 });
    const editor = createRuntime({
      project: { ...project, notes: [note] },
      session: {
        ...createDefaultSession(project),
        loop: { start: 240 as Tick, end: 960 as Tick },
        loopEnabled: true,
      },
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();

    const scene = editor.getSnapshot().scene;
    const click = {
      x: tickToX(scene.geometry.timeAxis, 480 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: click,
      pointerId: 46,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 46, point: click });

    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test.each(['cancel-gesture', 'shortcut', 'app-hidden'] as const)(
    'restores the original head when cancelled through %s',
    (cancelPath) => {
      const project = createDefaultProject();
      const editor = createRuntime({
        project,
        session: {
          ...createDefaultSession(project),
          editHead: 600 as Tick,
        },
      });
      const scene = editor.getSnapshot().scene;
      const point = {
        x: tickToX(scene.geometry.timeAxis, 240 as Tick),
        y:
          scene.geometry.layout.ruler.y +
          scene.geometry.layout.ruler.height / 2,
      };
      dispatch(editor, {
        type: 'pointer-down',
        area: 'ruler',
        point,
        pointerId: 12,
      });
      dispatch(editor, {
        type: 'pointer-move',
        pointerId: 12,
        point: { ...point, x: tickToX(scene.geometry.timeAxis, 960 as Tick) },
      });
      expect(editor.getSnapshot().editor.session.editHead).toBe(960);

      if (cancelPath === 'cancel-gesture') {
        dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
      } else if (cancelPath === 'shortcut') {
        dispatch(editor, { type: 'shortcut', command: 'cancel' });
      } else {
        dispatch(editor, { type: 'app-hidden' });
      }

      expect(editor.getSnapshot().editor.session.editHead).toBe(600);
      expect(editor.getSnapshot().gestureActive).toBe(false);
      expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
      editor.dispose();
    },
  );

  test('clamps head scrubbing to both visible roll edges', () => {
    const editor = createRuntime();
    const scene = editor.getSnapshot().scene;
    const { layout } = scene.geometry;
    const rulerY = layout.ruler.y + layout.ruler.height / 2;

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: { x: layout.roll.x, y: rulerY },
      pointerId: 21,
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 21,
      point: { x: layout.roll.x - 500, y: rulerY },
    });
    const atLeftEdge = editor.getSnapshot();
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 21,
      point: { x: layout.roll.x, y: rulerY },
    });
    expect(editor.getSnapshot()).toBe(atLeftEdge);

    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 21,
      point: { x: layout.roll.x + layout.roll.width + 500, y: rulerY },
    });
    const atRightEdge = editor.getSnapshot();
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 21,
      point: { x: layout.roll.x + layout.roll.width, y: rulerY },
    });
    expect(editor.getSnapshot()).toBe(atRightEdge);
    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 21,
      point: { x: layout.roll.x + layout.roll.width + 500, y: rulerY },
    });
    editor.dispose();
  });

  test('blocks viewport changes, note input, and shortcuts during head scrubbing', () => {
    const project = createDefaultProject();
    const existing = noteFor(project, 'scrub-block-note', { u: 0, v: 0 });
    const editor = createRuntime({
      project: { ...project, notes: [existing] },
    });
    const initial = editor.getSnapshot();
    const scene = initial.scene;
    const point = {
      x: tickToX(scene.geometry.timeAxis, 240 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 31,
    });
    const active = editor.getSnapshot();
    const viewport = active.editor.session.viewport;
    const projectBefore = active.editor.project;

    dispatch(editor, {
      type: 'zoom-time',
      factor: 2,
      anchorX: point.x,
    });
    dispatch(editor, { type: 'scroll-time', deltaX: 80 });
    dispatch(editor, { type: 'scroll-pitch', deltaY: 80 });
    dispatch(editor, { type: 'pan-tonnetz', deltaX: 80 });
    expect(editor.getSnapshot().editor.session.viewport).toBe(viewport);

    const key = scene.keyboard.keys.find(({ midi }) => midi === 64)!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: {
        x: key.rect.x + key.rect.width / 2,
        y: key.centerY,
      },
      pointerId: 32,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: {
        x: key.rect.x + key.rect.width / 2,
        y: key.centerY,
      },
      pointerId: 32,
    });
    dispatch(editor, { type: 'shortcut', command: 'seek-next-grid' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(editor.getSnapshot().editor.project).toBe(projectBefore);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().gestureActive).toBe(true);

    dispatch(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().gestureActive).toBe(false);
    editor.dispose();
  });

  test('begins a timeline scrub without stopping playback', async () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'scrub-playback-note',
      { u: 0, v: 0 },
      {
        duration: 960 as TickDuration,
      },
    );
    const editor = createRuntime({ project: { ...project, notes: [note] } });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    expect(editor.getSnapshot().playing).toBe(true);

    const scene = editor.getSnapshot().scene;
    const point = {
      x: tickToX(scene.geometry.timeAxis, 480 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 41,
    });
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBe(480);
    dispatch(editor, { type: 'pointer-up', pointerId: 41, point });
    editor.dispose();
  });

  test('keeps timeline click behavior as a snapped one-shot seek', () => {
    const editor = createRuntime();
    const scene = editor.getSnapshot().scene;
    const point = {
      x: tickToX(scene.geometry.timeAxis, 250 as Tick),
      y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 51,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    dispatch(editor, { type: 'pointer-up', pointerId: 51, point });
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    editor.dispose();
  });

  test('keeps no-op snapshots stable and publishes pending playback to subscribers', () => {
    const editor = createRuntime();
    let notifications = 0;
    const unsubscribe = editor.subscribe(() => {
      notifications += 1;
    });
    const before = editor.getSnapshot();

    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 9,
      point: { x: 1, y: 1 },
    });
    expect(editor.getSnapshot()).toBe(before);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    const pending = editor.getSnapshot();
    expect(pending).not.toBe(before);
    expect(pending.playing).toBe(true);
    expect(notifications).toBe(1);

    unsubscribe();
    dispatch(editor, { type: 'set-snap-enabled', value: false });
    expect(editor.getSnapshot()).not.toBe(pending);
    expect(notifications).toBe(1);
    editor.dispose();
  });

  test('adds one undoable note from each visible input area and floors roll start to its cell', () => {
    const tonnetz = createRuntime();
    const tonnetzScene = tonnetz.getSnapshot().scene;
    const node = tonnetzScene.tonnetz.nodes.find(
      (candidate) =>
        candidate.midi === 60 &&
        candidate.coord.u === 0 &&
        candidate.coord.v === 0,
    )!;
    finishPointer(tonnetz, 'tonnetz', node.center);
    expect(tonnetz.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(tonnetz.getSnapshot().editor.history.past).toHaveLength(1);
    tonnetz.dispose();

    const keyboard = createRuntime();
    const keyboardScene = keyboard.getSnapshot().scene;
    const key = keyboardScene.keyboard.keys.find(
      (candidate) => candidate.midi === 60,
    )!;
    const keyPoint = {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    };
    finishPointer(keyboard, 'keyboard', keyPoint);
    expect(keyboard.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(keyboard.getSnapshot().editor.history.past).toHaveLength(1);
    keyboard.dispose();

    const roll = createRuntime();
    const rollScene = roll.getSnapshot().scene;
    const row = rollScene.pitchRows.find((candidate) => candidate.midi === 60)!;
    const cellLine = rollScene.roll.gridLines.find(
      (candidate) => candidate.kind === 'grid' && candidate.tick === 240,
    )!;
    const rollPoint = { x: cellLine.x + 1, y: row.y };
    finishPointer(roll, 'roll', rollPoint);
    expect(roll.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(roll.getSnapshot().editor.project.notes[0]?.start).toBe(240);
    expect(roll.getSnapshot().editor.session.editHead).toBe(240);
    expect(roll.getSnapshot().editor.history.past).toHaveLength(1);
    roll.dispose();
  });

  test('uses one grid cell for clicks from every input area and after a drag returns near its anchor', () => {
    const quarterRoll = createRuntime();
    dispatch(quarterRoll, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    const rollScene = quarterRoll.getSnapshot().scene;
    const rollRow = rollScene.pitchRows.find(({ midi }) => midi === 60)!;
    const rollPoint = {
      x: tickToX(rollScene.geometry.timeAxis, 100 as Tick),
      y: rollRow.y,
    };
    finishPointer(quarterRoll, 'roll', rollPoint);
    expect(quarterRoll.getSnapshot().editor.project.notes[0]?.duration).toBe(
      960,
    );
    quarterRoll.dispose();

    const quarterKeyboard = createRuntime();
    dispatch(quarterKeyboard, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    const key = quarterKeyboard
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    finishPointer(quarterKeyboard, 'keyboard', {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    expect(
      quarterKeyboard.getSnapshot().editor.project.notes[0]?.duration,
    ).toBe(960);
    quarterKeyboard.dispose();

    const quarterTonnetz = createRuntime();
    dispatch(quarterTonnetz, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    const node = quarterTonnetz
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        ({ midi, coord }) => midi === 60 && coord.u === 0 && coord.v === 0,
      )!;
    finishPointer(quarterTonnetz, 'tonnetz', node.center);
    expect(quarterTonnetz.getSnapshot().editor.project.notes[0]?.duration).toBe(
      960,
    );
    quarterTonnetz.dispose();

    const unsnapped = createRuntime();
    dispatch(unsnapped, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    dispatch(unsnapped, { type: 'set-snap-enabled', value: false });
    const unsnappedKey = unsnapped
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    finishPointer(unsnapped, 'keyboard', {
      x: unsnappedKey.rect.x + unsnappedKey.rect.width / 2,
      y: unsnappedKey.centerY,
    });
    expect(unsnapped.getSnapshot().editor.project.notes[0]?.duration).toBe(960);
    unsnapped.dispose();

    const returnedDrag = createRuntime();
    dispatch(returnedDrag, {
      type: 'set-grid',
      value: { noteQuarters: 1, kind: 'straight', swing: 0 },
    });
    dispatch(returnedDrag, {
      type: 'set-head-after-insert',
      value: 'drag-end',
    });
    const dragKey = returnedDrag
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    const start = {
      x: dragKey.rect.x + dragKey.rect.width / 2,
      y: dragKey.centerY,
    };
    dispatch(returnedDrag, {
      type: 'pointer-down',
      area: 'keyboard',
      point: start,
      pointerId: 42,
    });
    dispatch(returnedDrag, {
      type: 'pointer-move',
      point: { x: start.x + 8, y: start.y },
      pointerId: 42,
    });
    dispatch(returnedDrag, {
      type: 'pointer-move',
      point: { x: start.x + 2, y: start.y },
      pointerId: 42,
    });
    dispatch(returnedDrag, {
      type: 'pointer-up',
      point: { x: start.x + 2, y: start.y },
      pointerId: 42,
    });
    expect(returnedDrag.getSnapshot().editor.project.notes[0]?.duration).toBe(
      960,
    );
    expect(returnedDrag.getSnapshot().editor.session.editHead).toBe(960);
    returnedDrag.dispose();
  });

  test('uses triplet lines for seeking, click length, and grid rounding state', () => {
    const editor = createRuntime();
    dispatch(editor, {
      type: 'set-grid',
      value: { noteQuarters: 0.5, kind: 'triplet', swing: 0 },
    });
    expect(editor.getSnapshot().gridRounded).toBe(false);

    dispatch(editor, { type: 'shortcut', command: 'seek-next-grid' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(320);
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    finishPointer(editor, 'keyboard', {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    expect(editor.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 320,
      duration: 320,
    });
    editor.dispose();
  });

  test('rejects invalid grids with a notice and toggles snapping by shortcut', () => {
    const editor = createRuntime();
    const originalGrid = editor.getSnapshot().editor.session.grid;
    dispatch(editor, {
      type: 'set-grid',
      value: { noteQuarters: 0, kind: 'straight', swing: 0 },
    });
    expect(editor.getSnapshot().editor.session.grid).toBe(originalGrid);
    expect(editor.getSnapshot().notices.at(-1)?.message).toBe(
      'スナップ間隔の設定が無効です。',
    );

    dispatch(editor, { type: 'shortcut', command: 'toggle-snap' });
    expect(editor.getSnapshot().editor.session.snapEnabled).toBe(false);
    dispatch(editor, { type: 'shortcut', command: 'toggle-snap' });
    expect(editor.getSnapshot().editor.session.snapEnabled).toBe(true);
    editor.dispose();
  });

  test('uses the same floored roll anchor in either direction and retains Tonnetz coordinates', () => {
    const project = createDefaultProject();
    const session = {
      ...createDefaultSession(project),
      editHead: 480 as Tick,
    };
    const tonnetz = createRuntime({ project, session });
    const node = tonnetz
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        (candidate) =>
          candidate.midi === 60 &&
          candidate.coord.u === 0 &&
          candidate.coord.v === 0,
      )!;
    dispatch(tonnetz, {
      type: 'pointer-down',
      area: 'tonnetz',
      point: node.center,
      pointerId: 3,
    });
    dispatch(tonnetz, {
      type: 'pointer-up',
      point: { x: node.center.x - 30, y: node.center.y },
      pointerId: 3,
    });
    const indirectNote = tonnetz.getSnapshot().editor.project.notes[0];
    expect(indirectNote).toMatchObject({ start: 240, duration: 240 });
    expect(indirectNote?.pitch.coord).toEqual(node.coord);
    tonnetz.dispose();

    const rollRight = createRuntime({ project });
    const rightScene = rollRight.getSnapshot().scene;
    const rightRow = rightScene.pitchRows.find(({ midi }) => midi === 60)!;
    const rightPoint = {
      x: tickToX(rightScene.geometry.timeAxis, 400 as Tick),
      y: rightRow.y,
    };
    dispatch(rollRight, {
      type: 'pointer-down',
      area: 'roll',
      point: rightPoint,
      pointerId: 4,
    });
    expect(rollRight.getSnapshot().scene.editHead.x).toBe(
      tickToX(rightScene.geometry.timeAxis, 240 as Tick),
    );
    dispatch(rollRight, {
      type: 'pointer-up',
      point: { x: rightPoint.x + 30, y: rightPoint.y },
      pointerId: 4,
    });
    expect(rollRight.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 240,
      duration: 480,
    });
    rollRight.dispose();

    const rollLeft = createRuntime({ project });
    const leftScene = rollLeft.getSnapshot().scene;
    const leftRow = leftScene.pitchRows.find(({ midi }) => midi === 60)!;
    const leftPoint = {
      x: tickToX(leftScene.geometry.timeAxis, 400 as Tick),
      y: leftRow.y,
    };
    dispatch(rollLeft, {
      type: 'pointer-down',
      area: 'roll',
      point: leftPoint,
      pointerId: 5,
    });
    expect(rollLeft.getSnapshot().scene.editHead.x).toBe(
      tickToX(leftScene.geometry.timeAxis, 240 as Tick),
    );
    dispatch(rollLeft, {
      type: 'pointer-up',
      point: { x: leftPoint.x - 30, y: leftPoint.y },
      pointerId: 5,
    });
    expect(rollLeft.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 0,
      duration: 240,
    });
    rollLeft.dispose();
  });

  test('piano-roll endpoints are independent of the pressed position and viewport origin', () => {
    const project = createDefaultProject();
    for (const pressedTick of [250, 470]) {
      const editor = createRuntime({ project });
      const scene = editor.getSnapshot().scene;
      const row = scene.pitchRows.find(({ midi }) => midi === 60)!;
      const start = {
        x: tickToX(scene.geometry.timeAxis, pressedTick as Tick),
        y: row.y,
      };
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point: start,
        pointerId: pressedTick,
      });
      dispatch(editor, {
        type: 'pointer-up',
        point: {
          ...start,
          x: tickToX(scene.geometry.timeAxis, 640 as Tick),
        },
        pointerId: pressedTick,
      });
      expect(editor.getSnapshot().editor.project.notes[0]).toMatchObject({
        start: 240,
        duration: 480,
      });
      editor.dispose();
    }

    const sameCellLeft = createRuntime({ project });
    const leftScene = sameCellLeft.getSnapshot().scene;
    const leftRow = leftScene.pitchRows.find(({ midi }) => midi === 60)!;
    const leftStart = {
      x: tickToX(leftScene.geometry.timeAxis, 470 as Tick),
      y: leftRow.y,
    };
    dispatch(sameCellLeft, {
      type: 'pointer-down',
      area: 'roll',
      point: leftStart,
      pointerId: 470,
    });
    dispatch(sameCellLeft, {
      type: 'pointer-up',
      point: {
        ...leftStart,
        x: tickToX(leftScene.geometry.timeAxis, 300 as Tick),
      },
      pointerId: 470,
    });
    expect(sameCellLeft.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 240,
      duration: 240,
    });
    sameCellLeft.dispose();

    const session = createDefaultSession(project);
    const scrolled = createRuntime({
      project,
      session: {
        ...session,
        viewport: { ...session.viewport, scrollTick: 1200 as Tick },
      },
    });
    const scrolledScene = scrolled.getSnapshot().scene;
    const scrolledRow = scrolledScene.pitchRows.find(
      ({ midi }) => midi === 60,
    )!;
    const scrolledStart = {
      x: tickToX(scrolledScene.geometry.timeAxis, 1600 as Tick),
      y: scrolledRow.y,
    };
    dispatch(scrolled, {
      type: 'pointer-down',
      area: 'roll',
      point: scrolledStart,
      pointerId: 1600,
    });
    dispatch(scrolled, {
      type: 'pointer-up',
      point: {
        ...scrolledStart,
        x: tickToX(scrolledScene.geometry.timeAxis, 1840 as Tick),
      },
      pointerId: 1600,
    });
    expect(
      scrolled.getSnapshot().editor.session.viewport.scrollTick,
    ).toBeGreaterThan(0);
    expect(scrolled.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 1440,
      duration: 480,
    });
    scrolled.dispose();
  });

  test('roll gesture moves only the scene head until commit, then cancel and undo restore the prior head', () => {
    const project = createDefaultProject();
    const previousHead = 600 as Tick;
    const editor = createRuntime({
      project,
      session: { ...createDefaultSession(project), editHead: previousHead },
    });
    const initial = editor.getSnapshot();
    const row = initial.scene.pitchRows.find(({ midi }) => midi === 60)!;
    const point = {
      x: tickToX(initial.scene.geometry.timeAxis, 400 as Tick),
      y: row.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 16,
    });
    expect(editor.getSnapshot().scene.editHead.x).toBe(
      tickToX(initial.scene.geometry.timeAxis, 240 as Tick),
    );
    expect(editor.getSnapshot().editor.session.editHead).toBe(previousHead);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    dispatch(editor, { type: 'shortcut', command: 'cancel' });
    expect(editor.getSnapshot().scene.editHead.x).toBe(
      tickToX(initial.scene.geometry.timeAxis, previousHead),
    );
    expect(editor.getSnapshot().editor.session.editHead).toBe(previousHead);

    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 17,
    });
    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 17,
      point: { ...point, x: point.x - 30 },
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(previousHead);
    editor.dispose();
  });

  test('drag-end roll gestures move the displayed cross-section during the drag', () => {
    const project = createDefaultProject();
    const activeNote = noteFor(
      project,
      'head-cross-section',
      { u: 0, v: 0 },
      {
        start: 480 as Tick,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [activeNote] },
      session: {
        ...createDefaultSession(project),
        headAfterInsert: 'drag-end',
      },
    });
    const initial = editor.getSnapshot();
    const row = initial.scene.pitchRows.find(({ midi }) => midi === 60)!;
    const start = {
      x: tickToX(initial.scene.geometry.timeAxis, 400 as Tick),
      y: row.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 19,
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 19,
      point: {
        ...start,
        x: tickToX(initial.scene.geometry.timeAxis, 500 as Tick),
      },
    });

    const moving = editor.getSnapshot();
    expect(moving.scene.editHead.x).toBe(
      tickToX(initial.scene.geometry.timeAxis, 480 as Tick),
    );
    expect(moving.editor.session.editHead).toBe(0);
    const activeGlow = moving.scene.pitchBands.find(
      ({ midi }) => midi === 60,
    )?.glow;
    const displayedActiveNote = moving.scene.roll.notes.find(
      ({ active }) => active,
    );
    expect(activeGlow?.level).toBe('active');
    expect(activeGlow?.style.fill).toEqual(
      displayedActiveNote?.colorSegments[0]?.style.fill,
    );
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(
      editor.getSnapshot().scene.pitchBands.find(({ midi }) => midi === 60)
        ?.glow ?? null,
    ).toBeNull();
    editor.dispose();
  });

  test('stores the clicked Tonnetz coordinate and the displayed representative for a key', () => {
    const tonnetz = createRuntime();
    const node = tonnetz
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        (candidate) =>
          candidate.midi === 60 &&
          candidate.coord.u === 0 &&
          candidate.coord.v === 0,
      )!;
    finishPointer(tonnetz, 'tonnetz', node.center);
    expect(tonnetz.getSnapshot().editor.project.notes[0]?.pitch.coord).toEqual(
      node.coord,
    );
    tonnetz.dispose();

    const keyboard = createRuntime();
    const before = keyboard.getSnapshot();
    const key = before.scene.keyboard.keys.find(
      (candidate) => candidate.midi === 60,
    )!;
    const projection = representativeProjection(before.scene.geometry.tonnetz!);
    const expected = pitchFromMidi(
      before.editor.project.space,
      key.midi,
      DEFAULT_MIDI_REFERENCE,
      projection,
    );
    expect(expected.ok).toBe(true);
    finishPointer(keyboard, 'keyboard', {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    expect(keyboard.getSnapshot().editor.project.notes[0]?.pitch).toEqual(
      expected.ok ? expected.value : null,
    );
    keyboard.dispose();
  });

  test('previews a drag without changing Project and restores the original scene on cancel', () => {
    const editor = createRuntime();
    const before = editor.getSnapshot();
    const node = before.scene.tonnetz.nodes.find(
      (candidate) =>
        candidate.midi === 60 &&
        candidate.coord.u === 0 &&
        candidate.coord.v === 0,
    )!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'tonnetz',
      point: node.center,
      pointerId: 3,
    });
    dispatch(editor, {
      type: 'pointer-move',
      pointerId: 3,
      point: { x: node.center.x + 40, y: node.center.y },
    });

    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().scene.roll.previews[0]?.valid).toBe(true);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().scene.roll.previews).toHaveLength(0);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('moves the edit head to the chosen endpoint after insertion and restores it on undo', () => {
    const editor = createRuntime();
    dispatch(editor, { type: 'set-head-after-insert', value: 'drag-end' });
    const scene = editor.getSnapshot().scene;
    const node = scene.tonnetz.nodes.find(
      (candidate) =>
        candidate.midi === 60 &&
        candidate.coord.u === 0 &&
        candidate.coord.v === 0,
    )!;
    finishPointer(editor, 'tonnetz', node.center);
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    editor.dispose();
  });

  test('moves the head to the piano-roll note endpoint and restores the previous position on undo', () => {
    const project = createDefaultProject();
    const editor = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 600 as Tick,
        headAfterInsert: 'drag-end',
      },
    });
    const scene = editor.getSnapshot().scene;
    const row = scene.pitchRows.find(({ midi }) => midi === 60)!;
    const start = {
      x: tickToX(scene.geometry.timeAxis, 400 as Tick),
      y: row.y,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 18,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { ...start, x: start.x + 30 },
      pointerId: 18,
    });

    expect(editor.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 240,
      duration: 480,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(720);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(600);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    editor.dispose();
  });

  test('selecting a piano-roll note leaves the edit head unchanged', () => {
    const project = createDefaultProject();
    const existing = noteFor(
      project,
      'selected',
      { u: 0, v: 0 },
      {
        start: 240 as Tick,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [existing] },
      session: {
        ...createDefaultSession(project),
        editHead: 600 as Tick,
      },
    });
    const note = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === existing.id)!;
    const point = {
      x: note.rect.x + note.rect.width / 2,
      y: note.rect.y + note.rect.height / 2,
    };
    finishPointer(editor, 'roll', point);

    expect(editor.getSnapshot().editor.session.selection).toEqual([
      existing.id,
    ]);
    expect(editor.getSnapshot().editor.session.editHead).toBe(600);
    editor.dispose();
  });

  test('rounds noninteger seek grids to ticks and always moves in the requested direction', () => {
    const project = { ...createDefaultProject(), ppq: 1001 };
    const forward = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 250 as Tick,
      },
    });
    dispatch(forward, { type: 'shortcut', command: 'seek-next-grid' });
    expect(forward.getSnapshot().editor.session.editHead).toBe(501);
    expect(forward.getSnapshot().editor.session.editHead).toBeGreaterThan(250);
    forward.dispose();

    const backward = createRuntime({
      project,
      session: {
        ...createDefaultSession(project),
        editHead: 501 as Tick,
      },
    });
    dispatch(backward, { type: 'shortcut', command: 'seek-previous-grid' });
    expect(backward.getSnapshot().editor.session.editHead).toBe(250);
    expect(backward.getSnapshot().editor.session.editHead).toBeLessThan(501);
    backward.dispose();

    const atStart = createRuntime({ project });
    const before = atStart.getSnapshot();
    dispatch(atStart, { type: 'shortcut', command: 'seek-previous-grid' });
    expect(atStart.getSnapshot()).toBe(before);
    atStart.dispose();
  });

  test('moves the edit head for a complete duplicate without adding history', () => {
    const project = createDefaultProject();
    const existing = noteFor(
      project,
      'existing',
      { u: 0, v: 0 },
      {
        start: 240 as Tick,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [existing] },
      session: {
        ...createDefaultSession(project),
        editHead: 240 as Tick,
        headAfterInsert: 'drag-end',
      },
    });
    const scene = editor.getSnapshot().scene;
    const node = scene.tonnetz.nodes.find(
      (candidate) =>
        candidate.midi === 60 &&
        candidate.coord.u === 0 &&
        candidate.coord.v === 0,
    )!;
    finishPointer(editor, 'tonnetz', node.center);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      existing.id,
    ]);
    expect(editor.getSnapshot().editor.session.editHead).toBe(480);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('reports unavailable pitch projection and commit errors as notices', () => {
    const editor = createRuntime({
      view: { ...createDefaultViewConfig(), tonnetzHorizontalRatio: 0 },
    });
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find((candidate) => candidate.midi === 60)!;
    finishPointer(editor, 'keyboard', {
      x: key.rect.x + key.rect.width / 2,
      y: key.centerY,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(editor.getSnapshot().notices.at(-1)?.severity).toBe('warning');
    editor.dispose();

    const project = createDefaultProject();
    const reusedId = 'conflicting-id';
    const failed = createRuntime(
      {
        project: {
          ...project,
          notes: [noteFor(project, reusedId, { u: 4, v: -3 })],
        },
      },
      () => reusedId,
    );
    const node = failed
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        (candidate) =>
          candidate.midi === 60 &&
          candidate.coord.u === 0 &&
          candidate.coord.v === 0,
      )!;
    finishPointer(failed, 'tonnetz', node.center);
    expect(failed.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(failed.getSnapshot().notices.at(-1)?.severity).toBe('warning');
    failed.dispose();
  });

  test('dispose is idempotent and prevents later dispatch notifications', () => {
    const editor = createRuntime();
    let notifications = 0;
    editor.subscribe(() => {
      notifications += 1;
    });
    editor.dispose();
    editor.dispose();
    dispatch(editor, { type: 'set-snap-enabled', value: false });
    expect(notifications).toBe(0);
  });

  test('switches an input click preview to the press-snapshot marquee candidate', () => {
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'] as const,
        trigger: { kind: 'drag' as const, button: 'left' as const },
        modifiers: [],
        action: { kind: 'marquee' as const },
      },
    ]);
    const editor = createRuntime({
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 120,
      y: scene.geometry.layout.roll.y + 120,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 126,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 40, y: point.y + 40 },
      pointerId: 126,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    editor.dispose();
  });

  test('a drag-only input is cancelled by a short click and commits after movement', () => {
    const bindings = mapPointerContext(
      DEFAULT_APP_CONFIG.mouse.bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'click' && binding.trigger.button === 'left'
          ? null
          : binding,
    );
    const editor = createRuntime({
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const scene = editor.getSnapshot().scene;
    const point = {
      x: scene.geometry.layout.roll.x + 140,
      y: scene.geometry.layout.roll.y + 100,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 132,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 132,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);

    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 133,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 40, y: point.y },
      pointerId: 133,
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 40, y: point.y },
      pointerId: 133,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    editor.dispose();
  });

  test('a marquee candidate keeps the press mouse settings and selection snapshot', () => {
    const project = createDefaultProject();
    const first = noteFor(
      project,
      'marquee-snapshot-first',
      { u: 0, v: 0 },
      {
        start: 240 as Tick,
      },
    );
    const second = noteFor(
      project,
      'marquee-snapshot-second',
      { u: 0, v: 0 },
      {
        start: 1_200 as Tick,
      },
    );
    const bindings = mapPointerContext(
      mapPointerContext(
        DEFAULT_APP_CONFIG.mouse.bindings,
        'roll-empty',
        (binding) =>
          binding.trigger.kind === 'click' && binding.trigger.button === 'left'
            ? null
            : binding,
      ),
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? null
          : binding,
    ).concat([
      {
        contexts: ['roll-empty'] as const,
        trigger: { kind: 'click' as const, button: 'left' as const },
        modifiers: ['shift' as const],
        action: { kind: 'input-note' as const },
      },
      {
        contexts: ['roll-empty'] as const,
        trigger: { kind: 'drag' as const, button: 'left' as const },
        modifiers: [],
        action: { kind: 'marquee' as const },
      },
    ]);
    const pressModifiers = DEFAULT_APP_CONFIG.mouse.gestureModifiers;
    const editor = createRuntime({
      project: { ...project, notes: [first, second] },
      session: {
        ...createDefaultSession(project),
        selection: [first.id],
      },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: {
          ...DEFAULT_APP_CONFIG.mouse,
          bindings,
          gestureModifiers: pressModifiers,
        },
      },
    });
    const note = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === second.id);
    if (note === undefined) throw new Error('Marquee note is not visible');
    const start = {
      x: note.rect.x - 16,
      y: note.rect.y - 16,
    };
    const end = {
      x: note.rect.x + note.rect.width + 16,
      y: note.rect.y + note.rect.height + 16,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 135,
      button: 'left',
      buttons: 1,
      modifiers: { shift: true },
    });
    const changedGestures = mapGestureScope(
      pressModifiers,
      'marquee',
      (binding) =>
        binding.modifiers.length === 1 && binding.modifiers[0] === 'shift'
          ? {
              ...binding,
              effect: {
                kind: 'selection' as const,
                operation: 'remove' as const,
              },
            }
          : binding,
    );
    const changedBindings = mapPointerContext(
      bindings,
      'roll-empty',
      (binding) =>
        binding.trigger.kind === 'drag' && binding.trigger.button === 'left'
          ? { ...binding, modifiers: ['shift' as const] }
          : binding,
    );
    dispatch(editor, {
      type: 'update-mouse',
      patch: {
        bindings: changedBindings,
        gestureModifiers: changedGestures,
      },
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 135,
      buttons: 1,
      modifiers: { shift: true },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: end,
      pointerId: 135,
      buttons: 0,
      modifiers: { shift: true },
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([
      first.id,
      second.id,
    ]);
    editor.dispose();
  });

  test('updates scene edge settings while keeping an active edit on its press settings', () => {
    const project = createDefaultProject();
    const source = noteFor(
      project,
      'mouse-settings-note',
      { u: 0, v: 0 },
      {
        start: 30 as Tick,
        duration: 120 as TickDuration,
      },
    );
    const editor = createRuntime({ project: { ...project, notes: [source] } });
    const before = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === source.id);
    if (before === undefined) throw new Error('Mouse settings note is missing');
    const bodyPoint = {
      x: before.rect.x + before.rect.width / 2,
      y: before.rect.y + before.rect.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: bodyPoint,
      pointerId: 136,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'update-mouse',
      patch: {
        editing: {
          moveSnap: 'absolute',
          noteEdgeHandlePx: 24,
          resizeLeftEnabled: false,
        },
      },
    });
    const updatedScene = editor.getSnapshot().scene;
    expect(updatedScene.geometry.noteEdgeHandlePx).toBe(24);
    expect(updatedScene.geometry.resizeLeftEnabled).toBe(false);
    const updatedRect = updatedScene.roll.notes[0]!.rect;
    expect(
      hitTest(updatedScene, 'roll', {
        x: updatedRect.x + 2,
        y: updatedRect.y + updatedRect.height / 2,
      }),
    ).toMatchObject({ zone: 'body' });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: bodyPoint.x + 30, y: bodyPoint.y },
      pointerId: 136,
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: bodyPoint.x + 30, y: bodyPoint.y },
      pointerId: 136,
      buttons: 0,
    });
    const movedWithPressSettings =
      editor.getSnapshot().editor.project.notes[0]!;
    expect(movedWithPressSettings.start).toBe(270);

    const movedRect = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === source.id)!.rect;
    const disabledLeftPoint = {
      x: movedRect.x + 4,
      y: movedRect.y + movedRect.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: disabledLeftPoint,
      pointerId: 137,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: disabledLeftPoint.x + 30, y: disabledLeftPoint.y },
      pointerId: 137,
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: disabledLeftPoint.x + 30, y: disabledLeftPoint.y },
      pointerId: 137,
      buttons: 0,
    });
    const movedFromDisabledEdge = editor.getSnapshot().editor.project.notes[0]!;
    expect(movedFromDisabledEdge.start).toBeGreaterThan(
      movedWithPressSettings.start,
    );
    expect(movedFromDisabledEdge.duration).toBe(source.duration);
    editor.dispose();
  });

  test('cancels added right-button chords reported on move and swallows remaining release', () => {
    const editor = createRuntime();
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60);
    if (key === undefined) throw new Error('Keyboard key is missing');
    const point = { x: key.rect.x + 2, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 127,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point,
      pointerId: 127,
      buttons: 3,
    });
    expect(editor.getSnapshot().gestureActive).toBe(false);
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 127,
      buttons: 2,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 127,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });

  test('selects the same editable pitches from a Tonnetz node as from a key', () => {
    const project = createDefaultProject();
    const note = noteFor(project, 'tonnetz-select', { u: 0, v: 0 });
    const bindings = DEFAULT_APP_CONFIG.mouse.bindings.concat([
      {
        contexts: ['tonnetz-node'] as const,
        trigger: { kind: 'click' as const, button: 'left' as const },
        modifiers: ['ctrl' as const],
        action: { kind: 'select' as const, operation: 'replace' as const },
      },
    ]);
    const editor = createRuntime({
      project: { ...project, notes: [note] },
      config: {
        ...DEFAULT_APP_CONFIG,
        mouse: { ...DEFAULT_APP_CONFIG.mouse, bindings },
      },
    });
    const node = editor
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        ({ midi, coord }) => midi === 60 && coord.u === 0 && coord.v === 0,
      );
    if (node === undefined) throw new Error('Target Tonnetz node is missing');
    dispatch(editor, {
      type: 'pointer-down',
      area: 'tonnetz',
      point: node.center,
      pointerId: 128,
      button: 'left',
      buttons: 1,
      modifiers: { ctrl: true },
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: node.center,
      pointerId: 128,
      buttons: 0,
      modifiers: { ctrl: true },
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([note.id]);
    editor.dispose();
  });

  test('replaces a grouped note selection from the press selection on click release', () => {
    const project = createDefaultProject();
    const first = noteFor(
      project,
      'click-select-first',
      { u: 0, v: 0 },
      {
        start: 240 as Tick,
      },
    );
    const second = noteFor(
      project,
      'click-select-second',
      { u: 0, v: 0 },
      {
        start: 720 as Tick,
      },
    );
    const editor = createRuntime({
      project: { ...project, notes: [first, second] },
      session: {
        ...createDefaultSession(project),
        selection: [first.id, second.id],
      },
    });
    const note = editor
      .getSnapshot()
      .scene.roll.notes.find(({ id }) => id === first.id);
    if (note === undefined) throw new Error('Selected note is not visible');
    const point = {
      x: note.rect.x + note.rect.width / 2,
      y: note.rect.y + note.rect.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 134,
      button: 'left',
      buttons: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 134,
      buttons: 0,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual([first.id]);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(0);
    editor.dispose();
  });
});
