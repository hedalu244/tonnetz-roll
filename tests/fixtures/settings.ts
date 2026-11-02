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
