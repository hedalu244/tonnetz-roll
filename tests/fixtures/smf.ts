import { writeMidi } from 'midi-file';
import type { MidiData, MidiEvent } from 'midi-file';

export type SmfHeaderOptions = Readonly<{
  format?: 0 | 1 | 2;
  ppq?: number;
  smpte?: Readonly<{
    framesPerSecond: 24 | 25 | 26 | 29 | 30;
    ticksPerFrame: number;
  }>;
}>;

export type RmidChunk = Readonly<{ id: string; data: Uint8Array }>;

export function smfTrack(...events: MidiEvent[]): MidiEvent[] {
  return [...events, { deltaTime: 0, type: 'endOfTrack' }];
}

export function smfBytes(
  tracks: readonly (readonly MidiEvent[])[],
  options: SmfHeaderOptions = {},
): Uint8Array {
  const header: MidiData['header'] = {
    format: options.format ?? (tracks.length === 1 ? 0 : 1),
    numTracks: tracks.length,
    ...(options.smpte === undefined
      ? { ticksPerBeat: options.ppq ?? 480 }
      : options.smpte),
  };
  const data: MidiData = { header, tracks: tracks.map((track) => [...track]) };
  return new Uint8Array(writeMidi(data));
}

export function rmidBytes(chunks: readonly RmidChunk[]): Uint8Array {
  const size = chunks.reduce(
    (total, chunk) => total + 8 + chunk.data.length + (chunk.data.length % 2),
    4,
  );
  const bytes = new Uint8Array(8 + size);
  bytes.set([0x52, 0x49, 0x46, 0x46], 0);
  writeUint32Le(bytes, 4, size);
  bytes.set([0x52, 0x4d, 0x49, 0x44], 8);

  let offset = 12;
  for (const chunk of chunks) {
    for (let index = 0; index < 4; index += 1) {
      bytes[offset + index] = chunk.id.charCodeAt(index);
    }
    writeUint32Le(bytes, offset + 4, chunk.data.length);
    bytes.set(chunk.data, offset + 8);
    offset += 8 + chunk.data.length + (chunk.data.length % 2);
  }
  return bytes;
}

function writeUint32Le(bytes: Uint8Array, offset: number, value: number): void {
  bytes[offset] = value & 0xff;
  bytes[offset + 1] = (value >>> 8) & 0xff;
  bytes[offset + 2] = (value >>> 16) & 0xff;
  bytes[offset + 3] = (value >>> 24) & 0xff;
}

export const smfEvent = {
  trackName(deltaTime: number, text: string): MidiEvent {
    return { deltaTime, type: 'trackName', text };
  },
  noteOn(
    deltaTime: number,
    channel: number,
    noteNumber: number,
    velocity: number,
  ): MidiEvent {
    return { deltaTime, type: 'noteOn', channel, noteNumber, velocity };
  },
  noteOff(
    deltaTime: number,
    channel: number,
    noteNumber: number,
    velocity = 0,
  ): MidiEvent {
    return { deltaTime, type: 'noteOff', channel, noteNumber, velocity };
  },
  tempo(deltaTime: number, microsecondsPerBeat: number): MidiEvent {
    return { deltaTime, type: 'setTempo', microsecondsPerBeat };
  },
  meter(deltaTime: number, numerator: number, denominator: number): MidiEvent {
    return {
      deltaTime,
      type: 'timeSignature',
      numerator,
      denominator,
      metronome: 24,
      thirtyseconds: 8,
    };
  },
  keySignature(deltaTime: number, key: number, scale: number): MidiEvent {
    return { deltaTime, type: 'keySignature', key, scale };
  },
};
