import type { MidiInputPort } from '../../src/ports';
import { ok } from '../../src/core/model';

export const NOOP_MIDI_INPUT_PORT: MidiInputPort = Object.freeze({
  listDevices: async () => ok(Object.freeze([])),
  connect: async () => ok(undefined),
  subscribe: () => () => undefined,
  disconnect: () => undefined,
});
