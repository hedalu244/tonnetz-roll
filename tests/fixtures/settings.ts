import {
  createDefaultAppConfig,
  createThemePresets,
} from '../../src/composition/defaults';
import { resolveAppearance } from '../../src/application/config';
import { ok } from '../../src/core/model';
import type { ConfigStoragePort } from '../../src/ports';

export const DEFAULT_APP_CONFIG = createDefaultAppConfig();
export const DEFAULT_THEME_PRESETS = createThemePresets();
export const DEFAULT_RESOLVED_APPEARANCE = resolveAppearance(
  DEFAULT_APP_CONFIG.appearance,
  DEFAULT_THEME_PRESETS,
);

export const NOOP_CONFIG_STORAGE: ConfigStoragePort = Object.freeze({
  read: async () => ok(undefined),
  write: async () => ok(undefined),
});

export class FakeConfigStorage implements ConfigStoragePort {
  readonly writes: unknown[] = [];
  result: Awaited<ReturnType<ConfigStoragePort['write']>> = ok(undefined);

  async read() {
    return ok(undefined);
  }

  async write(config: unknown) {
    this.writes.push(config);
    return this.result;
  }
}

export async function flushConfigWrites(): Promise<void> {
  for (let index = 0; index < 20; index += 1) await Promise.resolve();
}
