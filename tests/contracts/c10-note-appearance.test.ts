import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  resolveAppearanceProfile,
  resolveAppearance,
  resolveSurfaceStyle,
} from '../../src/application/config';
import type { AppearanceProfiles } from '../../src/application/config';
import {
  createDefaultAppConfig,
  createAppearanceProfiles,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

describe('C10 note appearance presets', () => {
  test('provides complete scale, analysis, and track-glow profiles', () => {
    const presets = createAppearanceProfiles();
    expect(presets.scale).toMatchObject({
      keyboard: { source: 'solid', outsideScale: { enabled: true } },
      notes: {
        source: 'track',
        outsideScale: { enabled: false },
        velocity: { mode: 'none' },
      },
    });
    expect(presets['pitch-class'].keyboard.source).toBe('pitch-class');
    expect(presets['pitch-class'].notes.source).toBe('pitch-class');
    expect(presets['track-glow'].notes.source).toBe('track');
    expect(presets['track-glow'].glow.source).toBe('track');
    expect(presets['pitch-class'].pitchClassColors).toHaveLength(12);
    expect(presets['pitch-class'].pitchClassColors[0]).toEqual({
      l: 0.74,
      c: 0.13,
      h: 25,
      alpha: 1,
    });
    expect(presets['pitch-class'].pitchClassColors[1]?.h).toBe(235);
  });

  test('analysis profile applies its lightness and chroma adjustments to known pitch colors', () => {
    const profiles = createAppearanceProfiles();
    const analyzed = resolveAppearanceProfile('pitch-class', profiles);
    expect(analyzed.ok).toBe(true);
    if (!analyzed.ok) return;
    const applied = applyConfigPatch(
      createDefaultAppConfig(),
      deepFreeze({ appearance: analyzed.value }),
    );
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    const appearance = resolveAppearance(
      applied.value.appearance,
      createThemePresets(),
    );
    const inside = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      'keyboard',
      appearance,
    );
    const outside = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: false }),
      'keyboard',
      appearance,
    );
    expect(inside.ok && outside.ok).toBe(true);
    if (inside.ok && outside.ok) {
      expect(inside.value.fill.l).toBeCloseTo(0.481, 14);
      expect(inside.value.fill.c).toBeCloseTo(0.0715, 14);
      expect(inside.value.fill).toMatchObject({ h: 25, alpha: 1 });
      expect(outside.value.fill.l).toBeCloseTo(0.3367, 14);
      expect(outside.value.fill.c).toBeCloseTo(0.0572, 14);
      expect(outside.value.fill.h).toBe(25);
    }
  });

  test('resolves an injected preset deeply frozen and applicable as one appearance patch', () => {
    const presets = createAppearanceProfiles();
    const resolved = resolveAppearanceProfile('pitch-class', presets);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(Object.isFrozen(resolved.value)).toBe(true);
    expect(Object.isFrozen(resolved.value.pitchClassColors)).toBe(true);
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

  test('keeps the theme and track palette when reapplying after an individual appearance edit', () => {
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
          notes: { source: 'pitch-class' },
          background: { opacity: 0.4 },
        },
      }),
    );
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    const preset = resolveAppearanceProfile(
      'track-glow',
      createAppearanceProfiles(),
    );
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
      expect(reapplied.value.appearance.notes.source).toBe('track');
      expect(reapplied.value.appearance.background.opacity).toBe(0.12);
    }
  });

  test('rejects unknown identifiers and invalid preset values', () => {
    const presets = createAppearanceProfiles();
    expect(resolveAppearanceProfile('unknown' as 'scale', presets).ok).toBe(
      false,
    );
    const malformed = deepFreeze({
      ...presets,
      scale: {
        ...presets.scale,
        notes: { ...presets.scale.notes, opacity: 2 },
      },
    }) as unknown as AppearanceProfiles;
    expect(resolveAppearanceProfile('scale', malformed)).toMatchObject({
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
          source: 'solid',
          modulation: presets.scale.keyboard.modulation,
          outsideScale: {},
          opacity: 1,
        },
      },
    }) as unknown as AppearanceProfiles;
    expect(() => resolveAppearanceProfile('scale', missing)).not.toThrow();
    expect(resolveAppearanceProfile('scale', missing).ok).toBe(false);
    const overflow = deepFreeze({
      ...presets,
      scale: {
        ...presets.scale,
        keyboard: {
          ...presets.scale.keyboard,
          solidColor: { l: 0.5, c: Number.MAX_VALUE, h: 10, alpha: 1 },
          modulation: { lightnessScale: 1, lightnessOffset: 0, chromaScale: 2 },
        },
      },
    }) as unknown as AppearanceProfiles;
    expect(resolveAppearanceProfile('scale', overflow)).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'keyboard.modulation',
          code: 'InvalidValue',
        }),
      ]),
    });
  });
});
