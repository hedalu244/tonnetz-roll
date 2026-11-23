import {
  err,
  makeAudioSeconds,
  makeMidiNote,
  makeVelocity,
  ok,
} from '../../core/model';
import type { AudioSeconds } from '../../core/model';
import type {
  AudioClockPort,
  MidiDeviceInfo,
  MidiInputEvent,
  MidiInputPort,
  MidiOutputEvent,
  MidiOutputMessage,
  MidiOutputPort,
  TimedMidiOutputMessage,
} from '../../ports';
import {
  createConnectionOperation,
  createDisconnectionMonitor,
  createMidiAccessManager,
  mapMidiRequestError,
  midiConnectFailedError,
  midiConnectionCancelledError,
  missingMidiDeviceError,
  openMidiPort,
  requestWebMidiAccess,
} from './shared';

const ZERO_AUDIO_TIME: AudioSeconds = (() => {
  const result = makeAudioSeconds(0);
  if (!result.ok) throw new Error('zero is a valid audio time');
  return result.value;
})();

function audioTimeFor(
  clock: AudioClockPort,
  deviceMilliseconds: number,
): AudioSeconds {
  const sample = clock.sampleClock();
  const seconds =
    sample.audioTime + (deviceMilliseconds - sample.deviceMilliseconds) / 1000;
  const result = makeAudioSeconds(
    Number.isFinite(seconds) ? Math.max(0, seconds) : 0,
  );
  return result.ok ? result.value : ZERO_AUDIO_TIME;
}

function deviceMillisecondsFor(
  audioTime: AudioSeconds,
  sample: ReturnType<AudioClockPort['sampleClock']>,
): number {
  return sample.deviceMilliseconds + (audioTime - sample.audioTime) * 1000;
}

export function createWebMidiInputPort(
  clock: AudioClockPort,
  access: () => Promise<MIDIAccess> = requestWebMidiAccess,
  deviceNow: () => number = () => performance.now(),
): MidiInputPort {
  const accessManager = createMidiAccessManager(access);
  const connectionOperation = createConnectionOperation();
  let connectedInput: MIDIInput | null = null;
  let messageListener: ((event: MIDIMessageEvent) => void) | null = null;
  const listeners = new Set<(event: MidiInputEvent) => void>();
  const disconnectionMonitor = createDisconnectionMonitor(
    () => connectedInput?.id ?? null,
    (deviceId) => {
      closeInput();
      publish(Object.freeze({ type: 'disconnected', deviceId }));
    },
  );

  function publish(event: MidiInputEvent): void {
    for (const listener of [...listeners]) listener(event);
  }

  function closeInput(): void {
    const input = connectedInput;
    connectedInput = null;
    if (input === null) return;
    if (messageListener !== null)
      input.removeEventListener('midimessage', messageListener);
    messageListener = null;
    disconnectionMonitor.stop();
    void input.close().catch(() => undefined);
  }

  return {
    async listDevices() {
      try {
        const result = await accessManager.ensure();
        const devices: MidiDeviceInfo[] = [];
        result.inputs.forEach((input) => {
          if (input.state === 'connected')
            devices.push(
              Object.freeze({ id: input.id, name: input.name ?? input.id }),
            );
        });
        return ok(Object.freeze(devices));
      } catch (error) {
        return err(mapMidiRequestError(error, 'input'));
      }
    },
    async connect(deviceId) {
      const operation = connectionOperation.begin();
      const result = accessManager.current();
      if (result === null) return err(missingMidiDeviceError('input'));
      const input = result.inputs.get(deviceId);
      if (input === undefined || input.state !== 'connected')
        return err(missingMidiDeviceError('input'));
      closeInput();
      const opened = await openMidiPort(input, () =>
        connectionOperation.isCurrent(operation),
      );
      if (opened === 'failed') return err(midiConnectFailedError('input'));
      if (opened === 'cancelled')
        return err(midiConnectionCancelledError('input'));
      connectedInput = input;
      disconnectionMonitor.listen(result);
      messageListener = (event) => {
        const bytes = event.data;
        if (bytes === null || bytes.length < 3) return;
        const status = bytes[0];
        const note = makeMidiNote(bytes[1] ?? -1);
        const velocity = bytes[2] ?? -1;
        if (status === undefined || !note.ok) return;
        const kind = status & 0xf0;
        const channel = status & 0x0f;
        if (kind === 0x90 && velocity > 0) {
          const checkedVelocity = makeVelocity(velocity);
          if (!checkedVelocity.ok) return;
          publish(
            Object.freeze({
              type: 'note-on',
              deviceId: input.id,
              channel,
              note: note.value,
              velocity: checkedVelocity.value,
              receivedAt: audioTimeFor(clock, event.timeStamp),
            }),
          );
        } else if (kind === 0x80 || (kind === 0x90 && velocity === 0)) {
          publish(
            Object.freeze({
              type: 'note-off',
              deviceId: input.id,
              channel,
              note: note.value,
              receivedAt: audioTimeFor(clock, event.timeStamp),
            }),
          );
        }
      };
      input.addEventListener('midimessage', messageListener);
      return ok(undefined);
    },
    audioNow() {
      return audioTimeFor(clock, deviceNow());
    },
    subscribe(listener) {
      listeners.add(listener);
      let subscribed = true;
      return () => {
        if (!subscribed) return;
        subscribed = false;
        listeners.delete(listener);
      };
    },
    disconnect() {
      connectionOperation.cancel();
      closeInput();
    },
  };
}

function isIntegerInRange(
  value: number,
  minimum: number,
  maximum: number,
): boolean {
  return Number.isInteger(value) && value >= minimum && value <= maximum;
}

function outputMessageBytes(message: MidiOutputMessage): number[] | null {
  if (!isIntegerInRange(message.channel, 0, 15)) return null;
  const channel = message.channel;
  switch (message.type) {
    case 'note-on':
      if (
        !isIntegerInRange(message.note, 0, 127) ||
        !isIntegerInRange(message.velocity, 1, 127)
      )
        return null;
      return [0x90 | channel, message.note, message.velocity];
    case 'note-off':
      if (!isIntegerInRange(message.note, 0, 127)) return null;
      return [0x80 | channel, message.note, 0];
    case 'control-change':
      if (
        !isIntegerInRange(message.controller, 0, 127) ||
        !isIntegerInRange(message.value, 0, 127)
      )
        return null;
      return [0xb0 | channel, message.controller, message.value];
    case 'program-change':
      if (!isIntegerInRange(message.program, 0, 127)) return null;
      return [0xc0 | channel, message.program];
    case 'pitch-bend':
      if (!isIntegerInRange(message.value, 0, 16383)) return null;
      return [0xe0 | channel, message.value & 0x7f, message.value >> 7];
    default:
      return null;
  }
}

export function createWebMidiOutputPort(
  clock: AudioClockPort,
  access: () => Promise<MIDIAccess> = requestWebMidiAccess,
  deviceNow: () => number = () => performance.now(),
): MidiOutputPort {
  const accessManager = createMidiAccessManager(access);
  const connectionOperation = createConnectionOperation();
  let connectedOutput: MIDIOutput | null = null;
  const listeners = new Set<(event: MidiOutputEvent) => void>();
  const disconnectionMonitor = createDisconnectionMonitor(
    () => connectedOutput?.id ?? null,
    (deviceId) => {
      closeOutput();
      publish(Object.freeze({ type: 'disconnected', deviceId }));
    },
  );

  function publish(event: MidiOutputEvent): void {
    for (const listener of [...listeners]) listener(event);
  }

  function closeOutput(): void {
    const output = connectedOutput;
    connectedOutput = null;
    if (output === null) return;
    disconnectionMonitor.stop();
    void output.close().catch(() => undefined);
  }

  return {
    async listDevices() {
      try {
        const result = await accessManager.ensure();
        const devices: MidiDeviceInfo[] = [];
        result.outputs.forEach((output) => {
          if (output.state === 'connected')
            devices.push(
              Object.freeze({ id: output.id, name: output.name ?? output.id }),
            );
        });
        return ok(Object.freeze(devices));
      } catch (error) {
        return err(mapMidiRequestError(error, 'output'));
      }
    },
    async connect(deviceId) {
      const operation = connectionOperation.begin();
      const result = accessManager.current();
      if (result === null) return err(missingMidiDeviceError('output'));
      const output = result.outputs.get(deviceId);
      if (output === undefined || output.state !== 'connected')
        return err(missingMidiDeviceError('output'));
      closeOutput();
      const opened = await openMidiPort(output, () =>
        connectionOperation.isCurrent(operation),
      );
      if (opened === 'failed') return err(midiConnectFailedError('output'));
      if (opened === 'cancelled')
        return err(midiConnectionCancelledError('output'));
      connectedOutput = output;
      disconnectionMonitor.listen(result);
      return ok(undefined);
    },
    send(messages: readonly TimedMidiOutputMessage[]) {
      const output = connectedOutput;
      if (output === null) return;
      const prepared: Readonly<{
        bytes: number[];
        at: AudioSeconds;
      }>[] = [];
      for (const timedMessage of messages) {
        const bytes = outputMessageBytes(timedMessage.message);
        if (bytes !== null) prepared.push({ bytes, at: timedMessage.at });
      }
      if (prepared.length === 0) return;
      const sample = clock.sampleClock();
      const now = deviceNow();
      for (const message of prepared) {
        const timestamp = deviceMillisecondsFor(message.at, sample);
        try {
          if (timestamp < now) output.send(message.bytes);
          else output.send(message.bytes, timestamp);
        } catch {
          // 接続の確認後、送信前に機器が消える場合がある。
        }
      }
    },
    subscribe(listener) {
      listeners.add(listener);
      let subscribed = true;
      return () => {
        if (!subscribed) return;
        subscribed = false;
        listeners.delete(listener);
      };
    },
    disconnect() {
      connectionOperation.cancel();
      closeOutput();
    },
  };
}
