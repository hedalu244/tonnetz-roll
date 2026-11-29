import { describe, expect, test } from 'vitest';
import {
  resolveAppearance,
  resolveConfig,
  resolveSurfaceStyle,
} from '../../src/application/config';
import {
  createDefaultAppConfig,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const defaults = createDefaultAppConfig();
const keyboardColor = Object.freeze({ l: 0.86, c: 0.01, h: 260, alpha: 1 });
const backgroundColor = Object.freeze({ l: 0.27, c: 0.018, h: 260, alpha: 1 });
const identity = Object.freeze({ lightnessScale: 1, chromaScale: 1 });

function legacyTarget(
  defaultsForTarget: object,
  customBaseColor: unknown,
  outsideScale: Readonly<Record<string, unknown>>,
  blackKey?: Readonly<Record<string, unknown>>,
): Record<string, unknown> {
  return {
    ...defaultsForTarget,
    customBaseColor,
    outsideScale,
    ...(blackKey === undefined ? {} : { blackKey }),
  };
}

function resolveUnchanged(input: unknown) {
  const original = structuredClone(input);
  const frozen = deepFreeze(input);
  const result = resolveConfig(defaults, frozen);
  expect(frozen).toEqual(original);
  return result;
}

describe('C10 AppConfig v0 migration', () => {
  test('migrates the v0.2.0 appearance defaults to v1 color groups', () => {
    const input = deepFreeze({
      version: 0,
      appearance: {
        ...defaults.appearance,
        keyboard: legacyTarget(
          defaults.appearance.keyboard,
          keyboardColor,
          {
            enabled: true,
            modulation: { lightnessScale: 0.8, chromaScale: 1 },
          },
          {
            enabled: false,
            modulation: { lightnessScale: 0.45, chromaScale: 1 },
          },
        ),
        tonnetz: legacyTarget(
          defaults.appearance.tonnetz,
          keyboardColor,
          {
            enabled: false,
            modulation: { lightnessScale: 0.8, chromaScale: 1 },
          },
          {
            enabled: true,
            modulation: { lightnessScale: 0.45, chromaScale: 1 },
          },
        ),
        background: legacyTarget(
          defaults.appearance.background,
          backgroundColor,
          {
            enabled: true,
            modulation: { lightnessScale: 0.9, chromaScale: 1 },
          },
        ),
      },
    });
    const result = resolveUnchanged(input);

    expect(result.config.version).toBe(1);
    expect(result.diagnostics).toEqual([]);
    expect(result.config.appearance.keyboard.customBaseColor).toMatchObject({
      white: {
        inScale: keyboardColor,
        outsideScale: { c: 0.01, h: 260, alpha: 1 },
      },
      black: {
        inScale: { l: 0.387, c: 0.01, h: 260, alpha: 1 },
        outsideScale: { c: 0.01, h: 260, alpha: 1 },
      },
    });
    expect(
      result.config.appearance.keyboard.customBaseColor.white.outsideScale.l,
    ).toBeCloseTo(0.688, 12);
    expect(
      result.config.appearance.keyboard.customBaseColor.black.outsideScale.l,
    ).toBeCloseTo(0.3096, 12);
    expect(result.config.appearance.tonnetz.customBaseColor).toEqual(
      result.config.appearance.keyboard.customBaseColor,
    );
    expect(result.config.appearance.background.customBaseColor).toMatchObject({
      inScale: backgroundColor,
      outsideScale: { c: 0.018, h: 260, alpha: 1 },
    });
    expect(
      result.config.appearance.background.customBaseColor.outsideScale.l,
    ).toBeCloseTo(0.243, 12);
    for (const target of ['keyboard', 'tonnetz'] as const) {
      expect(result.config.appearance[target].outsideScale).toEqual({
        enabled: target === 'keyboard',
        modulation: identity,
      });
      expect(result.config.appearance[target].blackKey).toEqual({
        enabled: target === 'tonnetz',
        modulation: identity,
      });
    }
    expect(result.config.appearance.background.outsideScale).toEqual({
      enabled: true,
      modulation: identity,
    });
    expect(input.version).toBe(0);
  });

  test('applies the chroma modulation while preserving hue and alpha', () => {
    const color = { l: 0.6, c: 0.02, h: 123, alpha: 0.4 };
    const input = deepFreeze({
      version: 0,
      appearance: {
        ...defaults.appearance,
        keyboard: legacyTarget(
          defaults.appearance.keyboard,
          color,
          {
            enabled: true,
            modulation: { lightnessScale: 1, chromaScale: 0.5 },
          },
          { enabled: false, modulation: identity },
        ),
      },
    });
    const result = resolveUnchanged(input);
    expect(result.diagnostics).toEqual([]);
    expect(
      result.config.appearance.keyboard.customBaseColor.white.outsideScale,
    ).toEqual({
      l: 0.6,
      c: 0.01,
      h: 123,
      alpha: 0.4,
    });
  });

  test('migrates theme part colors and preserves notes overrides', () => {
    const notes = { l: 0.4, c: 0.12, h: 18, alpha: 0.7 };
    const input = deepFreeze({
      version: 0,
      appearance: {
        ...defaults.appearance,
        keyboard: legacyTarget(
          defaults.appearance.keyboard,
          keyboardColor,
          {
            enabled: true,
            modulation: { lightnessScale: 0.8, chromaScale: 1 },
          },
          {
            enabled: true,
            modulation: { lightnessScale: 0.45, chromaScale: 1 },
          },
        ),
        background: legacyTarget(
          defaults.appearance.background,
          backgroundColor,
          {
            enabled: false,
            modulation: { lightnessScale: 0.9, chromaScale: 1 },
          },
        ),
        themeOverrides: {
          ...defaults.appearance.themeOverrides,
          partColors: {
            keyboard: keyboardColor,
            background: backgroundColor,
            notes,
          },
        },
      },
    });
    const result = resolveUnchanged(input);

    expect(result.diagnostics).toEqual([]);
    expect(
      result.config.appearance.themeOverrides.partColors?.keyboard,
    ).toMatchObject({
      white: {
        inScale: keyboardColor,
        outsideScale: { c: 0.01, h: 260, alpha: 1 },
      },
      black: {
        inScale: { l: 0.387, c: 0.01, h: 260, alpha: 1 },
        outsideScale: { c: 0.01, h: 260, alpha: 1 },
      },
    });
    const migratedKeyboard =
      result.config.appearance.themeOverrides.partColors?.keyboard;
    expect(migratedKeyboard?.white?.outsideScale?.l).toBeCloseTo(0.688, 12);
    expect(migratedKeyboard?.black?.outsideScale?.l).toBeCloseTo(0.3096, 12);
    expect(
      result.config.appearance.themeOverrides.partColors?.background,
    ).toMatchObject({
      inScale: backgroundColor,
      outsideScale: { c: 0.018, h: 260, alpha: 1 },
    });
    const migratedBackground =
      result.config.appearance.themeOverrides.partColors?.background;
    expect(migratedBackground?.outsideScale?.l).toBeCloseTo(0.243, 12);
    expect(result.config.appearance.themeOverrides.partColors?.notes).toEqual(
      notes,
    );
    expect(input.appearance.themeOverrides.partColors).toEqual({
      keyboard: keyboardColor,
      background: backgroundColor,
      notes,
    });
  });

  test('leaves invalid colors and modulations for v1 diagnostics', () => {
    const invalidColor = { l: 1.1, c: 0.01, h: 260, alpha: 1 };
    const invalidModulation = { lightnessScale: 2.1, chromaScale: 1 };
    const input = deepFreeze({
      version: 0,
      appearance: {
        ...defaults.appearance,
        keyboard: legacyTarget(
          defaults.appearance.keyboard,
          invalidColor,
          { enabled: true, modulation: invalidModulation },
          { enabled: false, modulation: identity },
        ),
        tonnetz: legacyTarget(
          defaults.appearance.tonnetz,
          keyboardColor,
          { enabled: true, modulation: invalidModulation },
          { enabled: false, modulation: identity },
        ),
      },
    });
    const result = resolveUnchanged(input);

    expect(result.config.appearance.keyboard.customBaseColor).toEqual(
      defaults.appearance.keyboard.customBaseColor,
    );
    expect(result.config.appearance.keyboard.outsideScale.modulation).toEqual(
      defaults.appearance.keyboard.outsideScale.modulation,
    );
    expect(result.config.appearance.tonnetz.customBaseColor).toEqual({
      white: { inScale: keyboardColor, outsideScale: keyboardColor },
      black: { inScale: keyboardColor, outsideScale: keyboardColor },
    });
    expect(result.config.appearance.tonnetz.outsideScale.modulation).toEqual(
      defaults.appearance.tonnetz.outsideScale.modulation,
    );
    expect(
      result.diagnostics.some((diagnostic) =>
        diagnostic.path.startsWith('appearance.keyboard.customBaseColor'),
      ),
    ).toBe(true);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'appearance.keyboard.outsideScale.modulation',
          code: 'InvalidValue',
        }),
        expect.objectContaining({
          path: 'appearance.tonnetz.outsideScale.modulation',
          code: 'InvalidValue',
        }),
      ]),
    );
  });

  test('accepts v1 groups unchanged and rejects unknown or missing versions', () => {
    const grouped = deepFreeze({
      version: 1,
      appearance: {
        ...defaults.appearance,
        keyboard: {
          ...defaults.appearance.keyboard,
          customBaseColor: {
            white: { inScale: keyboardColor, outsideScale: keyboardColor },
            black: { inScale: keyboardColor, outsideScale: keyboardColor },
          },
        },
      },
    });
    const current = resolveUnchanged(grouped);
    expect(current.config.appearance.keyboard.customBaseColor).toEqual(
      grouped.appearance.keyboard.customBaseColor,
    );
    expect(current.diagnostics).toEqual([]);

    for (const input of [deepFreeze({ version: 2 }), deepFreeze({})]) {
      const rejected = resolveUnchanged(input);
      expect(rejected.config).toBe(defaults);
      expect(rejected.diagnostics).toEqual([
        expect.objectContaining({ path: 'version', code: 'UnknownVersion' }),
      ]);
    }
  });

  test('uses defaults without diagnostics for missing v0 appearance targets', () => {
    const appearance: Record<string, unknown> = { ...defaults.appearance };
    delete appearance['keyboard'];
    const missingKeyboard = resolveUnchanged(
      deepFreeze({ version: 0, appearance }),
    );
    expect(missingKeyboard.config.appearance.keyboard).toEqual(
      defaults.appearance.keyboard,
    );
    expect(missingKeyboard.diagnostics).toEqual([]);

    const missingAppearance = resolveUnchanged(deepFreeze({ version: 0 }));
    expect(missingAppearance.config.appearance).toEqual(defaults.appearance);
    expect(missingAppearance.diagnostics).toEqual([]);
  });

  test('keeps the black and out of scale surface fill lightness stable', () => {
    const input = deepFreeze({
      version: 0,
      appearance: {
        ...defaults.appearance,
        keyboard: {
          ...legacyTarget(
            defaults.appearance.keyboard,
            keyboardColor,
            {
              enabled: true,
              modulation: { lightnessScale: 0.8, chromaScale: 1 },
            },
            {
              enabled: true,
              modulation: { lightnessScale: 0.45, chromaScale: 1 },
            },
          ),
          baseSource: 'custom',
          baseIntensity: 1,
          soundSource: 'none',
        },
      },
    });
    const resolved = resolveUnchanged(input);
    const appearance = resolveAppearance(
      resolved.config.appearance,
      createThemePresets(),
    );
    const style = resolveSurfaceStyle(
      { colorIndex: 0, inScale: false, keyShape: 'black' },
      'keyboard',
      appearance,
    );

    expect(resolved.diagnostics).toEqual([]);
    expect(style.ok).toBe(true);
    if (style.ok) expect(style.value.fill.l).toBe(0.86 * 0.8 * 0.45);
  });
});
