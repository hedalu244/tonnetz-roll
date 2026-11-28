import { issue, isRecord as record, unknownKeys } from './config-diagnostics';
import {
  COLOR_TARGET_PATCH_SHAPES,
  COLOR_TARGETS,
  PART_COLOR_SHAPES,
  PART_COLORS_SHAPE,
  RESET_THEME_OVERRIDES,
  mergeColorTree,
} from './appearance-fields';
import type { PatchShape } from './appearance-fields';
import type { AppearancePreferences, ConfigIssue } from './config';
const INVALID_PATCH_MESSAGE = '配色更新が不正です。';

const PATCH_SHAPE: PatchShape = {
  invalidMessage: '配色更新が不正です。',
  fields: {
    themePreset: 'leaf',
    pitchClassColors: 'leaf',
    themeOverrides: {
      invalidMessage: 'テーマ上書きが不正です。',
      fields: {
        colors: {
          invalidMessage: 'テーマ色が不正です。',
          fields: {},
          anyKey: 'leaf',
        },
        partColors: PART_COLORS_SHAPE,
        trackPalette: 'leaf',
      },
    },
    ...COLOR_TARGET_PATCH_SHAPES,
  },
};

function validateShape(
  value: unknown,
  shape: PatchShape,
  path: string,
  diagnostics: ConfigIssue[],
): void {
  if (shape === 'leaf') {
    if (value === undefined)
      diagnostics.push(issue(path, 'InvalidValue', INVALID_PATCH_MESSAGE));
    return;
  }
  if (!record(value)) {
    diagnostics.push(issue(path, 'InvalidValue', shape.invalidMessage));
    return;
  }
  if (shape.anyKey === undefined)
    unknownKeys(value, Object.keys(shape.fields), path, diagnostics);
  for (const key of Object.keys(value)) {
    const childShape = shape.fields[key] ?? shape.anyKey;
    if (childShape !== undefined)
      validateShape(value[key], childShape, `${path}.${key}`, diagnostics);
  }
}

export function validateAppearancePatch(
  patch: unknown,
): readonly ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  validateShape(patch, PATCH_SHAPE, 'appearance', issues);
  return Object.freeze(issues);
}

export function mergeAppearancePatch(
  current: AppearancePreferences,
  patch: unknown,
): unknown {
  if (!record(patch)) return current;
  const selectingTheme = 'themePreset' in patch;
  const merged: Record<string, unknown> & {
    [RESET_THEME_OVERRIDES]?: true;
  } = {
    ...current,
    themeOverrides: selectingTheme ? Object.freeze({}) : current.themeOverrides,
  };
  if (selectingTheme) merged[RESET_THEME_OVERRIDES] = true;
  for (const key of ['themePreset', 'pitchClassColors'] as const)
    if (key in patch) merged[key] = patch[key];
  for (const target of COLOR_TARGETS)
    if (target in patch && record(patch[target])) {
      const next = patch[target] as Record<string, unknown>;
      const previous = current[target] as unknown as Record<string, unknown>;
      merged[target] = Object.freeze({
        ...previous,
        ...next,
        ...(record(next.customBaseColor)
          ? {
              customBaseColor: mergeColorTree(
                previous.customBaseColor,
                next.customBaseColor,
                PART_COLOR_SHAPES[target],
              ),
            }
          : {}),
        ...(record(next.outsideScale)
          ? {
              outsideScale: Object.freeze({
                ...(previous.outsideScale as object),
                ...next.outsideScale,
              }),
            }
          : {}),
        ...(record(next.blackKey)
          ? {
              blackKey: Object.freeze({
                ...(previous.blackKey as object),
                ...next.blackKey,
              }),
            }
          : {}),
        ...(record(next.velocity)
          ? {
              velocity: Object.freeze({
                ...(previous.velocity as object),
                ...next.velocity,
              }),
            }
          : {}),
        ...(record(next.surfaceOpacity)
          ? {
              surfaceOpacity: Object.freeze({
                ...(previous.surfaceOpacity as object),
                ...next.surfaceOpacity,
              }),
            }
          : {}),
        ...(record(next.backgroundOpacity)
          ? {
              backgroundOpacity: Object.freeze({
                ...(previous.backgroundOpacity as object),
                ...next.backgroundOpacity,
              }),
            }
          : {}),
      });
    }
  if ('themeOverrides' in patch && record(patch.themeOverrides)) {
    const next = patch.themeOverrides;
    const existing = selectingTheme ? {} : current.themeOverrides;
    const colors = record(next.colors)
      ? Object.freeze({ ...(existing.colors ?? {}), ...next.colors })
      : existing.colors;
    const partColors = record(next.partColors)
      ? mergeColorTree(
          existing.partColors ?? {},
          next.partColors,
          PART_COLORS_SHAPE,
        )
      : existing.partColors;
    merged.themeOverrides = Object.freeze({
      ...(colors ? { colors } : {}),
      ...(partColors ? { partColors } : {}),
      ...('trackPalette' in next
        ? { trackPalette: next.trackPalette }
        : existing.trackPalette
          ? { trackPalette: existing.trackPalette }
          : {}),
    });
  }
  return merged;
}
