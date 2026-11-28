import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  resolveAppearance,
  resolveAppearanceProfile,
  resolveConfig,
  resolveGlowStyle,
  resolveNoteStyle,
  resolveRowStyle,
  resolveSurfaceStyle,
} from '../../src/application/config';
import type {
  AppearanceProfiles,
  ConfigPatch,
  NoteStyleInput,
  OklchValue,
} from '../../src/application/config';
import {
  createDefaultAppConfig,
  createAppearanceProfiles,
  createThemePresets,
  DEFAULT_PITCH_CLASS_COLORS,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const themes = createThemePresets();
const defaults = createDefaultAppConfig();
const input = deepFreeze({ colorIndex: 4, inScale: true });

function keyColors(color: OklchValue) {
  return deepFreeze({
    white: { inScale: color, outsideScale: color },
    black: { inScale: color, outsideScale: color },
  });
}
function scaleColors(color: OklchValue) {
  return deepFreeze({ inScale: color, outsideScale: color });
}

function noteInput(overrides: Partial<NoteStyleInput> = {}): NoteStyleInput {
  return deepFreeze({
    colorIndex: 4,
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
    expect(palette[0]).toEqual({ l: 0.74, c: 0.18, h: 25, alpha: 1 });
    expect(palette[7]?.h).toBe(55);
    expect(palette[2]?.h).toBe(85);
    expect(palette.every((color) => color.c > 0)).toBe(true);
    expect(new Set(palette.map(({ h }) => h)).size).toBe(12);
    expect([
      defaults.appearance.keyboard.baseSource,
      defaults.appearance.tonnetz.baseSource,
      defaults.appearance.background.baseSource,
      defaults.appearance.notes.baseSource,
      defaults.appearance.glow.baseSource,
    ]).toEqual(['theme', 'theme', 'theme', 'theme', 'theme']);
    expect(defaults.appearance.background.soundSource).toBe('none');
    expect(defaults.appearance.notes.soundSource).toBe('track');
    expect(defaults.appearance.glow.soundSource).toBe('track');
    const appearance = resolveAppearance(defaults.appearance, themes);
    expect(appearance.baseColors.keyboard).toEqual(
      themes.dark.partColors.keyboard,
    );
    const scaleProfile = resolveAppearanceProfile(
      'scale',
      profiles,
      defaults.appearance,
    );
    const analysisProfile = resolveAppearanceProfile(
      'pitch-class',
      profiles,
      defaults.appearance,
    );
    expect(scaleProfile.ok && analysisProfile.ok).toBe(true);
    if (scaleProfile.ok && analysisProfile.ok) {
      expect(analysisProfile.value.keyboard).toEqual(
        scaleProfile.value.keyboard,
      );
      expect(analysisProfile.value.tonnetz.blackKey.enabled).toBe(false);
      expect(analysisProfile.value.tonnetz.outsideScale.enabled).toBe(false);
      for (const profile of [scaleProfile.value, analysisProfile.value])
        for (const target of [
          'keyboard',
          'tonnetz',
          'background',
          'notes',
          'glow',
        ] as const) {
          expect(
            Object.keys(profile[target].outsideScale.modulation).sort(),
          ).toEqual(['chromaScale', 'lightnessScale']);
        }
      const analysis = resolveAppearance(
        deepFreeze({ ...defaults.appearance, ...analysisProfile.value }),
        themes,
      );
      const tonnetz = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 0, inScale: true }),
        'tonnetz',
        analysis,
      );
      expect(tonnetz.ok).toBe(true);
      if (tonnetz.ok) {
        expect(tonnetz.value.fill.l).toBeCloseTo(0.2726, 12);
        expect(tonnetz.value.fill.c).toBeCloseTo(0.026630224361822715, 12);
        expect(tonnetz.value.fill.h).toBeCloseTo(354.7039628374694, 12);
        expect(tonnetz.value.fill.alpha).toBe(1);
      }
      const note = resolveNoteStyle(noteInput({ colorIndex: 0 }), analysis);
      const glow = resolveGlowStyle(
        deepFreeze({ ...noteInput({ colorIndex: 0 }), level: 'active' }),
        analysis,
      );
      expect(note.ok && glow.ok).toBe(true);
      if (note.ok && glow.ok) expect(glow.value.fill).toEqual(note.value.fill);
    }
  });

  test('one target opts into the default pitch palette without changing other targets', () => {
    const unchanged = resolveAppearance(defaults.appearance, themes);
    const update = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: { keyboard: { soundSource: 'pitch-class' } },
      }),
    );
    expect(update.ok).toBe(true);
    if (!update.ok) return;
    const changed = resolveAppearance(update.value.appearance, themes);
    const keyboardInput = deepFreeze({ colorIndex: 0, inScale: true });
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
          soundSource: 'pitch-class' as const,
          opacity: 0.3,
        },
        background: { ...defaults.appearance.background, opacity: 0.12 },
        notes: {
          ...defaults.appearance.notes,
          baseSource: 'custom' as const,
          customBaseColor: { l: 0.5, c: 0.2, h: 90, alpha: 1 },
          soundSource: 'none' as const,
        },
        glow: {
          ...defaults.appearance.glow,
          soundSource: 'pitch-class' as const,
        },
      }),
      themes,
    );
    expect(resolveSurfaceStyle(input, 'keyboard', changed)).toEqual(
      resolveSurfaceStyle(input, 'keyboard', base),
    );
  });

  test('鍵盤とトネッツの黒鍵調整は固定PCだけに適用し、スケール外調整と重なる', () => {
    const base = deepFreeze({
      ...defaults.appearance,
      keyboard: {
        ...defaults.appearance.keyboard,
        baseSource: 'custom' as const,
        customBaseColor: keyColors({ l: 0.8, c: 0.1, h: 30, alpha: 1 }),
        outsideScale: {
          enabled: true,
          modulation: {
            lightnessScale: 0.8,
            chromaScale: 1,
          },
        },
        blackKey: {
          enabled: true,
          modulation: {
            lightnessScale: 0.5,
            chromaScale: 1,
          },
        },
      },
      tonnetz: {
        ...defaults.appearance.tonnetz,
        baseSource: 'custom' as const,
        customBaseColor: keyColors({ l: 0.8, c: 0.1, h: 30, alpha: 1 }),
        outsideScale: {
          enabled: true,
          modulation: {
            lightnessScale: 0.8,
            chromaScale: 1,
          },
        },
        blackKey: {
          enabled: true,
          modulation: {
            lightnessScale: 0.5,
            chromaScale: 1,
          },
        },
      },
    });
    const appearance = resolveAppearance(base, themes);
    for (const target of ['keyboard', 'tonnetz'] as const) {
      const blackInScale = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 1, inScale: true }),
        target,
        appearance,
      );
      const blackOutOfScale = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 1, inScale: false }),
        target,
        appearance,
      );
      const white = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 0, inScale: false }),
        target,
        appearance,
      );
      const explicitNoKeyShape = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 1, inScale: true, keyShape: null }),
        target,
        appearance,
      );
      const whiteInScale = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 0, inScale: true }),
        target,
        appearance,
      );
      expect(
        blackInScale.ok &&
          blackOutOfScale.ok &&
          white.ok &&
          explicitNoKeyShape.ok &&
          whiteInScale.ok,
      ).toBe(true);
      if (
        !blackInScale.ok ||
        !blackOutOfScale.ok ||
        !white.ok ||
        !explicitNoKeyShape.ok ||
        !whiteInScale.ok
      )
        continue;
      expect(blackInScale.value.fill.l).toBeCloseTo(0.4);
      expect(blackOutOfScale.value.fill.l).toBeCloseTo(0.32);
      expect(white.value.fill.l).toBeCloseTo(0.64);
      expect(explicitNoKeyShape.value.fill).toEqual(whiteInScale.value.fill);
      expect(explicitNoKeyShape.value.fill).not.toEqual(
        blackInScale.value.fill,
      );
      for (const colorIndex of [1, 3, 6, 8, 10]) {
        const style = resolveSurfaceStyle(
          deepFreeze({ colorIndex, inScale: true }),
          target,
          appearance,
        );
        expect(style.ok && style.value.fill.l).toBeCloseTo(0.4);
      }
      const withoutScaleAdjustment = resolveAppearance(
        deepFreeze({
          ...base,
          [target]: {
            ...base[target],
            outsideScale: { ...base[target].outsideScale, enabled: false },
          },
        }),
        themes,
      );
      const blackIn = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 1, inScale: true }),
        target,
        withoutScaleAdjustment,
      );
      const blackOut = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 1, inScale: false }),
        target,
        withoutScaleAdjustment,
      );
      expect(blackIn).toEqual(blackOut);
    }
  });

  test('黒鍵設定が欠けた配色プリセットを拒否する', () => {
    const profiles = createAppearanceProfiles();
    for (const blackKey of [{}, { enabled: true }]) {
      const broken = deepFreeze({
        ...profiles,
        scale: {
          ...profiles.scale,
          keyboard: { ...profiles.scale.keyboard, blackKey },
        },
      }) as unknown as AppearanceProfiles;
      const result = resolveAppearanceProfile(
        'scale',
        broken,
        defaults.appearance,
      );
      expect(result.ok).toBe(false);
      if (result.ok) continue;
      expect(result.error.map(({ path }) => path)).toContain(
        'keyboard.blackKey.modulation',
      );
      if (!('enabled' in blackKey))
        expect(result.error.map(({ path }) => path)).toContain(
          'keyboard.blackKey.enabled',
        );
    }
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

  test('theme part colors and unreferenced colors do not follow palette or explicit track edits', () => {
    const preferences = deepFreeze({
      ...defaults.appearance,
      notes: {
        ...defaults.appearance.notes,
        baseSource: 'theme' as const,
        soundSource: 'none' as const,
      },
    });
    const base = resolveAppearance(preferences, themes);
    const changedPalette = preferences.pitchClassColors.map((color, index) =>
      index === 0 ? { ...color, l: 0.2, c: 0, h: 0 } : color,
    ) as unknown as typeof preferences.pitchClassColors;
    const changedTracks = themes.dark.trackPalette.map((color, index) =>
      index === 0 ? { l: 0.12, c: 0.02, h: 10, alpha: 1 } : color,
    ) as unknown as typeof themes.dark.trackPalette;
    const changed = resolveAppearance(
      deepFreeze({
        ...preferences,
        pitchClassColors: changedPalette,
        notes: {
          ...preferences.notes,
          customBaseColor: { l: 0.92, c: 0, h: 0, alpha: 0.2 },
        },
        themeOverrides: { trackPalette: changedTracks },
      }),
      themes,
    );
    expect(changed.theme.trackPalette[0]).toEqual(changedTracks[0]);
    expect(changed.theme.partColors.notes).toEqual(base.theme.partColors.notes);
    expect(changed.baseColors.notes).toEqual(base.baseColors.notes);
    expect(
      resolveNoteStyle(
        noteInput({ trackColor: { l: 0.1, c: 0.01, h: 20, alpha: 1 } }),
        changed,
      ),
    ).toEqual(
      resolveNoteStyle(
        noteInput({ trackColor: { l: 0.9, c: 0.2, h: 300, alpha: 0.4 } }),
        base,
      ),
    );
  });

  test('全対象の単色描画はトラック色にも全PC色にも依存しない', () => {
    const basePreferences = {
      ...defaults.appearance,
      keyboard: {
        ...defaults.appearance.keyboard,
        baseSource: 'custom' as const,
        customBaseColor: keyColors({ l: 0.37, c: 0.08, h: 30, alpha: 0.9 }),
      },
      tonnetz: {
        ...defaults.appearance.tonnetz,
        baseSource: 'custom' as const,
        customBaseColor: keyColors({ l: 0.41, c: 0.08, h: 60, alpha: 0.9 }),
      },
      background: {
        ...defaults.appearance.background,
        baseSource: 'custom' as const,
        customBaseColor: scaleColors({ l: 0.45, c: 0.08, h: 90, alpha: 0.9 }),
      },
      notes: {
        ...defaults.appearance.notes,
        baseSource: 'custom' as const,
        customBaseColor: { l: 0.49, c: 0.08, h: 120, alpha: 0.9 },
        soundSource: 'none' as const,
      },
      glow: {
        ...defaults.appearance.glow,
        baseSource: 'custom' as const,
        customBaseColor: { l: 0.53, c: 0.08, h: 150, alpha: 0.9 },
        soundSource: 'none' as const,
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
      chromaScale: 0.6,
    };
    const sourcePrefs = {
      keyboard: {
        soundSource: 'pitch-class' as const,
        outsideScale: { enabled: true, modulation },
      },
      tonnetz: {
        soundSource: 'pitch-class' as const,
        outsideScale: { enabled: true, modulation },
      },
      background: {
        soundSource: 'pitch-class' as const,
        outsideScale: { enabled: true, modulation },
      },
      notes: {
        soundSource: 'pitch-class' as const,
        outsideScale: { enabled: true, modulation },
      },
      glow: {
        soundSource: 'pitch-class' as const,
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
    const outside = deepFreeze({ colorIndex: 4, inScale: false });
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

  test('theme base follows its target color while custom base remains a non-null stored value', () => {
    const dark = resolveAppearance(defaults.appearance, themes);
    const lightResult = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themePreset: 'light',
          themeOverrides: {
            partColors: {
              background: { inScale: { l: 0.88, c: 0.02, h: 230, alpha: 1 } },
            },
          },
        },
      }),
    );
    expect(lightResult.ok).toBe(true);
    if (!lightResult.ok) return;
    const light = resolveAppearance(lightResult.value.appearance, themes);
    expect(dark.baseColors.background).toEqual(
      dark.theme.partColors.background,
    );
    expect(light.baseColors.background).toEqual(
      light.theme.partColors.background,
    );
    expect(light.baseColors.background).not.toEqual(dark.baseColors.background);
    const patched = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          background: {
            soundSource: 'pitch-class',
            opacity: 0.5,
          },
        },
      }),
    );
    expect(patched.ok).toBe(true);
    if (patched.ok)
      expect(patched.value.appearance.background.customBaseColor).toEqual(
        defaults.appearance.background.customBaseColor,
      );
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
    const patched = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: { keyboard: { outsideScale: { enabled: false } } },
      }),
    );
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

  test('未知の旧形式配色キーを通常の未知キーとして扱う', () => {
    const input = deepFreeze({
      ...defaults,
      version: 0,
      preferences: { ...defaults.preferences, snapEnabled: false },
      appearance: { noteColorSource: 'pitch-class' },
    });
    const result = resolveConfig(defaults, input);
    expect(result.config.preferences.snapEnabled).toBe(false);
    expect(result.config.appearance).toEqual(defaults.appearance);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        path: 'appearance.noteColorSource',
        code: 'UnknownKey',
      }),
    ]);
  });
});
