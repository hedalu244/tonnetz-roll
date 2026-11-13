import { issue, isRecord as record, unknownKeys } from './config-diagnostics';
import { parseOklchValue } from './color-values';
import {
  COLOR_TARGETS,
  parseColorTargets,
  parseThemeOverrides,
  readLeaf,
  RESET_THEME_OVERRIDES,
  targetColorOverflowPath,
} from './appearance-fields';
import type {
  AppearanceTarget,
  AppearancePreferences,
  ConfigIssue,
  PitchClassPalette,
  ThemePreset,
} from './config';

function parseThemePreset(value: unknown): ThemePreset | null {
  return value === 'dark' || value === 'light' ? value : null;
}

function parsePitchClassPalette(value: unknown): PitchClassPalette | null {
  if (!Array.isArray(value) || value.length !== 12) return null;
  const colors = value.map(parseOklchValue);
  if (colors.some((color) => color === null)) return null;
  return Object.freeze(colors) as unknown as PitchClassPalette;
}

export function parseAppearancePreferences(
  defaults: AppearancePreferences,
  input: unknown,
  diagnostics: ConfigIssue[],
): AppearancePreferences {
  if (input === undefined) return defaults;
  if (!record(input)) {
    diagnostics.push(
      issue('appearance', 'InvalidValue', '配色設定が不正です。'),
    );
    return defaults;
  }
  unknownKeys(
    input,
    ['themePreset', 'themeOverrides', 'pitchClassColors', ...COLOR_TARGETS],
    'appearance',
    diagnostics,
  );
  const themePreset = readLeaf(
    input,
    'themePreset',
    defaults.themePreset,
    parseThemePreset,
    'appearance.themePreset',
    'テーマが不正です。',
    diagnostics,
  );
  const pitchClassColors = readLeaf(
    input,
    'pitchClassColors',
    defaults.pitchClassColors,
    parsePitchClassPalette,
    'appearance.pitchClassColors',
    'ピッチクラス色は有効な12色で指定してください。',
    diagnostics,
  );
  const themeOverridesFallback =
    !(RESET_THEME_OVERRIDES in input) && themePreset === defaults.themePreset
      ? defaults.themeOverrides
      : Object.freeze({});
  const targets = parseColorTargets(
    defaults,
    input,
    'appearance',
    'use-fallback',
    diagnostics,
  );
  const appearance: AppearancePreferences = Object.freeze({
    themePreset,
    themeOverrides: parseThemeOverrides(
      themeOverridesFallback,
      input.themeOverrides,
      diagnostics,
    ),
    pitchClassColors,
    ...targets,
  });
  const overflowTargets = new Set<AppearanceTarget>();
  for (const target of COLOR_TARGETS) {
    const overflowPath = targetColorOverflowPath(target, appearance);
    if (overflowPath) {
      diagnostics.push(
        issue(
          'appearance.' + overflowPath,
          'InvalidValue',
          '色変調の結果が有限値の範囲を超えます。',
        ),
      );
      overflowTargets.add(target);
    }
  }
  return Object.freeze({
    ...appearance,
    keyboard: overflowTargets.has('keyboard')
      ? defaults.keyboard
      : targets.keyboard,
    tonnetz: overflowTargets.has('tonnetz')
      ? defaults.tonnetz
      : targets.tonnetz,
    background: overflowTargets.has('background')
      ? defaults.background
      : targets.background,
    notes: overflowTargets.has('notes') ? defaults.notes : targets.notes,
    glow: overflowTargets.has('glow') ? defaults.glow : targets.glow,
  });
}
