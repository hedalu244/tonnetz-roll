import { describe, expect, test } from 'vitest';
import {
  expandPitchClassPreset,
  resolveAppearance,
} from '../../src/application/config';
import type { PitchClassPreset } from '../../src/application/config';
import {
  createDefaultAppConfig,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const params = deepFreeze({ lightness: 0.75, chroma: 0.18, startHue: 30 });

function expand(preset: PitchClassPreset) {
  const result = expandPitchClassPreset(preset, params);
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(`${preset} preset failed`);
  return result.value;
}

describe('C10 appearance resolution', () => {
  test('expands chromatic hue preset to known pitch-class colors', () => {
    const chromatic = expand('chromatic-hues');
    expect(chromatic[0].h).toBe(30);
    expect(chromatic[1].h).toBe(60);
    expect(chromatic[11].h).toBe(0);
  });

  test('orders fifths hues from C through F', () => {
    const fifths = expand('fifths-hues');
    expect(fifths[7].h).toBe(60);
    expect(fifths[2].h).toBe(90);
    expect(fifths[5].h).toBe(0);
  });

  test('groups diminished seventh and augmented fourth presets', () => {
    const diminished = expand('dim7-triad');
    expect([
      diminished[0],
      diminished[3],
      diminished[6],
      diminished[9],
    ]).toEqual([diminished[0], diminished[0], diminished[0], diminished[0]]);
    expect([
      diminished[1],
      diminished[4],
      diminished[7],
      diminished[10],
    ]).toEqual([diminished[1], diminished[1], diminished[1], diminished[1]]);
    expect([
      diminished[2],
      diminished[5],
      diminished[8],
      diminished[11],
    ]).toEqual([diminished[2], diminished[2], diminished[2], diminished[2]]);
    expect(new Set(diminished.map(({ h }) => h))).toEqual(
      new Set([30, 150, 270]),
    );

    const augmented = expand('aug-tetrad');
    const groups = [
      [0, 4, 8],
      [1, 5, 9],
      [2, 6, 10],
      [3, 7, 11],
    ] as const;
    for (const group of groups) {
      const [first, ...rest] = group;
      for (const pitchClass of rest)
        expect(augmented[pitchClass]).toEqual(augmented[first]);
    }
  });

  test('rejects invalid preset parameters', () => {
    const invalidParams = deepFreeze({
      lightness: 1.1,
      chroma: 0.18,
      startHue: 30,
    });
    expect(expandPitchClassPreset('fifths-hues', invalidParams)).toMatchObject({
      ok: false,
      error: [{ path: 'preset', code: 'InvalidValue' }],
    });
    expect(expandPitchClassPreset('mono' as PitchClassPreset, params).ok).toBe(
      false,
    );
  });

  test('keeps palette and source choices independent of theme and applies token overrides', () => {
    const config = createDefaultAppConfig();
    const dark = resolveAppearance(config.appearance, createThemePresets());
    const lightPreferences = deepFreeze({
      ...config.appearance,
      themePreset: 'light' as const,
      themeOverrides: {
        colors: { text: { l: 0.3, c: 0.02, h: 250, alpha: 1 } },
      },
    });
    const light = resolveAppearance(lightPreferences, createThemePresets());

    expect(light.pitchClassColors).toEqual(dark.pitchClassColors);
    expect(light.notes.baseSource).toBe(dark.notes.baseSource);
    expect(light.notes.soundSource).toBe(dark.notes.soundSource);
    expect(light.glow.baseSource).toBe(dark.glow.baseSource);
    expect(light.glow.soundSource).toBe(dark.glow.soundSource);
    expect(light.baseColors.notes).toEqual(light.theme.partColors.notes);
    expect(light.theme.colors.text).toEqual({
      l: 0.3,
      c: 0.02,
      h: 250,
      alpha: 1,
    });
    expect(light.theme.colors.background).toEqual(
      createThemePresets().light.colors.background,
    );
    expect(Object.isFrozen(light)).toBe(true);
    expect(Object.isFrozen(light.theme.colors)).toBe(true);
  });
});
