import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import type { AudioPort, TimerPort } from '../../src/ports';
import {
  clampViewport,
  editorAreaLayout,
  fitViewportToSong,
  pageViewportToHead,
  panTonnetz,
  scrollExtents,
  scrollToRatio,
  scrollPitch,
  scrollTime,
  zoomPitch,
  zoomTime,
} from '../../src/application/editor';
import type { EditorController } from '../../src/application/interaction';
import type {
  AppConfig,
  MousePreferences,
  PointerBinding,
} from '../../src/application/config';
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
  DEFAULT_PITCH_SYSTEM_DEFINITION,
  createDefaultPitchSystem,
} from '../../src/composition/defaults';
import { makeAudioSeconds, ok } from '../../src/core/model';
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';
import type {
  AudioSeconds,
  Note,
  Project,
  Result,
  Tick,
  TickDuration,
  Velocity,
} from '../../src/core/model';
import { tickToX } from '../../src/core/geometry';
import type { Point } from '../../src/core/geometry';
import { buildPitchSystem } from '../../src/core/pitch';
import type { AudioError, VoicePlan } from '../../src/ports';
import { deepFreeze } from '../fixtures/project';
import { createPitchSystemFixture } from '../fixtures/pitch';
import { mapPointerContext } from '../fixtures/mouse-bindings';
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
import { DEGENERATE_TONNETZ_DEFORMATION } from '../fixtures/tonnetz-shapes';

type NavigationOverrides = Readonly<{
  scroll?: Partial<MousePreferences['navigation']['scroll']>;
  pan?: Partial<MousePreferences['navigation']['pan']>;
  wheelZoom?: Partial<MousePreferences['navigation']['wheelZoom']>;
  dragZoom?: Partial<MousePreferences['navigation']['dragZoom']>;
  timeZoomAnchor?: MousePreferences['navigation']['timeZoomAnchor'];
  pitchZoomAnchor?: MousePreferences['navigation']['pitchZoomAnchor'];
}>;

function configWithNavigation(
  navigation: NavigationOverrides = {},
  bindings: readonly PointerBinding[] = DEFAULT_APP_CONFIG.mouse.bindings,
): AppConfig {
  const base = DEFAULT_APP_CONFIG.mouse;
  return deepFreeze({
    ...DEFAULT_APP_CONFIG,
    mouse: {
      ...base,
      bindings,
      navigation: {
        ...base.navigation,
        ...navigation,
        scroll: { ...base.navigation.scroll, ...navigation.scroll },
        pan: { ...base.navigation.pan, ...navigation.pan },
        wheelZoom: { ...base.navigation.wheelZoom, ...navigation.wheelZoom },
        dragZoom: { ...base.navigation.dragZoom, ...navigation.dragZoom },
      },
    },
  });
}

function rollPoint(editor: EditorController) {
  const roll = editor.getSnapshot().scene.geometry.layout.roll;
  return { x: roll.x + roll.width / 2, y: roll.y + roll.height / 2 };
}

function wheel(
  editor: EditorController,
  point: Readonly<{ x: number; y: number }>,
  deltaX: number,
  deltaY: number,
  modifiers: Partial<{
    ctrl: boolean;
    shift: boolean;
    alt: boolean;
    meta: boolean;
  }> = {},
): void {
  dispatch(editor, {
    type: 'pointer-wheel',
    area: 'roll',
    point,
    deltaX,
    deltaY,
    modifiers: {
      ctrl: false,
      shift: false,
      alt: false,
      meta: false,
      ...modifiers,
    },
  });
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

function velocityWheelConfig(fine = false): AppConfig {
  const bindings = mapPointerContext(
    DEFAULT_APP_CONFIG.mouse.bindings,
    'note-body',
    (binding) =>
      binding.trigger.kind === 'wheel' &&
      binding.trigger.source === 'y' &&
      binding.modifiers.length === 0
        ? null
        : binding,
  ).concat([
    {
      contexts: ['note-body'] as const,
      trigger: { kind: 'wheel' as const, source: 'y' as const },
      modifiers: [],
      action: { kind: 'velocity-wheel' as const, fine },
    },
  ]);
  return configWithNavigation({}, bindings);
}

function twoNoteProject(): Project {
  const project = createDefaultProject();
  return deepFreeze({
    ...project,
    notes: [
      noteAt(project, 'wheel-first', { two: 0, three: 0 }, 240),
      noteAt(project, 'wheel-second', { two: 0, three: 0 }, 240, 480),
    ],
  });
}

const SIZE = Object.freeze({ width: 1100, height: 640 });

function context(project = createDefaultProject()) {
  return deepFreeze({
    project,
    timelineDefaults,
    editHead: 0 as Tick,
    view: createDefaultViewConfig(),
    layoutPreferences: DEFAULT_APP_CONFIG.layout,
    size: SIZE,
    velocityLane: 'hidden' as const,
    pitchSystem: createDefaultPitchSystem(project.space),
  });
}

function audioTime(seconds: number): AudioSeconds {
  const result = makeAudioSeconds(seconds);
  if (!result.ok) throw new Error('audio clock fixture is invalid');
  return result.value;
}

class IdleAudioPort implements AudioPort {
  time = 0;

  ensureReady(): Promise<Result<void, AudioError>> {
    return Promise.resolve(ok(undefined));
  }

  now(): AudioSeconds {
    return audioTime(this.time);
  }

  schedule(
    _run: Parameters<AudioPort['schedule']>[0],
    _voices: readonly VoicePlan[],
  ): ReturnType<AudioPort['schedule']> {
    void _run;
    void _voices;
    return ok(undefined);
  }

  cancelRun(): void {}
  cancelVoices(): void {}
  stopAll(): void {}
  dispose(): void {}
}

type ManualTask = { callback: () => void; active: boolean };

class ManualTimerPort implements TimerPort {
  readonly frames: ManualTask[] = [];

  after(): () => void {
    return () => undefined;
  }

  every(_intervalMs: number, callback: () => void): () => void {
    const task = { callback, active: true };
    return () => {
      task.active = false;
    };
  }

  onFrame(callback: () => void): () => void {
    const task = { callback, active: true };
    this.frames.push(task);
    return () => {
      task.active = false;
    };
  }

  fireFrames(): void {
    for (const task of [...this.frames]) if (task.active) task.callback();
  }
}

function createRuntime(
  overrides: Partial<EditorInitialState> = {},
  audio = new IdleAudioPort(),
  timers = new ManualTimerPort(),
): EditorController {
  const project = overrides.project ?? createDefaultProject();
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: overrides.createNewProject ?? createDefaultProject,
    session: overrides.session ?? createDefaultSession(project),
    view: overrides.view ?? createDefaultViewConfig(),
    interaction: overrides.interaction ?? createDefaultInteractionConfig(),
    audio: overrides.audio ?? createDefaultAudioConfig(),
    midiReference: overrides.midiReference ?? DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition:
      overrides.pitchSystemDefinition ?? DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: overrides.size ?? SIZE,
    config: overrides.config ?? DEFAULT_APP_CONFIG,
    initialNotices: overrides.initialNotices ?? [],
    autosaveDelayMs: overrides.autosaveDelayMs ?? TEST_AUTOSAVE_DELAY_MS,
    recovered: overrides.recovered ?? null,
    initialFile: overrides.initialFile ?? null,
  });
  let nextId = 0;
  return createEditor(initial, {
    nextNoteId: () => `viewport-note-${++nextId}`,
    nextTrackId: () => `viewport-track-${++nextId}`,
    nextRunId: () => 'viewport-run',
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

function dispatch(editor: EditorController, intent: EditorIntentInput): void {
  dispatchEditorIntent(editor, intent);
}

function keyboardPoint(editor: EditorController, step: number) {
  const key = editor
    .getSnapshot()
    .scene.keyboard.keys.find((candidate) => candidate.step === step);
  if (key === undefined) throw new Error('keyboard fixture is missing');
  return { x: key.rect.x + key.rect.width / 2, y: key.centerY };
}

function noteAt(
  project: Project,
  id: string,
  pitch: Note['pitch'],
  duration: number,
  start = 0,
): Note {
  return {
    id: id as Note['id'],
    trackId: project.tracks[0]!.id,
    pitch,
    start: start as Tick,
    duration: duration as TickDuration,
    velocity: 96 as Velocity,
  };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('C12 viewport', () => {
  test('clamps and fits a viewport when the meter map is empty', () => {
    const project = deepFreeze(createDefaultProject());
    expect(project.meterMap).toEqual([]);
    const input = context(project);
    const viewport = createDefaultSession(project).viewport;
    expect(clampViewport(viewport, input).ok).toBe(true);
    expect(fitViewportToSong(viewport, input, null).ok).toBe(true);
  });

  test('clamps pitch scrolling when the velocity lane is hidden or shown', () => {
    const project = createDefaultProject();
    const view = createDefaultViewConfig();
    const visibleRoll = editorAreaLayout(
      view,
      DEFAULT_APP_CONFIG.layout,
      SIZE,
      'shown',
    ).roll;
    const session = {
      ...createDefaultSession(project),
      velocityLaneVisible: true,
      velocityLaneMinimized: false,
      viewport: {
        ...createDefaultSession(project).viewport,
        scrollY: 128 * 16 - visibleRoll.height,
      },
    };
    const editor = createRuntime({ project, session, view });

    dispatch(editor, { type: 'set-velocity-lane-visible', value: false });
    const hiddenRoll = editorAreaLayout(
      view,
      DEFAULT_APP_CONFIG.layout,
      SIZE,
      'hidden',
    ).roll;
    expect(editor.getSnapshot().editor.session.velocityLaneVisible).toBe(false);
    expect(editor.getSnapshot().editor.session.viewport.scrollY).toBe(
      Math.max(0, 128 * 16 - hiddenRoll.height),
    );

    dispatch(editor, { type: 'set-velocity-lane-visible', value: true });
    expect(editor.getSnapshot().editor.session.velocityLaneVisible).toBe(true);
    expect(
      editor.getSnapshot().editor.session.viewport.scrollY,
    ).toBeLessThanOrEqual(128 * 16 - visibleRoll.height);
    editor.dispose();
  });

  test('zooms around the pointer tick and clamps pixels per quarter', () => {
    const input = context();
    const viewport = createDefaultSession(input.project).viewport;
    const { tonnetzWidthPx, keyboardWidthPx } = input.layoutPreferences;
    const rollX = tonnetzWidthPx + keyboardWidthPx;
    const anchorX = rollX + 173;
    const beforeTick =
      viewport.scrollTick + (anchorX - rollX) / viewport.pixelsPerTick;

    const zoomed = zoomTime(viewport, input, 2, anchorX);
    expect(zoomed.ok).toBe(true);
    if (!zoomed.ok) return;
    const afterTick =
      zoomed.value.scrollTick + (anchorX - rollX) / zoomed.value.pixelsPerTick;
    expect(Math.round(afterTick)).toBe(Math.round(beforeTick));

    const tooSmall = zoomTime(zoomed.value, input, 0.0001, anchorX);
    const tooLarge = zoomTime(zoomed.value, input, 1_000_000, anchorX);
    expect(tooSmall.ok && tooSmall.value.pixelsPerTick).toBe(
      input.view.minPixelsPerQuarter / input.project.ppq,
    );
    expect(tooLarge.ok && tooLarge.value.pixelsPerTick).toBe(
      input.view.maxPixelsPerQuarter / input.project.ppq,
    );
  });

  test('zooms pitch around the pointer row and clamps pitch scale and scroll', () => {
    const input = context();
    const viewport = deepFreeze(createDefaultSession(input.project).viewport);
    const layout = editorAreaLayout(
      input.view,
      input.layoutPreferences,
      input.size,
      input.velocityLane,
    );
    const anchorY = layout.roll.y + 210;
    const anchorRow =
      (anchorY - layout.roll.y + viewport.scrollY) / viewport.pitchRowHeight;

    const zoomed = zoomPitch(viewport, input, 1.5, anchorY);
    expect(zoomed.ok).toBe(true);
    if (!zoomed.ok) return;
    expect(zoomed.value.pitchRowHeight).toBe(24);
    const afterAnchorRow =
      (anchorY - layout.roll.y + zoomed.value.scrollY) /
      zoomed.value.pitchRowHeight;
    expect(afterAnchorRow).toBeCloseTo(anchorRow, 10);
    expect(
      layout.roll.y +
        afterAnchorRow * zoomed.value.pitchRowHeight -
        zoomed.value.scrollY,
    ).toBeCloseTo(anchorY, 10);

    const tooSmall = zoomPitch(zoomed.value, input, 0.0001, anchorY);
    const tooLarge = zoomPitch(zoomed.value, input, 1_000_000, anchorY);
    expect(tooSmall.ok && tooSmall.value.pitchRowHeight).toBe(
      input.view.minPitchRowHeightPx,
    );
    expect(tooLarge.ok && tooLarge.value.pitchRowHeight).toBe(
      input.view.maxPitchRowHeightPx,
    );

    const atTop = zoomPitch(
      { ...viewport, scrollY: 0 },
      input,
      2,
      layout.roll.y,
    );
    const atBottom = zoomPitch(
      {
        ...viewport,
        scrollY: 128 * viewport.pitchRowHeight - layout.roll.height,
      },
      input,
      2,
      layout.roll.y + layout.roll.height,
    );
    expect(atTop.ok && atTop.value.scrollY).toBe(0);
    expect(atBottom.ok && atBottom.value.scrollY).toBe(
      128 * 32 - layout.roll.height,
    );
    expect(viewport.pitchRowHeight).toBe(16);
  });

  test('maps scroll ratios to time and pitch extents and clamps both ends', () => {
    const input = context();
    const viewport = deepFreeze({
      ...createDefaultSession(input.project).viewport,
      scrollTick: 1200 as Tick,
      scrollY: 300,
    });
    const extents = scrollExtents(viewport, input);
    expect(extents.ok).toBe(true);
    if (!extents.ok) return;

    const timeRatio = extents.value.time.position / extents.value.time.total;
    const pitchRatio = extents.value.pitch.position / extents.value.pitch.total;
    const time = scrollToRatio(viewport, input, 'time', timeRatio);
    const pitch = scrollToRatio(viewport, input, 'pitch', pitchRatio);
    expect(time.ok && time.value.scrollTick).toBe(viewport.scrollTick);
    expect(pitch.ok && pitch.value.scrollY).toBeCloseTo(viewport.scrollY, 10);

    const timeStart = scrollToRatio(viewport, input, 'time', -1);
    const timeEnd = scrollToRatio(viewport, input, 'time', 1);
    const pitchEnd = scrollToRatio(viewport, input, 'pitch', 1);
    expect(timeStart.ok && timeStart.value.scrollTick).toBe(0);
    expect(timeEnd.ok && timeEnd.value.scrollTick).toBe(
      extents.value.time.total - extents.value.time.visible,
    );
    expect(pitchEnd.ok && pitchEnd.value.scrollY).toBe(
      extents.value.pitch.total - extents.value.pitch.visible,
    );
    expect(viewport.scrollTick).toBe(1200);
    expect(viewport.scrollY).toBe(300);
  });

  test('clamps pitch and time scrolling and keeps eight empty bars reachable', () => {
    const input = context();
    const viewport = createDefaultSession(input.project).viewport;
    const down = scrollPitch(viewport, input, 100_000);
    expect(down.ok && down.value.scrollY).toBe(
      128 * 16 -
        editorAreaLayout(
          input.view,
          input.layoutPreferences,
          input.size,
          input.velocityLane,
        ).roll.height,
    );
    const up = scrollPitch(viewport, input, -100_000);
    expect(up.ok && up.value.scrollY).toBe(0);
    const far = scrollTime(viewport, input, 1_000_000);
    expect(far.ok && far.value.scrollTick).toBe(8 * 4 * input.project.ppq);

    const laterEditHead = {
      ...input,
      editHead: 40_000 as Tick,
    };
    const extended = scrollTime(viewport, laterEditHead, 1_000_000);
    const rollWidth = editorAreaLayout(
      input.view,
      input.layoutPreferences,
      input.size,
      input.velocityLane,
    ).roll.width;
    expect(extended.ok && extended.value.scrollTick).toBe(
      40_000 + rollWidth / 0.125,
    );

    const expanded = context(input.project);
    const noPitchOverflow = scrollPitch(
      viewport,
      { ...expanded, size: { width: 1100, height: 3000 } },
      100_000,
    );
    expect(noPitchOverflow.ok && noPitchOverflow.value.scrollY).toBe(0);
  });

  test('clamps resize, pans Tonnetz, and does not add viewport changes to history', () => {
    const project = createDefaultProject();
    const session = {
      ...createDefaultSession(project),
      velocityLaneVisible: false,
      velocityLaneMinimized: false,
      viewport: {
        ...createDefaultSession(project).viewport,
        scrollY: 5_000,
      },
    };
    const editor = createRuntime({ project, session });
    dispatch(editor, { type: 'resize', size: { width: 1100, height: 300 } });
    expect(editor.getSnapshot().editor.session.viewport.scrollY).toBe(
      128 * 16 -
        editorAreaLayout(
          createDefaultViewConfig(),
          DEFAULT_APP_CONFIG.layout,
          { width: 1100, height: 300 },
          'hidden',
        ).roll.height,
    );

    const beforeHistory = editor.getSnapshot().editor.history;
    dispatch(editor, { type: 'pan-tonnetz', deltaX: 35 });
    dispatch(editor, { type: 'scroll-time', deltaX: 100 });
    dispatch(editor, { type: 'zoom-time', factor: 1.5, anchorX: 700 });
    expect(editor.getSnapshot().editor.session.viewport.tonnetzPanX).toBe(35);
    expect(editor.getSnapshot().editor.history).toBe(beforeHistory);
    editor.dispose();
  });

  test('reuses track rows while panning and refreshes them when track views change', () => {
    const editor = createRuntime();
    const initialRows = editor.getSnapshot().trackRows;
    const initialViewport = editor.getSnapshot().editor.session.viewport;
    dispatch(editor, { type: 'scroll-time', deltaX: 100 });
    const pannedRows = editor.getSnapshot().trackRows;
    expect(editor.getSnapshot().editor.session.viewport).not.toBe(
      initialViewport,
    );
    expect(pannedRows).toBe(initialRows);

    const track = editor.getSnapshot().editor.project.tracks[0];
    if (track === undefined) throw new Error('default track is missing');
    dispatch(editor, {
      type: 'set-track-view',
      trackId: track.id,
      changes: { visible: false },
    });
    expect(editor.getSnapshot().trackRows).not.toBe(pannedRows);
    editor.dispose();
  });

  test('ignores zoom and scrolling during a gesture and dismisses notices', () => {
    const editor = createRuntime();
    const point = keyboardPoint(editor, 0);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 1,
    });
    const viewport = editor.getSnapshot().editor.session.viewport;
    dispatch(editor, { type: 'zoom-time', factor: 2, anchorX: 700 });
    dispatch(editor, { type: 'zoom-pitch', factor: 2, anchorY: point.y });
    dispatch(editor, { type: 'scroll-pitch', deltaY: 100 });
    dispatch(editor, { type: 'scroll-time', deltaX: 100 });
    dispatch(editor, { type: 'scroll-to', axis: 'pitch', ratio: 0.5 });
    dispatch(editor, { type: 'pan-tonnetz', deltaX: 100 });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().editor.session.viewport).toBe(viewport);
    dispatch(editor, { type: 'pointer-up', pointerId: 1, point });
    editor.dispose();

    const noticeEditor = createRuntime({
      config: {
        ...DEFAULT_APP_CONFIG,
        tonnetzDeformation: DEGENERATE_TONNETZ_DEFORMATION,
      },
    });
    const invalidPoint = keyboardPoint(noticeEditor, 0);
    dispatch(noticeEditor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: invalidPoint,
      pointerId: 2,
    });
    const notice = noticeEditor.getSnapshot().notices[0];
    expect(notice).toBeDefined();
    if (notice !== undefined) {
      dispatch(noticeEditor, { type: 'dismiss-notice', id: notice.id });
      expect(noticeEditor.getSnapshot().notices).toHaveLength(0);
    }
    noticeEditor.dispose();
  });

  test('zoom preserves existing note ticks and the same drag becomes shorter in ticks', () => {
    const editor = createRuntime();
    dispatch(editor, { type: 'set-snap-enabled', value: false });
    const firstStart = keyboardPoint(editor, 0);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: firstStart,
      pointerId: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 1,
      point: { x: firstStart.x + 60, y: firstStart.y },
    });
    const first = editor.getSnapshot().editor.project.notes[0];
    expect(first?.duration).toBe(480);

    const beforeHistoryLength = editor.getSnapshot().editor.history.past.length;
    dispatch(editor, {
      type: 'zoom-time',
      factor: 2,
      anchorX: editor.getSnapshot().scene.geometry.layout.roll.x,
    });
    expect(editor.getSnapshot().editor.history.past).toHaveLength(
      beforeHistoryLength,
    );
    expect(editor.getSnapshot().editor.project.notes[0]?.start).toBe(
      first?.start,
    );
    expect(editor.getSnapshot().editor.project.notes[0]?.duration).toBe(
      first?.duration,
    );

    const secondStart = keyboardPoint(editor, 4);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: secondStart,
      pointerId: 2,
    });
    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 2,
      point: { x: secondStart.x + 60, y: secondStart.y },
    });
    expect(editor.getSnapshot().editor.project.notes[1]?.duration).toBe(240);
    editor.dispose();
  });

  test('pages the viewport with the playhead using the fake audio clock', async () => {
    const project = createDefaultProject();
    const longProject = {
      ...project,
      notes: [noteAt(project, 'long-note', { two: 0, three: 0 }, 40_000)],
    };
    const audio = new IdleAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime({ project: longProject }, audio, timers);
    const initialEditHead = editor.getSnapshot().editor.session.editHead;
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    audio.time = 10;
    timers.fireFrames();
    const snapshot = editor.getSnapshot();
    const { layout } = snapshot.scene.geometry;
    expect(snapshot.editor.session.viewport.scrollTick).toBeGreaterThan(0);
    expect(snapshot.editor.session.editHead).toBe(initialEditHead);
    expect(snapshot.scene.playHeadX).toBeCloseTo(
      layout.roll.x +
        layout.roll.width * createDefaultViewConfig().playHeadPageRatio,
      1,
    );
    editor.dispose();
  });

  test('does not page the viewport during playback when follow mode is off', async () => {
    const project = createDefaultProject();
    const longProject = {
      ...project,
      notes: [noteAt(project, 'unfollowed-note', { two: 0, three: 0 }, 40_000)],
    };
    const audio = new IdleAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(
      {
        project: longProject,
        session: {
          ...createDefaultSession(longProject),
          followPlayback: false,
        },
      },
      audio,
      timers,
    );
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.time = 10;
    timers.fireFrames();
    expect(editor.getSnapshot().editor.session.followPlayback).toBe(false);
    expect(editor.getSnapshot().editor.session.viewport.scrollTick).toBe(0);
    editor.dispose();
  });

  test('clamps viewport state when the display region is larger than the pitch range', () => {
    const input = context();
    const viewport = {
      ...createDefaultSession(input.project).viewport,
      scrollY: 5_000,
    };
    const resized = clampViewport(viewport, {
      ...input,
      size: { width: 1100, height: 3000 },
    });
    expect(resized.ok && resized.value.scrollY).toBe(0);
  });

  test('fits the song duration and visible pitch range with octave margins', () => {
    const project = createDefaultProject();
    const song = deepFreeze({
      ...project,
      notes: [noteAt(project, 'fit-note', { two: 0, three: 0 }, 1920)],
    });
    const input = context(song);
    const viewport = createDefaultSession(song).viewport;
    const result = fitViewportToSong(viewport, input, { min: 0, max: 12 });
    const roll = editorAreaLayout(
      input.view,
      input.layoutPreferences,
      input.size,
      'hidden',
    ).roll;
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.scrollTick).toBe(0);
    expect(result.value.pixelsPerTick).toBeCloseTo(roll.width / 1920, 12);
    expect(result.value.pitchRowHeight).toBeCloseTo(roll.height / 37, 12);
    expect(
      (67 - 6) * result.value.pitchRowHeight - roll.height / 2,
    ).toBeCloseTo(result.value.scrollY, 10);
  });

  test('fits within configured pitch row bounds and uses eight bars for empty songs', () => {
    const project = createDefaultProject();
    const input = context(project);
    const viewport = createDefaultSession(project).viewport;
    const roll = editorAreaLayout(
      input.view,
      input.layoutPreferences,
      input.size,
      'hidden',
    ).roll;
    const lowerBound = fitViewportToSong(viewport, input, {
      min: -60,
      max: 67,
    });
    const upperBound = fitViewportToSong(
      viewport,
      {
        ...input,
        size: { width: 1100, height: 5000 },
      },
      { min: 0, max: 0 },
    );
    const empty = fitViewportToSong(viewport, input, null);
    expect(lowerBound.ok && lowerBound.value.pitchRowHeight).toBe(
      input.view.minPitchRowHeightPx,
    );
    expect(input.pitchSystem.editableStepRange).toEqual({ min: -60, max: 67 });
    if (!lowerBound.ok) throw new Error('default pitch range fit failed');
    const lowerExtent = scrollExtents(lowerBound.value, input);
    expect(lowerExtent.ok).toBe(true);
    if (!lowerExtent.ok) throw new Error('default pitch extent failed');
    expect(lowerExtent.value.pitch.total).toBe(
      128 * input.view.minPitchRowHeightPx,
    );
    expect(upperBound.ok && upperBound.value.pitchRowHeight).toBe(
      input.view.maxPitchRowHeightPx,
    );
    expect(empty.ok).toBe(true);
    if (empty.ok) {
      expect(empty.value.scrollTick).toBe(0);
      expect(empty.value.pixelsPerTick).toBeCloseTo(
        roll.width / (8 * 4 * project.ppq),
        12,
      );
    }
  });

  test('fits a nineteen-step period with one full-period margin', () => {
    const { space, system } = createPitchSystemFixture({ stepsPerPeriod: 19 });
    const project = deepFreeze({ ...createDefaultProject(), space });
    const input = deepFreeze({ ...context(project), pitchSystem: system });
    const viewport = createDefaultSession(createDefaultProject()).viewport;
    const roll = editorAreaLayout(
      input.view,
      input.layoutPreferences,
      input.size,
      'hidden',
    ).roll;
    const result = fitViewportToSong(viewport, input, { min: 0, max: 19 });

    expect(system.editableStepRange).toEqual({ min: -95, max: 106 });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.value.pitchRowHeight).toBeCloseTo(roll.height / 58, 12);
    expect(result.value.scrollY).toBeCloseTo(
      (106 - 9.5) * result.value.pitchRowHeight - roll.height / 2,
      10,
    );
  });

  test('validates fit ranges against the injected editable step range', () => {
    const project = createDefaultProject();
    const input = context(project);
    const viewport = deepFreeze(createDefaultSession(project).viewport);
    const belowRange = fitViewportToSong(viewport, input, { min: -61, max: 0 });
    const aboveRange = fitViewportToSong(viewport, input, { min: 0, max: 68 });
    const negativeStep = fitViewportToSong(viewport, input, {
      min: -1,
      max: 0,
    });

    expect(belowRange).toMatchObject({
      ok: false,
      error: { code: 'InvalidViewportInput' },
    });
    expect(aboveRange).toMatchObject({
      ok: false,
      error: { code: 'InvalidViewportInput' },
    });
    expect(negativeStep.ok).toBe(true);
    expect(viewport).toEqual(createDefaultSession(project).viewport);
  });

  test('returns a viewport error for a non-discrete pitch system', () => {
    const baseProject = createDefaultProject();
    const project = deepFreeze({
      ...baseProject,
      space: {
        ...baseProject.space,
        tuning: {
          kind: 'generator-ratios' as const,
          originHz: baseProject.space.tuning.originHz,
          generators: [
            { numerator: 3, denominator: 2 },
            { numerator: 5, denominator: 4 },
          ] as const,
        },
      },
    });
    const built = buildPitchSystem(
      project.space,
      DEFAULT_PITCH_SYSTEM_DEFINITION,
    );
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    const input = deepFreeze({ ...context(project), pitchSystem: built.value });
    const viewport = createDefaultSession(baseProject).viewport;

    expect(clampViewport(viewport, input)).toMatchObject({
      ok: false,
      error: { code: 'InvalidViewportInput' },
    });
    expect(fitViewportToSong(viewport, input, null)).toMatchObject({
      ok: false,
      error: { code: 'InvalidViewportInput' },
    });
  });

  test('pages the head from either side and keeps Tonnetz pan pure', () => {
    const input = context();
    const viewport = createDefaultSession(input.project).viewport;
    const after = pageViewportToHead(viewport, input, 20_000 as Tick);
    expect(after.ok).toBe(true);
    if (after.ok) expect(after.value.scrollTick).toBeGreaterThan(0);

    if (after.ok) {
      const behind = pageViewportToHead(after.value, input, 0 as Tick);
      expect(behind.ok && behind.value.scrollTick).toBe(0);
    }

    const scrolled = scrollTime(viewport, input, 500);
    expect(scrolled.ok).toBe(true);
    if (!scrolled.ok) return;
    const beforePan = scrolled.value;
    const panned = panTonnetz(beforePan, -24);
    expect(panned.ok && panned.value.tonnetzPanX).toBe(-24);
    expect(beforePan.tonnetzPanX).toBe(0);
  });

  test('applies wheel pan gain, reverse, and independent time and pitch scales', () => {
    const baseline = createRuntime();
    const scaled = createRuntime({
      config: configWithNavigation({
        scroll: { time: { gain: 2, reverse: false } },
      }),
    });
    const reversed = createRuntime({
      config: configWithNavigation({
        scroll: { time: { gain: 1, reverse: true } },
      }),
    });
    const baselinePoint = rollPoint(baseline);
    const scaledPoint = rollPoint(scaled);
    const reversedPoint = rollPoint(reversed);
    const baselineProject = baseline.getSnapshot().editor.project;
    const baselineHistory = baseline.getSnapshot().editor.history;

    wheel(baseline, baselinePoint, 24, 0);
    wheel(scaled, scaledPoint, 24, 0);
    wheel(reversed, reversedPoint, -24, 0);
    expect(scaled.getSnapshot().editor.session.viewport.scrollTick).toBe(
      baseline.getSnapshot().editor.session.viewport.scrollTick * 2,
    );
    expect(reversed.getSnapshot().editor.session.viewport.scrollTick).toBe(
      baseline.getSnapshot().editor.session.viewport.scrollTick,
    );

    const baselinePitch = createRuntime();
    const scaledPitch = createRuntime({
      config: configWithNavigation({
        scroll: { time: { gain: 2, reverse: false } },
      }),
    });
    wheel(baselinePitch, rollPoint(baselinePitch), 0, 24);
    wheel(scaledPitch, rollPoint(scaledPitch), 0, 24);
    expect(scaledPitch.getSnapshot().editor.session.viewport.scrollY).toBe(
      baselinePitch.getSnapshot().editor.session.viewport.scrollY,
    );
    expect(baseline.getSnapshot().editor.project).toBe(baselineProject);
    expect(baseline.getSnapshot().editor.history).toBe(baselineHistory);
    baseline.dispose();
    scaled.dispose();
    reversed.dispose();
    baselinePitch.dispose();
    scaledPitch.dispose();
  });

  test('applies drag pan scales and responds after clamping at an edge', () => {
    const project = createDefaultProject();
    const baseline = createRuntime({ project });
    const scaled = createRuntime({
      project,
      config: configWithNavigation({
        pan: {
          time: { gain: 2, reverse: false },
          pitch: { gain: 1, reverse: false },
        },
      }),
    });
    const baselinePoint = rollPoint(baseline);
    const scaledPoint = rollPoint(scaled);
    const drag = (editor: EditorController, point: Point, x: number) => {
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point,
        pointerId: 40,
        button: 'middle',
      });
      dispatch(editor, {
        type: 'pointer-move',
        point: { x: point.x + x, y: point.y - 10 },
        pointerId: 40,
      });
      dispatch(editor, {
        type: 'pointer-up',
        point: { x: point.x + x, y: point.y - 10 },
        pointerId: 40,
      });
    };
    const initialProject = baseline.getSnapshot().editor.project;
    const initialHistory = baseline.getSnapshot().editor.history;
    drag(baseline, baselinePoint, -20);
    drag(scaled, scaledPoint, -20);
    expect(scaled.getSnapshot().editor.session.viewport.scrollTick).toBe(
      baseline.getSnapshot().editor.session.viewport.scrollTick * 2,
    );
    expect(scaled.getSnapshot().editor.session.viewport.scrollY).toBe(
      baseline.getSnapshot().editor.session.viewport.scrollY,
    );
    expect(baseline.getSnapshot().editor.project).toBe(initialProject);
    expect(baseline.getSnapshot().editor.history).toBe(initialHistory);

    const clamped = createRuntime({ project });
    const start = rollPoint(clamped);
    dispatch(clamped, {
      type: 'pointer-down',
      area: 'roll',
      point: start,
      pointerId: 41,
      button: 'middle',
    });
    dispatch(clamped, {
      type: 'pointer-move',
      point: { x: start.x + 50, y: start.y },
      pointerId: 41,
    });
    expect(clamped.getSnapshot().editor.session.viewport.scrollTick).toBe(0);
    dispatch(clamped, {
      type: 'pointer-move',
      point: { x: start.x + 40, y: start.y },
      pointerId: 41,
    });
    expect(
      clamped.getSnapshot().editor.session.viewport.scrollTick,
    ).toBeGreaterThan(0);
    dispatch(clamped, {
      type: 'pointer-up',
      point: { x: start.x + 40, y: start.y },
      pointerId: 41,
    });
    baseline.dispose();
    scaled.dispose();
    clamped.dispose();
  });

  test('scales wheel zoom and preserves configured time and pitch anchors', () => {
    const pointFor = (editor: EditorController) => {
      const roll = editor.getSnapshot().scene.geometry.layout.roll;
      return { x: roll.x + roll.width * 0.2, y: roll.y + roll.height * 0.2 };
    };
    const defaultZoom = createRuntime();
    const doubleGain = createRuntime({
      config: configWithNavigation({
        wheelZoom: { time: { gain: 2, reverse: false } },
      }),
    });
    const reversed = createRuntime({
      config: configWithNavigation({
        wheelZoom: { time: { gain: 1, reverse: true } },
      }),
    });
    const projectBefore = defaultZoom.getSnapshot().editor.project;
    const historyBefore = defaultZoom.getSnapshot().editor.history;
    for (const editor of [defaultZoom, doubleGain, reversed])
      wheel(editor, pointFor(editor), 0, -100, { ctrl: true });
    const initialScale = createDefaultSession(createDefaultProject()).viewport
      .pixelsPerTick;
    const defaultRatio =
      defaultZoom.getSnapshot().editor.session.viewport.pixelsPerTick /
      initialScale;
    const gainRatio =
      doubleGain.getSnapshot().editor.session.viewport.pixelsPerTick /
      initialScale;
    const reverseRatio =
      reversed.getSnapshot().editor.session.viewport.pixelsPerTick /
      initialScale;
    expect(gainRatio).toBeCloseTo(defaultRatio ** 2, 12);
    expect(reverseRatio).toBeCloseTo(1 / defaultRatio, 12);
    expect(defaultZoom.getSnapshot().editor.project).toBe(projectBefore);
    expect(defaultZoom.getSnapshot().editor.history).toBe(historyBefore);

    const project = createDefaultProject();
    const editHead = 960 as Tick;
    const anchors: readonly MousePreferences['navigation']['timeZoomAnchor'][] =
      ['pointer', 'edit-head', 'center'];
    for (const setting of anchors) {
      const session = { ...createDefaultSession(project), editHead };
      const editor = createRuntime({
        project,
        session,
        config: configWithNavigation({ timeZoomAnchor: setting }),
      });
      const before = editor.getSnapshot();
      const point = pointFor(editor);
      const roll = before.scene.geometry.layout.roll;
      const anchorX =
        setting === 'pointer'
          ? point.x
          : setting === 'center'
            ? roll.x + roll.width / 2
            : tickToX(before.scene.geometry.timeAxis, editHead);
      const tickAtAnchor =
        before.editor.session.viewport.scrollTick +
        (anchorX - roll.x) / before.editor.session.viewport.pixelsPerTick;
      wheel(editor, point, 0, -100, { ctrl: true });
      const after = editor.getSnapshot();
      const afterRoll = after.scene.geometry.layout.roll;
      const afterTickAtAnchor =
        after.editor.session.viewport.scrollTick +
        (anchorX - afterRoll.x) / after.editor.session.viewport.pixelsPerTick;
      expect(Math.abs(afterTickAtAnchor - tickAtAnchor)).toBeLessThanOrEqual(
        0.5,
      );
      editor.dispose();
    }

    const pitchEditor = createRuntime({
      config: configWithNavigation({ pitchZoomAnchor: 'center' }),
    });
    const before = pitchEditor.getSnapshot();
    const pitchRoll = before.scene.geometry.layout.roll;
    const centerY = pitchRoll.y + pitchRoll.height / 2;
    const anchorRow =
      (centerY - pitchRoll.y + before.editor.session.viewport.scrollY) /
      before.editor.session.viewport.pitchRowHeight;
    const pitchPoint = {
      x: pitchRoll.x + pitchRoll.width * 0.2,
      y: pitchRoll.y + pitchRoll.height * 0.2,
    };
    wheel(pitchEditor, pitchPoint, 0, -100, { ctrl: true, shift: true });
    const after = pitchEditor.getSnapshot();
    expect(
      (centerY -
        after.scene.geometry.layout.roll.y +
        after.editor.session.viewport.scrollY) /
        after.editor.session.viewport.pitchRowHeight,
    ).toBeCloseTo(anchorRow, 8);
    defaultZoom.dispose();
    doubleGain.dispose();
    reversed.dispose();
    pitchEditor.dispose();
  });

  test('pins drag zoom gain, reverse, anchor, and start viewport across a round trip', () => {
    const makeEditor = (gain: number, reverse: boolean) => {
      const project = createDefaultProject();
      const session = {
        ...createDefaultSession(project),
        viewport: {
          ...createDefaultSession(project).viewport,
          scrollTick: 3_000 as Tick,
        },
      };
      const clickExact = mapPointerContext(
        DEFAULT_APP_CONFIG.mouse.bindings,
        'roll-empty',
        (binding) =>
          binding.trigger.kind === 'click' &&
          binding.trigger.button === 'left' &&
          binding.action.kind === 'input-note' &&
          binding.modifiers.length === 0
            ? { ...binding, exact: true }
            : binding,
      );
      const bindings = [
        ...clickExact,
        {
          contexts: ['roll-empty'] as const,
          trigger: { kind: 'drag' as const, button: 'left' as const },
          modifiers: ['alt' as const],
          action: {
            kind: 'zoom' as const,
            axis: 'time' as const,
            inputAxis: 'x' as const,
          },
        },
      ];
      return createRuntime({
        project,
        session,
        config: configWithNavigation(
          {
            dragZoom: { time: { gain, reverse } },
            timeZoomAnchor: 'center',
          },
          bindings,
        ),
      });
    };
    const normal = makeEditor(1, false);
    const scaled = makeEditor(2, false);
    const reversed = makeEditor(1, true);
    const moveZoom = (editor: EditorController) => {
      const start = rollPoint(editor);
      const modifiers = { ctrl: false, shift: false, alt: true, meta: false };
      const project = editor.getSnapshot().editor.project;
      const history = editor.getSnapshot().editor.history;
      const startScale =
        editor.getSnapshot().editor.session.viewport.pixelsPerTick;
      const centerX =
        editor.getSnapshot().scene.geometry.layout.roll.x +
        editor.getSnapshot().scene.geometry.layout.roll.width / 2;
      const centerTick =
        editor.getSnapshot().editor.session.viewport.scrollTick +
        (centerX - editor.getSnapshot().scene.geometry.layout.roll.x) /
          startScale;
      dispatch(editor, {
        type: 'pointer-down',
        area: 'roll',
        point: start,
        pointerId: 50,
        modifiers,
      });
      dispatch(editor, {
        type: 'pointer-move',
        point: { x: start.x + 40, y: start.y },
        pointerId: 50,
        modifiers,
      });
      const zoomed = editor.getSnapshot();
      const zoomedTick =
        zoomed.editor.session.viewport.scrollTick +
        (centerX - zoomed.scene.geometry.layout.roll.x) /
          zoomed.editor.session.viewport.pixelsPerTick;
      expect(Math.abs(zoomedTick - centerTick)).toBeLessThanOrEqual(0.5);
      dispatch(editor, {
        type: 'pointer-move',
        point: start,
        pointerId: 50,
        modifiers,
      });
      expect(editor.getSnapshot().editor.session.viewport.pixelsPerTick).toBe(
        startScale,
      );
      dispatch(editor, {
        type: 'pointer-up',
        point: start,
        pointerId: 50,
        modifiers,
      });
      expect(editor.getSnapshot().editor.project).toBe(project);
      expect(editor.getSnapshot().editor.history).toBe(history);
      return zoomed.editor.session.viewport.pixelsPerTick / startScale;
    };
    const normalFactor = moveZoom(normal);
    const scaledFactor = moveZoom(scaled);
    const reversedFactor = moveZoom(reversed);
    expect(scaledFactor).toBeCloseTo(normalFactor ** 2, 12);
    expect(reversedFactor).toBeCloseTo(1 / normalFactor, 12);
    normal.dispose();
    scaled.dispose();
    reversed.dispose();
  });

  test('changes velocity by wheel steps without selecting and commits one event once', () => {
    const project = twoNoteProject();
    const editor = createRuntime({
      project,
      config: velocityWheelConfig(),
    });
    const before = editor.getSnapshot();
    const historyLength = before.editor.history.past.length;
    wheel(editor, notePoint(editor, 'wheel-first'), 0, -100);
    const after = editor.getSnapshot();
    expect(after.editor.project.notes.map(({ velocity }) => velocity)).toEqual([
      96 + createDefaultInteractionConfig().velocityKeyStep,
      96,
    ]);
    expect(after.editor.session.selection).toEqual([]);
    expect(after.editor.history.past).toHaveLength(historyLength + 1);
    expect(before.editor.project.notes.map(({ velocity }) => velocity)).toEqual(
      [96, 96],
    );
    editor.dispose();

    const blank = createRuntime({ project, config: velocityWheelConfig() });
    const blankBefore = blank.getSnapshot();
    const roll = blankBefore.scene.geometry.layout.roll;
    wheel(
      blank,
      { x: roll.x + roll.width - 5, y: roll.y + roll.height - 5 },
      0,
      -100,
    );
    expect(blank.getSnapshot().editor.project).toBe(blankBefore.editor.project);
    expect(blank.getSnapshot().editor.history).toBe(blankBefore.editor.history);
    expect(
      blank.getSnapshot().editor.project.notes.map(({ velocity }) => velocity),
    ).toEqual([96, 96]);
    blank.dispose();

    const selected = [project.notes[0]!.id, project.notes[1]!.id];
    const selectedEditor = createRuntime({
      project,
      session: { ...createDefaultSession(project), selection: selected },
      config: velocityWheelConfig(),
    });
    const selectedHistory =
      selectedEditor.getSnapshot().editor.history.past.length;
    wheel(selectedEditor, notePoint(selectedEditor, 'wheel-first'), 0, -200);
    expect(
      selectedEditor
        .getSnapshot()
        .editor.project.notes.map(({ velocity }) => velocity),
    ).toEqual([
      96 + 2 * createDefaultInteractionConfig().velocityKeyStep,
      96 + 2 * createDefaultInteractionConfig().velocityKeyStep,
    ]);
    expect(selectedEditor.getSnapshot().editor.session.selection).toEqual(
      selected,
    );
    expect(selectedEditor.getSnapshot().editor.history.past).toHaveLength(
      selectedHistory + 1,
    );
    wheel(selectedEditor, notePoint(selectedEditor, 'wheel-first'), 0, 100);
    expect(
      selectedEditor
        .getSnapshot()
        .editor.project.notes.map(({ velocity }) => velocity),
    ).toEqual([
      96 + createDefaultInteractionConfig().velocityKeyStep,
      96 + createDefaultInteractionConfig().velocityKeyStep,
    ]);
    selectedEditor.dispose();

    const fineEditor = createRuntime({
      project,
      config: velocityWheelConfig(true),
    });
    wheel(fineEditor, notePoint(fineEditor, 'wheel-first'), 0, -100);
    expect(
      fineEditor
        .getSnapshot()
        .editor.project.notes.map(({ velocity }) => velocity),
    ).toEqual([97, 96]);
    fineEditor.dispose();
  });

  test('carries wheel fractions and clears them on reversal, target, operation, and project changes', () => {
    const project = twoNoteProject();
    const step = createDefaultInteractionConfig().velocityKeyStep;
    const carried = createRuntime({ project, config: velocityWheelConfig() });
    for (let index = 0; index < 3; index += 1)
      wheel(carried, notePoint(carried, 'wheel-first'), 0, -40);
    expect(carried.getSnapshot().editor.project.notes[0]?.velocity).toBe(
      96 + step,
    );
    wheel(carried, notePoint(carried, 'wheel-first'), 0, -80);
    expect(carried.getSnapshot().editor.project.notes[0]?.velocity).toBe(
      96 + 2 * step,
    );
    carried.dispose();

    const reversed = createRuntime({
      project,
      config: velocityWheelConfig(),
    });
    wheel(reversed, notePoint(reversed, 'wheel-first'), 0, -40);
    wheel(reversed, notePoint(reversed, 'wheel-first'), 0, 40);
    wheel(reversed, notePoint(reversed, 'wheel-first'), 0, -60);
    expect(reversed.getSnapshot().editor.project.notes[0]?.velocity).toBe(96);
    wheel(reversed, notePoint(reversed, 'wheel-first'), 0, -40);
    expect(reversed.getSnapshot().editor.project.notes[0]?.velocity).toBe(
      96 + step,
    );
    reversed.dispose();

    const changedTarget = createRuntime({
      project,
      config: velocityWheelConfig(),
    });
    wheel(changedTarget, notePoint(changedTarget, 'wheel-first'), 0, -40);
    wheel(changedTarget, notePoint(changedTarget, 'wheel-second'), 0, -40);
    wheel(changedTarget, notePoint(changedTarget, 'wheel-second'), 0, -40);
    expect(changedTarget.getSnapshot().editor.project.notes[1]?.velocity).toBe(
      96,
    );
    wheel(changedTarget, notePoint(changedTarget, 'wheel-second'), 0, -20);
    expect(changedTarget.getSnapshot().editor.project.notes[1]?.velocity).toBe(
      96 + step,
    );
    changedTarget.dispose();

    const resetBindings = mapPointerContext(
      velocityWheelConfig().mouse.bindings,
      'note-body',
      (binding) =>
        binding.trigger.kind === 'wheel' &&
        binding.trigger.source === 'x' &&
        binding.modifiers.length === 0
          ? null
          : binding,
    ).concat([
      {
        contexts: ['note-body'] as const,
        trigger: { kind: 'wheel' as const, source: 'x' as const },
        modifiers: [],
        action: { kind: 'pan' as const, axis: 'time' as const },
      },
    ]);
    const nonVelocity = createRuntime({
      project,
      config: configWithNavigation({}, resetBindings),
    });
    wheel(nonVelocity, notePoint(nonVelocity, 'wheel-second'), 0, -40);
    wheel(nonVelocity, notePoint(nonVelocity, 'wheel-second'), 20, 0);
    wheel(nonVelocity, notePoint(nonVelocity, 'wheel-second'), 0, -60);
    expect(nonVelocity.getSnapshot().editor.project.notes[1]?.velocity).toBe(
      96,
    );
    wheel(nonVelocity, notePoint(nonVelocity, 'wheel-second'), 0, -40);
    expect(nonVelocity.getSnapshot().editor.project.notes[1]?.velocity).toBe(
      96 + step,
    );
    nonVelocity.dispose();

    const fineChanged = createRuntime({
      project,
      config: velocityWheelConfig(),
    });
    const fineTarget = notePoint(fineChanged, 'wheel-first');
    wheel(fineChanged, fineTarget, 0, -40);
    dispatch(fineChanged, {
      type: 'update-mouse',
      patch: { bindings: velocityWheelConfig(true).mouse.bindings },
    });
    wheel(fineChanged, fineTarget, 0, -60);
    expect(fineChanged.getSnapshot().editor.project.notes[0]?.velocity).toBe(
      96,
    );
    wheel(fineChanged, fineTarget, 0, -40);
    expect(fineChanged.getSnapshot().editor.project.notes[0]?.velocity).toBe(
      97,
    );
    fineChanged.dispose();

    const gestureStart = createRuntime({
      project,
      config: velocityWheelConfig(),
    });
    const gesturePoint = notePoint(gestureStart, 'wheel-first');
    wheel(gestureStart, gesturePoint, 0, -40);
    dispatch(gestureStart, {
      type: 'pointer-down',
      area: 'roll',
      point: gesturePoint,
      pointerId: 60,
      button: 'middle',
    });
    dispatch(gestureStart, {
      type: 'pointer-up',
      point: gesturePoint,
      pointerId: 60,
    });
    wheel(gestureStart, gesturePoint, 0, -60);
    expect(gestureStart.getSnapshot().editor.project.notes[0]?.velocity).toBe(
      96,
    );
    wheel(gestureStart, gesturePoint, 0, -40);
    expect(gestureStart.getSnapshot().editor.project.notes[0]?.velocity).toBe(
      96 + step,
    );
    gestureStart.dispose();

    const replacement = createRuntime({
      project,
      createNewProject: () => project,
      config: velocityWheelConfig(),
    });
    wheel(replacement, notePoint(replacement, 'wheel-first'), 0, -40);
    dispatch(replacement, { type: 'new-project' });
    wheel(replacement, notePoint(replacement, 'wheel-first'), 0, -60);
    expect(replacement.getSnapshot().editor.project.notes[0]?.velocity).toBe(
      96,
    );
    wheel(replacement, notePoint(replacement, 'wheel-first'), 0, -40);
    expect(replacement.getSnapshot().editor.project.notes[0]?.velocity).toBe(
      96 + step,
    );
    replacement.dispose();
  });
});
