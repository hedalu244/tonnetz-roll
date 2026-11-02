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
import type { MidiInputEvent } from '../../src/ports';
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

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('C11 Web MIDI input port', () => {
  test('requests permission only when devices are listed and normalizes note messages', async () => {
    const { access, input } = fakeAccess();
    let requests = 0;
    const port = createWebMidiInputPort(async () => {
      requests += 1;
      return access;
    });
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
        receivedAt: 321,
      },
      {
        type: 'note-off',
        deviceId: 'input-1',
        channel: 15,
        note: 60,
        receivedAt: 322,
      },
      {
        type: 'note-off',
        deviceId: 'input-1',
        channel: 15,
        note: 60,
        receivedAt: 323,
      },
    ]);
    expect(stepCommit).toMatchObject({ command: { type: 'insert-notes' } });
    port.disconnect();
  });

  test('returns Unsupported when requestMIDIAccess is unavailable', async () => {
    vi.stubGlobal('navigator', {});
    const result = await createWebMidiInputPort().listDevices();

    expect(result).toMatchObject({ ok: false, error: { code: 'Unsupported' } });
  });

  test('reports denied permission as PermissionDenied', async () => {
    const denied = Object.assign(new Error('blocked'), {
      name: 'NotAllowedError',
    });
    const port = createWebMidiInputPort(async () => Promise.reject(denied));

    expect(await port.listDevices()).toMatchObject({
      ok: false,
      error: { code: 'PermissionDenied' },
    });
  });

  test('emits disconnection for the active input and stops forwarding bytes', async () => {
    const { access, input } = fakeAccess();
    const port = createWebMidiInputPort(async () => access);
    const received: MidiInputEvent[] = [];
    port.subscribe((event) => received.push(event));
    await port.listDevices();
    await port.connect('input-1');
    publishStateChange(access, input);
    input.send([0x90, 60, 90]);

    expect(received).toEqual([{ type: 'disconnected', deviceId: 'input-1' }]);
  });
});
