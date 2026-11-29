import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  resolveConfig,
  resolveAppearance,
  resolveRowStyle,
  resolveSurfaceStyle,
} from '../../src/application/config';
import type { ConfigPatch } from '../../src/application/config';
import {
  createDefaultAppConfig,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const defaults = createDefaultAppConfig();
const themes = createThemePresets();
const color = (h: number, l = 0.5) => deepFreeze({ l, c: 0.1, h, alpha: 1 });
const malformedPatch = (value: unknown): ConfigPatch =>
  deepFreeze(value) as ConfigPatch;

describe('C10 key and scale base colors', () => {
  test('uses the assigned color for each surface, key shape, and scale state', () => {
    const input = deepFreeze({
      appearance: {
        keyboard: {
          baseSource: 'custom' as const,
          customBaseColor: {
            white: { inScale: color(0), outsideScale: color(90) },
            black: { inScale: color(180), outsideScale: color(270) },
          },
          soundSource: 'none' as const,
          baseIntensity: 1,
          outsideScale: {
            enabled: true,
            modulation: { lightnessScale: 1, chromaScale: 1 },
          },
          blackKey: {
            enabled: true,
            modulation: { lightnessScale: 1, chromaScale: 1 },
          },
        },
        tonnetz: {
          baseSource: 'custom' as const,
          customBaseColor: {
            white: { inScale: color(90), outsideScale: color(180) },
            black: { inScale: color(270), outsideScale: color(0) },
          },
          soundSource: 'none' as const,
          baseIntensity: 1,
          outsideScale: {
            enabled: true,
            modulation: { lightnessScale: 1, chromaScale: 1 },
          },
          blackKey: {
            enabled: true,
            modulation: { lightnessScale: 1, chromaScale: 1 },
          },
        },
      },
    });
    const before = structuredClone(input);
    const applied = applyConfigPatch(defaults, input);
    expect(applied.ok).toBe(true);
    expect(input).toEqual(before);
    expect(
      Object.isFrozen(input.appearance.keyboard.customBaseColor.white.inScale),
    ).toBe(true);
    if (!applied.ok) return;
    const appearance = resolveAppearance(applied.value.appearance, themes);

    const whiteInScale = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 0, inScale: true }),
      'keyboard',
      appearance,
    );
    const whiteOutside = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 0, inScale: false }),
      'keyboard',
      appearance,
    );
    const blackInScale = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 1, inScale: true }),
      'keyboard',
      appearance,
    );
    const blackOutside = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 1, inScale: false }),
      'keyboard',
      appearance,
    );
    expect(whiteInScale.ok && whiteInScale.value.fill).toEqual(color(0));
    expect(whiteOutside.ok && whiteOutside.value.fill).toEqual(color(90));
    expect(blackInScale.ok && blackInScale.value.fill).toEqual(color(180));
    expect(blackOutside.ok && blackOutside.value.fill).toEqual(color(270));

    const tonnetzWhite = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 0, inScale: true, keyShape: 'white' }),
      'tonnetz',
      appearance,
    );
    const tonnetzBlack = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 0, inScale: true, keyShape: 'black' }),
      'tonnetz',
      appearance,
    );
    const tonnetzUnknownShape = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 0, inScale: null, keyShape: null }),
      'tonnetz',
      appearance,
    );
    const tonnetzOutside = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 0, inScale: false, keyShape: 'black' }),
      'tonnetz',
      appearance,
    );
    expect(tonnetzWhite.ok && tonnetzWhite.value.fill).toEqual(color(90));
    const tonnetzWhiteOutside = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 0, inScale: false, keyShape: 'white' }),
      'tonnetz',
      appearance,
    );
    expect(tonnetzBlack.ok && tonnetzBlack.value.fill).toEqual(color(270));
    expect(tonnetzWhiteOutside.ok && tonnetzWhiteOutside.value.fill).toEqual(
      color(180),
    );
    expect(tonnetzUnknownShape.ok && tonnetzUnknownShape.value.fill).toEqual(
      color(90),
    );
    expect(tonnetzOutside.ok && tonnetzOutside.value.fill).toEqual(color(0));
  });

  test('falls back to the in-scale white swatch when either display toggle is off', () => {
    const input = deepFreeze({
      appearance: {
        keyboard: {
          baseSource: 'custom' as const,
          customBaseColor: {
            white: { inScale: color(0), outsideScale: color(90) },
            black: { inScale: color(180), outsideScale: color(270) },
          },
          soundSource: 'none' as const,
          baseIntensity: 1,
          outsideScale: { enabled: false },
          blackKey: { enabled: false },
        },
      },
    });
    const applied = applyConfigPatch(defaults, input);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    const appearance = resolveAppearance(applied.value.appearance, themes);
    const black = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 1, inScale: true }),
      'keyboard',
      appearance,
    );
    const outside = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 1, inScale: false }),
      'keyboard',
      appearance,
    );
    expect(black.ok && black.value.fill).toEqual(color(0));
    expect(outside.ok && outside.value.fill).toEqual(color(0));

    const onlyBlackOff = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: {
            blackKey: {
              enabled: false,
              modulation: { lightnessScale: 0.5, chromaScale: 0.5 },
            },
          },
        },
      }),
    );
    expect(onlyBlackOff.ok).toBe(true);
    if (!onlyBlackOff.ok) return;
    const fallbackBlack = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 1, inScale: false }),
      'keyboard',
      resolveAppearance(onlyBlackOff.value.appearance, themes),
    );
    expect(fallbackBlack.ok && fallbackBlack.value.fill.l).toBe(0.69);

    const onlyOutsideOff = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: {
            baseSource: 'custom',
            customBaseColor: {
              white: { inScale: color(0), outsideScale: color(90) },
              black: { inScale: color(180), outsideScale: color(270) },
            },
            soundSource: 'none' as const,
            baseIntensity: 1,
            outsideScale: {
              enabled: false,
              modulation: { lightnessScale: 0.25, chromaScale: 0.25 },
            },
            blackKey: {
              enabled: true,
              modulation: { lightnessScale: 1, chromaScale: 1 },
            },
          },
        },
      }),
    );
    expect(onlyOutsideOff.ok).toBe(true);
    if (!onlyOutsideOff.ok) return;
    const blackFallsBackInside = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 1, inScale: false }),
      'keyboard',
      resolveAppearance(onlyOutsideOff.value.appearance, themes),
    );
    expect(blackFallsBackInside.ok && blackFallsBackInside.value.fill).toEqual(
      color(180),
    );

    const darkBackground = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          background: {
            baseSource: 'custom',
            customBaseColor: { inScale: color(0), outsideScale: color(90) },
            soundSource: 'none' as const,
            baseIntensity: 1,
            outsideScale: {
              enabled: false,
              modulation: { lightnessScale: 0.25, chromaScale: 0.25 },
            },
          },
        },
      }),
    );
    expect(darkBackground.ok).toBe(true);
    if (!darkBackground.ok) return;
    const rowFallback = resolveRowStyle(
      deepFreeze({ colorIndex: 0, inScale: false }),
      resolveAppearance(darkBackground.value.appearance, themes),
    );
    expect(rowFallback.ok && rowFallback.value.fill).toEqual(color(0));
  });

  test('applies outside and black modulation in sequence and keeps background row selection separate', () => {
    const input = deepFreeze({
      appearance: {
        keyboard: {
          baseSource: 'custom' as const,
          customBaseColor: {
            white: { inScale: color(0), outsideScale: color(90) },
            black: { inScale: color(180), outsideScale: color(270) },
          },
          soundSource: 'none' as const,
          baseIntensity: 1,
          outsideScale: {
            enabled: true,
            modulation: { lightnessScale: 0.8, chromaScale: 0.8 },
          },
          blackKey: {
            enabled: true,
            modulation: { lightnessScale: 0.7, chromaScale: 0.7 },
          },
        },
        background: {
          baseSource: 'custom' as const,
          customBaseColor: {
            inScale: color(0, 0.25),
            outsideScale: color(90, 0.15),
          },
          soundSource: 'none' as const,
          baseIntensity: 1,
          outsideScale: {
            enabled: true,
            modulation: { lightnessScale: 1, chromaScale: 1 },
          },
        },
      },
    });
    const applied = applyConfigPatch(defaults, input);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    const appearance = resolveAppearance(applied.value.appearance, themes);
    const overlap = resolveSurfaceStyle(
      deepFreeze({ colorIndex: 1, inScale: false }),
      'keyboard',
      appearance,
    );
    expect(overlap.ok).toBe(true);
    if (overlap.ok) {
      expect(overlap.value.fill.l).toBeCloseTo(0.28);
      expect(overlap.value.fill.c).toBeCloseTo(0.056);
      expect(overlap.value.fill.h).toBe(270);
    }

    const outsideOnly = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: {
            baseSource: 'custom' as const,
            customBaseColor: {
              white: { inScale: color(0, 0.25), outsideScale: color(90) },
              black: { inScale: color(180), outsideScale: color(270) },
            },
            outsideScale: {
              enabled: true,
              modulation: { lightnessScale: 0.8, chromaScale: 0.8 },
            },
            blackKey: {
              enabled: false,
              modulation: { lightnessScale: 1, chromaScale: 1 },
            },
          },
        },
      }),
    );
    expect(outsideOnly.ok).toBe(true);
    if (outsideOnly.ok) {
      const outsideFill = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 0, inScale: false }),
        'keyboard',
        resolveAppearance(outsideOnly.value.appearance, themes),
      );
      expect(outsideFill.ok && outsideFill.value.fill.l).toBeCloseTo(0.4);
      expect(outsideFill.ok && outsideFill.value.fill.c).toBeCloseTo(0.08);
    }

    const blackOnly = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: {
            baseSource: 'custom' as const,
            customBaseColor: {
              white: { inScale: color(0, 0.25), outsideScale: color(90) },
              black: { inScale: color(180), outsideScale: color(270) },
            },
            outsideScale: {
              enabled: true,
              modulation: { lightnessScale: 1, chromaScale: 1 },
            },
            blackKey: {
              enabled: true,
              modulation: { lightnessScale: 0.5, chromaScale: 0.5 },
            },
          },
        },
      }),
    );
    expect(blackOnly.ok).toBe(true);
    if (blackOnly.ok) {
      const blackFill = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 1, inScale: true }),
        'keyboard',
        resolveAppearance(blackOnly.value.appearance, themes),
      );
      expect(blackFill.ok && blackFill.value.fill.l).toBeCloseTo(0.25);
      expect(blackFill.ok && blackFill.value.fill.c).toBeCloseTo(0.05);
    }
    const inside = resolveRowStyle(
      deepFreeze({ colorIndex: 0, inScale: true }),
      appearance,
    );
    const outside = resolveRowStyle(
      deepFreeze({ colorIndex: 0, inScale: false }),
      appearance,
    );
    expect(inside.ok && inside.value.fill).toEqual(color(0, 0.25));
    expect(outside.ok && outside.value.fill).toEqual(color(90, 0.15));
  });

  test('uses explicit theme values in rendered styles and keeps custom colors across a theme switch', () => {
    for (const preset of ['dark', 'light'] as const) {
      const applied = applyConfigPatch(
        defaults,
        deepFreeze({ appearance: { themePreset: preset } }),
      );
      expect(applied.ok).toBe(true);
      if (!applied.ok) continue;
      const appearance = resolveAppearance(applied.value.appearance, themes);
      const white = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 0, inScale: true }),
        'keyboard',
        appearance,
      );
      const black = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 1, inScale: true }),
        'keyboard',
        appearance,
      );
      const outsideWhite = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 0, inScale: false }),
        'keyboard',
        appearance,
      );
      const outsideBlack = resolveSurfaceStyle(
        deepFreeze({ colorIndex: 1, inScale: false }),
        'keyboard',
        appearance,
      );
      expect(white.ok && white.value.fill.l).toBe(0.86);
      expect(black.ok && black.value.fill.l).toBe(0.36);
      expect(outsideWhite.ok && outsideWhite.value.fill.l).toBe(0.69);
      expect(outsideBlack.ok && outsideBlack.value.fill.l).toBe(0.42);
      expect(appearance.theme.partColors.background.inScale.l).toBe(
        preset === 'dark' ? 0.27 : 0.95,
      );
      expect(appearance.theme.partColors.background.outsideScale.l).toBe(
        preset === 'dark' ? 0.243 : 0.855,
      );
    }

    const custom = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: {
            baseSource: 'custom',
            customBaseColor: {
              white: { inScale: color(0), outsideScale: color(90) },
              black: { inScale: color(180), outsideScale: color(270) },
            },
          },
        },
      }),
    );
    expect(custom.ok).toBe(true);
    if (!custom.ok) return;
    const switched = applyConfigPatch(
      custom.value,
      deepFreeze({ appearance: { themePreset: 'light' } }),
    );
    expect(switched.ok).toBe(true);
    if (!switched.ok) return;
    expect(
      switched.value.appearance.keyboard.customBaseColor.white.inScale,
    ).toEqual(color(0));
    const invalidPatch = applyConfigPatch(
      custom.value,
      deepFreeze({
        appearance: {
          keyboard: {
            customBaseColor: { white: { inScale: color(30), wrong: color(0) } },
          },
        },
      }),
    );
    expect(invalidPatch.ok).toBe(false);
  });

  test('retains siblings in deep color patches and validates startup tuple leaves independently', () => {
    const first = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: { customBaseColor: { white: { inScale: color(0) } } },
          tonnetz: { customBaseColor: { black: { outsideScale: color(180) } } },
        },
      }),
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;
    const second = applyConfigPatch(
      first.value,
      deepFreeze({
        appearance: {
          keyboard: {
            customBaseColor: { black: { outsideScale: color(270) } },
          },
        },
      }),
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.appearance.keyboard.customBaseColor).toEqual({
      white: {
        inScale: color(0),
        outsideScale:
          defaults.appearance.keyboard.customBaseColor.white.outsideScale,
      },
      black: {
        inScale: defaults.appearance.keyboard.customBaseColor.black.inScale,
        outsideScale: color(270),
      },
    });
    expect(second.value.appearance.tonnetz.customBaseColor).toEqual({
      white: defaults.appearance.tonnetz.customBaseColor.white,
      black: {
        inScale: defaults.appearance.tonnetz.customBaseColor.black.inScale,
        outsideScale: color(180),
      },
    });
    const themeFirst = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themeOverrides: {
            partColors: { keyboard: { white: { inScale: color(0) } } },
          },
        },
      }),
    );
    expect(themeFirst.ok).toBe(true);
    if (!themeFirst.ok) return;
    const themeSecond = applyConfigPatch(
      themeFirst.value,
      deepFreeze({
        appearance: {
          themeOverrides: {
            partColors: { keyboard: { white: { outsideScale: color(90) } } },
          },
        },
      }),
    );
    expect(themeSecond.ok).toBe(true);
    if (!themeSecond.ok) return;
    expect(
      themeSecond.value.appearance.themeOverrides.partColors?.keyboard?.white
        ?.inScale,
    ).toEqual(color(0));
    expect(
      themeSecond.value.appearance.themeOverrides.partColors?.keyboard?.white
        ?.outsideScale,
    ).toEqual(color(90));
    const mergedTheme = resolveAppearance(themeSecond.value.appearance, themes);
    expect(mergedTheme.theme.partColors.keyboard.white).toEqual({
      inScale: color(0),
      outsideScale: color(90),
    });
    expect(mergedTheme.theme.partColors.keyboard.black).toEqual(
      themes.dark.partColors.keyboard.black,
    );

    const legacy = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        appearance: { keyboard: { customBaseColor: color(30) } },
      }),
    );
    expect(legacy.config.appearance.keyboard.customBaseColor).toEqual(
      defaults.appearance.keyboard.customBaseColor,
    );
    expect(
      legacy.diagnostics.some(({ path }) =>
        path.startsWith('appearance.keyboard.customBaseColor'),
      ),
    ).toBe(true);

    const malformed = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        appearance: {
          keyboard: {
            customBaseColor: {
              white: {
                inScale: { l: 5, c: 0.1, h: 10, alpha: 1 },
                outsideScale: color(90),
              },
              black: { inScale: color(180), outsideScale: color(270) },
            },
          },
          themeOverrides: {
            partColors: {
              keyboard: {
                white: { inScale: { l: 5, c: 0.1, h: 10, alpha: 1 } },
              },
            },
          },
        },
      }),
    );
    expect(
      malformed.config.appearance.keyboard.customBaseColor.white.inScale,
    ).toEqual(defaults.appearance.keyboard.customBaseColor.white.inScale);
    expect(
      malformed.config.appearance.keyboard.customBaseColor.white.outsideScale,
    ).toEqual(color(90));
    expect(malformed.config.appearance.keyboard.customBaseColor.black).toEqual({
      inScale: color(180),
      outsideScale: color(270),
    });
    expect(
      malformed.config.appearance.themeOverrides.partColors?.keyboard?.white
        ?.inScale,
    ).toBeUndefined();
    expect(malformed.diagnostics.length).toBeGreaterThanOrEqual(2);

    const legacyThemeGroup = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        appearance: {
          themeOverrides: {
            partColors: {
              keyboard: color(30),
              notes: color(90),
            },
          },
        },
      }),
    );
    expect(
      legacyThemeGroup.config.appearance.themeOverrides.partColors?.keyboard,
    ).toBeUndefined();
    expect(
      legacyThemeGroup.config.appearance.themeOverrides.partColors?.notes,
    ).toEqual(color(90));
    expect(
      legacyThemeGroup.diagnostics.some(({ path }) =>
        path.includes('partColors.keyboard'),
      ),
    ).toBe(true);
    const legacyThemeAppearance = resolveAppearance(
      legacyThemeGroup.config.appearance,
      themes,
    );
    expect(legacyThemeAppearance.theme.partColors.keyboard).toEqual(
      themes.dark.partColors.keyboard,
    );
  });

  test('rejects malformed tuple groups and unknown theme targets atomically', () => {
    const current = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: { customBaseColor: { white: { inScale: color(0) } } },
          notes: { customBaseColor: color(90) },
        },
      }),
    );
    expect(current.ok).toBe(true);
    if (!current.ok) return;
    const before = structuredClone(current.value);
    const invalidPatches = [
      {
        appearance: {
          keyboard: { customBaseColor: { white: color(0) } },
        },
      },
      {
        appearance: {
          notes: { customBaseColor: { inScale: color(0) } },
        },
      },
      {
        appearance: {
          themeOverrides: {
            partColors: { keyboard: { gray: { inScale: color(0) } } },
          },
        },
      },
    ];
    for (const patch of invalidPatches) {
      const result = applyConfigPatch(current.value, malformedPatch(patch));
      expect(result.ok).toBe(false);
      expect(current.value).toEqual(before);
    }
  });
});
