import { describe, expect, test } from 'vitest';
import { NOOP_MIDI_INPUT_PORT } from '../fixtures/midi-input';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import {
  err,
  makeAudioSeconds,
  makeDuration,
  makeNoteId,
  ok,
} from '../../src/core/model';
import type {
  AudioSeconds,
  Note,
  Result,
  Tick,
  TickDuration,
  Track,
  TrackId,
} from '../../src/core/model';
import type {
  AudioError,
  AudioPort,
  TimerPort,
  VoicePlan,
} from '../../src/ports';
import type { EditorController } from '../../src/application/interaction';
import {
  dispatchEditorIntent,
  type EditorIntentInput,
} from '../fixtures/editor-intent';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import { createProject, deepFreeze } from '../fixtures/project';
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';
import { DEFAULT_APP_CONFIG, NOOP_CONFIG_STORAGE } from '../fixtures/settings';
import {
  DEFAULT_TEST_FILE_PORT,
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
  UNUSED_MIDI_ENCODER,
} from '../fixtures/project-file';

const SIZE = Object.freeze({ width: 1100, height: 640 });

function audioTime(seconds: number): AudioSeconds {
  const result = makeAudioSeconds(seconds);
  if (!result.ok) throw new Error('audio clock fixture is invalid');
  return result.value;
}

class ManualAudioPort implements AudioPort {
  time = 0;
  deferReady = false;
  failOnEmptySchedule = false;
  readyResult: Result<void, AudioError> = ok(undefined);
  readyResolvers: Array<(result: Result<void, AudioError>) => void> = [];
  scheduleCalls: Array<
    Readonly<{ run: string; voices: readonly VoicePlan[] }>
  > = [];
  cancelCalls: Array<Readonly<{ run: string; at: number }>> = [];
  cancelVoiceCalls: Array<
    Readonly<{ run: string; voices: readonly string[]; at: number }>
  > = [];
  ensureCalls = 0;
  stopAllCalls = 0;
  disposeCalls = 0;

  ensureReady(): Promise<Result<void, AudioError>> {
    this.ensureCalls += 1;
    if (!this.deferReady) return Promise.resolve(this.readyResult);
    return new Promise((resolve) => this.readyResolvers.push(resolve));
  }

  resolveReady(
    index: number,
    result: Result<void, AudioError> = ok(undefined),
  ): void {
    this.readyResolvers[index]?.(result);
  }

  now() {
    return audioTime(this.time);
  }

  schedule(
    run: Parameters<AudioPort['schedule']>[0],
    voices: readonly VoicePlan[],
  ) {
    this.scheduleCalls.push(Object.freeze({ run, voices }));
    if (voices.length === 0 && this.failOnEmptySchedule) {
      const error: AudioError = Object.freeze({
        code: 'AudioSuspended',
        message: '音声出力が停止しています。',
      });
      return err(error);
    }
    return ok(undefined);
  }

  cancelRun(
    run: Parameters<AudioPort['cancelRun']>[0],
    at: Parameters<AudioPort['cancelRun']>[1],
  ): void {
    this.cancelCalls.push(Object.freeze({ run, at }));
  }

  cancelVoices(
    run: Parameters<AudioPort['cancelVoices']>[0],
    voices: Parameters<AudioPort['cancelVoices']>[1],
    at: Parameters<AudioPort['cancelVoices']>[2],
  ): void {
    this.cancelVoiceCalls.push(Object.freeze({ run, voices: [...voices], at }));
  }

  stopAll(): void {
    this.stopAllCalls += 1;
  }

  dispose(): void {
    this.disposeCalls += 1;
  }
}

type ManualTask = { callback: () => void; active: boolean };

class ManualTimerPort implements TimerPort {
  readonly intervals: Array<ManualTask & { intervalMs: number }> = [];
  readonly frames: ManualTask[] = [];

  every(intervalMs: number, callback: () => void): () => void {
    const task = { callback, active: true, intervalMs };
    this.intervals.push(task);
    return () => {
      task.active = false;
    };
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

  fireIntervals(): void {
    for (const task of [...this.intervals]) if (task.active) task.callback();
  }

  fireFrames(): void {
    for (const task of [...this.frames]) if (task.active) task.callback();
  }
}

function createRuntime(
  audio: ManualAudioPort,
  timers: ManualTimerPort,
  options: Readonly<{
    project?: ReturnType<typeof createProject>;
    audioConfig?: ReturnType<typeof createDefaultAudioConfig>;
    session?: EditorInitialState['session'];
  }> = {},
): EditorController {
  const project = options.project ?? createProject();
  const initial: EditorInitialState = deepFreeze({
    project,
    createNewProject: createDefaultProject,
    session: options.session ?? createDefaultSession(project),
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: options.audioConfig ?? createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    size: SIZE,
    config: DEFAULT_APP_CONFIG,
    initialNotices: [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
  });
  let nextRun = 0;
  let nextNote = 0;
  return createEditor(initial, {
    nextNoteId: () => `playback-note-${++nextNote}`,
    nextTrackId: () => `playback-track-${++nextNote}`,
    nextRunId: () => `playback-run-${++nextRun}`,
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

function projectWithDuration(
  durationTicks: number,
): ReturnType<typeof createProject> {
  const duration = makeDuration(durationTicks);
  if (!duration.ok) throw new Error('note duration fixture is invalid');
  const baseProject = createProject();
  return createProject({
    notes: [{ ...baseProject.notes[0]!, duration: duration.value }],
  });
}

function projectWithStallNotes(): ReturnType<typeof createProject> {
  const baseProject = createProject();
  const duration = makeDuration(480);
  if (!duration.ok) throw new Error('note duration fixture is invalid');
  const notes = [0, 480, 960, 1440, 1920, 2400, 2880].map((start) => {
    const id = makeNoteId(`stall-note-${start}`);
    if (!id.ok) throw new Error('fixture note ID is invalid');
    return {
      ...baseProject.notes[0]!,
      id: id.value,
      start: start as Tick,
      duration: duration.value,
    };
  });
  return createProject({ notes });
}

function projectWithTracks() {
  const base = createProject();
  const melody: Track = {
    id: 'track-1' as TrackId,
    name: 'Melody',
    midiChannel: 0,
    colorIndex: 0,
    passthrough: [],
  };
  const harmony: Track = {
    id: 'harmony' as TrackId,
    name: 'Harmony',
    midiChannel: 1,
    colorIndex: 1,
    passthrough: [],
  };
  const note = (
    id: string,
    trackId: TrackId,
    start: number,
    duration: number,
  ): Note => {
    const madeId = makeNoteId(id);
    if (!madeId.ok) throw new Error('fixture note ID is invalid');
    return {
      ...base.notes[0]!,
      id: madeId.value,
      trackId,
      start: start as Tick,
      duration: duration as TickDuration,
    };
  };
  return deepFreeze({
    ...base,
    tracks: [melody, harmony],
    notes: [
      note('melody-active', melody.id, 0, 960),
      note('melody-future', melody.id, 960, 960),
      note('harmony-active', harmony.id, 0, 1920),
      note('harmony-future', harmony.id, 960, 960),
    ],
  });
}

function dispatch(editor: EditorController, intent: EditorIntentInput): void {
  dispatchEditorIntent(editor, intent);
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('C12 playback runtime', () => {
  test('loops past the natural song end and stops with Space', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = projectWithDuration(960);
    const session = {
      ...createDefaultSession(project),
      loop: { start: 0 as Tick, end: 960 as Tick },
      loopEnabled: true,
    };
    const editor = createRuntime(audio, timers, { project, session });

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.time = 0.56;
    timers.fireFrames();
    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.cancelCalls).toHaveLength(0);

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().scene.playHeadX).toBeNull();
    editor.dispose();
  });

  test('applies loop toggles to the next playback run', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = projectWithDuration(1920);
    const session = {
      ...createDefaultSession(project),
      loop: { start: 0 as Tick, end: 960 as Tick },
      loopEnabled: false,
    };
    const editor = createRuntime(audio, timers, { project, session });

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);
    audio.time = 1.1;
    timers.fireFrames();
    expect(editor.getSnapshot().playing).toBe(false);

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.time = 1.7;
    timers.fireFrames();
    expect(editor.getSnapshot().playing).toBe(true);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

  test('plans metronome clicks immediately when it is enabled', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(audio, timers, {
      project: projectWithDuration(1920),
    });

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    expect(
      audio.scheduleCalls[0]?.voices.some(({ voiceId }) =>
        String(voiceId).startsWith('click:'),
      ),
    ).toBe(false);

    dispatch(editor, { type: 'shortcut', command: 'toggle-metronome' });
    expect(editor.getSnapshot().editor.session.metronomeEnabled).toBe(true);
    expect(
      audio.scheduleCalls
        .at(-1)
        ?.voices.some(({ voiceId }) => String(voiceId).startsWith('click:')),
    ).toBe(true);
    expect(timers.intervals[0]?.active).toBe(true);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

  test('cancels only planned metronome clicks immediately when disabled', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = projectWithDuration(1920);
    const session = {
      ...createDefaultSession(project),
      metronomeEnabled: true,
    };
    const editor = createRuntime(audio, timers, { project, session });

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const initialClicks = audio.scheduleCalls[0]?.voices.filter(({ voiceId }) =>
      String(voiceId).startsWith('click:'),
    );
    const firstClick = initialClicks?.[0];
    if (firstClick === undefined) throw new Error('metronome click is missing');
    audio.time = firstClick.startsAt + 0.07;
    timers.fireIntervals();
    const switchedAt = audio.now();
    const plannedClicks = audio.scheduleCalls
      .flatMap(({ voices }) => voices)
      .filter(
        ({ voiceId, startsAt }) =>
          String(voiceId).startsWith('click:') && startsAt >= switchedAt,
      );
    const plannedClickIds = plannedClicks.map(({ voiceId }) => String(voiceId));
    expect(firstClick.startsAt).toBeLessThan(switchedAt);
    expect(plannedClickIds.length).toBeGreaterThan(0);
    expect(plannedClicks[0]?.startsAt).toBeGreaterThan(switchedAt);

    dispatch(editor, { type: 'shortcut', command: 'toggle-metronome' });

    const cancellation = audio.cancelVoiceCalls.at(-1);
    expect(cancellation).toEqual({
      run: audio.scheduleCalls[0]?.run,
      voices: plannedClickIds,
      at: switchedAt,
    });
    expect(
      (cancellation?.voices ?? []).every((id) =>
        plannedClicks
          .filter(({ voiceId }) => String(voiceId) === id)
          .every(({ startsAt }) => startsAt >= switchedAt),
      ),
    ).toBe(true);
    timers.fireIntervals();
    expect(
      audio.scheduleCalls
        .at(-1)
        ?.voices.some(({ voiceId }) => String(voiceId).startsWith('click:')),
    ).toBe(false);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

  test('does not call audio when metronome is toggled while stopped', () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());

    dispatch(editor, { type: 'shortcut', command: 'toggle-metronome' });

    expect(audio.scheduleCalls).toHaveLength(0);
    expect(audio.cancelVoiceCalls).toHaveLength(0);
    editor.dispose();
  });

  test('starts, plans ahead, moves the playhead, and stops at the natural end', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(audio, timers);
    const editHeadX = editor.getSnapshot().scene.editHead.x;

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.scheduleCalls).toHaveLength(1);
    expect(audio.scheduleCalls[0]?.voices).toHaveLength(1);
    expect(timers.intervals[0]?.intervalMs).toBe(25);

    audio.time = 0.12;
    timers.fireIntervals();
    expect(audio.scheduleCalls).toHaveLength(2);
    timers.fireFrames();
    expect(editor.getSnapshot().scene.playHeadX).toBeGreaterThan(editHeadX);

    audio.time = 0.55;
    timers.fireFrames();
    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().scene.playHeadX).toBeNull();
    expect(editor.getSnapshot().scene.editHead.x).toBe(editHeadX);
    expect(audio.cancelCalls).toHaveLength(1);
    const schedulesAfterStop = audio.scheduleCalls.length;
    timers.fireIntervals();
    expect(audio.scheduleCalls).toHaveLength(schedulesAfterStop);
    editor.dispose();
  });

  test('mutes active voices and excludes later notes until they are audible again', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(audio, timers, {
      project: projectWithTracks(),
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    expect(
      audio.scheduleCalls[0]?.voices.map(({ voiceId }) => voiceId),
    ).toEqual(
      expect.arrayContaining([
        expect.stringContaining('melody-active'),
        expect.stringContaining('harmony-active'),
      ]),
    );

    audio.time = 0.06;
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'track-1' as TrackId,
      changes: { muted: true },
    });
    expect(audio.cancelVoiceCalls[0]?.voices).toEqual([
      expect.stringContaining('melody-active'),
    ]);

    for (const time of [0.12, 0.2, 0.28, 0.36]) {
      audio.time = time;
      timers.fireIntervals();
    }
    const scheduledWhileMuted = audio.scheduleCalls.flatMap(({ voices }) =>
      voices.map(({ voiceId }) => voiceId),
    );
    expect(
      scheduledWhileMuted.some((voiceId) => voiceId.includes('melody-future')),
    ).toBe(false);

    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'track-1' as TrackId,
      changes: { muted: false },
    });
    const scheduledAfterUnmute = audio.scheduleCalls.flatMap(({ voices }) =>
      voices.map(({ voiceId }) => voiceId),
    );
    expect(
      scheduledAfterUnmute.some((voiceId) => voiceId.includes('melody-future')),
    ).toBe(true);
    expect(
      scheduledAfterUnmute.filter((voiceId) =>
        voiceId.includes('melody-active'),
      ),
    ).toHaveLength(1);
    editor.dispose();
  });

  test('keeps muted tracks out of replanning and replans the newly soloed track', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(audio, timers, {
      project: projectWithTracks(),
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    audio.time = 0.06;
    dispatch(editor, {
      type: 'set-track-solo-exclusive',
      trackId: 'track-1' as TrackId,
    });
    audio.time = 0.12;
    timers.fireIntervals();
    const schedulesBeforeSwitch = audio.scheduleCalls.length;
    const cancellationsBeforeSwitch = audio.cancelVoiceCalls.length;

    audio.time = 0.13;
    dispatch(editor, {
      type: 'set-track-solo-exclusive',
      trackId: 'harmony' as TrackId,
    });

    expect(audio.cancelVoiceCalls).toHaveLength(cancellationsBeforeSwitch + 1);
    expect(audio.cancelVoiceCalls.at(-1)?.at).toBe(audioTime(0.13));
    expect(audio.scheduleCalls).toHaveLength(schedulesBeforeSwitch + 1);
    const replannedIds = audio.scheduleCalls
      .at(-1)
      ?.voices.map(({ voiceId }) => String(voiceId));
    expect(
      replannedIds?.some((voiceId) => voiceId.includes('harmony-future')),
    ).toBe(true);
    expect(replannedIds?.some((voiceId) => voiceId.includes('melody-'))).toBe(
      false,
    );
    editor.dispose();
  });

  test('runs to the original song end when every track is muted', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(audio, timers, {
      project: projectWithDuration(1920),
    });
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'track-1' as TrackId,
      changes: { muted: true },
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.scheduleCalls[0]?.voices).toEqual([]);
    audio.time = 1.05;
    timers.fireFrames();
    expect(editor.getSnapshot().playing).toBe(false);
    expect(audio.scheduleCalls.flatMap(({ voices }) => voices)).toEqual([]);
    editor.dispose();
  });

  test('reports initialization failure and stays stopped', async () => {
    const audio = new ManualAudioPort();
    audio.readyResult = err({
      code: 'AudioUnavailable',
      message: '音声が利用できません。',
    });
    const editor = createRuntime(audio, new ManualTimerPort());

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().notices.at(-1)?.message).toBe(
      '音声が利用できません。',
    );
    expect(audio.scheduleCalls).toHaveLength(0);
    editor.dispose();
  });

  test('ignores a stale readiness result and leaves only one run after rapid toggles', async () => {
    const audio = new ManualAudioPort();
    audio.deferReady = true;
    const editor = createRuntime(audio, new ManualTimerPort());

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(audio.ensureCalls).toBe(2);

    audio.resolveReady(0);
    await flushMicrotasks();
    expect(audio.scheduleCalls).toHaveLength(0);
    audio.resolveReady(1);
    await flushMicrotasks();

    expect(editor.getSnapshot().playing).toBe(true);
    expect(new Set(audio.scheduleCalls.map(({ run }) => run)).size).toBe(1);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

  test('blocks edits during playback, permits selection, then stops and seeks on ruler click', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort(), {
      project: projectWithDuration(1920),
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    const playingScene = editor.getSnapshot().scene;
    const note = playingScene.roll.notes[0]!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: {
        x: note.rect.x + note.rect.width / 2,
        y: note.rect.y + note.rect.height / 2,
      },
      pointerId: 4,
    });
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });
    const key = playingScene.keyboard.keys.find(({ midi }) => midi === 60)!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: {
        x: key.rect.x + key.rect.width / 2,
        y: key.centerY,
      },
      pointerId: 5,
    });
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().editor.session.selection).toEqual(['note-1']);

    const ruler = playingScene.geometry.layout.ruler;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: { x: ruler.x + 120, y: ruler.y + 4 },
      pointerId: 6,
    });
    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().editor.session.editHead).toBeGreaterThan(0);
    expect(audio.cancelCalls).toHaveLength(1);
    editor.dispose();
  });

  test('blocks note creation while playback readiness is pending', async () => {
    const audio = new ManualAudioPort();
    audio.deferReady = true;
    const editor = createRuntime(audio, new ManualTimerPort());
    const projectBefore = editor.getSnapshot().editor.project;
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(editor.getSnapshot().playing).toBe(true);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + 4, y: key.centerY },
      pointerId: 11,
    });

    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().editor.project).toBe(projectBefore);
    audio.resolveReady(0);
    await flushMicrotasks();
    editor.dispose();
  });

  test('cancels a gesture and its audition when playback starts', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + 4, y: key.centerY },
      pointerId: 1,
    });
    await flushMicrotasks();
    const auditionRun = audio.scheduleCalls[0]?.run;
    expect(editor.getSnapshot().gestureActive).toBe(true);

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.cancelCalls.some(({ run }) => run === auditionRun)).toBe(true);
    editor.dispose();
  });

  test('continues after a stall longer than the scheduling horizon', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(audio, timers, {
      project: projectWithStallNotes(),
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const previouslyPlannedUntil = audioTime(0.55);

    audio.time = 1.1;
    timers.fireIntervals();

    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().notices).toEqual([]);
    expect(audio.cancelCalls).toEqual([]);
    const recovery = audio.scheduleCalls.at(-1)?.voices ?? [];
    expect(recovery.map(({ voiceId }) => String(voiceId))).toEqual(
      expect.arrayContaining([
        expect.stringContaining('stall-note-960'),
        expect.stringContaining('stall-note-1440'),
        expect.stringContaining('stall-note-1920'),
        expect.stringContaining('stall-note-2400'),
        expect.stringContaining('stall-note-2880'),
      ]),
    );
    const lateButLive = recovery.find(({ voiceId }) =>
      String(voiceId).includes('stall-note-1920'),
    );
    expect(lateButLive?.startsAt).toBe(audioTime(1.05));
    expect(lateButLive?.startsAt).toBeLessThan(audioTime(audio.time));
    expect(recovery[0]?.startsAt).toBeGreaterThanOrEqual(
      previouslyPlannedUntil,
    );
    expect(
      recovery.every(({ startsAt }) => startsAt < audioTime(audio.time + 0.5)),
    ).toBe(true);
    editor.dispose();
  });

  test('stops naturally without a notice when a stall passes the song end', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(audio, timers, {
      project: projectWithDuration(960),
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    audio.time = 1;
    timers.fireIntervals();

    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().notices).toEqual([]);
    editor.dispose();
  });

  test('stops when the scheduler detects suspended audio', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(audio, timers, {
      project: projectWithDuration(1920),
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.failOnEmptySchedule = true;

    timers.fireIntervals();

    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().notices.at(-1)?.message).toBe(
      '音声出力が停止しています。',
    );
    expect(audio.cancelCalls).toHaveLength(1);
    editor.dispose();
  });

  test('stops playback when the application becomes hidden', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    dispatch(editor, { type: 'app-hidden' });

    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().scene.playHeadX).toBeNull();
    expect(audio.cancelCalls).toHaveLength(1);
    editor.dispose();
  });

  test('does not reserve an audition if cut precedes ensureReady completion', async () => {
    const audio = new ManualAudioPort();
    audio.deferReady = true;
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 62)!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + 4, y: key.centerY },
      pointerId: 2,
    });
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    audio.resolveReady(0);
    await flushMicrotasks();

    expect(audio.scheduleCalls).toHaveLength(0);
    expect(audio.cancelCalls).toHaveLength(1);
    const scene = editor.getSnapshot().scene;
    expect(
      scene.tonnetz.nodes
        .filter(({ midi }) => midi === 62)
        .every(({ glow }) => glow === null),
    ).toBe(true);
    expect(scene.pitchBands.some(({ midi }) => midi === 62)).toBe(false);
    editor.dispose();
  });

  test('reserves the minimum audition duration if finish precedes ensureReady completion', async () => {
    const audio = new ManualAudioPort();
    audio.deferReady = true;
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    const point = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 12,
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 12, point });
    audio.time = 0.2;
    audio.resolveReady(0);
    await flushMicrotasks();

    expect(audio.scheduleCalls).toHaveLength(1);
    expect(audio.scheduleCalls[0]?.voices).toHaveLength(1);
    expect(audio.scheduleCalls[0]?.voices[0]?.startsAt).toBe(audioTime(0.2));
    expect(audio.scheduleCalls[0]?.voices[0]?.endsAt).toBe(audioTime(0.5));
    expect(audio.cancelCalls).toHaveLength(0);
    editor.dispose();
  });

  test('holds an audition to the maximum reservation while the pointer stays down', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + 4, y: key.centerY },
      pointerId: 20,
    });
    await flushMicrotasks();

    expect(audio.scheduleCalls[0]?.voices[0]?.endsAt).toBe(audioTime(60));
    expect(audio.cancelCalls).toHaveLength(0);
    editor.dispose();
  });

  test('finishes at the current time after the minimum audition duration', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    const point = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 21,
    });
    await flushMicrotasks();
    const auditionRun = audio.scheduleCalls[0]?.run;
    audio.time = 0.5;
    dispatch(editor, { type: 'pointer-up', pointerId: 21, point });

    expect(audio.scheduleCalls[0]?.voices[0]?.endsAt).toBe(audioTime(60));
    expect(audio.cancelCalls).toEqual([
      { run: auditionRun, at: audioTime(0.5) },
    ]);
    editor.dispose();
  });

  test('finishes at the minimum duration when the pointer is released early', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    const point = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 22,
    });
    await flushMicrotasks();
    const auditionRun = audio.scheduleCalls[0]?.run;
    audio.time = 0.1;
    dispatch(editor, { type: 'pointer-up', pointerId: 22, point });

    expect(audio.cancelCalls).toEqual([
      { run: auditionRun, at: audioTime(0.3) },
    ]);
    editor.dispose();
  });

  test('cuts an audition immediately when the gesture is cancelled', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + 4, y: key.centerY },
      pointerId: 23,
    });
    await flushMicrotasks();
    const auditionRun = audio.scheduleCalls[0]?.run;
    audio.time = 0.1;
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });

    expect(audio.cancelCalls).toEqual([
      { run: auditionRun, at: audioTime(0.1) },
    ]);
    editor.dispose();
  });

  test('a new audition cuts a prior audition that is finishing its minimum duration', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    const point = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 24,
    });
    await flushMicrotasks();
    const firstRun = audio.scheduleCalls[0]?.run;
    audio.time = 0.1;
    dispatch(editor, { type: 'pointer-up', pointerId: 24, point });
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 25,
    });
    await flushMicrotasks();

    expect(audio.cancelCalls).toEqual([
      { run: firstRun, at: audioTime(0.3) },
      { run: firstRun, at: audioTime(0.1) },
    ]);
    expect(audio.scheduleCalls).toHaveLength(2);
    editor.dispose();
  });

  test('playback cuts an audition that is finishing its minimum duration', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    const point = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 26,
    });
    await flushMicrotasks();
    const auditionRun = audio.scheduleCalls[0]?.run;
    audio.time = 0.1;
    dispatch(editor, { type: 'pointer-up', pointerId: 26, point });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.cancelCalls).toEqual([
      { run: auditionRun, at: audioTime(0.3) },
      { run: auditionRun, at: audioTime(0.1) },
    ]);
    editor.dispose();
  });

  test('dispose cuts an audition that is finishing its minimum duration', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    const point = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 27,
    });
    await flushMicrotasks();
    const auditionRun = audio.scheduleCalls[0]?.run;
    audio.time = 0.1;
    dispatch(editor, { type: 'pointer-up', pointerId: 27, point });
    editor.dispose();

    expect(audio.cancelCalls).toEqual([
      { run: auditionRun, at: audioTime(0.3) },
      { run: auditionRun, at: audioTime(0.1) },
    ]);
  });

  test('finishes an invalid note preview using the same audition minimum', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    const point = { x: key.rect.x + 4, y: key.centerY };
    const notesBefore = editor.getSnapshot().editor.project.notes;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 28,
    });
    await flushMicrotasks();
    const auditionRun = audio.scheduleCalls[0]?.run;
    audio.time = 0.1;
    dispatch(editor, {
      type: 'pointer-up',
      pointerId: 28,
      point: { x: -1000, y: point.y },
    });

    expect(editor.getSnapshot().editor.project.notes).toBe(notesBefore);
    expect(audio.cancelCalls).toEqual([
      { run: auditionRun, at: audioTime(0.3) },
    ]);
    editor.dispose();
  });

  test('finishing the input preview leaves selected note glow while the audition reaches its minimum', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ midi }) => midi === 60)!;
    const point = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 13,
    });
    await flushMicrotasks();
    const auditionRun = audio.scheduleCalls[0]?.run;
    expect(auditionRun).toBeDefined();

    dispatch(editor, { type: 'pointer-up', pointerId: 13, point });

    expect(audio.cancelCalls).toEqual([
      { run: auditionRun, at: audioTime(0.3) },
    ]);
    expect(
      editor
        .getSnapshot()
        .scene.tonnetz.nodes.filter(({ midi }) => midi === 60)
        .every(({ glow }) => glow?.level === 'selected'),
    ).toBe(true);
    editor.dispose();
  });

  test('dispose cancels pending work and is idempotent', async () => {
    const audio = new ManualAudioPort();
    audio.deferReady = true;
    const editor = createRuntime(audio, new ManualTimerPort());
    let notifications = 0;
    editor.subscribe(() => {
      notifications += 1;
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(notifications).toBe(1);
    const notificationsBeforeDispose = notifications;
    editor.dispose();
    editor.dispose();
    audio.resolveReady(0);
    await flushMicrotasks();

    expect(audio.scheduleCalls).toHaveLength(0);
    expect(audio.stopAllCalls).toBe(1);
    expect(audio.disposeCalls).toBe(1);
    expect(notifications).toBe(notificationsBeforeDispose);
    expect(editor.getSnapshot().notices).toHaveLength(0);
  });
});
