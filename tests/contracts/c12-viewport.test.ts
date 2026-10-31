import { describe, expect, test } from 'vitest';
import type { AudioPort, TimerPort } from '../../src/ports';
import {
  clampViewport,
  pageViewportToHead,
  panTonnetz,
  scrollPitch,
  scrollTime,
  zoomTime,
} from '../../src/application/editor';
import type {
  EditorController,
  EditorIntent,
} from '../../src/application/interaction';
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

const SIZE = Object.freeze({ width: 1100, height: 640 });

function context(project = createDefaultProject()) {
  return deepFreeze({
    project,
    editHead: 0 as Tick,
    view: createDefaultViewConfig(),
    size: SIZE,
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
  stopAll(): void {}
  dispose(): void {}
}

type ManualTask = { callback: () => void; active: boolean };

class ManualTimerPort implements TimerPort {
  readonly frames: ManualTask[] = [];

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
    session: overrides.session ?? createDefaultSession(project),
    view: overrides.view ?? createDefaultViewConfig(),
    interaction: overrides.interaction ?? createDefaultInteractionConfig(),
    audio: overrides.audio ?? createDefaultAudioConfig(),
    midiReference: overrides.midiReference ?? DEFAULT_MIDI_REFERENCE,
    size: overrides.size ?? SIZE,
  });
  let nextId = 0;
  return createEditor(initial, {
    nextNoteId: () => `viewport-note-${++nextId}`,
    nextRunId: () => 'viewport-run',
    audio,
    timers,
    midiFiles: { open: async () => ok(null) },
    decodeMidi: () => ({
      ok: false,
      error: { code: 'InvalidFile', message: 'unused decoder' },
    }),
  });
}

function dispatch(editor: EditorController, intent: EditorIntent): void {
  editor.dispatch(deepFreeze(intent));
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

  test('clamps pitch and time scrolling and keeps eight empty bars reachable', () => {
    const input = context();
    const viewport = createDefaultSession(input.project).viewport;
    const down = scrollPitch(viewport, input, 100_000);
    expect(down.ok && down.value.scrollY).toBe(128 * 16 - (640 - 28));
    const up = scrollPitch(viewport, input, -100_000);
    expect(up.ok && up.value.scrollY).toBe(0);
    const far = scrollTime(viewport, input, 1_000_000);
    expect(far.ok && far.value.scrollTick).toBe(8 * 4 * input.project.ppq);

    const laterEditHead = {
      ...input,
      editHead: 40_000 as Tick,
    };
    const extended = scrollTime(viewport, laterEditHead, 1_000_000);
    expect(extended.ok && extended.value.scrollTick).toBe(40_000 + 564 / 0.125);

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
      128 * 16 - (300 - 28),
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
    dispatch(editor, { type: 'scroll-pitch', deltaY: 100 });
    dispatch(editor, { type: 'scroll-time', deltaX: 100 });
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
