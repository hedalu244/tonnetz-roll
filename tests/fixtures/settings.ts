import { createDefaultAppConfig } from '../../src/composition/defaults';
import { ok } from '../../src/core/model';
import type { ConfigStoragePort } from '../../src/ports';

export const DEFAULT_APP_CONFIG = createDefaultAppConfig();

export const NOOP_CONFIG_STORAGE: ConfigStoragePort = Object.freeze({
  read: async () => ok(undefined),
  write: async () => ok(undefined),
});
