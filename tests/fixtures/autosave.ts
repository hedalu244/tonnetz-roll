import { ok } from '../../src/core/model';
import type { AutosavePort } from '../../src/ports';
import { DEFAULT_AUTOSAVE_DELAY_MS } from '../../src/composition/defaults';

export const NOOP_AUTOSAVE_PORT: AutosavePort = Object.freeze({
  read: async () => ok(null),
  write: async () => ok(undefined),
  clear: async () => ok(undefined),
});

export const TEST_AUTOSAVE_DELAY_MS = DEFAULT_AUTOSAVE_DELAY_MS;
