import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  resolveAppearance,
  resolveAppearanceProfile,
  resolveGlowStyle,
  resolveNoteStyle,
  resolveRowStyle,
  resolveSurfaceStyle,
  resolveTrackColor,
} from '../../src/application/config';
import type {
  AppearancePatch,
  GlowStyleInput,
  NoteStyleInput,
  ResolvedAppearance,
} from '../../src/application/config';
import {
  createAppearanceProfiles,
  createDefaultAppConfig,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const defaults = createDefaultAppConfig();
const themes = createThemePresets();

function configured(patch: AppearancePatch = {}): ResolvedAppearance {
  const result = applyConfigPatch(defaults, deepFreeze({ appearance: patch }));
  if (!result.ok) throw new Error('test appearance patch rejected');
  return resolveAppearance(result.value.appearance, themes);
}

function note(overrides: Partial<NoteStyleInput> = {}): NoteStyleInput {
  return deepFreeze({
    pitchClass: 0,
    inScale: true,
    trackColor: null,
    velocity: 96,
    selected: false,
    preview: false,
    ...overrides,
  });
}

function glow(overrides: Partial<GlowStyleInput> = {}): GlowStyleInput {
  return deepFreeze({
    pitchClass: 0,
    inScale: true,
    trackColor: null,
    velocity: 96,
    level: 'active',
    ...overrides,
  });
}

describe('C10 target-specific pure style resolution', () => {
  test('uses explicit track color before the indexed track palette and normalizes hue', () => {
    const appearance = configured();
    const explicit = deepFreeze({ l: 0.61, c: 0.17, h: 390, alpha: 0.75 });
    expect(
      resolveTrackColor(
        deepFreeze({ colorIndex: 3, color: explicit }),
        appearance.theme,
      ),
    ).toEqual({
      ok: true,
      value: { l: 0.61, c: 0.17, h: 30, alpha: 0.75 },
    });
    expect(
      resolveTrackColor(
        deepFreeze({ colorIndex: 3, color: null }),
        appearance.theme,
      ),
    ).toEqual({
      ok: true,
      value: appearance.theme.trackPalette[3],
    });
    expect(Object.isFrozen(explicit)).toBe(true);
  });

  test('uses the matching source and ignores unrelated pitch-class entries', () => {
    const appearance = configured({ notes: { source: 'pitch-class' } });
    const input = note({
      pitchClass: 4,
      trackColor: deepFreeze({ l: 0.2, c: 0.1, h: 20, alpha: 1 }),
    });
    const before = structuredClone(input);
    const result = resolveNoteStyle(input, appearance);
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(result.value.fill).toEqual(appearance.pitchClassColors[4]);
    expect(input).toEqual(before);
    expect(Object.isFrozen(input)).toBe(true);

    const changed = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          notes: { source: 'pitch-class' },
          pitchClassColors: Object.freeze(
            appearance.pitchClassColors.map((color, index) =>
              index === 8 ? { ...color, l: 0.23 } : color,
            ),
          ) as unknown as typeof appearance.pitchClassColors,
        },
      }),
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    const unchanged = resolveNoteStyle(
      input,
      resolveAppearance(changed.value.appearance, themes),
    );
    expect(unchanged.ok).toBe(true);
    if (result.ok && unchanged.ok)
      expect(unchanged.value.fill).toEqual(result.value.fill);
  });

  test('mixes L and C in OKLCH with hue from an achromatic endpoint and source alpha', () => {
    const source = deepFreeze({ l: 0.8, c: 0.1, h: 350, alpha: 0.6 });
    const appearance = configured({
      themeOverrides: {
        colors: { intensityBase: { l: 0.2, c: 0, h: 90, alpha: 1 } },
      },
      keyboard: { source: 'solid', solidColor: source, intensity: 0.5 },
    });
    const result = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      'keyboard',
      appearance,
    );
    expect(result).toMatchObject({
      ok: true,
      value: { fill: { l: 0.5, c: 0.05, h: 350, alpha: 0.6 } },
    });
  });

  test('uses neutral theme-specific intensity bases near each canvas background', () => {
    const dark = configured();
    const light = configured({ themePreset: 'light' });
    expect(dark.theme.colors.intensityBase).toEqual({
      l: 0.17,
      c: 0,
      h: 0,
      alpha: 1,
    });
    expect(light.theme.colors.intensityBase).toEqual({
      l: 0.97,
      c: 0,
      h: 0,
      alpha: 1,
    });
  });

  test('uses the shorter hue arc across zero and the source hue when both colors are achromatic', () => {
    const wrapping = configured({
      themeOverrides: {
        colors: { intensityBase: { l: 0.2, c: 0.1, h: 350, alpha: 1 } },
      },
      keyboard: {
        source: 'solid',
        solidColor: { l: 0.8, c: 0.1, h: 10, alpha: 0.7 },
        intensity: 0.5,
      },
    });
    const achromatic = configured({
      themeOverrides: {
        colors: { intensityBase: { l: 0.2, c: 0, h: 90, alpha: 1 } },
      },
      keyboard: {
        source: 'solid',
        solidColor: { l: 0.8, c: 0, h: 257, alpha: 0.4 },
        intensity: 0.5,
      },
    });
    const wrapResult = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      'keyboard',
      wrapping,
    );
    const achromaticResult = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      'keyboard',
      achromatic,
    );
    expect(wrapResult.ok && wrapResult.value.fill.h).toBe(0);
    expect(achromaticResult.ok && achromaticResult.value.fill.h).toBe(257);
  });

  test('intensity endpoints preserve the source and use the theme base exactly', () => {
    const source = deepFreeze({ l: 0.81, c: 0.13, h: 33, alpha: 0.4 });
    const base = deepFreeze({ l: 0.19, c: 0, h: 100, alpha: 0.9 });
    for (const [intensity, expected] of [
      [0, { ...base, alpha: source.alpha }],
      [1, source],
    ] as const) {
      const appearance = configured({
        themeOverrides: { colors: { intensityBase: base } },
        keyboard: { source: 'solid', solidColor: source, intensity },
      });
      const result = resolveSurfaceStyle(
        deepFreeze({ pitchClass: 0, inScale: true }),
        'keyboard',
        appearance,
      );
      expect(result.ok && result.value.fill).toEqual(expected);
    }
  });

  test('resolves row background independently and applies scale adjustment once', () => {
    const source = deepFreeze({ l: 0.42, c: 0.12, h: 218, alpha: 0.5 });
    const appearance = configured({
      background: {
        source: 'solid',
        solidColor: source,
        opacity: 0.4,
        outsideScale: {
          enabled: true,
          modulation: {
            lightnessScale: 0.5,
            lightnessOffset: 0,
            chromaScale: 1,
          },
        },
      },
    });
    const outside = resolveRowStyle(
      deepFreeze({ pitchClass: 3, inScale: false }),
      appearance,
    );
    const inside = resolveRowStyle(
      deepFreeze({ pitchClass: 3, inScale: true }),
      appearance,
    );
    expect(outside.ok && inside.ok).toBe(true);
    if (outside.ok && inside.ok) {
      expect(outside.value.fill.l).toBe(0.21);
      expect(inside.value.fill).toEqual(source);
      expect(outside.value.opacity).toBe(0.4);
    }
  });

  test('keeps keyboard, tonnetz, background, notes, and glow settings independent', () => {
    const appearance = configured({
      keyboard: {
        source: 'solid',
        solidColor: { l: 0.2, c: 0.05, h: 20, alpha: 1 },
      },
      tonnetz: {
        source: 'solid',
        solidColor: { l: 0.4, c: 0.05, h: 40, alpha: 1 },
      },
      background: {
        source: 'solid',
        solidColor: { l: 0.6, c: 0.05, h: 60, alpha: 1 },
      },
      notes: {
        source: 'solid',
        solidColor: { l: 0.7, c: 0.05, h: 80, alpha: 1 },
      },
      glow: {
        source: 'solid',
        solidColor: { l: 0.8, c: 0.05, h: 100, alpha: 1 },
      },
    });
    const keyboard = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      'keyboard',
      appearance,
    );
    const tonnetz = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      'tonnetz',
      appearance,
    );
    const background = resolveRowStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      appearance,
    );
    const noteStyle = resolveNoteStyle(note(), appearance);
    const glowStyle = resolveGlowStyle(glow(), appearance);
    expect(
      [keyboard, tonnetz, background, noteStyle, glowStyle].every(
        (result) => result.ok,
      ),
    ).toBe(true);
    if (
      keyboard.ok &&
      tonnetz.ok &&
      background.ok &&
      noteStyle.ok &&
      glowStyle.ok
    ) {
      expect([
        keyboard.value.fill.l,
        tonnetz.value.fill.l,
        background.value.fill.l,
        noteStyle.value.fill.l,
        glowStyle.value.fill.l,
      ]).toEqual([0.2, 0.4, 0.6, 0.7, 0.8]);
    }
  });

  test('mixes source with theme intensity base before outside-scale adjustment', () => {
    const color = deepFreeze({ l: 0.6, c: 0.12, h: 218, alpha: 0.7 });
    const appearance = configured({
      keyboard: {
        source: 'solid',
        solidColor: color,
        intensity: 0.5,
        outsideScale: {
          enabled: true,
          modulation: {
            lightnessScale: 0.5,
            lightnessOffset: -0.05,
            chromaScale: 0.5,
          },
        },
      },
    });
    const result = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: false }),
      'keyboard',
      appearance,
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.fill.l).toBeCloseTo(0.1425, 14);
      expect(result.value.fill).toMatchObject({ c: 0.03, h: 218, alpha: 0.7 });
    }
  });

  test('intensity one preserves source and applies outside-scale adjustment independently', () => {
    const color = deepFreeze({ l: 0.6, c: 0.12, h: 218, alpha: 0.7 });
    const outside = deepFreeze({
      lightnessScale: 0.5,
      lightnessOffset: -0.05,
      chromaScale: 0.5,
    });
    const appearance = configured({
      keyboard: {
        source: 'solid',
        solidColor: color,
        intensity: 1,
        outsideScale: { enabled: true, modulation: outside },
      },
      tonnetz: {
        source: 'solid',
        solidColor: color,
        intensity: 1,
        outsideScale: { enabled: true, modulation: outside },
      },
      background: {
        source: 'solid',
        solidColor: color,
        intensity: 1,
        outsideScale: { enabled: true, modulation: outside },
      },
      notes: {
        source: 'solid',
        solidColor: color,
        intensity: 1,
        outsideScale: { enabled: true, modulation: outside },
      },
      glow: {
        source: 'solid',
        solidColor: color,
        intensity: 1,
        outsideScale: { enabled: true, modulation: outside },
      },
    });

    const keyboard = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      'keyboard',
      appearance,
    );
    const outsideKeyboard = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: false }),
      'keyboard',
      appearance,
    );
    const tonnetz = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      'tonnetz',
      appearance,
    );
    const background = resolveRowStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      appearance,
    );
    const noteStyle = resolveNoteStyle(
      note({ inScale: true, trackColor: color }),
      appearance,
    );
    const outsideNoteStyle = resolveNoteStyle(
      note({ inScale: false, trackColor: color }),
      appearance,
    );
    const glowStyle = resolveGlowStyle(
      deepFreeze({
        pitchClass: 0,
        inScale: true,
        velocity: 90,
        level: 'active',
        trackColor: color,
      }),
      appearance,
    );

    for (const result of [keyboard, tonnetz, background, noteStyle, glowStyle])
      expect(result.ok).toBe(true);
    expect(outsideKeyboard.ok).toBe(true);
    expect(outsideNoteStyle.ok).toBe(true);
    if (keyboard.ok) expect(keyboard.value.fill).toEqual(color);
    if (tonnetz.ok) expect(tonnetz.value.fill).toEqual(color);
    if (background.ok) expect(background.value.fill).toEqual(color);
    if (noteStyle.ok) expect(noteStyle.value.fill).toEqual(color);
    if (glowStyle.ok) expect(glowStyle.value.fill).toEqual(color);
    if (outsideKeyboard.ok)
      expect(outsideKeyboard.value.fill).toMatchObject({ l: 0.25, c: 0.06 });
    if (outsideNoteStyle.ok)
      expect(outsideNoteStyle.value.fill).toMatchObject({ l: 0.25, c: 0.06 });
  });

  test('keeps exact source color at intensity one', () => {
    const appearance = configured({
      keyboard: {
        source: 'solid',
        solidColor: { l: 0.9, c: 0.02, h: 260, alpha: 1 },
        intensity: 1,
      },
    });
    const result = resolveSurfaceStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      'keyboard',
      appearance,
    );
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(result.value.fill).toEqual({ l: 0.9, c: 0.02, h: 260, alpha: 1 });
  });

  test('uses contrast labels and selection emphasis while exposing note opacity', () => {
    const appearance = configured({
      notes: {
        source: 'solid',
        solidColor: { l: 0.2, c: 0.08, h: 260, alpha: 0.8 },
        opacity: 0.5,
        previewOpacity: 0.4,
      },
    });
    const normal = resolveNoteStyle(note(), appearance);
    const selected = resolveNoteStyle(note({ selected: true }), appearance);
    const preview = resolveNoteStyle(note({ preview: true }), appearance);
    expect(normal.ok && selected.ok && preview.ok).toBe(true);
    if (normal.ok && selected.ok && preview.ok) {
      expect(normal.value.label).toEqual(appearance.theme.colors.labelOnDark);
      expect(selected.value.fill).not.toEqual(normal.value.fill);
      expect(selected.value.outline).toEqual(
        appearance.theme.colors.selectionOutline,
      );
      expect(normal.value.opacity).toBe(0.5);
      expect(preview.value.opacity).toBe(0.2);
    }
  });

  test('mixes only selected note fills by notes.selectionMixRatio', () => {
    const appearance = configured({
      notes: {
        source: 'solid',
        solidColor: { l: 0.5, c: 0.1, h: 200, alpha: 1 },
        selectionMixRatio: 0.25,
      },
    });
    const normal = resolveNoteStyle(note(), appearance);
    const selected = resolveNoteStyle(note({ selected: true }), appearance);
    const preview = resolveNoteStyle(note({ preview: true }), appearance);
    expect(normal.ok && selected.ok && preview.ok).toBe(true);
    if (normal.ok && selected.ok && preview.ok) {
      expect(normal.value.fill).toEqual({ l: 0.5, c: 0.1, h: 200, alpha: 1 });
      expect(selected.value.fill.l).toBe(0.625);
      expect(selected.value.fill.c).toBeCloseTo(0.075, 12);
      expect(selected.value.fill.h).toBeCloseTo(200, 12);
      expect(selected.value.outline).toEqual(
        appearance.theme.colors.selectionOutline,
      );
      expect(preview.value.fill).toEqual(normal.value.fill);
    }
  });

  test('selection mix endpoints and unrelated glow colors are independent', () => {
    const source = { l: 0.48, c: 0.08, h: 165, alpha: 0.6 };
    const noMix = configured({
      notes: { source: 'solid', solidColor: source, selectionMixRatio: 0 },
      glow: { source: 'solid', solidColor: source },
    });
    const fullMix = configured({
      notes: { source: 'solid', solidColor: source, selectionMixRatio: 1 },
      glow: { source: 'solid', solidColor: source },
    });
    const ordinary = resolveNoteStyle(note(), noMix);
    const unselectedAtFull = resolveNoteStyle(note(), fullMix);
    const zeroSelected = resolveNoteStyle(note({ selected: true }), noMix);
    const fullSelected = resolveNoteStyle(note({ selected: true }), fullMix);
    const noMixOutline = resolveNoteStyle(note(), noMix);
    const fullMixOutline = resolveNoteStyle(note(), fullMix);
    const noMixGlow = resolveGlowStyle(glow({ level: 'selected' }), noMix);
    const fullMixGlow = resolveGlowStyle(glow({ level: 'selected' }), fullMix);
    expect(
      [
        ordinary,
        unselectedAtFull,
        zeroSelected,
        fullSelected,
        noMixOutline,
        fullMixOutline,
        noMixGlow,
        fullMixGlow,
      ].every((result) => result.ok),
    ).toBe(true);
    if (
      ordinary.ok &&
      unselectedAtFull.ok &&
      zeroSelected.ok &&
      fullSelected.ok &&
      noMixOutline.ok &&
      fullMixOutline.ok &&
      noMixGlow.ok &&
      fullMixGlow.ok
    ) {
      expect(unselectedAtFull.value.fill).toEqual(ordinary.value.fill);
      expect(zeroSelected.value.fill).toEqual(ordinary.value.fill);
      expect(fullSelected.value.fill).toEqual(
        noMix.theme.colors.selectionOutline,
      );
      expect(fullMixOutline.value.outline).toEqual(noMixOutline.value.outline);
      expect(fullMixGlow.value.fill).toEqual(noMixGlow.value.fill);
    }
  });

  test('keeps glow fill and label equal across levels and themes', () => {
    const trackColor = deepFreeze({ l: 0.52, c: 0.11, h: 210, alpha: 0.8 });
    for (const themePreset of ['dark', 'light'] as const) {
      for (const source of ['track', 'pitch-class', 'solid'] as const) {
        const appearance = configured({
          themePreset,
          glow: {
            source,
            solidColor: { l: 0.57, c: 0.12, h: 175, alpha: 0.7 },
            intensity: 0.65,
            outsideScale: { enabled: true },
            surfaceOpacity: { preview: 0.2, active: 0.6, selected: 0.9 },
            backgroundOpacity: { preview: 0.1, active: 0.3, selected: 0.5 },
          },
        });
        const styles = (['preview', 'active', 'selected'] as const).map(
          (level) =>
            resolveGlowStyle(
              glow({ level, trackColor, inScale: false }),
              appearance,
            ),
        );
        expect(styles.every((style) => style.ok)).toBe(true);
        if (styles.every((style) => style.ok)) {
          const [preview, active, selected] = styles;
          if (preview?.ok && active?.ok && selected?.ok) {
            expect(preview.value.fill).toEqual(active.value.fill);
            expect(active.value.fill).toEqual(selected.value.fill);
            expect(preview.value.label).toEqual(active.value.label);
            expect(active.value.label).toEqual(selected.value.label);
            expect([
              preview.value.opacity,
              active.value.opacity,
              selected.value.opacity,
            ]).toEqual([0.2, 0.6, 0.9]);
            expect([
              preview.value.backgroundOpacity,
              active.value.backgroundOpacity,
              selected.value.backgroundOpacity,
            ]).toEqual([0.1, 0.3, 0.5]);
          }
        }
      }
    }
    const invalidOutline = deepFreeze({
      ...configured(),
      theme: {
        ...configured().theme,
        colors: {
          ...configured().theme.colors,
          selectionOutline: { l: Number.NaN, c: 0, h: 0, alpha: 1 },
        },
      },
    }) as unknown as ResolvedAppearance;
    expect(
      resolveGlowStyle(
        glow({
          level: 'selected',
          trackColor: { l: 0.5, c: 0.1, h: 90, alpha: 1 },
        }),
        invalidOutline,
      ).ok,
    ).toBe(true);
  });

  test('selection emphasis follows the outline direction in both themes', () => {
    const sample = { l: 0.5, c: 0.1, h: 200, alpha: 1 };
    const dark = configured({ notes: { source: 'solid', solidColor: sample } });
    const lightConfig = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themePreset: 'light',
          notes: { source: 'solid', solidColor: sample },
        },
      }),
    );
    expect(lightConfig.ok).toBe(true);
    if (!lightConfig.ok) return;
    const light = resolveAppearance(lightConfig.value.appearance, themes);
    const darkNormal = resolveNoteStyle(note(), dark);
    const darkSelected = resolveNoteStyle(note({ selected: true }), dark);
    const lightNormal = resolveNoteStyle(note(), light);
    const lightSelected = resolveNoteStyle(note({ selected: true }), light);
    expect(
      darkNormal.ok && darkSelected.ok && lightNormal.ok && lightSelected.ok,
    ).toBe(true);
    if (
      darkNormal.ok &&
      darkSelected.ok &&
      lightNormal.ok &&
      lightSelected.ok
    ) {
      expect(darkSelected.value.fill.l).toBeGreaterThan(
        darkNormal.value.fill.l,
      );
      expect(lightSelected.value.fill.l).toBeLessThan(lightNormal.value.fill.l);
    }
  });

  test('analysis profile keeps glow with notes, contrasts the tonnetz, and preserves the standard keyboard', () => {
    const profiles = createAppearanceProfiles();
    const profile = resolveAppearanceProfile(
      'pitch-class',
      profiles,
      defaults.appearance,
    );
    const standardProfile = resolveAppearanceProfile(
      'scale',
      profiles,
      defaults.appearance,
    );
    expect(profile.ok && standardProfile.ok).toBe(true);
    if (!profile.ok || !standardProfile.ok) return;
    for (const themePreset of ['dark', 'light'] as const) {
      const applied = applyConfigPatch(
        defaults,
        deepFreeze({ appearance: { ...profile.value, themePreset } }),
      );
      const standardApplied = applyConfigPatch(
        defaults,
        deepFreeze({ appearance: { ...standardProfile.value, themePreset } }),
      );
      expect(applied.ok && standardApplied.ok).toBe(true);
      if (!applied.ok || !standardApplied.ok) continue;
      const appearance = resolveAppearance(applied.value.appearance, themes);
      const standardAppearance = resolveAppearance(
        standardApplied.value.appearance,
        themes,
      );
      for (const inScale of [true, false]) {
        for (const velocity of [1, 127]) {
          const keyboard = resolveSurfaceStyle(
            deepFreeze({ pitchClass: 0, inScale }),
            'keyboard',
            appearance,
          );
          const standardKeyboard = resolveSurfaceStyle(
            deepFreeze({ pitchClass: 0, inScale }),
            'keyboard',
            standardAppearance,
          );
          const tonnetz = resolveSurfaceStyle(
            deepFreeze({ pitchClass: 0, inScale }),
            'tonnetz',
            appearance,
          );
          const glowing = resolveGlowStyle(
            glow({ pitchClass: 0, inScale, velocity, level: 'active' }),
            appearance,
          );
          const noteStyle = resolveNoteStyle(
            note({
              pitchClass: 0,
              inScale,
              velocity,
              trackColor: appearance.theme.trackPalette[0],
            }),
            appearance,
          );
          expect(
            keyboard.ok &&
              standardKeyboard.ok &&
              tonnetz.ok &&
              glowing.ok &&
              noteStyle.ok,
          ).toBe(true);
          if (
            keyboard.ok &&
            standardKeyboard.ok &&
            tonnetz.ok &&
            glowing.ok &&
            noteStyle.ok
          ) {
            expect(keyboard.value).toEqual(standardKeyboard.value);
            expect(tonnetz.value.fill.l).toBeCloseTo(
              themePreset === 'dark' ? 0.2726 : 0.9286,
              14,
            );
            expect(glowing.value.fill).toEqual(noteStyle.value.fill);
            expect(
              Math.abs(glowing.value.fill.l - tonnetz.value.fill.l),
            ).toBeGreaterThan(0.1);
          }
        }
      }
    }
  });

  test('standard profile keeps the idle node restrained and track glow chromatic in both themes', () => {
    const profiles = createAppearanceProfiles();
    const profile = resolveAppearanceProfile(
      'scale',
      profiles,
      defaults.appearance,
    );
    expect(profile.ok).toBe(true);
    if (!profile.ok) return;
    for (const themePreset of ['dark', 'light'] as const) {
      const applied = applyConfigPatch(
        defaults,
        deepFreeze({ appearance: { ...profile.value, themePreset } }),
      );
      expect(applied.ok).toBe(true);
      if (!applied.ok) continue;
      const appearance = resolveAppearance(applied.value.appearance, themes);
      for (const inScale of [true, false]) {
        const surface = resolveSurfaceStyle(
          deepFreeze({ pitchClass: 0, inScale }),
          'keyboard',
          appearance,
        );
        const glowing = resolveGlowStyle(
          glow({
            inScale,
            trackColor: appearance.theme.trackPalette[0],
            level: 'active',
          }),
          appearance,
        );
        expect(surface.ok && glowing.ok).toBe(true);
        if (surface.ok && glowing.ok)
          expect(glowing.value.fill.c).toBeGreaterThan(surface.value.fill.c);
      }
    }
  });

  test('applies velocity lightness monotonically and preserves chroma, hue, and alpha', () => {
    const appearance = configured({
      notes: {
        source: 'solid',
        velocity: { mode: 'lightness', minLightnessRatio: 0.4 },
      },
    });
    const low = resolveNoteStyle(note({ velocity: 1 }), appearance);
    const high = resolveNoteStyle(note({ velocity: 127 }), appearance);
    expect(low.ok && high.ok).toBe(true);
    if (low.ok && high.ok) {
      expect(low.value.fill.l).toBe(appearance.solidColors.notes.l * 0.4);
      expect(high.value.fill.l).toBe(appearance.solidColors.notes.l);
      expect(low.value.fill.c).toBe(appearance.solidColors.notes.c);
      expect(low.value.fill.h).toBe(appearance.solidColors.notes.h);
      expect(low.value.fill.alpha).toBe(appearance.solidColors.notes.alpha);
    }
  });

  test('shares glow fill while keeping surface and background opacity separate', () => {
    const appearance = configured({
      glow: {
        source: 'solid',
        solidColor: { l: 0.7, c: 0.1, h: 120, alpha: 1 },
        opacity: 0.5,
        surfaceOpacity: { active: 0.4 },
        backgroundOpacity: { active: 0.2 },
      },
    });
    const result = resolveGlowStyle(glow({ level: 'active' }), appearance);
    expect(result).toEqual({
      ok: true,
      value: {
        fill: appearance.solidColors.glow,
        label: appearance.theme.colors.labelOnLight,
        opacity: 0.2,
        backgroundOpacity: 0.1,
      },
    });
  });

  test('rejects invalid pitch classes, velocities, flags, and glow levels', () => {
    const appearance = configured();
    for (const pitchClass of [-1, 12, 0.5]) {
      expect(
        resolveSurfaceStyle(
          deepFreeze({ pitchClass, inScale: true }),
          'keyboard',
          appearance,
        ),
      ).toMatchObject({ ok: false, error: { code: 'InvalidPitchClass' } });
      expect(
        resolveNoteStyle(deepFreeze({ ...note(), pitchClass }), appearance),
      ).toMatchObject({ ok: false, error: { code: 'InvalidPitchClass' } });
    }
    for (const velocity of [0, 128, 1.5])
      expect(resolveNoteStyle(note({ velocity }), appearance)).toMatchObject({
        ok: false,
        error: { code: 'InvalidStyleInput' },
      });
    expect(
      resolveNoteStyle(
        deepFreeze({ ...note(), selected: 1 }) as unknown as NoteStyleInput,
        appearance,
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidStyleInput' } });
    expect(
      resolveNoteStyle(
        deepFreeze({ ...note(), preview: 'yes' }) as unknown as NoteStyleInput,
        appearance,
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidStyleInput' } });
    expect(
      resolveGlowStyle(
        deepFreeze({ ...glow(), level: 'bright' }) as unknown as GlowStyleInput,
        appearance,
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidStyleInput' } });
    const missingNoteFlags = deepFreeze({
      pitchClass: 0,
      inScale: true,
      trackColor: { l: 0.72, c: 0.17, h: 145, alpha: 1 },
      velocity: 96,
    });
    expect(
      resolveNoteStyle(
        deepFreeze(missingNoteFlags) as unknown as NoteStyleInput,
        appearance,
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidStyleInput' } });
    const missingGlowLevel = deepFreeze({
      pitchClass: 0,
      inScale: true,
      trackColor: { l: 0.72, c: 0.17, h: 145, alpha: 1 },
      velocity: 96,
    });
    expect(
      resolveGlowStyle(
        deepFreeze(missingGlowLevel) as unknown as GlowStyleInput,
        appearance,
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidStyleInput' } });
  });

  test('rejects malformed target preferences and finite overflow', () => {
    const badPrefs = deepFreeze({
      ...configured(),
      notes: {
        ...configured().notes,
        velocity: { mode: 'lightness', minLightnessRatio: Number.NaN },
      },
    }) as unknown as ResolvedAppearance;
    expect(resolveNoteStyle(note(), badPrefs)).toMatchObject({
      ok: false,
      error: { code: 'InvalidStyleInput' },
    });
    const invalidSource = deepFreeze({
      ...configured(),
      notes: { ...configured().notes, source: 'invalid' },
    }) as unknown as ResolvedAppearance;
    expect(resolveNoteStyle(note(), invalidSource)).toMatchObject({
      ok: false,
      error: { code: 'InvalidStyleInput' },
    });
    const invalidOutside = deepFreeze({
      ...configured(),
      notes: {
        ...configured().notes,
        outsideScale: {
          enabled: 'yes',
          modulation: configured().notes.outsideScale.modulation,
        },
      },
    }) as unknown as ResolvedAppearance;
    expect(resolveNoteStyle(note(), invalidOutside)).toMatchObject({
      ok: false,
      error: { code: 'InvalidStyleInput' },
    });
    const invalidOpacity = deepFreeze({
      ...configured(),
      glow: {
        ...configured().glow,
        surfaceOpacity: {
          ...configured().glow.surfaceOpacity,
          active: Number.NaN,
        },
      },
    }) as unknown as ResolvedAppearance;
    expect(resolveGlowStyle(glow(), invalidOpacity)).toMatchObject({
      ok: false,
      error: { code: 'InvalidStyleInput' },
    });
    const invalidLabel = deepFreeze({
      ...configured(),
      theme: {
        ...configured().theme,
        colors: {
          ...configured().theme.colors,
          labelOnDark: {
            ...configured().theme.colors.labelOnDark,
            l: Number.NaN,
          },
        },
      },
    }) as unknown as ResolvedAppearance;
    expect(resolveNoteStyle(note(), invalidLabel)).toMatchObject({
      ok: false,
      error: { code: 'InvalidColor' },
    });

    const invalidColor = deepFreeze({ l: 1.1, c: 0, h: 0, alpha: 1 });
    const badPalette = deepFreeze({
      ...configured({ notes: { source: 'pitch-class' } }),
      pitchClassColors: Object.freeze([
        invalidColor,
        ...defaults.appearance.pitchClassColors.slice(1),
      ]),
    }) as unknown as ResolvedAppearance;
    expect(resolveNoteStyle(note(), badPalette)).toMatchObject({
      ok: false,
      error: { code: 'InvalidColor' },
    });

    const invalidPatch = applyConfigPatch(
      defaults,
      deepFreeze({ appearance: { notes: { intensity: Number.NaN } } }),
    );
    expect(invalidPatch).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'appearance.notes.intensity',
          code: 'InvalidValue',
        }),
      ]),
    });
    const invalidAppearance = deepFreeze({
      ...configured(),
      notes: { ...configured().notes, intensity: Number.POSITIVE_INFINITY },
    }) as unknown as ResolvedAppearance;
    expect(resolveNoteStyle(note(), invalidAppearance)).toMatchObject({
      ok: false,
      error: { code: 'InvalidStyleInput' },
    });
    const invalidSelectionRatio = deepFreeze({
      ...configured(),
      notes: { ...configured().notes, selectionMixRatio: Number.NaN },
    }) as unknown as ResolvedAppearance;
    expect(
      resolveNoteStyle(note({ selected: true }), invalidSelectionRatio),
    ).toMatchObject({
      ok: false,
      error: { code: 'InvalidStyleInput' },
    });
    const base = configured();
    const missingRatioNotes: Record<string, unknown> = { ...base.notes };
    delete missingRatioNotes['selectionMixRatio'];
    const malformedRatioAppearances = [
      { ...base, notes: missingRatioNotes },
      { ...base, notes: { ...base.notes, selectionMixRatio: undefined } },
      { ...base, notes: { ...base.notes, selectionMixRatio: -0.01 } },
      { ...base, notes: { ...base.notes, selectionMixRatio: 1.01 } },
    ];
    for (const appearance of malformedRatioAppearances) {
      const invalid = deepFreeze(appearance) as unknown as ResolvedAppearance;
      expect(resolveNoteStyle(note({ selected: true }), invalid)).toMatchObject(
        {
          ok: false,
          error: { code: 'InvalidStyleInput' },
        },
      );
    }
  });

  test('returns frozen DTOs and keeps caller-owned input unchanged', () => {
    const input = deepFreeze({
      pitchClass: 0,
      inScale: true,
      trackColor: { l: 0.72, c: 0.17, h: 145, alpha: 1 },
      velocity: 80,
      selected: false,
      preview: false,
    });
    const original = structuredClone(input);
    const result = resolveNoteStyle(input, configured());
    expect(result.ok).toBe(true);
    expect(input).toEqual(original);
    if (result.ok) {
      expect(Object.isFrozen(result.value)).toBe(true);
      expect(Object.isFrozen(result.value.fill)).toBe(true);
      expect(Object.isFrozen(result.value.outline)).toBe(true);
    }
  });

  test('returns a Result error for a missing or malformed intensity base', () => {
    const valid = configured();
    const invalid = deepFreeze({
      ...valid,
      theme: {
        ...valid.theme,
        colors: {
          ...valid.theme.colors,
          intensityBase: { l: Number.NaN, c: 0, h: 0, alpha: 1 },
        },
      },
    }) as unknown as ResolvedAppearance;
    expect(
      resolveSurfaceStyle(
        deepFreeze({ pitchClass: 0, inScale: true }),
        'keyboard',
        invalid,
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidStyleInput' } });
  });
});
