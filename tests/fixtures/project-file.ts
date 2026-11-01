import { err, ok } from '../../src/core/model';
import type {
  FilePort,
  MidiEncoder,
  ProjectDecoder,
  ProjectEncoder,
} from '../../src/ports';

export const DEFAULT_TEST_FILE_PORT: FilePort = Object.freeze({
  open: async () => ok(null),
  save: async () => ok('cancelled' as const),
});

export const UNUSED_PROJECT_DECODER: ProjectDecoder = () =>
  err({ code: 'InvalidJson', message: 'unused decoder' });

export const UNUSED_PROJECT_ENCODER: ProjectEncoder = () =>
  err({ code: 'EncodeFailed', message: 'unused encoder' });

export const UNUSED_MIDI_ENCODER: MidiEncoder = () =>
  err({
    code: 'UnsupportedPpq',
    message: 'unused MIDI encoder',
    noteIds: [],
  });
