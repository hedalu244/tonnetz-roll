import type { SoundOutput } from '../../src/application/config';
import type { EditorController } from '../../src/application/interaction';
import type { EditorSession } from '../../src/application/editor';
import {
  createDefaultAudioConfig,
  createDefaultProject,
} from '../../src/composition/defaults';
import {
  makeAudioSeconds,
  makeDuration,
  makeTick,
  ok,
} from '../../src/core/model';
import type { Project } from '../../src/core/model';
import type {
  AudioPort,
  FilePort,
  MidiDeviceInfo,
  MidiOutputEvent,
  MidiOutputPort,
  MidiInputPort,
  TimedMidiControlMessage,
  TimedMidiOutputMessage,
  TimerPort,
  SoundFontPort,
} from '../../src/ports';
import { createRuntime } from './c12-runtime';
import { deepFreeze } from './project';
import { noteFor } from './c12-runtime';
import { DEFAULT_APP_CONFIG } from './settings';

export const MIDI_OUTPUT_DEVICES = deepFreeze([
  { id: 'output-a', name: 'Synth A' },
  { id: 'output-b', name: 'Synth B' },
]);

export class FakeMidiOutputPort implements MidiOutputPort {
  readonly sent: TimedMidiOutputMessage[] = [];
  readonly transmissions: Array<
    Readonly<{
      deviceId: string | null;
      messages: readonly TimedMidiOutputMessage[];
    }>
  > = [];
  readonly actions: string[] = [];
  readonly listeners = new Set<(event: MidiOutputEvent) => void>();
  listCalls = 0;
  connectedId: string | null = null;

  constructor(
    readonly devices: readonly MidiDeviceInfo[] = MIDI_OUTPUT_DEVICES,
  ) {}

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
    const copied = messages.map((message) => deepFreeze({ ...message }));
    this.sent.push(...copied);
    this.transmissions.push(
      deepFreeze({ deviceId: this.connectedId, messages: copied }),
    );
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

export class ManualTimerPort implements TimerPort {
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

export class ManualAudioPort implements AudioPort {
  time = 100;
  readonly scheduled: Array<
    Readonly<{ run: string; voices: Parameters<AudioPort['schedule']>[1] }>
  > = [];
  readonly canceledRuns: Array<Readonly<{ run: string; at: number }>> = [];
  readonly canceledVoices: Array<
    Readonly<{ run: string; voices: readonly string[]; at: number }>
  > = [];

  async ensureReady() {
    return ok(undefined);
  }

  now() {
    const result = makeAudioSeconds(this.time);
    if (!result.ok) throw new Error('fixture audio time is valid');
    return result.value;
  }

  schedule(
    run: Parameters<AudioPort['schedule']>[0],
    voices: Parameters<AudioPort['schedule']>[1],
  ) {
    this.scheduled.push(deepFreeze({ run, voices: [...voices] }));
    return ok(undefined);
  }

  cancelRun(
    run: Parameters<AudioPort['cancelRun']>[0],
    at: Parameters<AudioPort['cancelRun']>[1],
  ): void {
    this.canceledRuns.push(deepFreeze({ run, at }));
  }

  cancelVoices(
    run: Parameters<AudioPort['cancelVoices']>[0],
    voices: Parameters<AudioPort['cancelVoices']>[1],
    at: Parameters<AudioPort['cancelVoices']>[2],
  ): void {
    this.canceledVoices.push(deepFreeze({ run, voices, at }));
  }

  stopAll(): void {}
  dispose(): void {}
}

export class FakeSoundFontPort implements SoundFontPort {
  readonly actions: string[] = [];
  readonly loads: Uint8Array[] = [];
  readonly scheduled: Array<
    Readonly<{ run: string; voices: Parameters<SoundFontPort['schedule']>[1] }>
  > = [];
  readonly sent: TimedMidiControlMessage[] = [];
  readonly canceledRuns: Array<Readonly<{ run: string; at: number }>> = [];
  readonly canceledVoices: Array<
    Readonly<{ run: string; voices: readonly string[]; at: number }>
  > = [];
  readonly canceledControls: Array<Readonly<{ run: string; from: number }>> =
    [];
  stopAllCount = 0;
  unloadCount = 0;
  loadResult: Awaited<ReturnType<SoundFontPort['load']>> = ok(undefined);

  async load(bytes: Uint8Array) {
    this.loads.push(new Uint8Array(bytes));
    return this.loadResult;
  }

  unload(): void {
    this.unloadCount += 1;
  }
  schedule(
    run: Parameters<SoundFontPort['schedule']>[0],
    voices: Parameters<SoundFontPort['schedule']>[1],
  ) {
    this.actions.push('schedule');
    this.scheduled.push(deepFreeze({ run, voices: [...voices] }));
    return ok(undefined);
  }
  send(
    _run: Parameters<SoundFontPort['send']>[0],
    messages: Parameters<SoundFontPort['send']>[1],
  ): void {
    this.actions.push('send');
    this.sent.push(...messages.map((item) => deepFreeze({ ...item })));
  }
  cancelControls(
    run: Parameters<SoundFontPort['cancelControls']>[0],
    from: Parameters<SoundFontPort['cancelControls']>[1],
  ): void {
    this.actions.push('cancelControls');
    this.canceledControls.push(deepFreeze({ run, from }));
  }
  cancelRun(
    run: Parameters<SoundFontPort['cancelRun']>[0],
    at: Parameters<SoundFontPort['cancelRun']>[1],
  ): void {
    this.actions.push('cancelRun');
    this.canceledRuns.push(deepFreeze({ run, at }));
  }
  cancelVoices(
    run: Parameters<SoundFontPort['cancelVoices']>[0],
    voices: Parameters<SoundFontPort['cancelVoices']>[1],
    at: Parameters<SoundFontPort['cancelVoices']>[2],
  ): void {
    this.actions.push('cancelVoices');
    this.canceledVoices.push(deepFreeze({ run, voices, at }));
  }
  stopAll(): void {
    this.actions.push('stopAll');
    this.stopAllCount += 1;
  }
  dispose(): void {
    this.actions.push('dispose');
  }
}

export function configWithSound(
  output: SoundOutput,
  outputDeviceName: string | null = null,
  outputLatencyMs = 0,
) {
  return deepFreeze({
    ...DEFAULT_APP_CONFIG,
    sound: {
      ...DEFAULT_APP_CONFIG.sound,
      output,
      outputDeviceName,
      outputLatencyMs,
    },
  });
}

export function createMidiRuntimeHarness(
  options: Readonly<{
    latencyMs?: number;
    output?: SoundOutput;
    outputDeviceName?: string | null;
    project?: Project;
    session?: EditorSession;
    audio?: ManualAudioPort;
    midiOutput?: FakeMidiOutputPort;
    timers?: ManualTimerPort;
    midiInput?: MidiInputPort;
    soundFont?: SoundFontPort;
    files?: FilePort;
  }> = {},
) {
  const midiOutput = options.midiOutput ?? new FakeMidiOutputPort();
  const audio = options.audio ?? new ManualAudioPort();
  const timers = options.timers ?? new ManualTimerPort();
  const editor = createRuntime(
    {
      config: configWithSound(
        options.output ?? 'midi-device',
        options.outputDeviceName ?? null,
        options.latencyMs ?? 0,
      ),
      project:
        options.project ??
        projectWithNotes([{ id: 'note-main', start: 0, duration: 960 }]),
      ...(options.session === undefined ? {} : { session: options.session }),
      audio: deepFreeze({
        ...createDefaultAudioConfig(),
        startLeadSeconds: 0,
      }),
    },
    () => 'midi-output-test-note',
    {
      audio,
      timers,
      midiOutput,
      ...(options.midiInput === undefined
        ? {}
        : { midiInput: options.midiInput }),
      ...(options.soundFont === undefined
        ? {}
        : { soundFont: options.soundFont }),
      ...(options.files === undefined ? {} : { files: options.files }),
    },
  );
  return Object.freeze({
    editor,
    midiOutput,
    audio,
    timers,
    soundFont: options.soundFont,
  });
}

export async function flushMidiMicrotasks(): Promise<void> {
  for (let index = 0; index < 10; index += 1) await Promise.resolve();
}

export async function connectMidiOutput(
  editor: EditorController,
): Promise<void> {
  editor.dispatch(deepFreeze({ type: 'refresh-midi-devices' }));
  await flushMidiMicrotasks();
  editor.dispatch(
    deepFreeze({ type: 'connect-midi-output', deviceId: 'output-a' }),
  );
  await flushMidiMicrotasks();
}

export async function startRuntimePlayback(
  editor: EditorController,
): Promise<void> {
  editor.dispatch(deepFreeze({ type: 'shortcut', command: 'toggle-playback' }));
  await flushMidiMicrotasks();
}

export function midiNoteMessages(port: FakeMidiOutputPort) {
  return port.sent.filter(
    ({ message }) => message.type === 'note-on' || message.type === 'note-off',
  );
}

export function projectWithNotes(
  notes: readonly Readonly<{
    id: string;
    start: number;
    duration: number;
    trackId?: Project['tracks'][number]['id'];
  }>[],
): Project {
  const base = createDefaultProject();
  const track = Object.freeze({ ...base.tracks[0]!, midiChannel: 3 });
  return deepFreeze({
    ...base,
    tracks: [track],
    notes: notes.map(({ id, start, duration, trackId }) => {
      const startResult = makeTick(start);
      const durationResult = makeDuration(duration);
      if (!startResult.ok || !durationResult.ok)
        throw new Error('fixture note timing is valid');
      return noteFor(
        base,
        id,
        { two: 0, three: 0 },
        {
          trackId: trackId ?? track.id,
          start: startResult.value,
          duration: durationResult.value,
        },
      );
    }),
  });
}
