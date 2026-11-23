import { afterEach, describe, expect, test, vi } from 'vitest';
import { createWebMidiInputPort } from '../../src/adapters/web-midi';
import {
  emptyStepInputState,
  reduceStepInput,
} from '../../src/application/interaction';
import type {
  StepInputContext,
  StepInputTransition,
} from '../../src/application/interaction';
import {
  createDefaultProject,
  createDefaultSession,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { makeNoteId } from '../../src/core/model';
import type { Tick } from '../../src/core/model';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import type { AudioClockPort, MidiInputEvent } from '../../src/ports';
import { makeAudioSeconds } from '../../src/core/model';
import type { AudioSeconds } from '../../src/core/model';
import { deepFreeze } from '../fixtures/project';

class FakeInput extends EventTarget {
  state: MIDIPortDeviceState = 'connected';
  readonly id = 'input-1';
  readonly name = 'Fake Keyboard';

  async open(): Promise<this> {
    return this;
  }

  async close(): Promise<this> {
    return this;
  }

  send(bytes: readonly number[], receivedAt = 125): void {
    const event = new Event('midimessage') as MIDIMessageEvent;
    Object.defineProperties(event, {
      data: { value: new Uint8Array(bytes) },
      timeStamp: { value: receivedAt },
    });
    this.dispatchEvent(event);
  }
}

function fakeAccess(input = new FakeInput()): Readonly<{
  access: MIDIAccess;
  input: FakeInput;
}> {
  const inputs = {
    get: (id: string) => (id === input.id ? input : undefined),
    forEach: (
      callback: (value: MIDIInput, key: string, parent: MIDIInputMap) => void,
    ) => {
      callback(
        input as unknown as MIDIInput,
        input.id,
        inputs as unknown as MIDIInputMap,
      );
    },
  };
  const access = Object.assign(new EventTarget(), {
    inputs,
  }) as unknown as MIDIAccess;
  return { access, input };
}

function publishStateChange(access: MIDIAccess, input: FakeInput): void {
  input.state = 'disconnected';
  const event = new Event('statechange') as MIDIConnectionEvent;
  Object.defineProperty(event, 'port', { value: input as unknown as MIDIPort });
  access.dispatchEvent(event);
}

function audioTime(seconds: number): AudioSeconds {
  const result = makeAudioSeconds(seconds);
  if (!result.ok) throw new Error('audio time fixture is invalid');
  return result.value;
}

function clock(
  samples: readonly Readonly<{
    audioTime: number;
    deviceMilliseconds: number;
  }>[],
): AudioClockPort {
  const frozenSamples = deepFreeze(samples);
  let index = 0;
  return {
    sampleClock() {
      const sample = frozenSamples[index];
      index += 1;
      if (sample === undefined) throw new Error('unexpected clock sample');
      return Object.freeze({
        ...sample,
        audioTime: audioTime(sample.audioTime),
      });
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('C11 Web MIDI input port', () => {
  test('requests permission only when devices are listed and normalizes note messages', async () => {
    const { access, input } = fakeAccess();
    let requests = 0;
    let clockCalls = 0;
    const sampleClock = clock([
      { audioTime: 1, deviceMilliseconds: 320 },
      { audioTime: 2, deviceMilliseconds: 321 },
      { audioTime: 3, deviceMilliseconds: 322 },
    ]);
    const inputClock: AudioClockPort = {
      sampleClock() {
        clockCalls += 1;
        return sampleClock.sampleClock();
      },
    };
    const port = createWebMidiInputPort(
      inputClock,
      async () => {
        requests += 1;
        return access;
      },
      () => 4000,
    );
    const received: MidiInputEvent[] = [];
    const project = createDefaultProject();
    const noteId = makeNoteId('velocity-zero-note');
    if (!noteId.ok) throw new Error('fixture note id must be valid');
    const context: StepInputContext = deepFreeze({
      head: 0 as Tick,
      headAfterInsert: 'drag-start',
      trackId: project.tracks[0]!.id,
      grid: gridMap(project, createDefaultSession(project).grid),
      space: project.space,
      projection: {
        basisId: project.space.basis.id,
        horizontalForm: [1, 0] as const,
      },
      midiReference: DEFAULT_MIDI_REFERENCE,
      ids: [noteId.value],
    });
    let stepState = emptyStepInputState();
    let stepCommit: StepInputTransition['commit'] = null;
    port.subscribe((event) => {
      received.push(event);
      const transition = reduceStepInput(stepState, event, context);
      stepState = transition.state;
      if (transition.commit !== null) stepCommit = transition.commit;
    });

    expect(requests).toBe(0);
    const devices = await port.listDevices();
    expect(requests).toBe(1);
    expect(devices).toEqual({
      ok: true,
      value: [{ id: 'input-1', name: 'Fake Keyboard' }],
    });
    const connected = await port.connect('input-1');
    expect(connected.ok).toBe(true);
    input.send([0x9f, 60, 96], 321);
    input.send([0x9f, 60, 0], 322);
    input.send([0x8f, 60, 10], 323);
    input.send([0xaf, 60, 100], 324);

    expect(received).toEqual([
      {
        type: 'note-on',
        deviceId: 'input-1',
        channel: 15,
        note: 60,
        velocity: 96,
        receivedAt: audioTime(1.001),
      },
      {
        type: 'note-off',
        deviceId: 'input-1',
        channel: 15,
        note: 60,
        receivedAt: audioTime(2.001),
      },
      {
        type: 'note-off',
        deviceId: 'input-1',
        channel: 15,
        note: 60,
        receivedAt: audioTime(3.001),
      },
    ]);
    expect(clockCalls).toBe(3);
    expect(stepCommit).toMatchObject({ command: { type: 'insert-notes' } });
    port.disconnect();
  });

  test('returns Unsupported when requestMIDIAccess is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    const result = await createWebMidiInputPort(clock([])).listDevices();

    expect(result).toMatchObject({ ok: false, error: { code: 'Unsupported' } });
  });

  test('reports denied permission as PermissionDenied', async () => {
    const denied = Object.assign(new Error('blocked'), {
      name: 'NotAllowedError',
    });
    const port = createWebMidiInputPort(clock([]), async () =>
      Promise.reject(denied),
    );

    expect(await port.listDevices()).toMatchObject({
      ok: false,
      error: { code: 'PermissionDenied' },
    });
  });

  test('emits disconnection for the active input and stops forwarding bytes', async () => {
    const { access, input } = fakeAccess();
    const port = createWebMidiInputPort(clock([]), async () => access);
    const received: MidiInputEvent[] = [];
    port.subscribe((event) => received.push(event));
    await port.listDevices();
    await port.connect('input-1');
    publishStateChange(access, input);
    input.send([0x90, 60, 90]);

    expect(received).toEqual([{ type: 'disconnected', deviceId: 'input-1' }]);
  });

  test('maps audioNow through a fresh sample without requesting MIDI permission', () => {
    let requests = 0;
    let samples = 0;
    const inputClock: AudioClockPort = {
      sampleClock() {
        samples += 1;
        return Object.freeze({
          audioTime: audioTime(samples === 1 ? 5 : 7),
          deviceMilliseconds: samples === 1 ? 1000 : 2000,
        });
      },
    };
    const port = createWebMidiInputPort(
      inputClock,
      async () => {
        requests += 1;
        return fakeAccess().access;
      },
      () => 1500,
    );

    expect(port.audioNow()).toBe(audioTime(5.5));
    expect(port.audioNow()).toBe(audioTime(6.5));
    expect(samples).toBe(2);
    expect(requests).toBe(0);
  });

  test('clamps a converted receive time below zero to zero', async () => {
    const { access, input } = fakeAccess();
    const port = createWebMidiInputPort(
      clock([{ audioTime: 0.25, deviceMilliseconds: 2000 }]),
      async () => access,
    );
    const received: MidiInputEvent[] = [];
    port.subscribe((event) => received.push(event));
    await port.listDevices();
    await port.connect('input-1');
    input.send([0x90, 60, 96], 1000);

    expect(received).toEqual([
      {
        type: 'note-on',
        deviceId: 'input-1',
        channel: 0,
        note: 60,
        velocity: 96,
        receivedAt: audioTime(0),
      },
    ]);
    port.disconnect();
  });
});
