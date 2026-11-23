import type { MidiDeviceError } from '../../ports';

export type MidiDirection = 'input' | 'output';

export function requestWebMidiAccess(): Promise<MIDIAccess> {
  if (
    typeof navigator === 'undefined' ||
    navigator.requestMIDIAccess === undefined
  )
    return Promise.reject(new Error('Unsupported'));
  return navigator.requestMIDIAccess();
}

export function createMidiAccessManager(
  request: () => Promise<MIDIAccess>,
): Readonly<{
  current(): MIDIAccess | null;
  ensure(): Promise<MIDIAccess>;
}> {
  let midiAccess: MIDIAccess | null = null;
  let accessPromise: Promise<MIDIAccess> | null = null;

  return {
    current() {
      return midiAccess;
    },
    async ensure() {
      if (midiAccess !== null) return midiAccess;
      if (accessPromise === null) {
        accessPromise = request()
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
    },
  };
}

export function midiDeviceError(
  code: MidiDeviceError['code'],
  message: string,
): MidiDeviceError {
  return Object.freeze({ code, message });
}

export function mapMidiRequestError(
  error: unknown,
  direction: MidiDirection,
): MidiDeviceError {
  const label = direction === 'input' ? '入力' : '出力';
  if (error instanceof Error && error.message === 'Unsupported')
    return midiDeviceError(
      'Unsupported',
      `この環境ではMIDI${label}を利用できません。`,
    );
  if (
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    error.name === 'NotAllowedError'
  )
    return midiDeviceError(
      'PermissionDenied',
      `MIDI${label}の使用が許可されませんでした。`,
    );
  return midiDeviceError(
    'ConnectFailed',
    `MIDI${label}に接続できませんでした。`,
  );
}

export function missingMidiDeviceError(
  direction: MidiDirection,
): MidiDeviceError {
  const deviceLabel = direction === 'input' ? 'MIDI機器' : 'MIDI出力機器';
  return midiDeviceError('DeviceNotFound', `${deviceLabel}が見つかりません。`);
}

export function midiConnectFailedError(
  direction: MidiDirection,
): MidiDeviceError {
  const deviceLabel = direction === 'input' ? 'MIDI機器' : 'MIDI出力機器';
  return midiDeviceError(
    'ConnectFailed',
    `${deviceLabel}に接続できませんでした。`,
  );
}

export function midiConnectionCancelledError(
  direction: MidiDirection,
): MidiDeviceError {
  const connectionLabel = direction === 'input' ? 'MIDI接続' : 'MIDI出力接続';
  return midiDeviceError(
    'ConnectFailed',
    `${connectionLabel}が取り消されました。`,
  );
}

export function createConnectionOperation(): Readonly<{
  begin(): number;
  cancel(): void;
  isCurrent(operation: number): boolean;
}> {
  let operation = 0;
  return {
    begin() {
      operation += 1;
      return operation;
    },
    cancel() {
      operation += 1;
    },
    isCurrent(candidate) {
      return candidate === operation;
    },
  };
}

export async function openMidiPort(
  port: MIDIPort,
  isCurrent: () => boolean,
): Promise<'opened' | 'failed' | 'cancelled'> {
  try {
    await port.open();
  } catch {
    return 'failed';
  }
  if (!isCurrent()) {
    void port.close().catch(() => undefined);
    return 'cancelled';
  }
  return 'opened';
}

export function createDisconnectionMonitor(
  getConnectedDeviceId: () => string | null,
  onDisconnected: (deviceId: string) => void,
): Readonly<{
  listen(access: MIDIAccess): void;
  stop(): void;
}> {
  let listeningAccess: MIDIAccess | null = null;
  let stateChangeListener: ((event: MIDIConnectionEvent) => void) | null = null;

  return {
    listen(access) {
      if (stateChangeListener !== null) return;
      listeningAccess = access;
      stateChangeListener = (event) => {
        const port = event.port;
        const connectedDeviceId = getConnectedDeviceId();
        if (
          connectedDeviceId !== null &&
          port?.id === connectedDeviceId &&
          port.state === 'disconnected'
        )
          onDisconnected(connectedDeviceId);
      };
      access.addEventListener('statechange', stateChangeListener);
    },
    stop() {
      if (listeningAccess !== null && stateChangeListener !== null)
        listeningAccess.removeEventListener('statechange', stateChangeListener);
      listeningAccess = null;
      stateChangeListener = null;
    },
  };
}
