import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  createDefaultProject,
  createDefaultSession,
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import {
  makeAudioSeconds,
  makeMidiNote,
  makeVelocity,
  ok,
} from '../../src/core/model';
import type {
  MidiInputEvent,
  MidiInputPort,
  AudioPort,
  TimerPort,
} from '../../src/ports';
import { createEditor } from '../../src/runtime';
import type { EditorInitialState } from '../../src/runtime';
import { createProject, deepFreeze } from '../fixtures/project';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_RESOLVED_APPEARANCE,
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

const SIZE = Object.freeze({ width: 1100, height: 640 });
const TIMERS: TimerPort = Object.freeze({
  every: () => () => undefined,
  after: () => () => undefined,
  onFrame: () => () => undefined,
});

class FakeMidiInput implements MidiInputPort {
  readonly listeners = new Set<(event: MidiInputEvent) => void>();
  readonly connectCalls: string[] = [];
  readonly pendingConnects: Array<{
    deviceId: string;
    resolve: (result: Awaited<ReturnType<MidiInputPort['connect']>>) => void;
  }> = [];
  listCalls = 0;
  disconnectCalls = 0;
  unsubscribeCalls = 0;
  deferConnect = false;

  async listDevices() {
    this.listCalls += 1;
    return ok(
      Object.freeze([
        Object.freeze({ id: 'device-a', name: 'Keyboard A' }),
        Object.freeze({ id: 'device-b', name: 'Keyboard B' }),
      ]),
    );
  }

  connect(
    deviceId: string,
  ): Promise<Awaited<ReturnType<MidiInputPort['connect']>>> {
    this.connectCalls.push(deviceId);
    if (!this.deferConnect) return Promise.resolve(ok(undefined));
    return new Promise((resolve) =>
      this.pendingConnects.push({ deviceId, resolve }),
    );
  }

  subscribe(listener: (event: MidiInputEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.unsubscribeCalls += 1;
      this.listeners.delete(listener);
    };
  }

  disconnect(): void {
    this.disconnectCalls += 1;
  }

  emit(event: MidiInputEvent): void {
    for (const listener of [...this.listeners]) listener(deepFreeze(event));
  }

  resolveConnect(
    deviceId: string,
    result: Awaited<ReturnType<MidiInputPort['connect']>> = ok(undefined),
  ): void {
    const pending = this.pendingConnects.find(
      (entry) => entry.deviceId === deviceId,
    );
    if (pending === undefined) throw new Error('expected pending connection');
    pending.resolve(result);
  }
}

class RecordingAudioPort implements AudioPort {
  readonly scheduleCalls: Array<
    Readonly<{ run: string; voices: Parameters<AudioPort['schedule']>[1] }>
  > = [];
  readonly cancelCalls: Array<Readonly<{ run: string; at: number }>> = [];
  readonly zero = makeAudioSeconds(0);

  constructor() {
    if (!this.zero.ok) throw new Error('zero is a valid audio time');
  }

  ensureReady() {
    return Promise.resolve(ok(undefined));
  }

  now() {
    if (!this.zero.ok) throw new Error('zero is a valid audio time');
    return this.zero.value;
  }

  schedule(
    run: Parameters<AudioPort['schedule']>[0],
    voices: Parameters<AudioPort['schedule']>[1],
  ) {
    this.scheduleCalls.push(Object.freeze({ run, voices }));
    return ok(undefined);
  }

  cancelRun(
    run: Parameters<AudioPort['cancelRun']>[0],
    at: Parameters<AudioPort['cancelRun']>[1],
  ) {
    this.cancelCalls.push(Object.freeze({ run, at }));
  }

  cancelVoices(): void {}

  stopAll(): void {}

  dispose(): void {}
}

function createRuntime(
  midiInput: FakeMidiInput,
  project = createDefaultProject(),
  headAfterInsert: EditorInitialState['session']['headAfterInsert'] = 'drag-end',
  audio: AudioPort = new RecordingAudioPort(),
) {
  const session = Object.freeze({
    ...createDefaultSession(project),
    headAfterInsert,
  });
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    appearance: DEFAULT_RESOLVED_APPEARANCE,
    createNewProject: createDefaultProject,
    session,
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    size: SIZE,
    config: DEFAULT_APP_CONFIG,
    initialNotices: [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
  });
  let noteId = 0;
  let runId = 0;
  return createEditor(initial, {
    nextNoteId: () => `midi-note-${++noteId}`,
    nextTrackId: () => 'unused-track',
    nextRunId: () => `midi-run-${++runId}`,
    audio,
    timers: TIMERS,
    files: DEFAULT_TEST_FILE_PORT,
    autosave: NOOP_AUTOSAVE_PORT,
    decodeMidi: () => ({
      ok: false,
      error: { code: 'InvalidFile', message: 'unused MIDI decoder' },
    }),
    decodeProject: UNUSED_PROJECT_DECODER,
    encodeProject: UNUSED_PROJECT_ENCODER,
    encodeMidi: UNUSED_MIDI_ENCODER,
    config: NOOP_CONFIG_STORAGE,
    midiInput,
  });
}

function midiEvent(
  type: 'note-on' | 'note-off',
  noteNumber: number,
  velocityNumber = 96,
): MidiInputEvent {
  const note = makeMidiNote(noteNumber);
  const velocity = makeVelocity(velocityNumber);
  if (!note.ok || !velocity.ok)
    throw new Error('fixture MIDI data must be valid');
  return type === 'note-on'
    ? {
        type,
        deviceId: 'device-a',
        channel: 0,
        note: note.value,
        velocity: velocity.value,
        receivedAt: 10,
      }
    : {
        type,
        deviceId: 'device-a',
        channel: 0,
        note: note.value,
        receivedAt: 20,
      };
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

async function connect(
  editor: ReturnType<typeof createRuntime>,
): Promise<void> {
  editor.dispatch({ type: 'refresh-midi-devices' });
  await flushMicrotasks();
  editor.dispatch({ type: 'connect-midi-device', deviceId: 'device-a' });
  await flushMicrotasks();
}

describe('C12 runtime step input', () => {
  test('does not request devices at startup; a MIDI note commits and Undo restores the head', async () => {
    const midi = new FakeMidiInput();
    const editor = createRuntime(midi);

    expect(midi.listCalls).toBe(0);
    expect(editor.getSnapshot().midiInput).toEqual({
      status: 'off',
      devices: [],
      deviceId: null,
    });
    await connect(editor);
    expect(editor.getSnapshot().midiInput.deviceId).toBe('device-a');

    midi.emit(midiEvent('note-on', 60));
    const pressedScene = editor.getSnapshot().scene;
    expect(pressedScene.roll.previews).toHaveLength(1);
    expect(pressedScene.roll.previewLabel).toBeNull();
    expect(
      pressedScene.tonnetz.nodes.find(({ midi: note }) => note === 60)
        ?.previewGlow,
    ).not.toBeNull();
    midi.emit(midiEvent('note-off', 60));

    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().editor.session.editHead).toBe(240);
    expect(editor.getSnapshot().scene.roll.previews).toHaveLength(0);
    expect(
      editor
        .getSnapshot()
        .scene.tonnetz.nodes.find(({ midi: note }) => note === 60)?.previewGlow,
    ).toBeNull();
    editor.dispatch({ type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);
    editor.dispose();
  });

  test('commits step input during playback', async () => {
    const midi = new FakeMidiInput();
    const editor = createRuntime(midi, createProject());
    await connect(editor);
    editor.dispatch({ type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    expect(editor.getSnapshot().playing).toBe(true);

    midi.emit(midiEvent('note-on', 64));
    midi.emit(midiEvent('note-off', 64));

    expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
    expect(editor.getSnapshot().editor.history.past).toHaveLength(1);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('updates the playback schedule for MIDI edits through snapshot publication', async () => {
    const midi = new FakeMidiInput();
    const audio = new RecordingAudioPort();
    const project = createProject();
    const editor = createRuntime(midi, project, 'drag-end', audio);
    await connect(editor);
    editor.dispatch({ type: 'shortcut', command: 'toggle-playback' });
    await flushMicrotasks();
    const playbackRun = audio.scheduleCalls[0]?.run;
    if (playbackRun === undefined) throw new Error('playback did not schedule');

    midi.emit(midiEvent('note-on', 64));
    midi.emit(midiEvent('note-off', 64));
    await flushMicrotasks();
    const inserted = editor
      .getSnapshot()
      .editor.project.notes.find(
        ({ id }) => !project.notes.some((note) => note.id === id),
      );
    if (inserted === undefined) throw new Error('MIDI note was not committed');

    expect(
      audio.scheduleCalls.some(
        ({ run, voices }) =>
          run === playbackRun &&
          voices.some(({ voiceId }) =>
            String(voiceId).includes(String(inserted.id)),
          ),
      ),
    ).toBe(true);
    expect(audio.cancelCalls).toEqual([]);
    expect(editor.getSnapshot().playing).toBe(true);
    editor.dispose();
  });

  test('clears held notes when the head-after-insert setting changes', async () => {
    const midi = new FakeMidiInput();
    const editor = createRuntime(midi);
    await connect(editor);
    midi.emit(midiEvent('note-on', 60));
    editor.dispatch({ type: 'set-head-after-insert', value: 'drag-start' });
    midi.emit(midiEvent('note-off', 60));

    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(editor.getSnapshot().editor.session.editHead).toBe(0);
    editor.dispose();
  });

  test('discards the result of an older connection operation', async () => {
    const midi = new FakeMidiInput();
    midi.deferConnect = true;
    const editor = createRuntime(midi);
    editor.dispatch({ type: 'connect-midi-device', deviceId: 'device-a' });
    editor.dispatch({ type: 'connect-midi-device', deviceId: 'device-b' });

    midi.resolveConnect('device-b');
    await flushMicrotasks();
    midi.resolveConnect('device-a');
    await flushMicrotasks();

    expect(editor.getSnapshot().midiInput.deviceId).toBe('device-b');
    editor.dispose();
  });

  test('releases the subscription and device on dispose', async () => {
    const midi = new FakeMidiInput();
    const editor = createRuntime(midi);
    await connect(editor);
    midi.emit(midiEvent('note-on', 60));
    editor.dispose();

    expect(midi.listeners.size).toBe(0);
    expect(midi.unsubscribeCalls).toBe(1);
    expect(midi.disconnectCalls).toBeGreaterThan(0);
    midi.emit(midiEvent('note-off', 60));
    expect(midi.listeners.size).toBe(0);
  });
});
