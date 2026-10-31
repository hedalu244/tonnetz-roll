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
};
