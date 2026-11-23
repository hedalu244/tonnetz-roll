import { describe, expect, test } from 'vitest';
import { createDefaultSession } from '../../src/composition/defaults';
import {
  makeAudioSeconds,
  makeDuration,
  makeMidiNote,
  makeVelocity,
  type Project,
  type Tick,
  type TrackId,
} from '../../src/core/model';
import type { AudioPort, MidiInputEvent, TimerPort } from '../../src/ports';
import type { EditorSession } from '../../src/application/editor';
import type { EditorController } from '../../src/application/interaction';
import { createRuntime, FakeMidiInputPort } from '../fixtures/c12-runtime';
import { createProject, deepFreeze } from '../fixtures/project';
import { DEFAULT_APP_CONFIG } from '../fixtures/settings';

const DEVICE_ID = 'device-a';
const TICK_SECONDS = 1 / 960;

type ScheduledCall = Readonly<{
  run: string;
  voices: Parameters<AudioPort['schedule']>[1];
}>;

class ManualAudioPort implements AudioPort {
  time = 0;
  deferReady = false;
  readonly readyResolvers: Array<() => void> = [];
  readonly scheduleCalls: ScheduledCall[] = [];
  readonly cancelCalls: Array<Readonly<{ run: string; at: number }>> = [];

  ensureReady(): Promise<Awaited<ReturnType<AudioPort['ensureReady']>>> {
    if (!this.deferReady)
      return Promise.resolve({ ok: true, value: undefined });
    return new Promise((resolve) => {
      this.readyResolvers.push(() => resolve({ ok: true, value: undefined }));
    });
  }

  now() {
    const result = makeAudioSeconds(this.time);
    if (!result.ok) throw new Error('fake audio clock is valid');
    return result.value;
  }

  schedule(
    run: Parameters<AudioPort['schedule']>[0],
    voices: Parameters<AudioPort['schedule']>[1],
  ) {
    this.scheduleCalls.push(Object.freeze({ run, voices }));
    return { ok: true, value: undefined } as const;
  }

  cancelRun(
    run: Parameters<AudioPort['cancelRun']>[0],
    at: Parameters<AudioPort['cancelRun']>[1],
  ): void {
    this.cancelCalls.push(Object.freeze({ run, at }));
  }

  cancelVoices(): void {}
  stopAll(): void {}
  dispose(): void {}

  resolveReady(): void {
    this.readyResolvers.shift()?.();
  }
}

type ScheduledTask = { callback: () => void; active: boolean };

class ManualTimerPort implements TimerPort {
  readonly intervals: ScheduledTask[] = [];
  readonly frames: ScheduledTask[] = [];

  every(_intervalMs: number, callback: () => void): () => void {
    return this.add(this.intervals, callback);
  }

  after(): () => void {
    return () => undefined;
  }

  onFrame(callback: () => void): () => void {
    return this.add(this.frames, callback);
  }

  fireIntervals(): void {
    for (const task of [...this.intervals]) if (task.active) task.callback();
  }

  fireFrames(): void {
    for (const task of [...this.frames]) if (task.active) task.callback();
  }

  private add(tasks: ScheduledTask[], callback: () => void): () => void {
    const task = { callback, active: true };
    tasks.push(task);
    return () => {
      task.active = false;
    };
  }
}

function emptyProject(): Project {
  return deepFreeze({ ...createProject(), ppq: 480, notes: [] });
}

function oneNoteProject(): Project {
  const project = createProject();
  const duration = makeDuration(480);
  if (!duration.ok) throw new Error('fixture duration is valid');
  return deepFreeze({
    ...project,
    ppq: 480,
    notes: [Object.freeze({ ...project.notes[0]!, duration: duration.value })],
  });
}

function createRecordingEditor(
  options: Readonly<{
    midi?: FakeMidiInputPort;
    audio?: ManualAudioPort;
    timers?: ManualTimerPort;
    project?: Project;
    session?: EditorSession;
    latencyMs?: number;
  }> = {},
): Readonly<{
  editor: EditorController;
  midi: FakeMidiInputPort;
  audio: ManualAudioPort;
  timers: ManualTimerPort;
}> {
  const midi = options.midi ?? new FakeMidiInputPort();
  const audio = options.audio ?? new ManualAudioPort();
  const timers = options.timers ?? new ManualTimerPort();
  const project = options.project ?? emptyProject();
  const config = deepFreeze({
    ...DEFAULT_APP_CONFIG,
    sound: {
      ...DEFAULT_APP_CONFIG.sound,
      recordingLatencyMs: options.latencyMs ?? 0,
    },
  });
  let nextId = 0;
  const editor = createRuntime(
    {
      project,
      config,
      session: options.session ?? createDefaultSession(project),
    },
    () => `recorded-${++nextId}`,
    { audio, timers, midiInput: midi },
  );
  return Object.freeze({ editor, midi, audio, timers });
}

function audioTime(seconds: number) {
  const result = makeAudioSeconds(seconds);
  if (!result.ok) throw new Error('fixture audio time is valid');
  return result.value;
}

function midiEvent(
  type: 'note-on' | 'note-off',
  noteNumber: number,
  receivedAt: number,
  velocityNumber = 96,
  deviceId = DEVICE_ID,
  channel = 0,
): MidiInputEvent {
  const note = makeMidiNote(noteNumber);
  const velocity = makeVelocity(velocityNumber);
  if (!note.ok || !velocity.ok) throw new Error('fixture MIDI event is valid');
  return type === 'note-on'
    ? deepFreeze({
        type,
        deviceId,
        channel,
        note: note.value,
        velocity: velocity.value,
        receivedAt: audioTime(receivedAt),
      })
    : deepFreeze({
        type,
        deviceId,
        channel,
        note: note.value,
        receivedAt: audioTime(receivedAt),
      });
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

async function connect(editor: EditorController): Promise<void> {
  editor.dispatch({ type: 'refresh-midi-devices' });
  await flushMicrotasks();
  editor.dispatch({ type: 'connect-midi-device', deviceId: DEVICE_ID });
  await flushMicrotasks();
}

async function startRecording(editor: EditorController): Promise<void> {
  await connect(editor);
  editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });
  await flushMicrotasks();
}

describe('C12 realtime recording runtime', () => {
  test('requires an input device and starts manual playback for an empty song', async () => {
    const missing = createRecordingEditor();
    missing.editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });
    expect(missing.editor.getSnapshot().recording).toBe(false);
    expect(missing.editor.getSnapshot().playing).toBe(false);
    expect(missing.editor.getSnapshot().notices.at(-1)?.message).toBe(
      'MIDI入力機器に接続してから録音してください。',
    );
    missing.editor.dispose();

    const empty = createRecordingEditor();
    await startRecording(empty.editor);
    expect(empty.editor.getSnapshot().recording).toBe(true);
    expect(empty.editor.getSnapshot().playing).toBe(true);
    empty.audio.time = 2;
    empty.timers.fireIntervals();
    empty.timers.fireFrames();
    expect(empty.editor.getSnapshot().playing).toBe(true);
    empty.editor.dispose();
  });

  test('keeps the existing selection when recording ends without any notes', async () => {
    const project = oneNoteProject();
    const selectedNoteId = project.notes[0]!.id;
    const session = deepFreeze({
      ...createDefaultSession(project),
      selection: [selectedNoteId],
    });
    const runtime = createRecordingEditor({ project, session });
    await startRecording(runtime.editor);
    runtime.editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });

    expect(runtime.editor.getSnapshot().editor.session.selection).toEqual([
      selectedNoteId,
    ]);
    runtime.editor.dispose();
  });

  test('records latency-corrected note timing and velocity without moving the edit head', async () => {
    const project = emptyProject();
    const session = deepFreeze({
      ...createDefaultSession(project),
      editHead: 240 as ReturnType<typeof createDefaultSession>['editHead'],
    });
    const runtime = createRecordingEditor({ project, session, latencyMs: 100 });
    await startRecording(runtime.editor);
    runtime.midi.emit(midiEvent('note-on', 60, 0.35, 111));
    runtime.midi.emit(midiEvent('note-off', 60, 0.65));

    const recorded = runtime.editor.getSnapshot().editor.project.notes;
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({
      start: 432,
      duration: 288,
      velocity: 111,
    });
    expect(recorded[0]?.trackId).toBe(project.tracks[0]?.id);
    expect(runtime.editor.getSnapshot().editor.session.editHead).toBe(240);
    expect(runtime.editor.getSnapshot().editor.session.selection).toEqual([]);
    runtime.editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });
    expect(runtime.editor.getSnapshot().editor.session.selection).toEqual([
      recorded[0]?.id,
    ]);
    runtime.editor.dispose();
  });

  test('punches in during song playback and continues beyond the song end', async () => {
    const runtime = createRecordingEditor({ project: oneNoteProject() });
    await connect(runtime.editor);
    runtime.editor.dispatch({ type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    runtime.audio.time = 0.2;
    runtime.editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });
    expect(runtime.editor.getSnapshot().recording).toBe(true);
    runtime.audio.time = 2;
    runtime.timers.fireIntervals();
    runtime.timers.fireFrames();
    expect(runtime.editor.getSnapshot().playing).toBe(true);
    runtime.editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });
    expect(runtime.editor.getSnapshot().playing).toBe(true);
    expect(runtime.editor.getSnapshot().recording).toBe(false);
    runtime.editor.dispose();
  });

  test('punches out and stops playback with held keys closed at the MIDI audio clock', async () => {
    const punchOut = createRecordingEditor();
    await startRecording(punchOut.editor);
    punchOut.midi.emit(midiEvent('note-on', 60, 0.25));
    punchOut.midi.time = 0.4;
    punchOut.editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });
    expect(punchOut.editor.getSnapshot().recording).toBe(false);
    expect(punchOut.editor.getSnapshot().playing).toBe(true);
    expect(punchOut.editor.getSnapshot().editor.project.notes[0]).toMatchObject(
      {
        start: 192,
        duration: 144,
      },
    );
    punchOut.editor.dispose();

    const stopped = createRecordingEditor();
    await startRecording(stopped.editor);
    stopped.midi.emit(midiEvent('note-on', 62, 0.25));
    stopped.midi.time = 0.4;
    stopped.editor.dispatch({ type: 'shortcut', command: 'toggle-playback' });
    expect(stopped.editor.getSnapshot().recording).toBe(false);
    expect(stopped.editor.getSnapshot().playing).toBe(false);
    expect(stopped.editor.getSnapshot().editor.project.notes[0]).toMatchObject({
      start: 192,
      duration: 144,
    });
    stopped.editor.dispose();
  });

  test('collapses recorded notes and ordinary edits into one undoable history entry', async () => {
    const project = oneNoteProject();
    const session = deepFreeze({
      ...createDefaultSession(project),
      selection: [project.notes[0]!.id],
      editHead: 120 as ReturnType<typeof createDefaultSession>['editHead'],
    });
    const runtime = createRecordingEditor({ project, session });
    await startRecording(runtime.editor);
    runtime.midi.emit(midiEvent('note-on', 60, 0.1, 100));
    runtime.midi.emit(midiEvent('note-off', 60, 0.15));
    runtime.editor.dispatch({ type: 'shortcut', command: 'delete-selection' });
    runtime.midi.emit(midiEvent('note-on', 62, 0.2, 101));
    runtime.midi.emit(midiEvent('note-off', 62, 0.25));
    runtime.midi.emit(midiEvent('note-on', 64, 0.3, 102));
    runtime.midi.emit(midiEvent('note-off', 64, 0.35));
    runtime.editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });

    const finished = runtime.editor.getSnapshot().editor;
    const recordedIds = finished.project.notes.map(({ id }) => id);
    expect(finished.project.notes).toHaveLength(3);
    expect(finished.history.past).toHaveLength(1);
    expect(finished.session.selection).toEqual(recordedIds);
    expect(finished.session.editHead).toBe(120);

    runtime.editor.dispatch({ type: 'shortcut', command: 'undo' });
    expect(runtime.editor.getSnapshot().editor.project).toEqual(project);
    expect(runtime.editor.getSnapshot().editor.session.selection).toEqual([
      project.notes[0]?.id,
    ]);
    expect(runtime.editor.getSnapshot().editor.session.editHead).toBe(120);
    runtime.editor.dispatch({ type: 'shortcut', command: 'redo' });
    expect(runtime.editor.getSnapshot().editor.project).toEqual(
      finished.project,
    );
    expect(runtime.editor.getSnapshot().editor.session.selection).toEqual(
      recordedIds,
    );
    runtime.editor.dispose();
  });

  test('blocks undo and redo while recording and clears selection for deleted recorded notes', async () => {
    const project = oneNoteProject();
    const session = deepFreeze({
      ...createDefaultSession(project),
      selection: [project.notes[0]!.id],
    });
    const runtime = createRecordingEditor({ project, session });
    await connect(runtime.editor);
    runtime.editor.dispatch({ type: 'shortcut', command: 'delete-selection' });
    runtime.editor.dispatch({ type: 'shortcut', command: 'undo' });
    expect(runtime.editor.getSnapshot().canRedo).toBe(true);
    runtime.editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });
    const beforeBlocked = runtime.editor.getSnapshot().editor;
    expect(runtime.editor.getSnapshot().canUndo).toBe(false);
    expect(runtime.editor.getSnapshot().canRedo).toBe(false);
    runtime.editor.dispatch({ type: 'shortcut', command: 'undo' });
    runtime.editor.dispatch({ type: 'shortcut', command: 'redo' });
    expect(runtime.editor.getSnapshot().editor).toBe(beforeBlocked);

    runtime.midi.emit(midiEvent('note-on', 60, 0.1));
    runtime.midi.emit(midiEvent('note-off', 60, 0.2));
    runtime.editor.dispatch({ type: 'shortcut', command: 'select-all' });
    runtime.editor.dispatch({ type: 'shortcut', command: 'delete-selection' });
    runtime.editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });
    expect(runtime.editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(runtime.editor.getSnapshot().editor.session.editHead).toBe(0);
    runtime.editor.dispose();
  });

  test('schedules recorded notes on the next loop pass and splits notes crossing the loop end', async () => {
    const project = emptyProject();
    const session = deepFreeze({
      ...createDefaultSession(project),
      loopEnabled: true,
      loop: { start: 0 as Tick, end: 960 as Tick },
    });
    const runtime = createRecordingEditor({ project, session });
    await startRecording(runtime.editor);
    runtime.midi.emit(midiEvent('note-on', 60, 0.15));
    runtime.midi.emit(midiEvent('note-off', 60, 0.25));
    const recordedId = runtime.editor.getSnapshot().editor.project.notes[0]?.id;
    runtime.audio.time = 0.7;
    runtime.timers.fireIntervals();
    expect(
      runtime.audio.scheduleCalls.some(({ voices }) =>
        voices.some(
          ({ voiceId, startsAt }) =>
            String(voiceId).includes(String(recordedId)) &&
            Math.abs(startsAt - 1.15) < TICK_SECONDS,
        ),
      ),
    ).toBe(true);
    runtime.editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });
    runtime.editor.dispose();

    const crossing = createRecordingEditor({ project, session });
    await startRecording(crossing.editor);
    crossing.midi.emit(midiEvent('note-on', 65, 0.95));
    crossing.midi.emit(midiEvent('note-off', 65, 1.15));
    expect(crossing.editor.getSnapshot().editor.project.notes).toHaveLength(2);
    expect(
      crossing.editor
        .getSnapshot()
        .editor.project.notes.map(({ start, duration }) => [start, duration]),
    ).toEqual([
      [864, 96],
      [0, 96],
    ]);
    crossing.editor.dispose();
  });

  test('does not feed recording MIDI into step input and monitors pressed notes with previews', async () => {
    const runtime = createRecordingEditor();
    await startRecording(runtime.editor);
    runtime.audio.time = 0.1;
    runtime.midi.emit(midiEvent('note-on', 60, 0.15, 110));
    await flushMicrotasks();
    expect(runtime.editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(runtime.editor.getSnapshot().scene.roll.previews).toHaveLength(1);
    expect(
      runtime.audio.scheduleCalls.some(({ voices }) => voices.length > 0),
    ).toBe(true);
    runtime.midi.emit(midiEvent('note-off', 60, 0.25));
    expect(runtime.editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(runtime.editor.getSnapshot().scene.roll.previews).toHaveLength(0);
    expect(runtime.audio.cancelCalls.length).toBeGreaterThan(0);
    runtime.editor.dispose();
  });

  test('finishes on device disconnect, app hidden, and project replacement', async () => {
    const disconnected = createRecordingEditor();
    await startRecording(disconnected.editor);
    disconnected.midi.emit(midiEvent('note-on', 60, 0.1));
    disconnected.midi.time = 0.3;
    disconnected.midi.emit({ type: 'disconnected', deviceId: DEVICE_ID });
    expect(disconnected.editor.getSnapshot().recording).toBe(false);
    expect(disconnected.editor.getSnapshot().playing).toBe(true);
    expect(disconnected.editor.getSnapshot().editor.project.notes).toHaveLength(
      1,
    );
    disconnected.editor.dispose();

    const hidden = createRecordingEditor();
    await startRecording(hidden.editor);
    hidden.midi.emit(midiEvent('note-on', 60, 0.1));
    hidden.midi.time = 0.3;
    hidden.editor.dispatch({ type: 'app-hidden' });
    expect(hidden.editor.getSnapshot().recording).toBe(false);
    expect(hidden.editor.getSnapshot().playing).toBe(false);
    expect(hidden.editor.getSnapshot().editor.project.notes).toHaveLength(1);
    hidden.editor.dispose();

    const replaced = createRecordingEditor();
    await startRecording(replaced.editor);
    replaced.midi.emit(midiEvent('note-on', 60, 0.1));
    replaced.midi.time = 0.3;
    replaced.editor.dispatch({ type: 'new-project' });
    expect(replaced.editor.getSnapshot().recording).toBe(false);
    expect(replaced.editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(replaced.editor.getSnapshot().playing).toBe(false);
    replaced.editor.dispose();
  });

  test('keeps the starting track and ends with a notice if that track is deleted', async () => {
    const project = emptyProject();
    const secondTrack = Object.freeze({
      ...project.tracks[0]!,
      id: 'track-2' as TrackId,
      name: 'Track 2',
    });
    const twoTracks = deepFreeze({
      ...project,
      tracks: [project.tracks[0]!, secondTrack],
    });
    const runtime = createRecordingEditor({ project: twoTracks });
    await startRecording(runtime.editor);
    runtime.editor.dispatch({
      type: 'set-edit-track',
      trackId: secondTrack.id,
    });
    runtime.midi.emit(midiEvent('note-on', 60, 0.1));
    runtime.midi.emit(midiEvent('note-off', 60, 0.2));
    expect(runtime.editor.getSnapshot().editor.project.notes[0]?.trackId).toBe(
      project.tracks[0]?.id,
    );
    runtime.editor.dispatch({ type: 'shortcut', command: 'toggle-recording' });
    runtime.editor.dispose();

    const deletedWithoutKeys = createRecordingEditor({ project: twoTracks });
    await startRecording(deletedWithoutKeys.editor);
    deletedWithoutKeys.editor.dispatch(
      deepFreeze({
        type: 'delete-track',
        trackId: project.tracks[0]!.id,
      }),
    );
    expect(deletedWithoutKeys.editor.getSnapshot().recording).toBe(false);
    expect(
      deletedWithoutKeys.editor.getSnapshot().editor.project.notes,
    ).toHaveLength(0);
    expect(
      deletedWithoutKeys.editor.getSnapshot().notices.at(-1)?.message,
    ).toBe('録音先のトラックが削除されたため、録音を終えました。');
    deletedWithoutKeys.editor.dispose();

    const deletedWithKey = createRecordingEditor({ project: twoTracks });
    await startRecording(deletedWithKey.editor);
    deletedWithKey.midi.emit(midiEvent('note-on', 60, 0.1));
    deletedWithKey.editor.dispatch(
      deepFreeze({
        type: 'delete-track',
        trackId: project.tracks[0]!.id,
      }),
    );
    expect(deletedWithKey.editor.getSnapshot().recording).toBe(false);
    expect(
      deletedWithKey.editor.getSnapshot().editor.project.notes,
    ).toHaveLength(0);
    expect(deletedWithKey.editor.getSnapshot().notices.at(-1)?.message).toBe(
      '録音先のトラックが削除されたため、録音を終えました。',
    );
    deletedWithKey.midi.emit(midiEvent('note-off', 60, 0.2));
    expect(deletedWithKey.editor.getSnapshot().recording).toBe(false);
    expect(
      deletedWithKey.editor.getSnapshot().editor.project.notes,
    ).toHaveLength(0);
    deletedWithKey.editor.dispose();
  });

  test('finishes recording while playback is starting and lets playback continue', async () => {
    const audio = new ManualAudioPort();
    audio.deferReady = true;
    const runtime = createRecordingEditor({ audio });
    await connect(runtime.editor);
    runtime.editor.dispatch({
      type: 'shortcut',
      command: 'toggle-recording',
    });
    expect(runtime.editor.getSnapshot().playing).toBe(true);
    expect(runtime.editor.getSnapshot().recording).toBe(true);
    runtime.editor.dispatch({
      type: 'shortcut',
      command: 'toggle-recording',
    });
    expect(runtime.editor.getSnapshot().recording).toBe(false);
    expect(runtime.editor.getSnapshot().notices).toHaveLength(0);
    audio.resolveReady();
    await flushMicrotasks();
    expect(runtime.editor.getSnapshot().playing).toBe(true);
    expect(runtime.editor.getSnapshot().recording).toBe(false);
    runtime.editor.dispose();
  });

  test('ignores the recording command while playback is starting without recording', async () => {
    const audio = new ManualAudioPort();
    audio.deferReady = true;
    const runtime = createRecordingEditor({ audio });
    await connect(runtime.editor);
    runtime.editor.dispatch({ type: 'shortcut', command: 'toggle-playback' });
    expect(runtime.editor.getSnapshot().playing).toBe(true);
    runtime.editor.dispatch({
      type: 'shortcut',
      command: 'toggle-recording',
    });
    expect(runtime.editor.getSnapshot().recording).toBe(false);
    expect(runtime.editor.getSnapshot().notices).toHaveLength(0);
    audio.resolveReady();
    await flushMicrotasks();
    runtime.editor.dispose();
  });
});
