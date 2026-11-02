import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import { NOOP_MIDI_INPUT_PORT } from '../fixtures/midi-input';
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
import type { AudioError, VoicePlan } from '../../src/ports';
import { deepFreeze } from '../fixtures/project';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_RESOLVED_APPEARANCE,
  NOOP_CONFIG_STORAGE,
} from '../fixtures/settings';
import {
  DEFAULT_TEST_FILE_PORT,
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
  UNUSED_MIDI_ENCODER,
} from '../fixtures/project-file';

const SIZE = Object.freeze({ width: 1100, height: 640 });

function context(project = createDefaultProject()) {
  return deepFreeze({
    project,
    timelineDefaults,
    editHead: 0 as Tick,
    view: createDefaultViewConfig(),
    size: SIZE,
    velocityLaneVisible: false,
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
  });
}

function dispatch(editor: EditorController, intent: EditorIntentInput): void {
  dispatchEditorIntent(editor, intent);
}

function keyboardPoint(editor: EditorController, midi: number) {
  const key = editor
    .getSnapshot()
    .scene.keyboard.keys.find((candidate) => candidate.midi === midi);
  if (key === undefined) throw new Error('keyboard fixture is missing');
  return { x: key.rect.x + key.rect.width / 2, y: key.centerY };
}

function noteAt(
  project: Project,
  id: string,
  midiCoord: Readonly<{ u: number; v: number }>,
  duration: number,
): Note {
  return {
    id: id as Note['id'],
    trackId: project.tracks[0]!.id,
    pitch: {
      basisId: project.space.basis.id,
      coord: midiCoord,
    },
    start: 0 as Tick,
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
    const visibleRoll = editorAreaLayout(view, SIZE, true).roll;
    const session = {
      ...createDefaultSession(project),
      velocityLaneVisible: true,
      viewport: {
        ...createDefaultSession(project).viewport,
        scrollY: 128 * 16 - visibleRoll.height,
      },
    };
    const editor = createRuntime({ project, session, view });

    dispatch(editor, { type: 'set-velocity-lane-visible', value: false });
    const hiddenRoll = editorAreaLayout(view, SIZE, false).roll;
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
    const anchorX =
      input.view.tonnetzAreaWidthPx + input.view.keyboardAreaWidthPx + 173;
    const beforeTick =
      viewport.scrollTick +
      (anchorX -
        input.view.tonnetzAreaWidthPx -
        input.view.keyboardAreaWidthPx) /
        viewport.pixelsPerTick;

    const zoomed = zoomTime(viewport, input, 2, anchorX);
    expect(zoomed.ok).toBe(true);
    if (!zoomed.ok) return;
    const afterTick =
      zoomed.value.scrollTick +
      (anchorX -
        input.view.tonnetzAreaWidthPx -
        input.view.keyboardAreaWidthPx) /
        zoomed.value.pixelsPerTick;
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
      input.size,
      input.velocityLaneVisible,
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
        editorAreaLayout(input.view, input.size, input.velocityLaneVisible).roll
          .height,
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
      input.size,
      input.velocityLaneVisible,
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
          { width: 1100, height: 300 },
          false,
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

  test('ignores zoom and scrolling during a gesture and dismisses notices', () => {
    const editor = createRuntime();
    const point = keyboardPoint(editor, 60);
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
      view: { ...createDefaultViewConfig(), tonnetzHorizontalRatio: 0 },
    });
    const invalidPoint = keyboardPoint(noticeEditor, 60);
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
    const firstStart = keyboardPoint(editor, 60);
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

    const secondStart = keyboardPoint(editor, 64);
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
      notes: [noteAt(project, 'long-note', { u: 0, v: 0 }, 40_000)],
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
      notes: [noteAt(project, 'unfollowed-note', { u: 0, v: 0 }, 40_000)],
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
      notes: [noteAt(project, 'fit-note', { u: 0, v: 0 }, 1920)],
    });
    const input = context(song);
    const viewport = createDefaultSession(song).viewport;
    const result = fitViewportToSong(viewport, input, { min: 60, max: 72 });
    const roll = editorAreaLayout(input.view, input.size, false).roll;
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.value.scrollTick).toBe(0);
    expect(result.value.pixelsPerTick).toBeCloseTo(roll.width / 1920, 12);
    expect(result.value.pitchRowHeight).toBeCloseTo(roll.height / 37, 12);
    expect(
      (127 - 66) * result.value.pitchRowHeight - roll.height / 2,
    ).toBeCloseTo(result.value.scrollY, 10);
  });

  test('fits within configured pitch row bounds and uses eight bars for empty songs', () => {
    const project = createDefaultProject();
    const input = context(project);
    const viewport = createDefaultSession(project).viewport;
    const roll = editorAreaLayout(input.view, input.size, false).roll;
    const lowerBound = fitViewportToSong(viewport, input, { min: 0, max: 127 });
    const upperBound = fitViewportToSong(
      viewport,
      {
        ...input,
        size: { width: 1100, height: 5000 },
      },
      { min: 60, max: 60 },
    );
    const empty = fitViewportToSong(viewport, input, null);
    expect(lowerBound.ok && lowerBound.value.pitchRowHeight).toBe(
      input.view.minPitchRowHeightPx,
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
});
