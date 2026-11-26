import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createThemePresets,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import {
  err,
  makeAudioSeconds,
  makeDuration,
  makeNoteId,
  ok,
} from '../../src/core/model';
import { tickToX } from '../../src/core/geometry';
import type {
  AudioSeconds,
  Note,
  Result,
  Tick,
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
    config?: typeof DEFAULT_APP_CONFIG;
  }> = {},
): EditorController {
  const project = options.project ?? createProject();
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: createThemePresets(),
    createNewProject: createDefaultProject,
    session: options.session ?? createDefaultSession(project),
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: options.audioConfig ?? createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition: DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: SIZE,
    config: options.config ?? DEFAULT_APP_CONFIG,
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
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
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
  return projectWithSwitchNotes([
    {
      id: 'melody-active',
      trackId: 'track-1' as TrackId,
      start: 0,
      duration: 960,
    },
    {
      id: 'melody-future',
      trackId: 'track-1' as TrackId,
      start: 960,
      duration: 960,
    },
    {
      id: 'harmony-active',
      trackId: 'harmony' as TrackId,
      start: 0,
      duration: 1920,
    },
    {
      id: 'harmony-future',
      trackId: 'harmony' as TrackId,
      start: 960,
      duration: 960,
    },
  ]);
}

function projectWithSwitchNotes(
  notes: readonly Readonly<{
    id: string;
    trackId: TrackId;
    start: number;
    duration: number;
  }>[],
) {
  const base = createProject();
  const melody: Track = {
    id: 'track-1' as TrackId,
    name: 'Melody',
    midiChannel: 0,
    color: { l: 0.72, c: 0.17, h: 145, alpha: 1 },
    passthrough: [],
  };
  const harmony: Track = {
    id: 'harmony' as TrackId,
    name: 'Harmony',
    midiChannel: 1,
    color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
    passthrough: [],
  };
  const mappedNotes = notes.map(({ id, trackId, start, duration }) => {
    const madeId = makeNoteId(id);
    const madeDuration = makeDuration(duration);
    if (!madeId.ok || !madeDuration.ok)
      throw new Error('fixture note is invalid');
    return {
      ...base.notes[0]!,
      id: madeId.value,
      trackId,
      start: start as Tick,
      duration: madeDuration.value,
    };
  });
  return deepFreeze({
    ...base,
    tracks: [melody, harmony],
    notes: mappedNotes,
  });
}

function projectWithNotes(
  notes: readonly Readonly<{
    id: string;
    trackId?: TrackId;
    start: number;
    duration: number;
  }>[],
) {
  return projectWithSwitchNotes(
    notes.map((note) => ({
      ...note,
      trackId: note.trackId ?? ('track-1' as TrackId),
    })),
  );
}

function selectedSession(
  project: ReturnType<typeof createProject>,
  selection: readonly string[],
  changes: Partial<EditorInitialState['session']> = {},
) {
  return {
    ...createDefaultSession(project),
    ...changes,
    selection: selection as readonly Note['id'][],
  };
}

async function startPlaying(
  audio: ManualAudioPort,
  timers: ManualTimerPort,
  project: ReturnType<typeof createProject>,
  session = createDefaultSession(project),
  audioConfig = createDefaultAudioConfig(),
  config = DEFAULT_APP_CONFIG,
): Promise<EditorController> {
  const editor = createRuntime(audio, timers, {
    project,
    session,
    audioConfig,
    config,
  });
  dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
  await flushMicrotasks();
  return editor;
}

function playbackRun(audio: ManualAudioPort): string {
  const run = audio.scheduleCalls[0]?.run;
  if (run === undefined) throw new Error('playback run was not scheduled');
  return run;
}

function scheduledNoteVoices(
  audio: ManualAudioPort,
  noteId: string,
  run?: string,
): readonly VoicePlan[] {
  return audio.scheduleCalls
    .filter((call) => run === undefined || call.run === run)
    .flatMap(({ voices }) => voices)
    .filter(({ voiceId }) => String(voiceId).includes(noteId));
}

function noteCenter(editor: EditorController, id: string) {
  const note = editor
    .getSnapshot()
    .scene.roll.notes.find(({ id: noteId }) => String(noteId).includes(id));
  if (note === undefined) throw new Error(`note ${id} is not visible`);
  return {
    x: note.rect.x + note.rect.width / 2,
    y: note.rect.y + note.rect.height / 2,
  };
}

function rulerPointAt(editor: EditorController, tick: Tick) {
  const scene = editor.getSnapshot().scene;
  return {
    x: tickToX(scene.geometry.timeAxis, tick),
    y: scene.geometry.layout.ruler.y + scene.geometry.layout.ruler.height / 2,
  };
}

function pasteAtRulerTick(
  editor: EditorController,
  tick: Tick,
  pointerId: number,
): void {
  const point = rulerPointAt(editor, tick);
  dispatch(editor, {
    type: 'pointer-down',
    area: 'ruler',
    point,
    pointerId,
  });
  dispatch(editor, { type: 'pointer-up', pointerId, point });
  dispatch(editor, { type: 'shortcut', command: 'paste' });
}

function dispatch(editor: EditorController, intent: EditorIntentInput): void {
  dispatchEditorIntent(editor, intent);
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

describe('C12 playback runtime', () => {
  test('updates appearance during playback without scheduling or cancelling voices', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({ ...projectWithDuration(3840), ppq: 480 });
    const editor = await startPlaying(audio, timers, project);
    const run = playbackRun(audio);
    const playHead = editor.getSnapshot().scene.playHeadX;
    const scheduleCount = audio.scheduleCalls.length;
    const cancelVoiceCount = audio.cancelVoiceCalls.length;

    dispatch(editor, {
      type: 'update-appearance',
      patch: { notes: { soundSource: 'pitch-class' } },
    });

    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().scene.playHeadX).toBe(playHead);
    expect(editor.getSnapshot().appearance.notes.soundSource).toBe(
      'pitch-class',
    );
    expect(audio.scheduleCalls).toHaveLength(scheduleCount);
    expect(audio.cancelVoiceCalls).toHaveLength(cancelVoiceCount);
    expect(playbackRun(audio)).toBe(run);
    editor.dispose();
  });

  test('updates keymap during playback without changing project, history, or audio reservations', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({ ...projectWithDuration(3840), ppq: 480 });
    const editor = await startPlaying(audio, timers, project);
    const before = editor.getSnapshot();
    const run = playbackRun(audio);
    const playHead = before.scene.playHeadX;
    const scheduleCount = audio.scheduleCalls.length;
    const cancelRunCount = audio.cancelCalls.length;
    const cancelVoiceCount = audio.cancelVoiceCalls.length;
    const stopAllCount = audio.stopAllCalls;

    dispatch(editor, {
      type: 'update-keymap',
      patch: deepFreeze({
        cancel: [
          { key: 'Escape', ctrl: false, shift: true, alt: false, meta: false },
        ],
      }),
    });

    const after = editor.getSnapshot();
    expect(after.keymap.cancel).toEqual([
      { key: 'Escape', ctrl: false, shift: true, alt: false, meta: false },
    ]);
    expect(after.editor.project).toBe(before.editor.project);
    expect(after.canUndo).toBe(before.canUndo);
    expect(after.canRedo).toBe(before.canRedo);
    expect(after.dirty).toBe(before.dirty);
    expect(before.keymap.cancel).toEqual([
      { key: 'Escape', ctrl: false, shift: false, alt: false, meta: false },
    ]);
    expect(after.playing).toBe(true);
    expect(after.scene.playHeadX).toBe(playHead);
    expect(audio.scheduleCalls).toHaveLength(scheduleCount);
    expect(audio.cancelCalls).toHaveLength(cancelRunCount);
    expect(audio.cancelVoiceCalls).toHaveLength(cancelVoiceCount);
    expect(audio.stopAllCalls).toBe(stopAllCount);
    expect(playbackRun(audio)).toBe(run);
    editor.dispose();
  });

  test('loops beyond the natural end when enabled without a stored range', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({ ...projectWithDuration(480), ppq: 480 });
    const editor = createRuntime(audio, timers, { project });

    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.time = 0.75;
    timers.fireFrames();

    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

  test('extends a whole-song loop during playback when a later note is pasted', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({ ...projectWithDuration(960), ppq: 480 });
    const session = deepFreeze({
      ...selectedSession(project, ['note-1']),
      loopEnabled: true,
    });
    const editor = createRuntime(audio, timers, { project, session });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.time = 1.25;
    pasteAtRulerTick(editor, 2000 as Tick, 81);
    const lastEnd = Math.max(
      ...editor
        .getSnapshot()
        .editor.project.notes.map(({ start, duration }) => start + duration),
    );

    audio.time = 2.5;
    timers.fireFrames();
    const scene = editor.getSnapshot().scene;

    expect(lastEnd).toBeGreaterThan(1920);
    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().playing).toBe(true);
    expect(scene.playHeadX).toBeGreaterThan(
      tickToX(scene.geometry.timeAxis, 1920 as Tick),
    );
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

  test('uses the extended whole-song loop after stopping and starting again', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({ ...projectWithDuration(960), ppq: 480 });
    const session = deepFreeze({
      ...selectedSession(project, ['note-1']),
      loopEnabled: true,
    });
    const editor = createRuntime(audio, timers, { project, session });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.time = 0.2;
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    pasteAtRulerTick(editor, 2000 as Tick, 82);
    dispatch(editor, { type: 'shortcut', command: 'head-start' });

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.time = 2.5;
    timers.fireFrames();
    const scene = editor.getSnapshot().scene;

    expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().playing).toBe(true);
    expect(scene.playHeadX).toBeGreaterThan(
      tickToX(scene.geometry.timeAxis, 1920 as Tick),
    );
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

  test('keeps whole-song playback running and restarts when the last bar is deleted', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({
      ...projectWithNotes([
        { id: 'first-bar', start: 0, duration: 480 },
        { id: 'last-bar', start: 2400, duration: 480 },
      ]),
      ppq: 480,
    });
    const session = deepFreeze({
      ...selectedSession(project, ['last-bar']),
      loopEnabled: true,
    });
    const editor = await startPlaying(audio, timers, project, session);
    audio.time = 3.1;
    timers.fireFrames();
    expect(editor.getSnapshot().scene.playHeadX).toBeGreaterThan(
      tickToX(editor.getSnapshot().scene.geometry.timeAxis, 1920 as Tick),
    );

    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });
    timers.fireFrames();
    const scene = editor.getSnapshot().scene;

    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(scene.playHeadX).toBeCloseTo(
      tickToX(scene.geometry.timeAxis, 0 as Tick),
    );
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

  test('starts from zero when the edit head is at the whole-song loop end', async () => {
    const audio = new ManualAudioPort();
    const project = deepFreeze({ ...projectWithDuration(1920), ppq: 480 });
    const session = deepFreeze({
      ...createDefaultSession(project),
      editHead: 1920 as Tick,
      loopEnabled: true,
    });
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      session,
    );
    const scene = editor.getSnapshot().scene;

    expect(scene.playHeadX).toBeCloseTo(
      tickToX(scene.geometry.timeAxis, 0 as Tick),
    );
    expect(scene.editHead.x).toBeCloseTo(
      tickToX(scene.geometry.timeAxis, 1920 as Tick),
    );
    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

  test('does not schedule again on each frame for whole-song looping', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({ ...projectWithDuration(960), ppq: 480 });
    const session = deepFreeze({
      ...createDefaultSession(project),
      loopEnabled: true,
    });
    const editor = await startPlaying(audio, timers, project, session);
    const scheduleCount = audio.scheduleCalls.length;
    for (const time of [0.1, 0.2, 0.3]) {
      audio.time = time;
      timers.fireFrames();
    }

    expect(audio.scheduleCalls).toHaveLength(scheduleCount);
    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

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

  test('clearing a range during playback switches to a whole-song loop', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({
      ...projectWithNotes([
        { id: 'range-note', start: 0, duration: 480 },
        { id: 'song-tail', start: 2400, duration: 240 },
      ]),
      ppq: 480,
    });
    const session = deepFreeze({
      ...createDefaultSession(project),
      loop: { start: 0 as Tick, end: 480 as Tick },
      loopEnabled: true,
    });
    const editor = await startPlaying(audio, timers, project, session, {
      ...createDefaultAudioConfig(),
      startLeadSeconds: 0,
    });

    audio.time = 0.1;
    const scene = editor.getSnapshot().scene;
    const click = {
      ...rulerPointAt(editor, 240 as Tick),
      y:
        scene.geometry.layout.rulerRows.bars.y +
        scene.geometry.layout.rulerRows.bars.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: click,
      pointerId: 100,
      button: 'right',
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 100, point: click });

    expect(editor.getSnapshot().editor.session.loop).toBeNull();
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);
    audio.time = 0.6;
    timers.fireFrames();
    const pastOldRangeEnd = editor.getSnapshot().scene;
    expect(editor.getSnapshot().playing).toBe(true);
    expect(pastOldRangeEnd.playHeadX).toBeGreaterThan(
      tickToX(pastOldRangeEnd.geometry.timeAxis, 480 as Tick),
    );

    audio.time = 4.1;
    timers.fireFrames();
    const afterWholeSongWrap = editor.getSnapshot().scene;
    expect(editor.getSnapshot().playing).toBe(true);
    expect(afterWholeSongWrap.playHeadX).toBeCloseTo(
      tickToX(afterWholeSongWrap.geometry.timeAxis, 96 as Tick),
    );
    editor.dispose();
  });

  test('starts from the range start when the edit head is exactly at its end', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({
      ...projectWithNotes([{ id: 'range-head', start: 480, duration: 240 }]),
      ppq: 480,
    });
    const session = deepFreeze({
      ...createDefaultSession(project),
      editHead: 1440 as Tick,
      loop: { start: 480 as Tick, end: 1440 as Tick },
      loopEnabled: true,
    });
    const editor = await startPlaying(audio, timers, project, session, {
      ...createDefaultAudioConfig(),
      startLeadSeconds: 0,
    });
    const originalEditHead = editor.getSnapshot().editor.session.editHead;

    timers.fireFrames();
    const start = editor.getSnapshot().scene;
    expect(start.playHeadX).toBeCloseTo(
      tickToX(start.geometry.timeAxis, 480 as Tick),
    );

    audio.time = 0.25;
    timers.fireFrames();
    const moving = editor.getSnapshot().scene;
    expect(moving.playHeadX).toBeCloseTo(
      tickToX(moving.geometry.timeAxis, 720 as Tick),
    );
    audio.time = 1;
    timers.fireFrames();

    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBe(originalEditHead);
    editor.dispose();
  });

  test('turns a loop on during playback and keeps running past the natural end', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = projectWithDuration(3840);
    const session = deepFreeze({
      ...createDefaultSession(project),
      loop: { start: 0 as Tick, end: 960 as Tick },
      loopEnabled: false,
    });
    const editor = createRuntime(audio, timers, { project, session });

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.time = 0.25;
    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(true);
    audio.time = 2.1;
    timers.fireFrames();
    expect(editor.getSnapshot().playing).toBe(true);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

  test('turns a loop off during playback and stops at the natural end', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = projectWithDuration(3840);
    const session = deepFreeze({
      ...createDefaultSession(project),
      loop: { start: 0 as Tick, end: 960 as Tick },
      loopEnabled: true,
    });
    const editor = createRuntime(audio, timers, { project, session });

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.time = 0.25;
    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    expect(editor.getSnapshot().editor.session.loopEnabled).toBe(false);
    audio.time = 1.1;
    timers.fireFrames();
    expect(editor.getSnapshot().playing).toBe(true);
    audio.time = 2.1;
    timers.fireFrames();
    expect(editor.getSnapshot().playing).toBe(false);
    editor.dispose();
  });

  test('cancels scheduled next-pass notes and clicks when loop playback is turned off', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = projectWithNotes([
      { id: 'off-next-pass', start: 0, duration: 240 },
      { id: 'natural-tail', start: 1440, duration: 240 },
    ]);
    const session = deepFreeze({
      ...createDefaultSession(project),
      loop: { start: 0 as Tick, end: 960 as Tick },
      loopEnabled: true,
      metronomeEnabled: true,
    });
    const editor = createRuntime(audio, timers, { project, session });

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.time = 0.3;
    timers.fireIntervals();
    const scheduled = audio.scheduleCalls
      .flatMap(({ voices }) => voices)
      .filter(({ startsAt }) => startsAt >= 0.5 && startsAt < 0.8);
    const nextPassNote = scheduled.find(({ voiceId }) =>
      String(voiceId).includes('off-next-pass'),
    );
    const nextPassClick = scheduled.find(
      ({ voiceId }) =>
        String(voiceId).startsWith('click:') &&
        String(voiceId).includes(':1:0'),
    );
    expect(nextPassNote).toBeDefined();
    expect(nextPassClick).toBeDefined();

    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });

    const cancelled = audio.cancelVoiceCalls.flatMap(({ voices }) => voices);
    expect(cancelled).toContain(String(nextPassNote?.voiceId));
    expect(cancelled).toContain(String(nextPassClick?.voiceId));
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    editor.dispose();
  });

  test('does not replan each frame after enabling a loop whose end was passed', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = projectWithDuration(3840);
    const session = deepFreeze({
      ...createDefaultSession(project),
      loop: { start: 0 as Tick, end: 960 as Tick },
      loopEnabled: false,
    });
    const editor = createRuntime(audio, timers, { project, session });

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    audio.time = 1.25;
    dispatch(editor, { type: 'shortcut', command: 'toggle-loop' });
    const scheduleCount = audio.scheduleCalls.length;
    for (const time of [1.3, 1.4, 1.5]) {
      audio.time = time;
      timers.fireFrames();
    }

    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.scheduleCalls).toHaveLength(scheduleCount);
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

  test('soloing another track cancels active and reserved voices', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(audio, timers, {
      project: projectWithTracks(),
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    const initialMelody = audio.scheduleCalls[0]?.voices.find(({ voiceId }) =>
      String(voiceId).includes('melody-active'),
    );
    expect(initialMelody?.startsAt).toBe(audioTime(0.05));
    expect(initialMelody?.endsAt).toBe(audioTime(0.55));
    audio.time = 0.12;
    timers.fireIntervals();
    expect(
      audio.scheduleCalls
        .at(-1)
        ?.voices.some(({ voiceId }) =>
          String(voiceId).includes('melody-future'),
        ),
    ).toBe(true);

    audio.time = 0.13;
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'harmony' as TrackId,
      changes: { soloed: true },
    });

    const cancelled = audio.cancelVoiceCalls.at(-1)?.voices ?? [];
    expect(cancelled.some((voiceId) => voiceId.includes('melody-active'))).toBe(
      true,
    );
    expect(cancelled.some((voiceId) => voiceId.includes('melody-future'))).toBe(
      true,
    );
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('unmuting skips a started note and schedules its next note-on', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = projectWithSwitchNotes([
      {
        id: 'melody-started-muted',
        trackId: 'track-1' as TrackId,
        start: 0,
        duration: 1920,
      },
      {
        id: 'melody-next-muted',
        trackId: 'track-1' as TrackId,
        start: 1920,
        duration: 960,
      },
    ]);
    const editor = createRuntime(audio, timers, { project });
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'track-1' as TrackId,
      changes: { muted: true },
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    audio.time = 0.25;
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'track-1' as TrackId,
      changes: { muted: false },
    });
    audio.time = 0.6;
    timers.fireIntervals();

    const scheduled = audio.scheduleCalls.flatMap(({ voices }) =>
      voices.map(({ voiceId }) => String(voiceId)),
    );
    expect(
      scheduled.some((voiceId) => voiceId.includes('melody-started-muted')),
    ).toBe(false);
    expect(
      scheduled.some((voiceId) => voiceId.includes('melody-next-muted')),
    ).toBe(true);
    editor.dispose();
  });

  test('unsoloing skips a started note and schedules its next note-on', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = projectWithSwitchNotes([
      {
        id: 'melody-started-unsoloed',
        trackId: 'track-1' as TrackId,
        start: 0,
        duration: 1920,
      },
      {
        id: 'melody-next-unsoloed',
        trackId: 'track-1' as TrackId,
        start: 1920,
        duration: 960,
      },
      {
        id: 'harmony-audible',
        trackId: 'harmony' as TrackId,
        start: 0,
        duration: 2880,
      },
    ]);
    const editor = createRuntime(audio, timers, { project });
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'harmony' as TrackId,
      changes: { soloed: true },
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    audio.time = 0.25;
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'harmony' as TrackId,
      changes: { soloed: false },
    });
    audio.time = 0.6;
    timers.fireIntervals();

    const scheduled = audio.scheduleCalls.flatMap(({ voices }) =>
      voices.map(({ voiceId }) => String(voiceId)),
    );
    expect(
      scheduled.some((voiceId) => voiceId.includes('melody-started-unsoloed')),
    ).toBe(false);
    expect(
      scheduled.some((voiceId) => voiceId.includes('melody-next-unsoloed')),
    ).toBe(true);
    editor.dispose();
  });

  test('mutes an active voice after the scheduling horizon is exhausted', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort(), {
      project: projectWithSwitchNotes([
        {
          id: 'melody-stalled-active',
          trackId: 'track-1' as TrackId,
          start: 0,
          duration: 3840,
        },
      ]),
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    expect(audio.scheduleCalls[0]?.voices[0]?.endsAt).toBe(audioTime(2.05));

    audio.time = 0.7;
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'track-1' as TrackId,
      changes: { muted: true },
    });

    expect(
      audio.cancelVoiceCalls.flatMap(({ voices }) => voices),
    ).toContainEqual(expect.stringContaining('melody-stalled-active'));
    expect(audio.cancelVoiceCalls.at(-1)?.at).toBe(audioTime(0.7));
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('unmuting after the scheduling horizon skips notes already started', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(audio, timers, {
      project: projectWithSwitchNotes([
        {
          id: 'melody-stall-started',
          trackId: 'track-1' as TrackId,
          start: 1440,
          duration: 3840,
        },
        {
          id: 'melody-stall-next',
          trackId: 'track-1' as TrackId,
          start: 2400,
          duration: 960,
        },
        {
          id: 'harmony-stall-started',
          trackId: 'harmony' as TrackId,
          start: 1440,
          duration: 3840,
        },
      ]),
    });
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'track-1' as TrackId,
      changes: { muted: true },
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    expect(audio.scheduleCalls[0]?.voices).toEqual([]);

    audio.time = 1;
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'track-1' as TrackId,
      changes: { muted: false },
    });
    for (const time of [1.1, 1.2, 1.3]) {
      audio.time = time;
      timers.fireIntervals();
    }

    const scheduled = audio.scheduleCalls.flatMap(({ voices }) =>
      voices.map(({ voiceId }) => String(voiceId)),
    );
    expect(
      scheduled.some((voiceId) => voiceId.includes('harmony-stall-started')),
    ).toBe(true);
    expect(
      scheduled.some((voiceId) => voiceId.includes('melody-stall-started')),
    ).toBe(false);
    expect(
      scheduled.some((voiceId) => voiceId.includes('melody-stall-next')),
    ).toBe(true);
    editor.dispose();
  });

  test('does not replay a stopped note after unmuting, but plays it on the next loop', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = projectWithSwitchNotes([
      {
        id: 'loop-muted-note',
        trackId: 'track-1' as TrackId,
        start: 0,
        duration: 960,
      },
    ]);
    const session = {
      ...createDefaultSession(project),
      loop: { start: 0 as Tick, end: 960 as Tick },
      loopEnabled: true,
    };
    const editor = createRuntime(audio, timers, { project, session });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const firstVoice = audio.scheduleCalls[0]?.voices[0]?.voiceId;
    expect(String(firstVoice)).toContain('loop-muted-note');
    expect(String(firstVoice)).toMatch(/:0$/);

    audio.time = 0.2;
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'track-1' as TrackId,
      changes: { muted: true },
    });
    audio.time = 0.3;
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'track-1' as TrackId,
      changes: { muted: false },
    });
    audio.time = 0.52;
    timers.fireIntervals();

    const scheduled = audio.scheduleCalls.flatMap(({ voices }) =>
      voices.map(({ voiceId }) => String(voiceId)),
    );
    expect(
      scheduled.filter((voiceId) => voiceId.includes('loop-muted-note')),
    ).toHaveLength(2);
    expect(scheduled.some((voiceId) => /:1$/.test(voiceId))).toBe(true);
    editor.dispose();
  });

  test('changes track views during playback without history or audio effects from visibility', async () => {
    const audio = new ManualAudioPort();
    const project = projectWithTracks();
    const session = {
      ...createDefaultSession(project),
      selection: ['harmony-active' as Note['id']],
      trackViews: {
        harmony: {
          visible: true,
          locked: false,
          muted: false,
          soloed: false,
        },
      },
    };
    const editor = createRuntime(audio, new ManualTimerPort(), {
      project,
      session,
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const canUndo = editor.getSnapshot().canUndo;
    const expectPlaybackUnchanged = () => {
      expect(editor.getSnapshot().playing).toBe(true);
      expect(editor.getSnapshot().canUndo).toBe(canUndo);
    };

    expect(editor.getSnapshot().editor.session.selection).toContain(
      'harmony-active',
    );
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'harmony' as TrackId,
      changes: { locked: true },
    });
    expectPlaybackUnchanged();
    expect(editor.getSnapshot().editor.session.selection).not.toContain(
      'harmony-active',
    );

    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'harmony' as TrackId,
      changes: { visible: false },
    });
    expect(
      editor
        .getSnapshot()
        .scene.roll.notes.some(
          ({ id }) => id === ('harmony-active' as Note['id']),
        ),
    ).toBe(false);
    expect(audio.cancelVoiceCalls).toHaveLength(0);
    expectPlaybackUnchanged();

    dispatch(editor, {
      type: 'set-edit-track',
      trackId: 'harmony' as TrackId,
    });
    expectPlaybackUnchanged();
    dispatch(editor, {
      type: 'set-edit-track',
      trackId: 'track-1' as TrackId,
    });
    expectPlaybackUnchanged();
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'harmony' as TrackId,
      changes: { muted: true },
    });
    expectPlaybackUnchanged();
    dispatch(editor, {
      type: 'set-track-view',
      trackId: 'harmony' as TrackId,
      changes: { soloed: true },
    });

    expectPlaybackUnchanged();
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

  test('allows selection, undo, deletion, and keyboard input during playback before a ruler click', async () => {
    const audio = new ManualAudioPort();
    const project = projectWithDuration(1920);
    const editor = createRuntime(audio, new ManualTimerPort(), {
      project,
      session: selectedSession(project, [String(project.notes[0]!.id)]),
    });
    dispatch(editor, { type: 'shortcut', command: 'transpose-up' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const playingScene = editor.getSnapshot().scene;
    const note = playingScene.roll.notes[0]!;
    const notePoint = {
      x: note.rect.x + note.rect.width / 2,
      y: note.rect.y + note.rect.height / 2,
    };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point: notePoint,
      pointerId: 4,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: notePoint,
      pointerId: 4,
    });
    expect(editor.getSnapshot().editor.session.selection).toEqual(['note-1']);
    dispatch(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes[0]?.pitch).toEqual(
      project.notes[0]?.pitch,
    );
    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    const noteCountBeforeKeyboard =
      editor.getSnapshot().editor.project.notes.length;
    const key = playingScene.keyboard.keys.find(({ step }) => step === 0)!;
    const keyPoint = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: keyPoint,
      pointerId: 5,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: keyPoint.x + 100, y: keyPoint.y },
      pointerId: 5,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: keyPoint.x + 100, y: keyPoint.y },
      pointerId: 5,
    });
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(
      noteCountBeforeKeyboard + 1,
    );

    const schedulesBeforeRulerClick = audio.scheduleCalls.slice();
    const cancelsBeforeRulerClick = audio.cancelCalls.slice();
    const ruler = playingScene.geometry.layout.ruler;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: { x: ruler.x + 120, y: ruler.y + 4 },
      pointerId: 6,
    });
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBeGreaterThan(0);
    expect(audio.cancelCalls).toEqual(cancelsBeforeRulerClick);
    expect(audio.scheduleCalls).toEqual(schedulesBeforeRulerClick);
    editor.dispose();
  });

  test('commits note creation while playback readiness is pending and starts from the edited project', async () => {
    const audio = new ManualAudioPort();
    audio.deferReady = true;
    const editor = createRuntime(audio, new ManualTimerPort());
    const projectBefore = editor.getSnapshot().editor.project;
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(editor.getSnapshot().playing).toBe(true);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + 4, y: key.centerY },
      pointerId: 11,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: key.rect.x + 104, y: key.centerY },
      pointerId: 11,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: key.rect.x + 104, y: key.centerY },
      pointerId: 11,
    });
    expect(editor.getSnapshot().editor.project).not.toBe(projectBefore);
    const addedNote = editor.getSnapshot().editor.project.notes[0];
    if (addedNote === undefined) throw new Error('note was not committed');
    audio.resolveReady(0);
    await flushMicrotasks();
    audio.resolveReady(1);
    await flushMicrotasks();
    expect(editor.getSnapshot().playing).toBe(true);
    expect(
      audio.scheduleCalls.some(({ voices }) =>
        voices.some(({ voiceId }) => String(voiceId).includes(addedNote.id)),
      ),
    ).toBe(true);
    editor.dispose();
  });

  test('playback starts without interrupting a gesture or audition', async () => {
    const audio = new ManualAudioPort();
    const project = createProject();
    const editor = createRuntime(audio, new ManualTimerPort(), { project });
    const originalNoteCount = editor.getSnapshot().editor.project.notes.length;
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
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

    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.cancelCalls).toEqual([]);
    const inputPoint = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: inputPoint.x + 100, y: inputPoint.y },
      pointerId: 1,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: inputPoint.x + 100, y: inputPoint.y },
      pointerId: 1,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(
      originalNoteCount + 1,
    );
    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.cancelCalls.some(({ run }) => run === auditionRun)).toBe(true);
    expect(audio.cancelCalls.some(({ run }) => run !== auditionRun)).toBe(
      false,
    );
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

  test('continues playback but cancels the gesture and audition on blur', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort(), {
      project: projectWithDuration(19200),
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const playbackRun = audio.scheduleCalls[0]?.run;
    expect(playbackRun).toBeDefined();
    const before = editor.getSnapshot();
    const key = before.scene.keyboard.keys.find(({ step }) => step === 2)!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + 4, y: key.centerY },
      pointerId: 2,
    });
    await flushMicrotasks();
    expect(editor.getSnapshot().gestureActive).toBe(true);

    dispatch(editor, { type: 'app-blurred' });

    const after = editor.getSnapshot();
    expect(after.playing).toBe(true);
    expect(after.gestureActive).toBe(false);
    expect(after.editor.project).toBe(before.editor.project);
    expect(after.canUndo).toBe(before.canUndo);
    expect(audio.cancelCalls).toHaveLength(1);
    expect(audio.cancelCalls.some(({ run }) => run === playbackRun)).toBe(
      false,
    );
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
      .scene.keyboard.keys.find(({ step }) => step === 2)!;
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
        .filter(({ step }) => step === 2)
        .every(({ glow }) => glow === null),
    ).toBe(true);
    expect(scene.pitchBands.some(({ step }) => step === 2)).toBe(false);
    editor.dispose();
  });

  test('reserves the minimum audition duration if finish precedes ensureReady completion', async () => {
    const audio = new ManualAudioPort();
    audio.deferReady = true;
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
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

    const audioConfig = createDefaultAudioConfig();
    const startsAt = 0.2 + audioConfig.safetySeconds;
    expect(audio.scheduleCalls).toHaveLength(1);
    expect(audio.scheduleCalls[0]?.voices).toHaveLength(1);
    expect(audio.scheduleCalls[0]?.voices[0]?.startsAt).toBe(
      audioTime(startsAt),
    );
    expect(audio.scheduleCalls[0]?.voices[0]?.endsAt).toBe(
      audioTime(startsAt + audioConfig.auditionMinSeconds),
    );
    expect(audio.cancelCalls).toHaveLength(0);
    editor.dispose();
  });

  test('holds an audition to the maximum reservation while the pointer stays down', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + 4, y: key.centerY },
      pointerId: 20,
    });
    await flushMicrotasks();

    const audioConfig = createDefaultAudioConfig();
    expect(audio.scheduleCalls[0]?.voices[0]?.startsAt).toBe(
      audioTime(audioConfig.safetySeconds),
    );
    expect(audio.scheduleCalls[0]?.voices[0]?.endsAt).toBe(
      audioTime(audioConfig.safetySeconds + audioConfig.auditionMaxSeconds),
    );
    expect(audio.cancelCalls).toHaveLength(0);
    editor.dispose();
  });

  test('finishes at the current time after the minimum audition duration', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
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

    const audioConfig = createDefaultAudioConfig();
    expect(audio.scheduleCalls[0]?.voices[0]?.endsAt).toBe(
      audioTime(audioConfig.safetySeconds + audioConfig.auditionMaxSeconds),
    );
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
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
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
      {
        run: auditionRun,
        at: audioTime(
          createDefaultAudioConfig().safetySeconds +
            createDefaultAudioConfig().auditionMinSeconds,
        ),
      },
    ]);
    editor.dispose();
  });

  test('cuts an audition immediately when the gesture is cancelled', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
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
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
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
      {
        run: firstRun,
        at: audioTime(
          createDefaultAudioConfig().safetySeconds +
            createDefaultAudioConfig().auditionMinSeconds,
        ),
      },
      { run: firstRun, at: audioTime(0.1) },
    ]);
    expect(audio.scheduleCalls).toHaveLength(2);
    editor.dispose();
  });

  test('playback does not cut an audition that is finishing its minimum duration', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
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
      {
        run: auditionRun,
        at: audioTime(
          createDefaultAudioConfig().safetySeconds +
            createDefaultAudioConfig().auditionMinSeconds,
        ),
      },
    ]);
    editor.dispose();
  });

  test('dispose cuts an audition that is finishing its minimum duration', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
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
      {
        run: auditionRun,
        at: audioTime(
          createDefaultAudioConfig().safetySeconds +
            createDefaultAudioConfig().auditionMinSeconds,
        ),
      },
      { run: auditionRun, at: audioTime(0.1) },
    ]);
  });

  test('finishes an invalid note preview using the same audition minimum', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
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
      {
        run: auditionRun,
        at: audioTime(
          createDefaultAudioConfig().safetySeconds +
            createDefaultAudioConfig().auditionMinSeconds,
        ),
      },
    ]);
    editor.dispose();
  });

  test('finishing the input preview leaves selected note glow while the audition reaches its minimum', async () => {
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort());
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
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
      {
        run: auditionRun,
        at: audioTime(
          createDefaultAudioConfig().safetySeconds +
            createDefaultAudioConfig().auditionMinSeconds,
        ),
      },
    ]);
    expect(
      editor
        .getSnapshot()
        .scene.tonnetz.nodes.filter(({ step }) => step === 0)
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

describe('C12 playback follow suspension', () => {
  test('pauses follow during a drag and resumes after the operation', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({ ...projectWithDuration(96_000), ppq: 480 });
    const defaultSession = createDefaultSession(project);
    const session = {
      ...defaultSession,
      followPlayback: true,
      viewport: {
        ...defaultSession.viewport,
        scrollTick: 0 as Tick,
        pixelsPerTick: 1,
      },
    };
    const editor = await startPlaying(audio, timers, project, session);
    expect(editor.getSnapshot().followPlayback).toBe('on');

    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 4);
    if (key === undefined) throw new Error('MIDI 64 key is not visible');
    const start = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: start,
      pointerId: 71,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: start.x + 20, y: start.y },
      pointerId: 71,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    expect(editor.getSnapshot().followPlayback).toBe('suspended');

    const before = editor.getSnapshot().editor.session.viewport;
    audio.time = 20;
    timers.fireFrames();
    expect(editor.getSnapshot().editor.session.viewport).toBe(before);

    dispatch(editor, {
      type: 'pointer-up',
      point: { x: start.x + 20, y: start.y },
      pointerId: 71,
    });
    expect(editor.getSnapshot().followPlayback).toBe('on');
    audio.time = 20.1;
    timers.fireFrames();
    expect(
      editor.getSnapshot().editor.session.viewport.scrollTick,
    ).toBeGreaterThan(before.scrollTick);
    editor.dispose();
  });

  test('fixes the stop rule at suspension and does not page when stopping', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({ ...projectWithDuration(96_000), ppq: 480 });
    const session = {
      ...createDefaultSession(project),
      followPlayback: true,
    };
    const config = deepFreeze({
      ...DEFAULT_APP_CONFIG,
      mouse: {
        ...DEFAULT_APP_CONFIG.mouse,
        navigation: {
          ...DEFAULT_APP_CONFIG.mouse.navigation,
          followResume: 'stop' as const,
        },
      },
    });
    const editor = await startPlaying(
      audio,
      timers,
      project,
      session,
      undefined,
      config,
    );

    dispatch(editor, { type: 'scroll-time', deltaX: 500 });
    expect(editor.getSnapshot().followPlayback).toBe('suspended');
    const pausedViewport = editor.getSnapshot().editor.session.viewport;
    dispatch(editor, {
      type: 'update-mouse',
      patch: { navigation: { followResume: 'operation' } },
    });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(editor.getSnapshot().followPlayback).toBe('on');
    expect(editor.getSnapshot().editor.session.viewport).toBe(pausedViewport);

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    expect(
      editor.getSnapshot().editor.session.viewport.scrollTick,
    ).toBeLessThan(pausedViewport.scrollTick);
    editor.dispose();
  });

  test('natural playback end clears a stop suspension without moving the viewport', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({ ...projectWithDuration(9_600), ppq: 480 });
    const session = {
      ...createDefaultSession(project),
      followPlayback: true,
    };
    const config = deepFreeze({
      ...DEFAULT_APP_CONFIG,
      mouse: {
        ...DEFAULT_APP_CONFIG.mouse,
        navigation: {
          ...DEFAULT_APP_CONFIG.mouse.navigation,
          followResume: 'stop' as const,
        },
      },
    });
    const editor = await startPlaying(
      audio,
      timers,
      project,
      session,
      undefined,
      config,
    );
    dispatch(editor, { type: 'scroll-time', deltaX: 500 });
    const pausedViewport = editor.getSnapshot().editor.session.viewport;
    expect(editor.getSnapshot().followPlayback).toBe('suspended');

    audio.time = 11;
    timers.fireFrames();

    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().followPlayback).toBe('on');
    expect(editor.getSnapshot().editor.session.viewport).toBe(pausedViewport);
    editor.dispose();
  });

  test('manual suspension only clears through explicit resume and reports off separately', async () => {
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const project = deepFreeze({ ...projectWithDuration(96_000), ppq: 480 });
    const session = {
      ...createDefaultSession(project),
      followPlayback: true,
    };
    const config = deepFreeze({
      ...DEFAULT_APP_CONFIG,
      mouse: {
        ...DEFAULT_APP_CONFIG.mouse,
        navigation: {
          ...DEFAULT_APP_CONFIG.mouse.navigation,
          followResume: 'manual' as const,
        },
      },
    });
    const editor = await startPlaying(
      audio,
      timers,
      project,
      session,
      undefined,
      config,
    );

    dispatch(editor, { type: 'scroll-time', deltaX: 500 });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(editor.getSnapshot().followPlayback).toBe('suspended');
    dispatch(editor, { type: 'resume-follow-playback' });
    expect(editor.getSnapshot().editor.session.followPlayback).toBe(true);
    expect(editor.getSnapshot().followPlayback).toBe('on');

    dispatch(editor, { type: 'set-follow-playback', value: false });
    expect(editor.getSnapshot().followPlayback).toBe('off');
    dispatch(editor, { type: 'set-follow-playback', value: true });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    dispatch(editor, { type: 'scroll-time', deltaX: 500 });
    expect(editor.getSnapshot().followPlayback).toBe('suspended');
    dispatch(editor, { type: 'new-project' });
    expect(editor.getSnapshot().followPlayback).toBe('on');
    expect(editor.getSnapshot().playing).toBe(false);
    editor.dispose();
  });
});

describe('C12 editing during playback', () => {
  test('moves only the edit head on timeline clicks and drags during playback', async () => {
    const project = projectWithNotes([
      { id: 'timeline-head-background', start: 0, duration: 3840 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(audio, new ManualTimerPort(), project);
    const initialScene = editor.getSnapshot().scene;
    const initialPlayHeadX = initialScene.playHeadX;
    const schedules = audio.scheduleCalls.slice();

    const click = rulerPointAt(editor, 960 as Tick);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: click,
      pointerId: 101,
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 101, point: click });

    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.session.editHead).toBe(960);
    expect(editor.getSnapshot().scene.editHead.x).not.toBe(
      initialScene.editHead.x,
    );
    expect(editor.getSnapshot().scene.playHeadX).toBe(initialPlayHeadX);

    const start = rulerPointAt(editor, 1440 as Tick);
    const end = rulerPointAt(editor, 1920 as Tick);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 102,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 102,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(1920);
    expect(editor.getSnapshot().scene.editHead.x).not.toBe(
      initialScene.editHead.x,
    );
    expect(editor.getSnapshot().scene.playHeadX).toBe(initialPlayHeadX);
    dispatch(editor, { type: 'pointer-up', pointerId: 102, point: end });

    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.cancelCalls).toEqual([]);
    expect(audio.scheduleCalls).toEqual(schedules);
    editor.dispose();
  });

  test('keeps the Tonnetz cross-section at the playback head during a timeline drag', async () => {
    const project = projectWithNotes([
      { id: 'timeline-glow', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(audio, new ManualTimerPort(), project);
    const initialScene = editor.getSnapshot().scene;
    const initialPlayHeadX = initialScene.playHeadX;
    const initialGlow = initialScene.tonnetz.nodes
      .filter(({ step }) => step === 0)
      .map(({ glow }) => glow);
    expect(initialGlow.length).toBeGreaterThan(0);
    expect(initialGlow.every((glow) => glow?.level === 'active')).toBe(true);

    const start = rulerPointAt(editor, 1440 as Tick);
    const end = rulerPointAt(editor, 1920 as Tick);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 103,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 103,
    });

    const draggedScene = editor.getSnapshot().scene;
    expect(draggedScene.editHead.x).not.toBe(initialScene.editHead.x);
    expect(draggedScene.playHeadX).toBe(initialPlayHeadX);
    expect(
      draggedScene.tonnetz.nodes
        .filter(({ step }) => step === 0)
        .map(({ glow }) => glow),
    ).toEqual(initialGlow);
    expect(editor.getSnapshot().playing).toBe(true);
    dispatch(editor, { type: 'pointer-up', pointerId: 103, point: end });
    editor.dispose();
  });

  test('restores the edit head on Escape without stopping playback', async () => {
    const project = projectWithNotes([
      { id: 'timeline-cancel', start: 0, duration: 3840 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(audio, new ManualTimerPort(), project);
    const initialScene = editor.getSnapshot().scene;
    const schedules = audio.scheduleCalls.slice();
    const start = rulerPointAt(editor, 960 as Tick);
    const end = rulerPointAt(editor, 1920 as Tick);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: start,
      pointerId: 104,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: end,
      pointerId: 104,
    });
    expect(editor.getSnapshot().editor.session.editHead).toBe(1920);

    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });

    expect(editor.getSnapshot().editor.session.editHead).toBe(0);
    expect(editor.getSnapshot().scene.editHead.x).toBe(initialScene.editHead.x);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.cancelCalls).toEqual([]);
    expect(audio.scheduleCalls).toEqual(schedules);
    editor.dispose();
  });

  for (const { command, expected } of [
    { command: 'seek-previous-grid', expected: 720 },
    { command: 'seek-next-grid', expected: 1200 },
    { command: 'head-start', expected: 0 },
    { command: 'head-end', expected: 3840 },
    { command: 'head-previous-bar', expected: 0 },
    { command: 'head-next-bar', expected: 3840 },
  ] as const) {
    test(`moves only the edit head for ${command} during playback`, async () => {
      const project = projectWithNotes([
        { id: `head-command-${command}`, start: 0, duration: 3840 },
      ]);
      const initialSession = {
        ...createDefaultSession(project),
        editHead: 960 as Tick,
      };
      const audio = new ManualAudioPort();
      const editor = await startPlaying(
        audio,
        new ManualTimerPort(),
        project,
        initialSession,
      );
      const initialScene = editor.getSnapshot().scene;
      const schedules = audio.scheduleCalls.slice();

      dispatch(editor, { type: 'shortcut', command });

      expect(editor.getSnapshot().editor.session.editHead).toBe(expected);
      expect(editor.getSnapshot().scene.editHead.x).not.toBe(
        initialScene.editHead.x,
      );
      expect(editor.getSnapshot().scene.playHeadX).toBe(initialScene.playHeadX);
      expect(editor.getSnapshot().playing).toBe(true);
      expect(audio.cancelCalls).toEqual([]);
      expect(audio.scheduleCalls).toEqual(schedules);
      editor.dispose();
    });
  }

  test('selects a timeline mark without moving the edit head during playback', async () => {
    const project = projectWithNotes([
      { id: 'timeline-mark-head', start: 0, duration: 3840 },
    ]);
    const session = {
      ...createDefaultSession(project),
      editHead: 960 as Tick,
    };
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      session,
    );
    const scene = editor.getSnapshot().scene;
    const mark = scene.ruler.lanes.tempo.marks.find(({ tick }) => tick === 0);
    if (mark === undefined) throw new Error('timeline mark is missing');
    const point = {
      x: mark.x + 10,
      y: scene.geometry.layout.rulerRows.tempo.y + 5,
    };
    const schedules = audio.scheduleCalls.slice();

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 105,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point,
      pointerId: 105,
      buttons: 0,
    });

    expect(editor.getSnapshot().editor.session.editHead).toBe(960);
    expect(editor.getSnapshot().scene.editHead.x).toBe(scene.editHead.x);
    expect(editor.getSnapshot().editor.session.timelineSelection).toEqual([
      { lane: 'tempo', at: 0 },
    ]);
    expect(editor.getSnapshot().scene.playHeadX).toBe(scene.playHeadX);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.cancelCalls).toEqual([]);
    expect(audio.scheduleCalls).toEqual(schedules);
    editor.dispose();
  });

  test('restarts playback from the edit head after stopping', async () => {
    const project = projectWithNotes([
      { id: 'before-restart-head', start: 0, duration: 120 },
      { id: 'active-at-restart-head', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(audio, new ManualTimerPort(), project);
    const initialRun = playbackRun(audio);
    expect(
      scheduledNoteVoices(audio, 'before-restart-head', initialRun),
    ).toHaveLength(1);
    audio.time = 0.2;
    dispatch(editor, { type: 'shortcut', command: 'seek-next-grid' });
    const editHeadX = editor.getSnapshot().scene.editHead.x;
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();

    const resumedRun = audio.scheduleCalls.at(-1)?.run;
    if (resumedRun === undefined) throw new Error('resumed run is missing');
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().scene.playHeadX).toBe(editHeadX);
    expect(
      scheduledNoteVoices(audio, 'before-restart-head', resumedRun),
    ).toHaveLength(0);
    expect(
      scheduledNoteVoices(audio, 'active-at-restart-head', resumedRun)[0]
        ?.startsAt,
    ).toBe(audioTime(0.25));
    editor.dispose();
  });

  test('does not cancel voices or reschedule audio when only the head moves', async () => {
    const project = projectWithNotes([
      { id: 'head-only-background', start: 0, duration: 3840 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(audio, new ManualTimerPort(), project);
    const schedules = audio.scheduleCalls.slice();

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: rulerPointAt(editor, 960 as Tick),
      pointerId: 106,
    });
    const point = rulerPointAt(editor, 960 as Tick);
    dispatch(editor, { type: 'pointer-up', pointerId: 106, point });
    dispatch(editor, { type: 'shortcut', command: 'head-next-bar' });

    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.cancelVoiceCalls).toEqual([]);
    expect(audio.scheduleCalls).toEqual(schedules);
    editor.dispose();
  });

  test('keeps the viewport fixed for head changes while playback following is on', async () => {
    const project = projectWithNotes([
      { id: 'far-keyboard-head', start: 2400, duration: 480 },
    ]);
    const baseSession = createDefaultSession(project);
    const session = selectedSession(project, ['far-keyboard-head'], {
      followPlayback: true,
      viewport: {
        ...baseSession.viewport,
        scrollTick: 0 as Tick,
        pixelsPerTick: 1,
      },
    });
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      session,
    );
    const viewport = editor.getSnapshot().editor.session.viewport;

    dispatch(editor, { type: 'shortcut', command: 'head-end' });
    expect(editor.getSnapshot().editor.session.editHead).toBe(2880);
    expect(editor.getSnapshot().editor.session.viewport).toEqual(viewport);
    dispatch(editor, { type: 'shortcut', command: 'move-selection-right' });

    expect(editor.getSnapshot().editor.session.editHead).toBe(2640);
    expect(editor.getSnapshot().editor.session.viewport).toEqual(viewport);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('pages the viewport for head changes while playback following is off', async () => {
    const project = projectWithNotes([
      { id: 'far-head-off', start: 2400, duration: 480 },
    ]);
    const baseSession = createDefaultSession(project);
    const session = {
      ...baseSession,
      followPlayback: false,
      viewport: {
        ...baseSession.viewport,
        scrollTick: 0 as Tick,
        pixelsPerTick: 1,
      },
    };
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      session,
    );
    const beforeViewport = editor.getSnapshot().editor.session.viewport;

    dispatch(editor, { type: 'shortcut', command: 'head-end' });

    expect(editor.getSnapshot().editor.session.editHead).toBe(2880);
    expect(
      editor.getSnapshot().editor.session.viewport.scrollTick,
    ).toBeGreaterThan(beforeViewport.scrollTick);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('starts pending playback from the edit head moved by a timeline click', async () => {
    const project = projectWithNotes([
      { id: 'pending-past', start: 0, duration: 480 },
      { id: 'pending-start', start: 960, duration: 480 },
    ]);
    const audio = new ManualAudioPort();
    audio.deferReady = true;
    const editor = createRuntime(audio, new ManualTimerPort(), { project });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(editor.getSnapshot().playing).toBe(true);

    const point = rulerPointAt(editor, 960 as Tick);
    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point,
      pointerId: 107,
    });
    dispatch(editor, { type: 'pointer-up', pointerId: 107, point });
    expect(editor.getSnapshot().editor.session.editHead).toBe(960);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.scheduleCalls).toEqual([]);
    expect(audio.cancelCalls).toEqual([]);

    audio.resolveReady(0);
    await flushMicrotasks();

    const run = playbackRun(audio);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(scheduledNoteVoices(audio, 'pending-past', run)).toHaveLength(0);
    expect(
      scheduledNoteVoices(audio, 'pending-start', run)[0]?.startsAt,
    ).toBeCloseTo(audioTime(0.05));
    editor.dispose();
  });

  test('cuts a sounding note at the current audio time when deleted', async () => {
    const project = projectWithNotes([
      { id: 'sounding', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, ['sounding']),
    );
    const run = playbackRun(audio);
    const voice = scheduledNoteVoices(audio, 'sounding', run)[0];
    if (voice === undefined) throw new Error('sounding voice is missing');
    audio.time = 0.2;

    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });

    expect(audio.cancelVoiceCalls).toContainEqual({
      run,
      voices: [voice.voiceId],
      at: audioTime(0.2),
    });
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('cuts a scheduled note after deletion without touching another voice', async () => {
    const project = projectWithNotes([
      { id: 'remove-future', start: 240, duration: 480 },
      { id: 'keep-future', start: 360, duration: 480 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, ['remove-future']),
    );
    const run = playbackRun(audio);
    const removed = scheduledNoteVoices(audio, 'remove-future', run)[0];
    const kept = scheduledNoteVoices(audio, 'keep-future', run)[0];
    if (removed === undefined || kept === undefined)
      throw new Error('scheduled voices are missing');
    audio.time = 0.1;

    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });

    expect(audio.cancelVoiceCalls).toContainEqual({
      run,
      voices: [removed.voiceId],
      at: audioTime(0.1),
    });
    expect(
      audio.cancelVoiceCalls.flatMap(({ voices }) => voices),
    ).not.toContain(kept.voiceId);
    expect(scheduledNoteVoices(audio, 'remove-future', run)).toHaveLength(1);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('replaces a scheduled note at the same voice ID after transposition', async () => {
    const project = projectWithNotes([
      { id: 'transpose-future', start: 240, duration: 480 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, ['transpose-future']),
    );
    const run = playbackRun(audio);
    const before = scheduledNoteVoices(audio, 'transpose-future', run)[0];
    if (before === undefined) throw new Error('future voice is missing');
    audio.time = 0.1;

    dispatch(editor, { type: 'shortcut', command: 'transpose-up' });

    const replacement = scheduledNoteVoices(audio, 'transpose-future', run).at(
      -1,
    );
    expect(replacement?.voiceId).toBe(before.voiceId);
    expect(replacement?.frequencyHz).not.toBe(before.frequencyHz);
    expect(audio.cancelVoiceCalls).toContainEqual({
      run,
      voices: [before.voiceId],
      at: audioTime(0.1),
    });
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('cuts a sounding note after transposition without restarting it', async () => {
    const project = projectWithNotes([
      { id: 'transpose-active', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, ['transpose-active']),
    );
    const run = playbackRun(audio);
    const before = scheduledNoteVoices(audio, 'transpose-active', run)[0];
    if (before === undefined) throw new Error('active voice is missing');
    audio.time = 0.1;

    dispatch(editor, { type: 'shortcut', command: 'transpose-up' });

    expect(audio.cancelVoiceCalls).toContainEqual({
      run,
      voices: [before.voiceId],
      at: audioTime(0.1),
    });
    expect(
      audio.scheduleCalls
        .filter((call) => call.run === run)
        .slice(1)
        .flatMap(({ voices }) => voices)
        .some(({ voiceId }) => String(voiceId).includes('transpose-active')),
    ).toBe(false);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('moves a sounding note into the lookahead with a new voice ID', async () => {
    const project = projectWithNotes([
      { id: 'move-active', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, ['move-active']),
    );
    const run = playbackRun(audio);
    const before = scheduledNoteVoices(audio, 'move-active', run)[0];
    if (before === undefined) throw new Error('active voice is missing');
    audio.time = 0.1;

    dispatch(editor, { type: 'shortcut', command: 'move-selection-right' });

    const moved = editor
      .getSnapshot()
      .editor.project.notes.find(({ id }) => id === 'move-active');
    const replacement = scheduledNoteVoices(audio, 'move-active', run).at(-1);
    expect(moved?.start).toBe(240);
    expect(replacement?.voiceId).not.toBe(before.voiceId);
    expect(replacement?.startsAt).toBeGreaterThan(audioTime(0.1));
    expect(audio.cancelVoiceCalls).toContainEqual({
      run,
      voices: [before.voiceId],
      at: audioTime(0.1),
    });
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('cuts a sounding note at its shortened end', async () => {
    const project = projectWithNotes([
      { id: 'shorten-active', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, ['shorten-active']),
    );
    const run = playbackRun(audio);
    const before = scheduledNoteVoices(audio, 'shorten-active', run)[0];
    if (before === undefined) throw new Error('active voice is missing');
    audio.time = 0.1;

    dispatch(editor, { type: 'shortcut', command: 'shorten-selection' });

    expect(audio.cancelVoiceCalls).toContainEqual({
      run,
      voices: [before.voiceId],
      at: audioTime(before.endsAt - 0.125),
    });
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('does not cut a sounding note when it is extended', async () => {
    const project = projectWithNotes([
      { id: 'extend-active', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, ['extend-active']),
    );
    audio.time = 0.1;

    dispatch(editor, { type: 'shortcut', command: 'lengthen-selection' });

    expect(audio.cancelVoiceCalls).toEqual([]);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('does not cut a sounding note when its velocity changes', async () => {
    const project = projectWithNotes([
      { id: 'velocity-active', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, ['velocity-active']),
    );
    audio.time = 0.1;

    dispatch(editor, { type: 'shortcut', command: 'velocity-up' });

    expect(audio.cancelVoiceCalls).toEqual([]);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('schedules a pasted note immediately when it is inside the lookahead', async () => {
    const project = projectWithNotes([
      { id: 'paste-background', start: 0, duration: 1920 },
      { id: 'paste-source', start: 0, duration: 480 },
      { id: 'paste-near', start: 240, duration: 480 },
    ]);
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort(), {
      project,
      session: selectedSession(project, ['paste-source', 'paste-near']),
    });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const run = playbackRun(audio);
    audio.time = 0.1;

    dispatch(editor, { type: 'shortcut', command: 'paste' });

    const pasted = editor
      .getSnapshot()
      .editor.project.notes.find(
        ({ id, start }) => id !== 'paste-background' && start === 240,
      );
    if (pasted === undefined) throw new Error('pasted note is missing');
    expect(scheduledNoteVoices(audio, pasted.id, run).at(-1)?.startsAt).toBe(
      audioTime(0.175),
    );
    expect(audio.cancelVoiceCalls).toEqual([]);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('schedules a pasted note outside the lookahead in a later window', async () => {
    const project = projectWithNotes([
      { id: 'far-paste-background', start: 0, duration: 12000 },
      { id: 'far-paste-head', start: 0, duration: 480 },
      { id: 'far-paste-source', start: 9600, duration: 480 },
    ]);
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = createRuntime(audio, timers, {
      project,
      session: selectedSession(project, ['far-paste-head', 'far-paste-source']),
    });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const run = playbackRun(audio);
    audio.time = 0.1;
    dispatch(editor, { type: 'shortcut', command: 'paste' });
    const pasted = editor
      .getSnapshot()
      .editor.project.notes.find(
        ({ id, start }) => id !== 'far-paste-background' && start === 9600,
      );
    if (pasted === undefined) throw new Error('pasted note is missing');
    expect(scheduledNoteVoices(audio, pasted.id, run)).toHaveLength(0);

    audio.time = 4.6;
    timers.fireIntervals();

    expect(
      scheduledNoteVoices(audio, pasted.id, run).some(
        ({ startsAt }) => startsAt === audioTime(5.05),
      ),
    ).toBe(true);
    expect(audio.cancelVoiceCalls).toEqual([]);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('does not schedule a pasted note before the playback head', async () => {
    const project = projectWithNotes([
      { id: 'past-paste-background', start: 0, duration: 1920 },
      { id: 'past-paste-source', start: 0, duration: 480 },
    ]);
    const audio = new ManualAudioPort();
    const editor = createRuntime(audio, new ManualTimerPort(), {
      project,
      session: selectedSession(project, ['past-paste-source']),
    });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const run = playbackRun(audio);
    audio.time = 0.2;

    dispatch(editor, { type: 'shortcut', command: 'paste' });

    const pasted = editor
      .getSnapshot()
      .editor.project.notes.find(({ id }) => id !== 'past-paste-background');
    if (pasted === undefined) throw new Error('pasted note is missing');
    expect(scheduledNoteVoices(audio, pasted.id, run)).toHaveLength(0);
    expect(audio.cancelVoiceCalls).toEqual([]);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('undo reschedules a deleted future note with the same voice ID', async () => {
    const project = projectWithNotes([
      { id: 'undo-future', start: 240, duration: 480 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, ['undo-future']),
    );
    const run = playbackRun(audio);
    const before = scheduledNoteVoices(audio, 'undo-future', run)[0];
    if (before === undefined) throw new Error('future voice is missing');
    audio.time = 0.1;
    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });

    dispatch(editor, { type: 'shortcut', command: 'undo' });

    expect(scheduledNoteVoices(audio, 'undo-future', run).at(-1)?.voiceId).toBe(
      before.voiceId,
    );
    expect(audio.cancelVoiceCalls).toContainEqual({
      run,
      voices: [before.voiceId],
      at: audioTime(0.1),
    });
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('undo does not restart a note that was sounding before deletion', async () => {
    const project = projectWithNotes([
      { id: 'undo-sounding', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, ['undo-sounding']),
    );
    const run = playbackRun(audio);
    const before = scheduledNoteVoices(audio, 'undo-sounding', run)[0];
    if (before === undefined) throw new Error('active voice is missing');
    audio.time = 0.1;
    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });

    dispatch(editor, { type: 'shortcut', command: 'undo' });

    expect(scheduledNoteVoices(audio, 'undo-sounding', run)).toHaveLength(1);
    expect(audio.cancelVoiceCalls).toContainEqual({
      run,
      voices: [before.voiceId],
      at: audioTime(0.1),
    });
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('deletes a track and cuts its active and scheduled voices', async () => {
    const project = projectWithSwitchNotes([
      {
        id: 'melody-active',
        trackId: 'track-1' as TrackId,
        start: 0,
        duration: 1920,
      },
      {
        id: 'harmony-active',
        trackId: 'harmony' as TrackId,
        start: 0,
        duration: 1920,
      },
      {
        id: 'melody-future',
        trackId: 'track-1' as TrackId,
        start: 240,
        duration: 480,
      },
      {
        id: 'harmony-future',
        trackId: 'harmony' as TrackId,
        start: 240,
        duration: 480,
      },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(audio, new ManualTimerPort(), project);
    const run = playbackRun(audio);
    audio.time = 0.1;

    dispatch(editor, { type: 'delete-track', trackId: 'harmony' as TrackId });

    const cancelled = audio.cancelVoiceCalls.flatMap(({ voices }) => voices);
    expect(cancelled).toEqual(
      expect.arrayContaining([
        expect.stringContaining('harmony-active'),
        expect.stringContaining('harmony-future'),
      ]),
    );
    expect(cancelled.some((id) => id.includes('melody'))).toBe(false);
    expect(
      audio.cancelVoiceCalls.every(
        ({ run: callRun, at }) => callRun === run && at === audioTime(0.1),
      ),
    ).toBe(true);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('deleting the solo track schedules future notes from other tracks only', async () => {
    const project = projectWithSwitchNotes([
      {
        id: 'melody-active',
        trackId: 'track-1' as TrackId,
        start: 0,
        duration: 1920,
      },
      {
        id: 'harmony-active',
        trackId: 'harmony' as TrackId,
        start: 0,
        duration: 1920,
      },
      {
        id: 'melody-future',
        trackId: 'track-1' as TrackId,
        start: 240,
        duration: 480,
      },
      {
        id: 'harmony-future',
        trackId: 'harmony' as TrackId,
        start: 240,
        duration: 480,
      },
    ]);
    const audio = new ManualAudioPort();
    const session = {
      ...createDefaultSession(project),
      trackViews: {
        ['track-1' as TrackId]: {
          visible: true,
          locked: false,
          muted: false,
          soloed: true,
        },
      },
    };
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      session,
    );
    const run = playbackRun(audio);
    audio.time = 0.1;

    dispatch(editor, { type: 'delete-track', trackId: 'track-1' as TrackId });

    expect(
      scheduledNoteVoices(audio, 'harmony-future', run).length,
    ).toBeGreaterThan(0);
    expect(scheduledNoteVoices(audio, 'harmony-active', run)).toHaveLength(0);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('track metadata changes leave all voices running', async () => {
    const project = projectWithTracks();
    const audio = new ManualAudioPort();
    const editor = await startPlaying(audio, new ManualTimerPort(), project);

    dispatch(editor, { type: 'add-track' });
    dispatch(editor, {
      type: 'rename-track',
      trackId: 'track-1' as TrackId,
      name: 'Renamed',
    });
    dispatch(editor, {
      type: 'move-track',
      trackId: 'harmony' as TrackId,
      toIndex: 0,
    });
    dispatch(editor, {
      type: 'set-track-channel',
      trackId: 'harmony' as TrackId,
      channel: 2,
    });

    expect(audio.cancelVoiceCalls).toEqual([]);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('tempo edits keep the playhead tick and replan future voices', async () => {
    const base = projectWithNotes([
      { id: 'tempo-future', start: 240, duration: 480 },
    ]);
    const project = deepFreeze({
      ...base,
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 500_000 }],
    });
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = await startPlaying(
      audio,
      timers,
      project,
      selectedSession(project, [], { editHead: 0 as Tick }),
    );
    const run = playbackRun(audio);
    const before = scheduledNoteVoices(audio, 'tempo-future', run)[0];
    if (before === undefined) throw new Error('future voice is missing');
    audio.time = 0.1;
    timers.fireFrames();
    const playHeadX = editor.getSnapshot().scene.playHeadX;

    dispatch(editor, {
      type: 'set-timeline-point',
      at: 0 as Tick,
      value: { lane: 'tempo', bpm: 60 },
    });

    const replacement = scheduledNoteVoices(audio, 'tempo-future', run).at(-1);
    expect(editor.getSnapshot().scene.playHeadX).toBeCloseTo(playHeadX ?? 0);
    expect(replacement?.startsAt).toBeCloseTo(audioTime(0.25));
    expect(audio.cancelVoiceCalls).toContainEqual({
      run,
      voices: [before.voiceId],
      at: audioTime(0.1),
    });
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('scale edits during playback update scene membership without replanning audio', async () => {
    const base = projectWithNotes([
      { id: 'scale-playback', start: 0, duration: 1920 },
    ]);
    const project = deepFreeze({
      ...base,
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: 0, mode: 'major' as const } },
      ],
    });
    const audio = new ManualAudioPort();
    const editor = await startPlaying(audio, new ManualTimerPort(), project);
    const run = playbackRun(audio);
    const beforeSnapshot = editor.getSnapshot();
    const scheduleCount = audio.scheduleCalls.length;
    const cancelVoiceCount = audio.cancelVoiceCalls.length;
    const f = beforeSnapshot.scene.keyboard.keys.find(({ step }) => step === 5);
    const fs = beforeSnapshot.scene.keyboard.keys.find(
      ({ step }) => step === 6,
    );
    if (f === undefined || fs === undefined)
      throw new Error('F keys are not visible');
    expect(f.inScale).toBe(true);
    expect(fs.inScale).toBe(false);

    dispatch(editor, {
      type: 'set-timeline-point',
      at: 0 as Tick,
      value: { lane: 'scale', scale: { fifths: 1, mode: 'major' } },
    });

    const afterSnapshot = editor.getSnapshot();
    const afterF = afterSnapshot.scene.keyboard.keys.find(
      ({ step }) => step === 5,
    );
    const afterFs = afterSnapshot.scene.keyboard.keys.find(
      ({ step }) => step === 6,
    );
    expect(afterF?.inScale).toBe(false);
    expect(afterFs?.inScale).toBe(true);
    expect(audio.scheduleCalls).toHaveLength(scheduleCount);
    expect(audio.cancelVoiceCalls).toHaveLength(cancelVoiceCount);
    expect(audio.cancelCalls).toEqual([]);
    expect(audio.scheduleCalls.every((call) => call.run === run)).toBe(true);
    expect(afterSnapshot.playing).toBe(true);
    expect(afterSnapshot.scene.playHeadX).toBe(beforeSnapshot.scene.playHeadX);
    editor.dispose();
  });

  test('metronome and meter changes replace planned clicks', async () => {
    const base = projectWithNotes([
      { id: 'meter-long', start: 0, duration: 6000 },
    ]);
    const project = deepFreeze({
      ...base,
      meterMap: [{ at: 0 as Tick, numerator: 4, denominator: 4 }],
    });
    const audio = new ManualAudioPort();
    const audioConfig = {
      ...createDefaultAudioConfig(),
      scheduleAheadSeconds: 3,
    };
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      createDefaultSession(project),
      audioConfig,
    );
    const run = playbackRun(audio);
    dispatch(editor, { type: 'shortcut', command: 'toggle-metronome' });
    const firstClick = audio.scheduleCalls
      .filter((call) => call.run === run)
      .flatMap(({ voices }) => voices)
      .find(({ voiceId }) => String(voiceId).startsWith('click:'));
    if (firstClick === undefined) throw new Error('metronome click is missing');

    dispatch(editor, {
      type: 'set-timeline-point',
      at: 0 as Tick,
      value: { lane: 'meter', numerator: 3, denominator: 4 },
    });

    expect(
      audio.cancelVoiceCalls.some(({ voices }) =>
        voices.some((voiceId) => String(voiceId).startsWith('click:')),
      ),
    ).toBe(true);
    expect(
      audio.scheduleCalls
        .filter((call) => call.run === run)
        .flatMap(({ voices }) => voices)
        .some(({ voiceId }) => String(voiceId).startsWith('click:')),
    ).toBe(true);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('stops on the next timer after all notes ahead of the playhead are deleted', async () => {
    const project = projectWithNotes([
      { id: 'delete-after-one', start: 960, duration: 480 },
      { id: 'delete-after-two', start: 1440, duration: 480 },
    ]);
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const editor = await startPlaying(
      audio,
      timers,
      project,
      selectedSession(project, ['delete-after-one', 'delete-after-two']),
    );
    audio.time = 0.1;

    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });
    expect(editor.getSnapshot().playing).toBe(true);
    timers.fireIntervals();

    expect(editor.getSnapshot().playing).toBe(false);
    editor.dispose();
  });

  test('continues past the old end and schedules a pasted later note', async () => {
    const project = projectWithNotes([
      { id: 'short-original', start: 0, duration: 480 },
      { id: 'copy-head', start: 0, duration: 480 },
      { id: 'copy-tail', start: 2880, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const session = selectedSession(project, ['copy-head', 'copy-tail']);
    const editor = createRuntime(audio, timers, { project, session });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const run = playbackRun(audio);
    audio.time = 0.4;
    dispatch(editor, { type: 'shortcut', command: 'paste' });
    const pastedTail = editor
      .getSnapshot()
      .editor.project.notes.find(
        ({ id, start }) => start === 2880 && id !== 'copy-tail',
      );
    if (pastedTail === undefined)
      throw new Error('later pasted note is missing');

    audio.time = 1.1;
    timers.fireIntervals();
    expect(editor.getSnapshot().playing).toBe(true);
    audio.time = 1.6;
    timers.fireIntervals();

    expect(
      scheduledNoteVoices(audio, pastedTail.id, run).length,
    ).toBeGreaterThan(0);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('schedules a note pasted before the head on the next loop pass', async () => {
    const project = projectWithNotes([
      { id: 'loop-paste-background', start: 0, duration: 1920 },
      { id: 'loop-paste-source', start: 0, duration: 480 },
    ]);
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const session = selectedSession(project, ['loop-paste-source'], {
      loop: { start: 0 as Tick, end: 960 as Tick },
      loopEnabled: true,
    });
    const editor = createRuntime(audio, timers, { project, session });
    dispatch(editor, { type: 'shortcut', command: 'copy' });
    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const run = playbackRun(audio);
    audio.time = 0.2;
    dispatch(editor, { type: 'shortcut', command: 'paste' });
    const pasted = editor
      .getSnapshot()
      .editor.project.notes.find(({ id }) => id !== 'loop-paste-background');
    if (pasted === undefined) throw new Error('pasted note is missing');
    expect(scheduledNoteVoices(audio, pasted.id, run)).toHaveLength(0);

    audio.time = 1.1;
    timers.fireIntervals();

    expect(scheduledNoteVoices(audio, pasted.id, run).length).toBeGreaterThan(
      0,
    );
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('keeps an empty loop running after every note is deleted', async () => {
    const project = projectWithNotes([
      { id: 'empty-loop-note', start: 0, duration: 480 },
    ]);
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const session = selectedSession(project, ['empty-loop-note'], {
      loop: { start: 0 as Tick, end: 960 as Tick },
      loopEnabled: true,
    });
    const editor = await startPlaying(audio, timers, project, session);

    dispatch(editor, { type: 'shortcut', command: 'delete-selection' });
    audio.time = 3;
    timers.fireIntervals();

    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.cancelCalls).toEqual([]);
    editor.dispose();
  });

  test('keeps project and schedules unchanged until a playback drag is released', async () => {
    const project = projectWithNotes([
      { id: 'drag-in-playback', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, []),
    );
    const run = playbackRun(audio);
    const originalProject = editor.getSnapshot().editor.project;
    const scheduleCount = audio.scheduleCalls.length;
    const point = noteCenter(editor, 'drag-in-playback');
    dispatch(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 72,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 48, y: point.y },
      pointerId: 72,
    });
    expect(editor.getSnapshot().editor.project).toBe(originalProject);
    expect(audio.scheduleCalls).toHaveLength(scheduleCount);
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 48, y: point.y },
      pointerId: 72,
    });

    expect(editor.getSnapshot().editor.project).not.toBe(originalProject);
    expect(
      audio.cancelVoiceCalls.some(({ run: callRun }) => callRun === run),
    ).toBe(true);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('plays an audition on a separate run while playback continues', async () => {
    const project = projectWithNotes([
      { id: 'audition-background', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(audio, new ManualTimerPort(), project);
    const run = playbackRun(audio);
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 4);
    if (key === undefined) throw new Error('MIDI 64 key is not visible');
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + 4, y: key.centerY },
      pointerId: 73,
    });
    await flushMicrotasks();
    const audition = audio.scheduleCalls.find(
      ({ run: callRun }) => callRun !== run,
    );
    if (audition === undefined) throw new Error('audition run is missing');

    expect(audition.voices).toHaveLength(1);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(
      audio.cancelCalls.some(({ run: callRun }) => callRun === audition.run),
    ).toBe(true);
    expect(audio.cancelCalls.some(({ run: callRun }) => callRun === run)).toBe(
      false,
    );
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('keeps a gesture active when playback stops and commits it on release', async () => {
    const project = projectWithNotes([
      { id: 'stop-background', start: 0, duration: 6000 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(audio, new ManualTimerPort(), project);
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0);
    if (key === undefined) throw new Error('MIDI 60 key is not visible');
    const point = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 74,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    expect(editor.getSnapshot().playing).toBe(false);
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, {
      type: 'pointer-move',
      point: { x: point.x + 100, y: point.y },
      pointerId: 74,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: { x: point.x + 100, y: point.y },
      pointerId: 74,
    });

    expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().playing).toBe(false);
    editor.dispose();
  });

  test('pauses viewport following during a gesture and resumes on the next frame', async () => {
    const project = projectWithNotes([
      { id: 'follow-drag', start: 0, duration: 9600 },
    ]);
    const audio = new ManualAudioPort();
    const timers = new ManualTimerPort();
    const session = {
      ...createDefaultSession(project),
      followPlayback: true,
      viewport: {
        ...createDefaultSession(project).viewport,
        scrollTick: 0 as Tick,
        pixelsPerTick: 1,
      },
    };
    const editor = await startPlaying(audio, timers, project, session);
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 4);
    if (key === undefined) throw new Error('MIDI 64 key is not visible');
    const point = { x: key.rect.x + 4, y: key.centerY };
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 75,
    });
    const beforeViewport = editor.getSnapshot().editor.session.viewport;
    audio.time = 2;
    timers.fireFrames();

    expect(editor.getSnapshot().editor.session.viewport).toEqual(
      beforeViewport,
    );
    dispatch(editor, { type: 'pointer-up', point, pointerId: 75 });
    audio.time = 2.1;
    timers.fireFrames();

    expect(
      editor.getSnapshot().editor.session.viewport.scrollTick,
    ).toBeGreaterThan(beforeViewport.scrollTick);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('undo remains enabled during playback and restores the project', async () => {
    const project = projectWithNotes([
      { id: 'undo-while-playing', start: 0, duration: 1920 },
    ]);
    const audio = new ManualAudioPort();
    const editor = await startPlaying(
      audio,
      new ManualTimerPort(),
      project,
      selectedSession(project, ['undo-while-playing']),
    );
    dispatch(editor, { type: 'shortcut', command: 'transpose-up' });
    const edited = editor.getSnapshot().editor.project;
    expect(editor.getSnapshot().canUndo).toBe(true);
    expect(edited).not.toBe(project);

    dispatch(editor, { type: 'shortcut', command: 'undo' });

    expect(editor.getSnapshot().editor.project.notes).toEqual(project.notes);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(audio.cancelCalls).toEqual([]);
    editor.dispose();
  });
});
