import type {
  AppearanceTarget,
  AppearancePreferences,
  OklchValue,
  PitchClassPalette,
  ResolvedAppearance,
  ThemeColorToken,
  ThemeConfig,
  ThemeOverrides,
  ThemePresets,
  TrackPalette,
  PartColors,
} from './config';
import { cloneColor } from './color-values';
import { THEME_TOKENS } from './appearance-tokens';
import {
  mergeColorTree,
  PART_COLOR_SHAPES,
  PART_COLORS_SHAPE,
} from './appearance-fields';
import type { PatchShape } from './appearance-fields';

function freezeTheme(theme: ThemeConfig): ThemeConfig {
  const colors = Object.fromEntries(
    THEME_TOKENS.map((token) => [token, cloneColor(theme.colors[token])]),
  ) as Record<ThemeColorToken, OklchValue>;
  return Object.freeze({
    colors: Object.freeze(colors),
    partColors: mergeColorTree(theme.partColors, undefined, PART_COLORS_SHAPE),
    trackPalette: Object.freeze(
      theme.trackPalette.map(cloneColor),
    ) as unknown as TrackPalette,
    selectedEmphasisRatio: theme.selectedEmphasisRatio,
    labelLightnessThreshold: theme.labelLightnessThreshold,
  });
}

type CopyTargetValue = AppearancePreferences[AppearanceTarget];

function copyTarget<T extends CopyTargetValue>(value: T, shape: PatchShape): T {
  const copied: Record<string, unknown> = {
    ...value,
    customBaseColor: mergeColorTree(value.customBaseColor, undefined, shape),
    outsideScale: Object.freeze({
      ...value.outsideScale,
      modulation: Object.freeze({ ...value.outsideScale.modulation }),
    }),
  };
  if ('blackKey' in value)
    copied.blackKey = Object.freeze({
      ...value.blackKey,
      modulation: Object.freeze({ ...value.blackKey.modulation }),
    });
  if ('velocity' in value)
    copied.velocity = Object.freeze({ ...value.velocity });
  if ('previewOpacity' in value) copied.previewOpacity = value.previewOpacity;
  if ('selectionMixRatio' in value)
    copied.selectionMixRatio = value.selectionMixRatio;
  if ('surfaceOpacity' in value) {
    copied.surfaceOpacity = Object.freeze({ ...value.surfaceOpacity });
    copied.backgroundOpacity = Object.freeze({ ...value.backgroundOpacity });
  }
  return Object.freeze(copied) as T;
}

export function resolveAppearance(
  preferences: AppearancePreferences,
  presets: ThemePresets,
): ResolvedAppearance {
  const base = presets[preferences.themePreset];
  const theme = freezeTheme({
    ...base,
    colors: { ...base.colors, ...preferences.themeOverrides.colors },
    partColors: mergeColorTree<PartColors>(
      base.partColors,
      preferences.themeOverrides.partColors,
      PART_COLORS_SHAPE,
    ),
    trackPalette: preferences.themeOverrides.trackPalette ?? base.trackPalette,
  });
  const themeOverrides: ThemeOverrides = Object.freeze({
    ...(preferences.themeOverrides.colors === undefined
      ? {}
      : {
          colors: Object.freeze(
            Object.fromEntries(
              Object.entries(preferences.themeOverrides.colors).map(
                ([key, value]) => [key, cloneColor(value)],
              ),
            ) as Partial<ThemeConfig['colors']>,
          ),
        }),
    ...(preferences.themeOverrides.trackPalette === undefined
      ? {}
      : {
          trackPalette: Object.freeze(
            preferences.themeOverrides.trackPalette.map(cloneColor),
          ) as unknown as TrackPalette,
        }),
    ...(preferences.themeOverrides.partColors === undefined
      ? {}
      : {
          partColors: mergeColorTree<NonNullable<ThemeOverrides['partColors']>>(
            preferences.themeOverrides.partColors,
            undefined,
            PART_COLORS_SHAPE,
          ),
        }),
  });
  const keyboard = copyTarget(preferences.keyboard, PART_COLOR_SHAPES.keyboard),
    tonnetz = copyTarget(preferences.tonnetz, PART_COLOR_SHAPES.tonnetz),
    background = copyTarget(
      preferences.background,
      PART_COLOR_SHAPES.background,
    ),
    notes = copyTarget(preferences.notes, PART_COLOR_SHAPES.notes),
    glow = copyTarget(preferences.glow, PART_COLOR_SHAPES.glow);
  const baseColors: PartColors = Object.freeze({
    keyboard:
      keyboard.baseSource === 'theme'
        ? theme.partColors.keyboard
        : keyboard.customBaseColor,
    tonnetz:
      tonnetz.baseSource === 'theme'
        ? theme.partColors.tonnetz
        : tonnetz.customBaseColor,
    background:
      background.baseSource === 'theme'
        ? theme.partColors.background
        : background.customBaseColor,
    notes:
      notes.baseSource === 'theme'
        ? theme.partColors.notes
        : notes.customBaseColor,
    glow:
      glow.baseSource === 'theme'
        ? theme.partColors.glow
        : glow.customBaseColor,
  });
  return Object.freeze({
    themePreset: preferences.themePreset,
    themeOverrides,
    theme,
    pitchClassColors: Object.freeze(
      preferences.pitchClassColors.map(cloneColor),
    ) as unknown as PitchClassPalette,
    keyboard,
    tonnetz,
    background,
    notes,
    glow,
    baseColors,
  });
}
