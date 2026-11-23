import { describe, expect, test } from 'vitest';
import type { SoundPreferences } from '../../src/application/config';
import type { EditorController } from '../../src/application/interaction';
import {
  createDefaultAudioConfig,
  createDefaultProject,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import {
  makeAudioSeconds,
  makeRunId,
  makeVelocity,
  makeVoiceId,
  ok,
} from '../../src/core/model';
import type {
  AudioPort,
  MidiDeviceInfo,
  MidiOutputEvent,
  MidiOutputPort,
  NoteVoicePlan,
  TimedMidiOutputMessage,
  TimerPort,
} from '../../src/ports';
import { createMidiOutput } from '../../src/runtime/midi-output';
import { createRuntime } from '../fixtures/c12-runtime';
import { deepFreeze } from '../fixtures/project';
import { DEFAULT_APP_CONFIG } from '../fixtures/settings';

const RUN = makeRunId('midi-output-run');
if (!RUN.ok) throw new Error('fixture run ID is valid');

const DEVICES = deepFreeze([
  { id: 'output-a', name: 'Synth A' },
  { id: 'output-b', name: 'Synth B' },
]);

class FakeMidiOutputPort implements MidiOutputPort {
  readonly sent: TimedMidiOutputMessage[] = [];
  readonly actions: string[] = [];
  readonly listeners = new Set<(event: MidiOutputEvent) => void>();
  listCalls = 0;
  connectedId: string | null = null;

  constructor(readonly devices: readonly MidiDeviceInfo[] = DEVICES) {}

  async listDevices() {
    this.listCalls += 1;
    return ok(this.devices);
  }

  async connect(deviceId: string) {
    this.connectedId = deviceId;
    this.actions.push(`connect:${deviceId}`);
    return ok(undefined);
  }

  send(messages: readonly TimedMidiOutputMessage[]): void {
    this.actions.push('send');
    this.sent.push(...messages.map((message) => deepFreeze({ ...message })));
  }

  subscribe(listener: (event: MidiOutputEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  disconnect(): void {
    this.actions.push('disconnect');
    this.connectedId = null;
  }

  emit(event: MidiOutputEvent): void {
    for (const listener of [...this.listeners]) listener(deepFreeze(event));
  }
}

type ScheduledTask = { callback: () => void; active: boolean };

class ManualTimerPort implements TimerPort {
  readonly intervals: ScheduledTask[] = [];

  every(_intervalMs: number, callback: () => void): () => void {
    return this.add(callback);
  }

  after(_delayMs: number, callback: () => void): () => void {
    return this.add(callback);
  }

  onFrame(callback: () => void): () => void {
    return this.add(callback);
  }

  fireIntervals(): void {
    for (const task of [...this.intervals]) if (task.active) task.callback();
  }

  get activeIntervals(): number {
    return this.intervals.filter(({ active }) => active).length;
  }

  private add(callback: () => void): () => void {
    const task = { callback, active: true };
    this.intervals.push(task);
    return () => {
      task.active = false;
    };
  }
}

function audioTime(seconds: number) {
  const result = makeAudioSeconds(seconds);
  if (!result.ok) throw new Error('fixture audio time is valid');
  return result.value;
}

function noteVoice(
  voiceId: string,
  startsAt: number,
  endsAt: number,
): NoteVoicePlan {
  const id = makeVoiceId(voiceId);
  const velocity = makeVelocity(96);
  if (!id.ok || !velocity.ok) throw new Error('fixture voice is valid');
  const project = createDefaultProject();
  return deepFreeze({
    voiceId: id.value,
    frequencyHz: 261.6255653005986,
    velocity: velocity.value,
    startsAt: audioTime(startsAt),
    endsAt: audioTime(endsAt),
    trackId: project.tracks[0]!.id,
    pitch: {
      basisId: project.space.basis.id,
      coord: { u: 0, v: 0 },
    },
  });
}

async function flushMicrotasks(): Promise<void> {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
}

function configWithOutputName(name: string | null) {
  return deepFreeze({
    ...DEFAULT_APP_CONFIG,
    sound: { ...DEFAULT_APP_CONFIG.sound, outputDeviceName: name },
  });
}

function createRuntimeWithOutput(
  midiOutput: FakeMidiOutputPort,
  outputDeviceName: string | null = null,
): EditorController {
  return createRuntime(
    { config: configWithOutputName(outputDeviceName) },
    () => 'midi-output-test-id',
    { midiOutput },
  );
}

function createOutputHarness(options: Readonly<{ latencyMs?: number }> = {}) {
  const project = deepFreeze({
    ...createDefaultProject(),
    tracks: createDefaultProject().tracks.map((track) =>
      Object.freeze({ ...track, midiChannel: 3 }),
    ),
  });
  const audio: Pick<AudioPort, 'now'> & { time: number } = {
    time: 0,
    now: () => audioTime(audio.time),
  };
  const midiOutput = new FakeMidiOutputPort();
  const timers = new ManualTimerPort();
  const notices: string[] = [];
  const snapshots: number[] = [];
  let sound: SoundPreferences = deepFreeze({
    ...DEFAULT_APP_CONFIG.sound,
    outputLatencyMs: options.latencyMs ?? 0,
  });
  const output = createMidiOutput(
    {
      initial: {
        audio: createDefaultAudioConfig(),
        midiReference: DEFAULT_MIDI_REFERENCE,
      },
      ports: { audio, midiOutput, timers },
      state: { disposed: false, editor: { project } },
      addNotice: (message) => notices.push(message),
      publishSnapshot: () => snapshots.push(snapshots.length + 1),
    },
    {
      getSound: () => sound,
      updateSound: (patch) => {
        sound = Object.freeze({ ...sound, ...patch });
      },
    },
  );
  return Object.freeze({
    output,
    midiOutput,
    timers,
    audio,
    notices,
    get sound() {
      return sound;
    },
  });
}

async function connectOutput(
  output: ReturnType<typeof createMidiOutput>,
): Promise<void> {
  output.refreshMidiDevices();
  await flushMicrotasks();
  output.connectMidiOutput('output-a');
  await flushMicrotasks();
}

describe('C12 MIDI output runtime', () => {
  test('refresh lists outputs and reconnects the saved device by name, but startup does not enumerate', async () => {
    const port = new FakeMidiOutputPort();
    const editor = createRuntimeWithOutput(port, 'Synth B');

    expect(port.listCalls).toBe(0);
    expect(editor.getSnapshot().midiOutput).toEqual({
      devices: [],
      status: 'off',
      deviceId: null,
    });

    editor.dispatch(deepFreeze({ type: 'refresh-midi-devices' }));
    await flushMicrotasks();

    expect(editor.getSnapshot().midiOutput).toEqual({
      devices: DEVICES,
      status: 'connected',
      deviceId: 'output-b',
    });
    expect(editor.getSnapshot().sound.outputDeviceName).toBe('Synth B');
    editor.dispose();

    const noMatchPort = new FakeMidiOutputPort();
    const noMatch = createRuntimeWithOutput(noMatchPort, 'Missing Synth');
    noMatch.dispatch(deepFreeze({ type: 'refresh-midi-devices' }));
    await flushMicrotasks();
    expect(noMatch.getSnapshot().midiOutput.status).toBe('off');
    expect(noMatchPort.connectedId).toBeNull();
    noMatch.dispose();
  });

  test('connect saves the name, user disconnect clears it after channel silence, and device loss retains it', async () => {
    const port = new FakeMidiOutputPort();
    const editor = createRuntimeWithOutput(port);
    editor.dispatch(deepFreeze({ type: 'refresh-midi-devices' }));
    await flushMicrotasks();
    editor.dispatch(
      deepFreeze({ type: 'connect-midi-output', deviceId: 'output-a' }),
    );
    await flushMicrotasks();

    expect(editor.getSnapshot().sound.outputDeviceName).toBe('Synth A');
    expect(editor.getSnapshot().midiOutput).toMatchObject({
      status: 'connected',
      deviceId: 'output-a',
    });

    port.sent.length = 0;
    port.actions.length = 0;
    editor.dispatch(deepFreeze({ type: 'disconnect-midi-output' }));
    expect(editor.getSnapshot().sound.outputDeviceName).toBeNull();
    expect(port.sent).toHaveLength(32);
    expect(
      port.sent.map(({ message }) =>
        message.type === 'control-change'
          ? [message.channel, message.controller, message.value]
          : null,
      ),
    ).toEqual(
      Array.from({ length: 16 }, (_, channel) => [channel, 123, 0]).flatMap(
        (allNotesOff) => [allNotesOff, [allNotesOff[0], 64, 0]],
      ),
    );
    expect(port.actions.indexOf('send')).toBeLessThan(
      port.actions.indexOf('disconnect'),
    );

    editor.dispatch(
      deepFreeze({ type: 'connect-midi-output', deviceId: 'output-a' }),
    );
    await flushMicrotasks();
    port.emit({ type: 'disconnected', deviceId: 'output-a' });
    expect(editor.getSnapshot().midiOutput.status).toBe('off');
    expect(editor.getSnapshot().sound.outputDeviceName).toBe('Synth A');
    editor.dispose();
  });

  test('sends note-on once on the track channel with latency correction, then sends note-off inside the lead window', async () => {
    const runtime = createOutputHarness({ latencyMs: 100 });
    await connectOutput(runtime.output);
    const voice = noteVoice('voice-once', 1, 2);

    runtime.output.schedule(RUN.value, deepFreeze([voice]));
    runtime.output.schedule(RUN.value, deepFreeze([voice]));

    const noteOns = runtime.midiOutput.sent.filter(
      ({ message }) => message.type === 'note-on',
    );
    expect(noteOns).toHaveLength(1);
    expect(noteOns[0]).toMatchObject({
      at: 0.9,
      message: {
        type: 'note-on',
        channel: 3,
        note: 60,
        velocity: 96,
      },
    });
    expect(
      runtime.midiOutput.sent.some(
        ({ message }) => message.type === 'note-off',
      ),
    ).toBe(false);
    expect(runtime.timers.activeIntervals).toBe(1);

    runtime.output.send(
      deepFreeze([
        {
          at: audioTime(3),
          message: { type: 'program-change', channel: 3, program: 8 },
        },
      ]),
    );
    expect(runtime.midiOutput.sent.at(-1)).toMatchObject({ at: 2.9 });

    runtime.audio.time = 1.95;
    runtime.timers.fireIntervals();
    expect(runtime.midiOutput.sent.at(-1)).toMatchObject({
      at: 1.9,
      message: { type: 'note-off', channel: 3, note: 60 },
    });
    expect(runtime.timers.activeIntervals).toBe(0);
    runtime.output.dispose();
  });

  test('shortens an earlier same-channel and same-note voice to the next onset', async () => {
    const runtime = createOutputHarness();
    await connectOutput(runtime.output);
    const first = noteVoice('voice-first', 1, 5);
    const second = noteVoice('voice-second', 2, 4);

    runtime.output.schedule(RUN.value, deepFreeze([first]));
    runtime.output.schedule(RUN.value, deepFreeze([second]));
    runtime.audio.time = 1.95;
    runtime.timers.fireIntervals();

    const noteOns = runtime.midiOutput.sent.filter(
      ({ message }) => message.type === 'note-on' && message.note === 60,
    );
    const noteOff = runtime.midiOutput.sent.find(
      ({ message }) => message.type === 'note-off',
    );
    expect(noteOns.map(({ at }) => at)).toEqual([1, 2]);
    expect(noteOff?.at).toBe(2);
    runtime.output.dispose();
  });

  test('sends a due short-voice note-off after its own note-on', async () => {
    const runtime = createOutputHarness();
    await connectOutput(runtime.output);
    const voice = noteVoice('voice-short', 0.02, 0.03);

    runtime.output.schedule(RUN.value, deepFreeze([voice]));

    expect(runtime.midiOutput.sent.map(({ message }) => message.type)).toEqual([
      'note-on',
      'note-off',
    ]);
    expect(runtime.midiOutput.sent.map(({ at }) => at)).toEqual([0.02, 0.03]);
    expect(runtime.timers.activeIntervals).toBe(0);
    runtime.output.dispose();
  });

  test('cancelVoices advances pending offs, corrects already sent offs, and clamps cuts before onset', async () => {
    const pending = createOutputHarness({ latencyMs: 100 });
    await connectOutput(pending.output);
    const pendingVoice = noteVoice('voice-pending', 0, 4);
    pending.output.schedule(RUN.value, deepFreeze([pendingVoice]));
    pending.output.cancelVoices(
      RUN.value,
      deepFreeze([pendingVoice.voiceId]),
      audioTime(1),
    );
    pending.audio.time = 0.85;
    pending.timers.fireIntervals();
    expect(
      pending.midiOutput.sent.find(({ message }) => message.type === 'note-off')
        ?.at,
    ).toBeCloseTo(0.9);
    pending.output.dispose();

    const sent = createOutputHarness({ latencyMs: 100 });
    await connectOutput(sent.output);
    const sentVoice = noteVoice('voice-sent', 0, 2);
    sent.output.schedule(RUN.value, deepFreeze([sentVoice]));
    sent.audio.time = 1.95;
    sent.timers.fireIntervals();
    sent.output.cancelVoices(
      RUN.value,
      deepFreeze([sentVoice.voiceId]),
      audioTime(1),
    );
    const sentOffs = sent.midiOutput.sent.filter(
      ({ message }) => message.type === 'note-off',
    );
    expect(sentOffs.map(({ at }) => at)).toEqual([1.9, 0.9]);
    sent.output.dispose();

    const beforeStart = createOutputHarness({ latencyMs: 100 });
    await connectOutput(beforeStart.output);
    const futureVoice = noteVoice('voice-future', 2, 4);
    beforeStart.output.schedule(RUN.value, deepFreeze([futureVoice]));
    beforeStart.output.cancelVoices(
      RUN.value,
      deepFreeze([futureVoice.voiceId]),
      audioTime(0.2),
    );
    beforeStart.audio.time = 1.95;
    beforeStart.timers.fireIntervals();
    expect(
      beforeStart.midiOutput.sent.find(
        ({ message }) => message.type === 'note-off',
      )?.at,
    ).toBeCloseTo(1.9);
    beforeStart.output.dispose();
  });

  test('cancelRun and silence clear voices and stop the scheduler', async () => {
    const runtime = createOutputHarness();
    await connectOutput(runtime.output);
    const voice = noteVoice('voice-cleanup', 0, 3);

    runtime.output.schedule(RUN.value, deepFreeze([voice]));
    expect(runtime.timers.activeIntervals).toBe(1);
    runtime.output.cancelRun(RUN.value, audioTime(0));
    expect(runtime.timers.activeIntervals).toBe(0);
    runtime.output.schedule(RUN.value, deepFreeze([voice]));
    expect(
      runtime.midiOutput.sent.filter(
        ({ message }) => message.type === 'note-on',
      ),
    ).toHaveLength(2);

    runtime.output.silence(audioTime(0.5));
    expect(runtime.timers.activeIntervals).toBe(0);
    expect(
      runtime.midiOutput.sent.filter(
        ({ message }) =>
          message.type === 'control-change' &&
          (message.controller === 123 || message.controller === 64),
      ),
    ).toHaveLength(32);
    runtime.output.schedule(RUN.value, deepFreeze([voice]));
    expect(
      runtime.midiOutput.sent.filter(
        ({ message }) => message.type === 'note-on',
      ),
    ).toHaveLength(3);
    runtime.output.dispose();
  });

  test('does not send or retain anything while disconnected', () => {
    const runtime = createOutputHarness();
    const voice = noteVoice('voice-offline', 0, 1);
    runtime.output.schedule(RUN.value, deepFreeze([voice]));
    runtime.output.send(
      deepFreeze([
        {
          at: audioTime(1),
          message: { type: 'program-change', channel: 0, program: 1 },
        },
      ]),
    );
    runtime.output.cancelRun(RUN.value, audioTime(0));
    runtime.output.silence(audioTime(0));
    expect(runtime.midiOutput.sent).toEqual([]);
    expect(runtime.timers.activeIntervals).toBe(0);
    runtime.output.dispose();
  });
});
