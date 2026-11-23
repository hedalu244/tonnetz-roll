import { describe, expect, test } from 'vitest';
import { createWebMidiOutputPort } from '../../src/adapters/web-midi';
import {
  makeAudioSeconds,
  makeMidiNote,
  makeVelocity,
} from '../../src/core/model';
import type { AudioSeconds } from '../../src/core/model';
import type {
  AudioClockPort,
  MidiOutputEvent,
  MidiOutputPort,
  TimedMidiOutputMessage,
} from '../../src/ports';
import { deepFreeze } from '../fixtures/project';

type SentMessage = Readonly<{
  bytes: readonly number[];
  timestamp: number | null;
}>;

class FakeOutput extends EventTarget {
  state: MIDIPortDeviceState = 'connected';
  readonly sent: SentMessage[] = [];
  readonly throwOnSendCalls = new Set<number>();
  openResult: Promise<this> | null = null;
  private sendCalls = 0;

  constructor(
    readonly id: string,
    readonly name: string | null = id,
  ) {
    super();
  }

  async open(): Promise<this> {
    return this.openResult ?? this;
  }

  async close(): Promise<this> {
    return this;
  }

  send(data: number[] | Uint8Array, timestamp?: number): void {
    this.sendCalls += 1;
    if (this.throwOnSendCalls.has(this.sendCalls))
      throw new Error('device disappeared');
    this.sent.push({ bytes: [...data], timestamp: timestamp ?? null });
  }
}

function fakeAccess(outputs: readonly FakeOutput[]): MIDIAccess {
  const outputMap = {
    get: (id: string) => outputs.find((output) => output.id === id),
    forEach: (
      callback: (value: MIDIOutput, key: string, parent: MIDIOutputMap) => void,
    ) => {
      for (const output of outputs)
        callback(
          output as unknown as MIDIOutput,
          output.id,
          outputMap as unknown as MIDIOutputMap,
        );
    },
  };
  return Object.assign(new EventTarget(), {
    outputs: outputMap,
  }) as unknown as MIDIAccess;
}

function publishStateChange(access: MIDIAccess, output: FakeOutput): void {
  output.state = 'disconnected';
  const event = new Event('statechange') as MIDIConnectionEvent;
  Object.defineProperty(event, 'port', {
    value: output as unknown as MIDIPort,
  });
  access.dispatchEvent(event);
}

function audioTime(seconds: number): AudioSeconds {
  const result = makeAudioSeconds(seconds);
  if (!result.ok) throw new Error('audio time fixture must be valid');
  return result.value;
}

function midiNote(note: number) {
  const result = makeMidiNote(note);
  if (!result.ok) throw new Error('MIDI note fixture must be valid');
  return result.value;
}

function velocity(value: number) {
  const result = makeVelocity(value);
  if (!result.ok) throw new Error('velocity fixture must be valid');
  return result.value;
}

function clock(
  audioSeconds = 2,
  deviceMilliseconds = 5000,
  onSample: () => void = () => undefined,
): AudioClockPort {
  return {
    sampleClock() {
      onSample();
      return Object.freeze({
        audioTime: audioTime(audioSeconds),
        deviceMilliseconds,
      });
    },
  };
}

async function connectedPort(
  outputs: readonly FakeOutput[],
  audioClock: AudioClockPort = clock(),
  deviceNow: () => number = () => 0,
): Promise<MidiOutputPort> {
  const port = createWebMidiOutputPort(
    audioClock,
    async () => fakeAccess(outputs),
    deviceNow,
  );
  const listed = await port.listDevices();
  expect(listed.ok).toBe(true);
  const connected = await port.connect(outputs[0]?.id ?? 'missing');
  expect(connected.ok).toBe(true);
  return port;
}

describe('C11 Web MIDI output port', () => {
  test('requests permission only when listing and lists connected outputs', async () => {
    const connected = new FakeOutput('out-1', 'Synth');
    const disconnected = new FakeOutput('out-2', 'Unavailable');
    disconnected.state = 'disconnected';
    let requests = 0;
    const access = fakeAccess([connected, disconnected]);
    const port = createWebMidiOutputPort(clock(), async () => {
      requests += 1;
      return access;
    });

    expect(requests).toBe(0);
    expect(await port.connect('out-1')).toMatchObject({
      ok: false,
      error: { code: 'DeviceNotFound' },
    });
    const devices = await port.listDevices();

    expect(requests).toBe(1);
    expect(devices).toEqual({
      ok: true,
      value: [{ id: 'out-1', name: 'Synth' }],
    });
  });

  test('reports unsupported Web MIDI and denied permission', async () => {
    const unsupported = createWebMidiOutputPort(clock(), async () =>
      Promise.reject(new Error('Unsupported')),
    );
    const deniedError = Object.assign(new Error('blocked'), {
      name: 'NotAllowedError',
    });
    const denied = createWebMidiOutputPort(clock(), async () =>
      Promise.reject(deniedError),
    );

    expect(await unsupported.listDevices()).toMatchObject({
      ok: false,
      error: {
        code: 'Unsupported',
        message: 'この環境ではMIDI出力を利用できません。',
      },
    });
    expect(await denied.listDevices()).toMatchObject({
      ok: false,
      error: {
        code: 'PermissionDenied',
        message: 'MIDI出力の使用が許可されませんでした。',
      },
    });
  });

  test('encodes note, controller, program, and pitch-bend messages', async () => {
    const output = new FakeOutput('out-1');
    const port = await connectedPort([output]);
    const messages: readonly TimedMidiOutputMessage[] = deepFreeze([
      {
        at: audioTime(2),
        message: {
          type: 'note-on',
          channel: 0,
          note: midiNote(60),
          velocity: velocity(100),
        },
      },
      {
        at: audioTime(2),
        message: { type: 'note-off', channel: 15, note: midiNote(61) },
      },
      {
        at: audioTime(2),
        message: {
          type: 'control-change',
          channel: 0,
          controller: 7,
          value: 127,
        },
      },
      {
        at: audioTime(2),
        message: { type: 'program-change', channel: 15, program: 9 },
      },
      ...[0, 8192, 16383].map((value) => ({
        at: audioTime(2),
        message: { type: 'pitch-bend' as const, channel: 15, value },
      })),
    ]);

    port.send(messages);

    expect(output.sent.map(({ bytes }) => bytes)).toEqual([
      [0x90, 60, 100],
      [0x8f, 61, 0],
      [0xb0, 7, 127],
      [0xcf, 9],
      [0xef, 0, 0],
      [0xef, 0, 64],
      [0xef, 127, 127],
    ]);
    port.disconnect();
  });

  test('converts audio times using one fresh clock sample per send call', async () => {
    const output = new FakeOutput('out-1');
    let samples = 0;
    const port = await connectedPort(
      [output],
      clock(2, 5000, () => {
        samples += 1;
      }),
      () => 5100,
    );
    samples = 0;
    const messages: readonly TimedMidiOutputMessage[] = deepFreeze([
      {
        at: audioTime(2.25),
        message: { type: 'program-change', channel: 0, program: 1 },
      },
      {
        at: audioTime(1.5),
        message: { type: 'program-change', channel: 0, program: 2 },
      },
    ]);

    port.send(messages);

    expect(samples).toBe(1);
    expect(output.sent).toEqual([
      { bytes: [0xc0, 1], timestamp: 5250 },
      { bytes: [0xc0, 2], timestamp: null },
    ]);
    port.disconnect();
  });

  test('drops out-of-range messages and still sends valid messages', async () => {
    const output = new FakeOutput('out-1');
    const port = await connectedPort([output]);
    const messages: readonly TimedMidiOutputMessage[] = deepFreeze([
      {
        at: audioTime(2),
        message: { type: 'program-change', channel: 16, program: 1 },
      },
      {
        at: audioTime(2),
        message: {
          type: 'control-change',
          channel: 0,
          controller: 128,
          value: 0,
        },
      },
      {
        at: audioTime(2),
        message: {
          type: 'control-change',
          channel: 0,
          controller: 1,
          value: 128,
        },
      },
      {
        at: audioTime(2),
        message: { type: 'pitch-bend', channel: 0, value: 16384 },
      },
      {
        at: audioTime(2),
        message: { type: 'program-change', channel: 0, program: 1 },
      },
    ]);

    port.send(messages);

    expect(output.sent).toEqual([{ bytes: [0xc0, 1], timestamp: 5000 }]);
    port.disconnect();
  });

  test('does not send while disconnected and reports device disconnection', async () => {
    const output = new FakeOutput('out-1');
    const access = fakeAccess([output]);
    const port = createWebMidiOutputPort(clock(), async () => access);
    const messages: readonly TimedMidiOutputMessage[] = deepFreeze([
      {
        at: audioTime(2),
        message: { type: 'program-change', channel: 0, program: 1 },
      },
    ]);

    port.send(messages);
    await port.listDevices();
    await port.connect(output.id);
    port.disconnect();
    port.send(messages);
    await port.connect(output.id);
    const events: MidiOutputEvent[] = [];
    port.subscribe((event) => events.push(event));
    publishStateChange(access, output);
    port.send(messages);

    expect(output.sent).toEqual([]);
    expect(events).toEqual([{ type: 'disconnected', deviceId: 'out-1' }]);
  });

  test('cancels a pending connection when another output is selected', async () => {
    const first = new FakeOutput('out-1');
    const second = new FakeOutput('out-2');
    let finishFirstOpen!: (output: FakeOutput) => void;
    first.openResult = new Promise<FakeOutput>((resolve) => {
      finishFirstOpen = resolve;
    });
    const port = createWebMidiOutputPort(clock(), async () =>
      fakeAccess([first, second]),
    );
    await port.listDevices();
    const firstConnection = port.connect(first.id);
    expect((await port.connect(second.id)).ok).toBe(true);
    finishFirstOpen(first);

    expect(await firstConnection).toMatchObject({
      ok: false,
      error: {
        code: 'ConnectFailed',
        message: 'MIDI出力接続が取り消されました。',
      },
    });
    const messages: readonly TimedMidiOutputMessage[] = deepFreeze([
      {
        at: audioTime(2),
        message: { type: 'program-change', channel: 0, program: 1 },
      },
    ]);
    port.send(messages);

    expect(first.sent).toEqual([]);
    expect(second.sent).toEqual([{ bytes: [0xc0, 1], timestamp: 5000 }]);
    port.disconnect();
  });

  test('continues after MIDIOutput.send throws', async () => {
    const output = new FakeOutput('out-1');
    output.throwOnSendCalls.add(1);
    const port = await connectedPort([output]);
    const messages: readonly TimedMidiOutputMessage[] = deepFreeze([
      {
        at: audioTime(2),
        message: { type: 'program-change', channel: 0, program: 1 },
      },
      {
        at: audioTime(2),
        message: { type: 'program-change', channel: 0, program: 2 },
      },
    ]);

    expect(() => port.send(messages)).not.toThrow();
    expect(output.sent).toEqual([{ bytes: [0xc0, 2], timestamp: 5000 }]);
    port.disconnect();
  });
});
