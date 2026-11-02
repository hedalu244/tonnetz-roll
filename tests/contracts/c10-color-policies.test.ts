import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  resolveAppearance,
  resolveConfig,
  resolveGlowStyle,
  resolveNoteStyle,
  resolveRowStyle,
  resolveSurfaceStyle,
} from '../../src/application/config';
import type { ConfigPatch, NoteStyleInput } from '../../src/application/config';
import {
  createDefaultAppConfig,
  createAppearanceProfiles,
  createThemePresets,
  DEFAULT_PITCH_CLASS_COLORS,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const themes = createThemePresets();
const defaults = createDefaultAppConfig();
const input = deepFreeze({ pitchClass: 4, inScale: true });

function noteInput(overrides: Partial<NoteStyleInput> = {}): NoteStyleInput {
  return deepFreeze({
    pitchClass: 4,
    inScale: true,
    trackColor: { l: 0.72, c: 0.17, h: 145, alpha: 1 },
    velocity: 96,
    selected: false,
    preview: false,
    ...overrides,
  });
}

describe('C10対象別の配色契約', () => {
  test('default and scale profile use a distinct fifths palette while targets leave it unreferenced', () => {
    const profiles = createAppearanceProfiles();
    const palette = defaults.appearance.pitchClassColors;
    expect(palette).toEqual(DEFAULT_PITCH_CLASS_COLORS);
    expect(profiles.scale).not.toHaveProperty('pitchClassColors');
    expect(profiles['pitch-class']).not.toHaveProperty('pitchClassColors');
    expect(palette).toHaveLength(12);
    expect(palette[0]).toEqual({ l: 0.74, c: 0.13, h: 25, alpha: 1 });
    expect(palette[7]?.h).toBe(55);
    expect(palette[2]?.h).toBe(85);
    expect(palette.every((color) => color.c > 0)).toBe(true);
    expect(new Set(palette.map(({ h }) => h)).size).toBe(12);
    expect([
      defaults.appearance.keyboard.source,
      defaults.appearance.tonnetz.source,
      defaults.appearance.background.source,
      defaults.appearance.notes.source,
      defaults.appearance.glow.source,
    ]).toEqual(['solid', 'solid', 'solid', 'track', 'track']);
    const appearance = resolveAppearance(defaults.appearance, themes);
    expect(appearance.solidColors.keyboard).toEqual(
      themes.dark.colors.idleSurface,
    );
  });

  test('one target opts into the default pitch palette without changing other targets', () => {
    const unchanged = resolveAppearance(defaults.appearance, themes);
    const update = applyConfigPatch(
      defaults,
      deepFreeze({ appearance: { keyboard: { source: 'pitch-class' } } }),
    );
    expect(update.ok).toBe(true);
    if (!update.ok) return;
    const changed = resolveAppearance(update.value.appearance, themes);
    const keyboardInput = deepFreeze({ pitchClass: 0, inScale: true });
    const before = resolveSurfaceStyle(keyboardInput, 'keyboard', unchanged);
    const after = resolveSurfaceStyle(keyboardInput, 'keyboard', changed);
    expect(before.ok && after.ok).toBe(true);
    if (before.ok && after.ok) {
      expect(after.value.fill).toEqual(defaults.appearance.pitchClassColors[0]);
      expect(after.value).not.toEqual(before.value);
    }
    expect(resolveSurfaceStyle(input, 'tonnetz', changed)).toEqual(
      resolveSurfaceStyle(input, 'tonnetz', unchanged),
    );
    expect(resolveRowStyle(input, changed)).toEqual(
      resolveRowStyle(input, unchanged),
    );
    expect(resolveNoteStyle(noteInput(), changed)).toEqual(
      resolveNoteStyle(noteInput(), unchanged),
    );
    expect(
      resolveGlowStyle(
        deepFreeze({ ...noteInput(), level: 'active' }),
        changed,
      ),
    ).toEqual(
      resolveGlowStyle(
        deepFreeze({ ...noteInput(), level: 'active' }),
        unchanged,
      ),
    );
  });

  test('各対象の設定は別対象の変更から独立する', () => {
    const base = resolveAppearance(defaults.appearance, themes);
    const changed = resolveAppearance(
      deepFreeze({
        ...defaults.appearance,
        tonnetz: {
          ...defaults.appearance.tonnetz,
          source: 'pitch-class' as const,
          opacity: 0.3,
        },
        background: { ...defaults.appearance.background, opacity: 0.12 },
        notes: {
          ...defaults.appearance.notes,
          source: 'solid' as const,
          solidColor: { l: 0.5, c: 0.2, h: 90, alpha: 1 },
        },
        glow: { ...defaults.appearance.glow, source: 'pitch-class' as const },
      }),
      themes,
    );
    expect(resolveSurfaceStyle(input, 'keyboard', changed)).toEqual(
      resolveSurfaceStyle(input, 'keyboard', base),
    );
  });

  test('未参照PC色を変えても単色とトラック色の描画値は変わらない', () => {
    const base = resolveAppearance(defaults.appearance, themes);
    const changedPalette = deepFreeze({
      ...defaults.appearance,
      pitchClassColors: defaults.appearance.pitchClassColors.map((color) => ({
        ...color,
        h: (color.h + 137) % 360,
      })) as unknown as typeof defaults.appearance.pitchClassColors,
    });
    const changed = resolveAppearance(changedPalette, themes);
    expect(resolveSurfaceStyle(input, 'keyboard', changed)).toEqual(
      resolveSurfaceStyle(input, 'keyboard', base),
    );
    expect(resolveRowStyle(input, changed)).toEqual(
      resolveRowStyle(input, base),
    );
    expect(resolveNoteStyle(noteInput(), changed)).toEqual(
      resolveNoteStyle(noteInput(), base),
    );
    expect(
      resolveGlowStyle(
        deepFreeze({ ...noteInput(), level: 'active' }),
        changed,
      ),
    ).toEqual(
      resolveGlowStyle(deepFreeze({ ...noteInput(), level: 'active' }), base),
    );
  });

  test('全対象の単色描画はトラック色にも全PC色にも依存しない', () => {
    const basePreferences = {
      ...defaults.appearance,
      keyboard: {
        ...defaults.appearance.keyboard,
        solidColor: { l: 0.37, c: 0.08, h: 30, alpha: 0.9 },
      },
      tonnetz: {
        ...defaults.appearance.tonnetz,
        solidColor: { l: 0.41, c: 0.08, h: 60, alpha: 0.9 },
      },
      background: {
        ...defaults.appearance.background,
        solidColor: { l: 0.45, c: 0.08, h: 90, alpha: 0.9 },
      },
      notes: {
        ...defaults.appearance.notes,
        source: 'solid' as const,
        solidColor: { l: 0.49, c: 0.08, h: 120, alpha: 0.9 },
      },
      glow: {
        ...defaults.appearance.glow,
        source: 'solid' as const,
        solidColor: { l: 0.53, c: 0.08, h: 150, alpha: 0.9 },
      },
    };
    const appearance = resolveAppearance(deepFreeze(basePreferences), themes);
    const otherInputs = noteInput({
      trackColor: { l: 0.9, c: 0.2, h: 300, alpha: 0.5 },
    });
    const firstInputs = noteInput({
      trackColor: { l: 0.1, c: 0.01, h: 10, alpha: 1 },
    });
    expect(resolveNoteStyle(otherInputs, appearance)).toEqual(
      resolveNoteStyle(firstInputs, appearance),
    );
    expect(
      resolveGlowStyle(
        deepFreeze({ ...otherInputs, level: 'active' }),
        appearance,
      ),
    ).toEqual(
      resolveGlowStyle(
        deepFreeze({ ...firstInputs, level: 'active' }),
        appearance,
      ),
    );
    expect(resolveSurfaceStyle(input, 'keyboard', appearance).ok).toBe(true);
    expect(resolveSurfaceStyle(input, 'tonnetz', appearance).ok).toBe(true);
    expect(resolveRowStyle(input, appearance).ok).toBe(true);
  });

  test('outside-scale adjustments stay independent for all five targets', () => {
    const modulation = {
      lightnessScale: 0.5,
      lightnessOffset: 0.1,
      chromaScale: 0.6,
    };
    const sourcePrefs = {
      keyboard: {
        source: 'pitch-class' as const,
        outsideScale: { enabled: true, modulation },
      },
      tonnetz: {
        source: 'pitch-class' as const,
        outsideScale: { enabled: true, modulation },
      },
      background: {
        source: 'pitch-class' as const,
        outsideScale: { enabled: true, modulation },
      },
      notes: {
        source: 'pitch-class' as const,
        outsideScale: { enabled: true, modulation },
      },
      glow: {
        source: 'pitch-class' as const,
        outsideScale: { enabled: true, modulation },
      },
    };
    const initial = applyConfigPatch(
      defaults,
      deepFreeze({ appearance: sourcePrefs }),
    );
    expect(initial.ok).toBe(true);
    if (!initial.ok) return;
    const base = resolveAppearance(initial.value.appearance, themes);
    const outside = deepFreeze({ pitchClass: 4, inScale: false });
    const outsideNote = noteInput({ inScale: false });
    const styleFor = (
      target: keyof typeof sourcePrefs,
      appearance: ReturnType<typeof resolveAppearance>,
    ) => {
      if (target === 'keyboard' || target === 'tonnetz')
        return resolveSurfaceStyle(outside, target, appearance);
      if (target === 'background') return resolveRowStyle(outside, appearance);
      if (target === 'notes') return resolveNoteStyle(outsideNote, appearance);
      return resolveGlowStyle(
        deepFreeze({ ...outsideNote, level: 'active' }),
        appearance,
      );
    };
    for (const target of [
      'keyboard',
      'tonnetz',
      'background',
      'notes',
      'glow',
    ] as const) {
      const patch = {
        ...sourcePrefs,
        [target]: {
          ...sourcePrefs[target],
          outsideScale: { enabled: false, modulation },
        },
      };
      const updated = applyConfigPatch(
        defaults,
        deepFreeze({ appearance: patch }),
      );
      expect(updated.ok).toBe(true);
      if (!updated.ok) continue;
      const changed = resolveAppearance(updated.value.appearance, themes);
      expect(styleFor(target, changed)).not.toEqual(styleFor(target, base));
      for (const unaffected of [
        'keyboard',
        'tonnetz',
        'background',
        'notes',
        'glow',
      ] as const) {
        if (unaffected !== target)
          expect(styleFor(unaffected, changed)).toEqual(
            styleFor(unaffected, base),
          );
      }
    }
  });

  test('null単色はテーマ背景へ追随し、他項目の更新ではnullを保つ', () => {
    const dark = resolveAppearance(defaults.appearance, themes);
    const lightPreferences = deepFreeze({
      ...defaults.appearance,
      themePreset: 'light' as const,
    });
    const light = resolveAppearance(lightPreferences, themes);
    expect(dark.solidColors.background).toEqual(
      themes.dark.colors.rowBackground,
    );
    expect(light.solidColors.background).toEqual(
      themes.light.colors.rowBackground,
    );
    expect(light.solidColors.background).not.toEqual(
      dark.solidColors.background,
    );
    const patched = applyConfigPatch(defaults, {
      appearance: { background: { source: 'pitch-class', opacity: 0.5 } },
    });
    expect(patched.ok).toBe(true);
    if (patched.ok)
      expect(patched.value.appearance.background.solidColor).toBeNull();
  });

  test('glowは一つのfillを面と背景で共有し、不透明度だけを分ける', () => {
    const appearance = resolveAppearance(
      deepFreeze({
        ...defaults.appearance,
        glow: {
          ...defaults.appearance.glow,
          opacity: 0.8,
          surfaceOpacity: { preview: 0.2, active: 0.5, selected: 0.9 },
          backgroundOpacity: { preview: 0.1, active: 0.25, selected: 0.4 },
        },
      }),
      themes,
    );
    const glow = resolveGlowStyle(
      deepFreeze({ ...noteInput(), level: 'active' }),
      appearance,
    );
    expect(glow).toMatchObject({
      ok: true,
      value: { opacity: 0.4, backgroundOpacity: 0.2 },
    });
  });

  test('nested patchは兄弟設定を保ち、不正な未知キーを全体拒否する', () => {
    const patched = applyConfigPatch(defaults, {
      appearance: { keyboard: { outsideScale: { enabled: false } } },
    });
    expect(patched.ok).toBe(true);
    if (patched.ok) {
      expect(patched.value.appearance.keyboard.outsideScale.enabled).toBe(
        false,
      );
      expect(patched.value.appearance.keyboard.outsideScale.modulation).toEqual(
        defaults.appearance.keyboard.outsideScale.modulation,
      );
      expect(patched.value.appearance.tonnetz).toEqual(
        defaults.appearance.tonnetz,
      );
    }
    const invalid = {
      appearance: {
        keyboard: { outsideScale: { enabled: true, future: true } },
        background: { opacity: 0.2 },
      },
    } as unknown as ConfigPatch;
    expect(applyConfigPatch(defaults, deepFreeze(invalid)).ok).toBe(false);
  });

  test('v1〜v3は操作設定を保ち配色を標準へ戻す', () => {
    const old = deepFreeze({
      ...defaults,
      version: 3,
      preferences: { ...defaults.preferences, snapEnabled: false },
      appearance: { noteColorSource: 'pitch-class' },
    });
    const result = resolveConfig(defaults, old);
    expect(result.config.preferences.snapEnabled).toBe(false);
    expect(result.config.appearance).toEqual(defaults.appearance);
    expect(
      result.diagnostics.filter(({ code }) => code === 'AppearanceReset'),
    ).toHaveLength(1);
  });
});
