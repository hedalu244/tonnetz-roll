import type { MidiInputPort, MidiOutputPort } from '../../src/ports';
import { makeAudioSeconds, ok } from '../../src/core/model';

const ZERO_AUDIO_TIME = makeAudioSeconds(0);
if (!ZERO_AUDIO_TIME.ok) throw new Error('zero is a valid audio time');

export const NOOP_MIDI_INPUT_PORT: MidiInputPort = Object.freeze({
  listDevices: async () => ok(Object.freeze([])),
  connect: async () => ok(undefined),
  audioNow: () => ZERO_AUDIO_TIME.value,
  subscribe: () => () => undefined,
  disconnect: () => undefined,
});

export const NOOP_MIDI_OUTPUT_PORT: MidiOutputPort = Object.freeze({
  listDevices: async () => ok(Object.freeze([])),
  connect: async () => ok(undefined),
  send: () => undefined,
  subscribe: () => () => undefined,
  disconnect: () => undefined,
});
