import type {
  AppearancePreferences,
  ColorModulation,
  ColorStylePreferences,
  GlowColorPreferences,
  NoteColorPreferences,
  OklchValue,
  PitchClassPalette,
  ResolvedAppearance,
  ThemeColorToken,
  ThemeConfig,
  ThemeOverrides,
  ThemePresets,
  TrackPalette,
} from './config';
import { cloneColor } from './color-values';
import { isRecord } from './config-diagnostics';
import { THEME_TOKENS } from './appearance-tokens';

function freezeTheme(theme: ThemeConfig): ThemeConfig {
  const colors = Object.fromEntries(
    THEME_TOKENS.map((token) => [token, cloneColor(theme.colors[token])]),
  ) as Record<ThemeColorToken, OklchValue>;
  return Object.freeze({
    colors: Object.freeze(colors),
    partColors: Object.freeze(
      Object.fromEntries(
        Object.entries(theme.partColors).map(([target, color]) => [
          target,
          cloneColor(color),
        ]),
      ) as ThemeConfig['partColors'],
    ),
    trackPalette: Object.freeze(
      theme.trackPalette.map(cloneColor),
    ) as unknown as TrackPalette,
    selectedEmphasisRatio: theme.selectedEmphasisRatio,
    labelLightnessThreshold: theme.labelLightnessThreshold,
  });
}

function copyTarget<
  T extends
    | ColorStylePreferences<'none' | 'pitch-class' | 'track'>
    | NoteColorPreferences
    | GlowColorPreferences,
>(value: T): T {
  const copied: Record<string, unknown> = {
    ...value,
    customBaseColor: cloneColor(value.customBaseColor),
    outsideScale: Object.freeze({
      ...value.outsideScale,
      modulation: Object.freeze({ ...value.outsideScale.modulation }),
    }),
  };
  const blackKey = (value as { blackKey?: unknown }).blackKey;
  if (isRecord(blackKey))
    copied.blackKey = Object.freeze({
      ...blackKey,
      modulation: Object.freeze({
        ...(blackKey.modulation as ColorModulation),
      }),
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
    partColors: {
      ...base.partColors,
      ...preferences.themeOverrides.partColors,
    },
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
          partColors: Object.freeze(
            Object.fromEntries(
              Object.entries(preferences.themeOverrides.partColors).map(
                ([target, value]) => [target, cloneColor(value)],
              ),
            ) as NonNullable<ThemeOverrides['partColors']>,
          ),
        }),
  });
  const keyboard = copyTarget(preferences.keyboard),
    tonnetz = copyTarget(preferences.tonnetz),
    background = copyTarget(preferences.background),
    notes = copyTarget(preferences.notes),
    glow = copyTarget(preferences.glow);
  const baseColors = Object.freeze({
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
