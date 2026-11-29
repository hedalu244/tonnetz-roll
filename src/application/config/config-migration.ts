import { DEFAULT_MODULATION, parseModulation } from './appearance-fields';
import { cloneColor, modulateColor, parseOklchValue } from './color-values';
import { isRecord } from './config-diagnostics';
import type { ColorModulation, OklchValue } from './config';

const MIGRATED_TARGETS = ['keyboard', 'tonnetz', 'background'] as const;
type MigratedTarget = (typeof MIGRATED_TARGETS)[number];

function modulationAt(value: unknown): ColorModulation {
  return parseModulation(value) ?? DEFAULT_MODULATION;
}

function expandedColor(
  target: MigratedTarget,
  color: OklchValue,
  outside: ColorModulation,
  black: ColorModulation,
): unknown | null {
  const outsideColor = modulateColor(color, outside);
  if (outsideColor === null) return null;
  if (target === 'background')
    return Object.freeze({
      inScale: cloneColor(color),
      outsideScale: outsideColor,
    });
  const blackInScale = modulateColor(color, black);
  const blackOutside = modulateColor(outsideColor, black);
  if (blackInScale === null || blackOutside === null) return null;
  return Object.freeze({
    white: Object.freeze({
      inScale: cloneColor(color),
      outsideScale: outsideColor,
    }),
    black: Object.freeze({
      inScale: blackInScale,
      outsideScale: blackOutside,
    }),
  });
}

function migrateTarget(
  input: Record<string, unknown>,
  target: MigratedTarget,
): unknown {
  if (!isRecord(input[target])) return input[target];
  const targetInput = input[target];
  const outsideInput = isRecord(targetInput.outsideScale)
    ? targetInput.outsideScale
    : null;
  const blackInput =
    target !== 'background' && isRecord(targetInput.blackKey)
      ? targetInput.blackKey
      : null;
  const outside = modulationAt(outsideInput?.modulation);
  const black = modulationAt(blackInput?.modulation);
  const targetOutput: Record<string, unknown> = { ...targetInput };

  if (outsideInput && parseModulation(outsideInput.modulation) !== null)
    targetOutput.outsideScale = {
      ...outsideInput,
      modulation: DEFAULT_MODULATION,
    };
  if (
    target !== 'background' &&
    blackInput &&
    parseModulation(blackInput.modulation) !== null
  )
    targetOutput.blackKey = {
      ...blackInput,
      modulation: DEFAULT_MODULATION,
    };

  const customColor = parseOklchValue(targetInput.customBaseColor);
  if (customColor !== null) {
    const migrated = expandedColor(target, customColor, outside, black);
    if (migrated !== null) targetOutput.customBaseColor = migrated;
  }

  return targetOutput;
}

function migrateThemeOverrides(
  appearance: Record<string, unknown>,
  originalAppearance: Record<string, unknown>,
): Record<string, unknown> {
  if (!isRecord(appearance.themeOverrides)) return appearance;
  const overrides = appearance.themeOverrides;
  if (!isRecord(overrides.partColors)) return appearance;
  const partColors: Record<string, unknown> = { ...overrides.partColors };
  for (const target of MIGRATED_TARGETS) {
    const color = parseOklchValue(partColors[target]);
    if (color === null) continue;
    const targetPreferences = isRecord(originalAppearance[target])
      ? originalAppearance[target]
      : null;
    const outside = modulationAt(
      isRecord(targetPreferences?.outsideScale)
        ? targetPreferences.outsideScale.modulation
        : undefined,
    );
    const black = modulationAt(
      isRecord(targetPreferences?.blackKey)
        ? targetPreferences.blackKey.modulation
        : undefined,
    );
    const migrated = expandedColor(target, color, outside, black);
    if (migrated !== null) partColors[target] = migrated;
  }
  return {
    ...appearance,
    themeOverrides: { ...overrides, partColors },
  };
}

export function migrateConfigV0ToV1(
  input: Record<string, unknown>,
): Record<string, unknown> {
  if (!isRecord(input.appearance)) return { ...input, version: 1 };

  const originalAppearance = input.appearance;
  const appearance: Record<string, unknown> = { ...originalAppearance };
  for (const target of MIGRATED_TARGETS)
    if (target in appearance)
      appearance[target] = migrateTarget(appearance, target);
  const appearanceWithOverrides = migrateThemeOverrides(
    appearance,
    originalAppearance,
  );
  return { ...input, version: 1, appearance: appearanceWithOverrides };
}
