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
  MidiDeviceError,
  MidiDeviceInfo,
  MidiInputEvent,
  MidiInputPort,
} from '../../ports';

const ZERO_AUDIO_TIME: AudioSeconds = (() => {
  const result = makeAudioSeconds(0);
  if (!result.ok) throw new Error('zero is a valid audio time');
  return result.value;
})();

function deviceError(
  code: MidiDeviceError['code'],
  message: string,
): MidiDeviceError {
  return Object.freeze({ code, message });
}

function accessRequest(): Promise<MIDIAccess> {
  if (
    typeof navigator === 'undefined' ||
    navigator.requestMIDIAccess === undefined
  )
    return Promise.reject(new Error('Unsupported'));
  return navigator.requestMIDIAccess();
}

export function createWebMidiInputPort(
  clock: AudioClockPort,
  access: () => Promise<MIDIAccess> = accessRequest,
  deviceNow: () => number = () => performance.now(),
): MidiInputPort {
  let midiAccess: MIDIAccess | null = null;
  let accessPromise: Promise<MIDIAccess> | null = null;
  let connectedInput: MIDIInput | null = null;
  let messageListener: ((event: MIDIMessageEvent) => void) | null = null;
  let stateChangeListener: ((event: MIDIConnectionEvent) => void) | null = null;
  let connectionOperation = 0;
  const listeners = new Set<(event: MidiInputEvent) => void>();

  function audioTimeFor(deviceMilliseconds: number): AudioSeconds {
    const sample = clock.sampleClock();
    const seconds =
      sample.audioTime +
      (deviceMilliseconds - sample.deviceMilliseconds) / 1000;
    const result = makeAudioSeconds(
      Number.isFinite(seconds) ? Math.max(0, seconds) : 0,
    );
    return result.ok ? result.value : ZERO_AUDIO_TIME;
  }

  function publish(event: MidiInputEvent): void {
    for (const listener of [...listeners]) listener(event);
  }

  async function ensureAccess(): Promise<MIDIAccess> {
    if (midiAccess !== null) return midiAccess;
    if (accessPromise === null) {
      accessPromise = access()
        .then((result) => {
          midiAccess = result;
          return result;
        })
        .catch((error: unknown) => {
          accessPromise = null;
          throw error;
        });
    }
    return accessPromise;
  }

  function listenForDisconnection(accessResult: MIDIAccess): void {
    if (stateChangeListener !== null) return;
    stateChangeListener = (event) => {
      const port = event.port;
      if (
        connectedInput !== null &&
        port?.id === connectedInput.id &&
        port.state === 'disconnected'
      ) {
        const deviceId = connectedInput.id;
        closeInput();
        publish(Object.freeze({ type: 'disconnected', deviceId }));
      }
    };
    accessResult.addEventListener('statechange', stateChangeListener);
  }

  function stopListeningForDisconnection(): void {
    if (midiAccess !== null && stateChangeListener !== null)
      midiAccess.removeEventListener('statechange', stateChangeListener);
    stateChangeListener = null;
  }

  function closeInput(): void {
    const input = connectedInput;
    connectedInput = null;
    if (input === null) return;
    if (messageListener !== null)
      input.removeEventListener('midimessage', messageListener);
    messageListener = null;
    stopListeningForDisconnection();
    void input.close().catch(() => undefined);
  }

  function mapRequestError(error: unknown): MidiDeviceError {
    if (error instanceof Error && error.message === 'Unsupported')
      return deviceError(
        'Unsupported',
        'この環境ではMIDI入力を利用できません。',
      );
    if (
      typeof error === 'object' &&
      error !== null &&
      'name' in error &&
      error.name === 'NotAllowedError'
    ) {
      return deviceError(
        'PermissionDenied',
        'MIDI入力の使用が許可されませんでした。',
      );
    }
    return deviceError('ConnectFailed', 'MIDI入力に接続できませんでした。');
  }

  return {
    async listDevices() {
      try {
        const result = await ensureAccess();
        const devices: MidiDeviceInfo[] = [];
        result.inputs.forEach((input) => {
          if (input.state === 'connected')
            devices.push(
              Object.freeze({ id: input.id, name: input.name ?? input.id }),
            );
        });
        return ok(Object.freeze(devices));
      } catch (error) {
        return err(mapRequestError(error));
      }
    },
    async connect(deviceId) {
      const operation = ++connectionOperation;
      const result = midiAccess;
      if (result === null)
        return err(deviceError('DeviceNotFound', 'MIDI機器が見つかりません。'));
      const input = result.inputs.get(deviceId);
      if (input === undefined || input.state !== 'connected')
        return err(deviceError('DeviceNotFound', 'MIDI機器が見つかりません。'));
      closeInput();
      try {
        await input.open();
      } catch {
        return err(
          deviceError('ConnectFailed', 'MIDI機器に接続できませんでした。'),
        );
      }
      if (operation !== connectionOperation) {
        void input.close().catch(() => undefined);
        return err(
          deviceError('ConnectFailed', 'MIDI接続が取り消されました。'),
        );
      }
      connectedInput = input;
      listenForDisconnection(result);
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
              receivedAt: audioTimeFor(event.timeStamp),
            }),
          );
        } else if (kind === 0x80 || (kind === 0x90 && velocity === 0)) {
          publish(
            Object.freeze({
              type: 'note-off',
              deviceId: input.id,
              channel,
              note: note.value,
              receivedAt: audioTimeFor(event.timeStamp),
            }),
          );
        }
      };
      input.addEventListener('midimessage', messageListener);
      return ok(undefined);
    },
    audioNow() {
      return audioTimeFor(deviceNow());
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
      connectionOperation += 1;
      closeInput();
    },
  };
}
