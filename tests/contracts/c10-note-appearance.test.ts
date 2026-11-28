import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  resolveAppearanceProfile,
  resolveAppearance,
  resolveSurfaceStyle,
} from '../../src/application/config';
import type {
  AppearanceProfileId,
  AppearanceProfiles,
} from '../../src/application/config';
import {
  createDefaultAppConfig,
  createAppearanceProfiles,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

describe('C10 note appearance presets', () => {
  const defaultConfig = createDefaultAppConfig();

  function resolveProfile(
    id: 'scale' | 'pitch-class',
    profiles: AppearanceProfiles,
  ) {
    return resolveAppearanceProfile(id, profiles, defaultConfig.appearance);
  }

  test('provides five-target scale and pitch-class profiles', () => {
    const presets = createAppearanceProfiles();
    expect(presets.scale).toMatchObject({
      keyboard: { baseSource: 'theme', outsideScale: { enabled: true } },
      notes: {
        soundSource: 'track',
        outsideScale: { enabled: false },
        velocity: { base: false, sound: false },
      },
    });
    expect(presets['pitch-class'].keyboard.baseSource).toBe('theme');
    expect(presets['pitch-class'].keyboard).toEqual(presets.scale.keyboard);
    expect(presets['pitch-class'].notes.soundSource).toBe('pitch-class');
    for (const target of ['tonnetz', 'background', 'notes', 'glow'] as const)
      expect(presets['pitch-class'][target].outsideScale.enabled).toBe(false);
    expect(presets['pitch-class'].keyboard.outsideScale.enabled).toBe(true);
    expect(presets['pitch-class'].keyboard.blackKey.enabled).toBe(true);
    expect(presets['pitch-class']).not.toHaveProperty('pitchClassColors');
  });

  test('pitch-class profile enables the configured pitch sound while leaving keyboard colors unchanged', () => {
    const profiles = createAppearanceProfiles();
    const analyzed = resolveProfile('pitch-class', profiles);
    const standard = resolveProfile('scale', profiles);
    expect(analyzed.ok).toBe(true);
    expect(standard.ok).toBe(true);
    if (!analyzed.ok || !standard.ok) return;
    const applied = applyConfigPatch(
      createDefaultAppConfig(),
      deepFreeze({ appearance: analyzed.value }),
    );
    const standardApplied = applyConfigPatch(
      createDefaultAppConfig(),
      deepFreeze({ appearance: standard.value }),
    );
    expect(applied.ok && standardApplied.ok).toBe(true);
    if (!applied.ok || !standardApplied.ok) return;
    const appearance = resolveAppearance(
      applied.value.appearance,
      createThemePresets(),
    );
    const standardAppearance = resolveAppearance(
      standardApplied.value.appearance,
      createThemePresets(),
    );
    const keyboard = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 0, inScale: true }),
      'keyboard',
      appearance,
    );
    const standardKeyboard = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 0, inScale: true }),
      'keyboard',
      standardAppearance,
    );
    const tonnetz = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 0, inScale: false }),
      'tonnetz',
      appearance,
    );
    expect(keyboard.ok && standardKeyboard.ok && tonnetz.ok).toBe(true);
    if (keyboard.ok && standardKeyboard.ok && tonnetz.ok) {
      expect(keyboard.value).toEqual(standardKeyboard.value);
      expect(tonnetz.value.fill.l).toBeCloseTo(0.2726, 12);
      expect(tonnetz.value.fill.c).toBeCloseTo(0.026630224361822715, 12);
      expect(tonnetz.value.fill.h).toBeCloseTo(354.7039628374694, 12);
      expect(tonnetz.value.fill.alpha).toBe(1);
    }
  });

  test('resolves an injected preset deeply frozen and applicable as one appearance patch', () => {
    const presets = createAppearanceProfiles();
    const resolved = resolveProfile('pitch-class', presets);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(Object.isFrozen(resolved.value)).toBe(true);
    expect(resolved.value).not.toHaveProperty('pitchClassColors');
    const applied = applyConfigPatch(
      createDefaultAppConfig(),
      deepFreeze({
        appearance: resolved.value,
      }),
    );
    expect(applied.ok).toBe(true);
    if (applied.ok)
      expect(applied.value.appearance).toMatchObject(resolved.value);
  });

  test('keeps the theme and track palette when reapplying a profile after an individual appearance edit', () => {
    const base = createDefaultAppConfig();
    const configured = applyConfigPatch(
      base,
      deepFreeze({
        appearance: {
          themePreset: 'light',
          themeOverrides: {
            colors: { text: { l: 0.2, c: 0.01, h: 210, alpha: 1 } },
            trackPalette: createThemePresets().light.trackPalette,
          },
        },
      }),
    );
    expect(configured.ok).toBe(true);
    if (!configured.ok) return;
    const edited = applyConfigPatch(
      configured.value,
      deepFreeze({
        appearance: {
          notes: { soundSource: 'pitch-class' },
          background: { opacity: 0.4 },
        },
      }),
    );
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    const preset = resolveProfile('scale', createAppearanceProfiles());
    expect(preset.ok).toBe(true);
    if (!preset.ok) return;
    const reapplied = applyConfigPatch(
      edited.value,
      deepFreeze({
        appearance: preset.value,
      }),
    );
    expect(reapplied.ok).toBe(true);
    if (reapplied.ok) {
      expect(reapplied.value.appearance.themePreset).toBe('light');
      expect(reapplied.value.appearance.themeOverrides).toEqual(
        edited.value.appearance.themeOverrides,
      );
      expect(reapplied.value.appearance.themeOverrides.trackPalette).toEqual(
        edited.value.appearance.themeOverrides.trackPalette,
      );
      expect(reapplied.value.appearance.notes.soundSource).toBe('track');
      expect(reapplied.value.appearance.background.opacity).toBe(
        base.appearance.background.opacity,
      );
    }
  });

  test('rejects unknown and retired identifiers and invalid preset values', () => {
    const presets = createAppearanceProfiles();
    expect(
      resolveAppearanceProfile(
        'unknown' as 'scale',
        presets,
        defaultConfig.appearance,
      ).ok,
    ).toBe(false);
    expect(
      resolveAppearanceProfile(
        'track-glow' as AppearanceProfileId,
        presets,
        defaultConfig.appearance,
      ).ok,
    ).toBe(false);
    const malformed = deepFreeze({
      ...presets,
      scale: {
        ...presets.scale,
        notes: { ...presets.scale.notes, opacity: 2 },
      },
    }) as unknown as AppearanceProfiles;
    expect(resolveProfile('scale', malformed)).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'notes.opacity',
          code: 'InvalidValue',
        }),
      ]),
    });
    const missing = deepFreeze({
      ...presets,
      scale: {
        ...presets.scale,
        keyboard: {
          ...presets.scale.keyboard,
          outsideScale: {},
        },
      },
    }) as unknown as AppearanceProfiles;
    expect(() => resolveProfile('scale', missing)).not.toThrow();
    expect(resolveProfile('scale', missing).ok).toBe(false);
    const missingVelocityFlag = deepFreeze({
      ...presets,
      scale: {
        ...presets.scale,
        notes: {
          ...presets.scale.notes,
          velocity: { base: true },
        },
      },
    }) as unknown as AppearanceProfiles;
    expect(resolveProfile('scale', missingVelocityFlag)).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'notes.velocity.sound',
          code: 'InvalidValue',
        }),
      ]),
    });
    for (const customBaseColor of [null, undefined]) {
      const malformedBaseColor = deepFreeze({
        ...presets,
        scale: {
          ...presets.scale,
          keyboard: { ...presets.scale.keyboard, customBaseColor },
        },
      }) as unknown as AppearanceProfiles;
      expect(() => resolveProfile('scale', malformedBaseColor)).not.toThrow();
      expect(resolveProfile('scale', malformedBaseColor)).toMatchObject({
        ok: false,
        error: expect.arrayContaining([
          expect.objectContaining({
            path: 'keyboard.customBaseColor',
            code: 'InvalidValue',
          }),
        ]),
      });
    }
    const overflow = deepFreeze({
      ...presets,
      scale: {
        ...presets.scale,
        keyboard: {
          ...presets.scale.keyboard,
          baseSource: 'custom',
          customBaseColor: {
            white: {
              inScale: { l: 0.5, c: Number.MAX_VALUE, h: 10, alpha: 1 },
              outsideScale: { l: 0.5, c: Number.MAX_VALUE, h: 10, alpha: 1 },
            },
            black: {
              inScale: { l: 0.5, c: Number.MAX_VALUE, h: 10, alpha: 1 },
              outsideScale: { l: 0.5, c: Number.MAX_VALUE, h: 10, alpha: 1 },
            },
          },
          outsideScale: {
            enabled: true,
            modulation: {
              ...presets.scale.keyboard.outsideScale.modulation,
              chromaScale: 2,
            },
          },
        },
      },
    }) as unknown as AppearanceProfiles;
    expect(resolveProfile('scale', overflow)).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'keyboard.outsideScale.modulation',
          code: 'InvalidValue',
        }),
      ]),
    });
  });

  test('resolves and applies only five-target policies while preserving active pitch colors', () => {
    const config = createDefaultAppConfig();
    const colors = Object.freeze(
      config.appearance.pitchClassColors.map((color, index) =>
        Object.freeze({ ...color, h: (color.h + index * 7) % 360 }),
      ),
    ) as typeof config.appearance.pitchClassColors;
    const changedColors = applyConfigPatch(
      config,
      deepFreeze({ appearance: { pitchClassColors: colors } }),
    );
    expect(changedColors.ok).toBe(true);
    if (!changedColors.ok) return;

    const profile = resolveAppearanceProfile(
      'pitch-class',
      deepFreeze(createAppearanceProfiles()),
      deepFreeze(changedColors.value.appearance),
    );
    expect(profile.ok).toBe(true);
    if (!profile.ok) return;
    expect(Object.keys(profile.value).sort()).toEqual(
      ['background', 'glow', 'keyboard', 'notes', 'tonnetz'].sort(),
    );
    const applied = applyConfigPatch(
      changedColors.value,
      deepFreeze({ appearance: profile.value }),
    );
    expect(applied.ok).toBe(true);
    if (applied.ok)
      expect(applied.value.appearance.pitchClassColors).toEqual(colors);
  });

  test('validates profile overflow against frozen current colors without changing inputs', () => {
    const config = createDefaultAppConfig();
    const invalidColors = deepFreeze(
      config.appearance.pitchClassColors.map((color, index) =>
        index === 0 ? { ...color, c: Number.MAX_VALUE } : color,
      ),
    ) as unknown as typeof config.appearance.pitchClassColors;
    const current = deepFreeze({
      ...config.appearance,
      pitchClassColors: invalidColors,
    });
    const baseProfiles = createAppearanceProfiles();
    const profiles = deepFreeze({
      ...baseProfiles,
      scale: {
        ...baseProfiles.scale,
        keyboard: {
          ...baseProfiles.scale.keyboard,
          soundSource: 'pitch-class',
          baseIntensity: 0,
          soundIntensity: 1,
          outsideScale: {
            enabled: true,
            modulation: {
              ...baseProfiles.scale.keyboard.outsideScale.modulation,
              chromaScale: 2,
            },
          },
        },
      },
    }) as unknown as AppearanceProfiles;
    const currentBefore = structuredClone(current);
    const profilesBefore = structuredClone(profiles);
    const result = resolveAppearanceProfile('scale', profiles, current);
    expect(result).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'keyboard.outsideScale.modulation',
          code: 'InvalidValue',
        }),
      ]),
    });
    expect(current).toEqual(currentBefore);
    expect(profiles).toEqual(profilesBefore);
  });
});
