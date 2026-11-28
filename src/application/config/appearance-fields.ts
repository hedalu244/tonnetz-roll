import { cloneColor, parseOklchValue } from './color-values';
import { mixOklabPremultiplied } from './color-mix';
import { isRecord as record, issue, unknownKeys } from './config-diagnostics';
import { THEME_TOKENS } from './appearance-tokens';
import { partColorAt, PART_COLOR_POSITIONS } from './part-colors';
import type {
  AppearancePreferences,
  AppearanceTarget,
  BlackKeyColorAdjustment,
  ColorModulation,
  ColorStylePreferences,
  ConfigIssue,
  DeepPartial,
  GlowOpacity,
  NoteSoundColorSource,
  OklchValue,
  PartColors,
  ThemeColorToken,
  ThemeOverrides,
  TrackPalette,
  VelocityPreferences,
} from './config';

export const MODULATION_KEYS = ['lightnessScale', 'chromaScale'] as const;
export const RESET_THEME_OVERRIDES = Symbol('resetThemeOverrides');
export const COLOR_TARGETS = [
  'keyboard',
  'tonnetz',
  'background',
  'notes',
  'glow',
] as const;
const SURFACE_SOUND_SOURCES = Object.freeze(['none', 'pitch-class'] as const);
const TRACK_SOUND_SOURCES = Object.freeze([
  'none',
  'pitch-class',
  'track',
] as const);
export const SOUND_SOURCES = Object.freeze({
  keyboard: SURFACE_SOUND_SOURCES,
  tonnetz: SURFACE_SOUND_SOURCES,
  background: SURFACE_SOUND_SOURCES,
  notes: TRACK_SOUND_SOURCES,
  glow: TRACK_SOUND_SOURCES,
});

export type PatchShape =
  | 'leaf'
  | Readonly<{
      fields: Readonly<Record<string, PatchShape>>;
      anyKey?: PatchShape;
      invalidMessage: string;
    }>;

export type PatchObjectShape = Extract<PatchShape, { fields: unknown }>;

const LEAF: PatchShape = 'leaf';
const OUTSIDE_SCALE_SHAPE: PatchObjectShape = {
  fields: { enabled: LEAF, modulation: LEAF },
  invalidMessage: 'スケール外設定が不正です。',
};
const BLACK_KEY_SHAPE: PatchObjectShape = {
  fields: { enabled: LEAF, modulation: LEAF },
  invalidMessage: '黒鍵設定が不正です。',
};
const VELOCITY_SHAPE: PatchObjectShape = {
  fields: { base: LEAF, sound: LEAF },
  invalidMessage: 'ベロシティ設定が不正です。',
};
const OPACITY_LEVELS_SHAPE: PatchObjectShape = {
  fields: { preview: LEAF, active: LEAF, selected: LEAF },
  invalidMessage: '発光不透明度が不正です。',
};

const SCALE_BASE_COLOR_SHAPE: PatchObjectShape = {
  fields: { inScale: LEAF, outsideScale: LEAF },
  invalidMessage: '基調色の形が不正です。',
};
const KEY_BASE_COLOR_SHAPE: PatchObjectShape = {
  fields: { white: SCALE_BASE_COLOR_SHAPE, black: SCALE_BASE_COLOR_SHAPE },
  invalidMessage: '基調色の形が不正です。',
};

export const PART_COLOR_SHAPES: Readonly<Record<AppearanceTarget, PatchShape>> =
  Object.freeze({
    keyboard: KEY_BASE_COLOR_SHAPE,
    tonnetz: KEY_BASE_COLOR_SHAPE,
    background: SCALE_BASE_COLOR_SHAPE,
    notes: LEAF,
    glow: LEAF,
  });

export const PART_COLORS_SHAPE: PatchObjectShape = {
  fields: PART_COLOR_SHAPES,
  invalidMessage: '対象別テーマ色が不正です。',
};

export function everyColorLeaf(value: unknown, shape: PatchShape): boolean {
  if (shape === 'leaf') return parseOklchValue(value) !== null;
  if (!record(value)) return false;
  const keys = Object.keys(shape.fields);
  return (
    Object.keys(value).every((key) => key in shape.fields) &&
    keys.every(
      (key) => key in value && everyColorLeaf(value[key], shape.fields[key]!),
    )
  );
}

export function mergeColorTree<T>(
  base: T,
  patch: DeepPartial<T> | undefined,
  shape: PatchShape,
): T {
  if (shape === 'leaf') {
    const candidate = patch === undefined ? base : patch;
    const color = parseOklchValue(candidate);
    return (color === null ? candidate : cloneColor(color)) as T;
  }
  const baseRecord: Readonly<Record<string, unknown>> = record(base)
    ? base
    : {};
  const patchRecord: Readonly<Record<string, unknown>> = record(patch)
    ? patch
    : {};
  const result: Record<string, unknown> = {};
  for (const [key, childShape] of Object.entries(shape.fields)) {
    if (!(key in baseRecord) && !(key in patchRecord)) continue;
    result[key] = mergeColorTree(baseRecord[key], patchRecord[key], childShape);
  }
  return Object.freeze(result) as T;
}

const COMMON_TARGET_SHAPE = {
  baseSource: LEAF,
  customBaseColor: LEAF,
  baseIntensity: LEAF,
  soundSource: LEAF,
  soundIntensity: LEAF,
  outsideScale: OUTSIDE_SCALE_SHAPE,
  opacity: LEAF,
};

const KEYBOARD_PATCH_SHAPE: PatchObjectShape = {
  fields: {
    ...COMMON_TARGET_SHAPE,
    customBaseColor: PART_COLOR_SHAPES.keyboard,
    blackKey: BLACK_KEY_SHAPE,
  },
  invalidMessage: '対象別配色が不正です。',
};
const TONNETZ_PATCH_SHAPE: PatchObjectShape = {
  fields: {
    ...COMMON_TARGET_SHAPE,
    customBaseColor: PART_COLOR_SHAPES.tonnetz,
    blackKey: BLACK_KEY_SHAPE,
  },
  invalidMessage: '対象別配色が不正です。',
};
const BACKGROUND_PATCH_SHAPE: PatchObjectShape = {
  fields: {
    ...COMMON_TARGET_SHAPE,
    customBaseColor: PART_COLOR_SHAPES.background,
  },
  invalidMessage: '対象別配色が不正です。',
};
const NOTES_PATCH_SHAPE: PatchObjectShape = {
  fields: {
    ...COMMON_TARGET_SHAPE,
    velocity: VELOCITY_SHAPE,
    previewOpacity: LEAF,
    selectionMixRatio: LEAF,
  },
  invalidMessage: '対象別配色が不正です。',
};
const GLOW_PATCH_SHAPE: PatchObjectShape = {
  fields: {
    ...COMMON_TARGET_SHAPE,
    velocity: VELOCITY_SHAPE,
    surfaceOpacity: OPACITY_LEVELS_SHAPE,
    backgroundOpacity: OPACITY_LEVELS_SHAPE,
  },
  invalidMessage: '対象別配色が不正です。',
};

export function parseBaseSource(value: unknown): 'theme' | 'custom' | null {
  return value === 'theme' || value === 'custom' ? value : null;
}

export function parseSoundSource<
  Source extends 'none' | 'pitch-class' | 'track',
>(value: unknown, sources: readonly Source[]): Source | null {
  return sources.find((source) => source === value) ?? null;
}

export function parseBaseIntensity(value: unknown): number | null {
  return isUnitInterval(value) ? value : null;
}

export function parseSoundIntensity(value: unknown): number | null {
  return isUnitInterval(value) ? value : null;
}

export function parseOpacity(value: unknown): number | null {
  return isUnitInterval(value) ? value : null;
}

export function parseModulation(value: unknown): ColorModulation | null {
  if (!record(value) || Object.keys(value).length !== 2) return null;
  const { lightnessScale, chromaScale } = value;
  if (!isBoundedScale(lightnessScale) || !isBoundedScale(chromaScale))
    return null;
  return Object.freeze({ lightnessScale, chromaScale });
}

export function parseOpacityLevels(value: unknown): GlowOpacity | null {
  if (!record(value) || Object.keys(value).length !== 3) return null;
  const preview = parseOpacity(value.preview);
  const active = parseOpacity(value.active);
  const selected = parseOpacity(value.selected);
  return preview === null || active === null || selected === null
    ? null
    : Object.freeze({ preview, active, selected });
}

export function parseBoolean(value: unknown): boolean | null {
  return typeof value === 'boolean' ? value : null;
}

function isUnitInterval(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
  );
}

function isBoundedScale(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 2
  );
}

export type MissingFieldBehavior = 'use-fallback' | 'report';

const MISSING_PROFILE_MESSAGE = '配色プリセットの項目が不足しています。';
const DEFAULT_MODULATION: ColorModulation = Object.freeze({
  lightnessScale: 1,
  chromaScale: 1,
});
type TargetReader<Target extends object> = (
  input: Readonly<Record<string, unknown>>,
  path: string,
  diagnostics: ConfigIssue[],
  missing: MissingFieldBehavior,
) => Partial<Target>;

export function parseTarget<
  Source extends NoteSoundColorSource,
  Base,
  Target extends ColorStylePreferences<Source, Base>,
>(
  fallback: Target,
  value: unknown,
  path: string,
  sources: readonly Source[],
  shape: PatchObjectShape,
  missing: MissingFieldBehavior,
  diagnostics: ConfigIssue[],
  readAdditional: TargetReader<Target>,
): Target {
  if (value === undefined) {
    if (missing === 'report')
      diagnostics.push(issue(path, 'InvalidValue', MISSING_PROFILE_MESSAGE));
    return fallback;
  }
  if (!record(value)) {
    diagnostics.push(issue(path, 'InvalidValue', shape.invalidMessage));
    return fallback;
  }
  unknownKeys(value, Object.keys(shape.fields), path, diagnostics);

  let outsideScale = fallback.outsideScale;
  if ('outsideScale' in value) {
    if (!record(value.outsideScale)) {
      diagnostics.push(
        issue(
          path + '.outsideScale',
          'InvalidValue',
          OUTSIDE_SCALE_SHAPE.invalidMessage,
        ),
      );
    } else {
      unknownKeys(
        value.outsideScale,
        Object.keys(OUTSIDE_SCALE_SHAPE.fields),
        path + '.outsideScale',
        diagnostics,
      );
      const fallbackOutsideScale = {
        enabled: fallback.outsideScale?.enabled ?? false,
        modulation: fallback.outsideScale?.modulation ?? DEFAULT_MODULATION,
      };
      outsideScale = Object.freeze({
        enabled: readLeaf(
          value.outsideScale,
          'enabled',
          fallbackOutsideScale.enabled,
          parseBoolean,
          path + '.outsideScale.enabled',
          OUTSIDE_SCALE_SHAPE.invalidMessage,
          diagnostics,
          missing,
        ),
        modulation: readLeaf(
          value.outsideScale,
          'modulation',
          fallbackOutsideScale.modulation,
          parseModulation,
          path + '.outsideScale.modulation',
          '色変調が不正です。',
          diagnostics,
          missing,
        ),
      });
    }
  } else if (missing === 'report') {
    diagnostics.push(
      issue(path + '.outsideScale', 'InvalidValue', MISSING_PROFILE_MESSAGE),
    );
  }

  const customBaseColor = readColorTree(
    value.customBaseColor,
    fallback.customBaseColor,
    shape.fields.customBaseColor ?? LEAF,
    path + '.customBaseColor',
    'カスタム基調色が不正です。',
    diagnostics,
    missing,
  );
  const common = {
    ...fallback,
    baseSource: readLeaf(
      value,
      'baseSource',
      fallback.baseSource,
      parseBaseSource,
      path + '.baseSource',
      '基調色源が不正です。',
      diagnostics,
      missing,
    ),
    customBaseColor: customBaseColor as Target['customBaseColor'],
    baseIntensity: readLeaf(
      value,
      'baseIntensity',
      fallback.baseIntensity,
      parseBaseIntensity,
      path + '.baseIntensity',
      '基調色強度が不正です。',
      diagnostics,
      missing,
    ),
    soundSource: readLeaf(
      value,
      'soundSource',
      fallback.soundSource,
      (leaf) => parseSoundSource(leaf, sources),
      path + '.soundSource',
      '音色源が不正です。',
      diagnostics,
      missing,
    ),
    soundIntensity: readLeaf(
      value,
      'soundIntensity',
      fallback.soundIntensity,
      parseSoundIntensity,
      path + '.soundIntensity',
      '音色強度が不正です。',
      diagnostics,
      missing,
    ),
    outsideScale,
    opacity: readLeaf(
      value,
      'opacity',
      fallback.opacity,
      parseOpacity,
      path + '.opacity',
      '不透明度が不正です。',
      diagnostics,
      missing,
    ),
  };
  return Object.freeze({
    ...common,
    ...readAdditional(value, path, diagnostics, missing),
  });
}

export function readLeaf<T>(
  input: Readonly<Record<string, unknown>>,
  key: string,
  fallback: T,
  parse: (value: unknown) => T | null,
  path: string,
  message: string,
  diagnostics: ConfigIssue[],
  missing: MissingFieldBehavior = 'use-fallback',
): T {
  if (!(key in input)) {
    if (missing === 'report')
      diagnostics.push(issue(path, 'InvalidValue', MISSING_PROFILE_MESSAGE));
    return fallback;
  }
  const parsed = parse(input[key]);
  if (parsed !== null) return parsed;
  diagnostics.push(issue(path, 'InvalidValue', message));
  return fallback;
}

function readColorTree(
  value: unknown,
  fallback: unknown,
  shape: PatchShape,
  path: string,
  message: string,
  diagnostics: ConfigIssue[],
  missing: MissingFieldBehavior,
): unknown {
  if (shape === 'leaf') {
    if (value === undefined) {
      if (fallback !== undefined) {
        if (missing === 'report')
          diagnostics.push(
            issue(path, 'InvalidValue', MISSING_PROFILE_MESSAGE),
          );
        return fallback;
      }
      return undefined;
    }
    const color = parseOklchValue(value);
    if (color !== null) return color;
    diagnostics.push(issue(path, 'InvalidValue', message));
    return fallback;
  }

  if (value === undefined) {
    if (fallback === undefined && missing === 'report')
      diagnostics.push(issue(path, 'InvalidValue', MISSING_PROFILE_MESSAGE));
    if (fallback !== undefined && missing === 'report' && record(fallback))
      for (const [childKey, childShape] of Object.entries(shape.fields))
        readColorTree(
          undefined,
          fallback[childKey],
          childShape,
          `${path}.${childKey}`,
          message,
          diagnostics,
          'report',
        );
    return fallback;
  }
  if (parseOklchValue(value) !== null) {
    diagnostics.push(issue(path, 'InvalidValue', message));
    return fallback;
  }
  if (!record(value)) {
    diagnostics.push(issue(path, 'InvalidValue', message));
    return fallback;
  }
  unknownKeys(value, Object.keys(shape.fields), path, diagnostics);
  const result: Record<string, unknown> = {};
  const keys =
    fallback === undefined ? Object.keys(value) : Object.keys(shape.fields);
  for (const childKey of keys) {
    const childShape = shape.fields[childKey];
    if (childShape === undefined) continue;
    const childPath = `${path}.${childKey}`;
    const childFallback =
      fallback !== undefined && record(fallback)
        ? fallback[childKey]
        : undefined;
    const childValue = childKey in value ? value[childKey] : undefined;
    const child = readColorTree(
      childValue,
      childFallback,
      childShape,
      childPath,
      message,
      diagnostics,
      fallback === undefined ? missing : 'report',
    );
    if (child !== undefined) result[childKey] = child;
  }
  return Object.freeze(result);
}

export function readBlackKey(
  input: Readonly<Record<string, unknown>>,
  fallback: BlackKeyColorAdjustment,
  path: string,
  diagnostics: ConfigIssue[],
  missing: MissingFieldBehavior,
): BlackKeyColorAdjustment {
  if (!('blackKey' in input)) {
    if (missing === 'report')
      diagnostics.push(
        issue(path + '.blackKey', 'InvalidValue', MISSING_PROFILE_MESSAGE),
      );
    return fallback;
  }
  if (!record(input.blackKey)) {
    diagnostics.push(
      issue(path + '.blackKey', 'InvalidValue', BLACK_KEY_SHAPE.invalidMessage),
    );
    return fallback;
  }
  unknownKeys(
    input.blackKey,
    Object.keys(BLACK_KEY_SHAPE.fields),
    path + '.blackKey',
    diagnostics,
  );
  const fallbackBlackKey = {
    enabled: fallback?.enabled ?? false,
    modulation: fallback?.modulation ?? DEFAULT_MODULATION,
  };
  return Object.freeze({
    enabled: readLeaf(
      input.blackKey,
      'enabled',
      fallbackBlackKey.enabled,
      parseBoolean,
      path + '.blackKey.enabled',
      BLACK_KEY_SHAPE.invalidMessage,
      diagnostics,
      missing,
    ),
    modulation: readLeaf(
      input.blackKey,
      'modulation',
      fallbackBlackKey.modulation,
      parseModulation,
      path + '.blackKey.modulation',
      BLACK_KEY_SHAPE.invalidMessage,
      diagnostics,
      missing,
    ),
  });
}

export function readVelocity(
  input: Readonly<Record<string, unknown>>,
  fallback: VelocityPreferences,
  path: string,
  diagnostics: ConfigIssue[],
  missing: MissingFieldBehavior,
): VelocityPreferences {
  if (!('velocity' in input)) {
    if (missing === 'report')
      diagnostics.push(
        issue(path + '.velocity', 'InvalidValue', MISSING_PROFILE_MESSAGE),
      );
    return fallback;
  }
  if (!record(input.velocity)) {
    diagnostics.push(
      issue(path + '.velocity', 'InvalidValue', VELOCITY_SHAPE.invalidMessage),
    );
    return fallback;
  }
  unknownKeys(
    input.velocity,
    Object.keys(VELOCITY_SHAPE.fields),
    path + '.velocity',
    diagnostics,
  );
  const fallbackVelocity = {
    base: fallback?.base ?? false,
    sound: fallback?.sound ?? false,
  };
  return Object.freeze({
    base: readLeaf(
      input.velocity,
      'base',
      fallbackVelocity.base,
      parseBoolean,
      path + '.velocity.base',
      VELOCITY_SHAPE.invalidMessage,
      diagnostics,
      missing,
    ),
    sound: readLeaf(
      input.velocity,
      'sound',
      fallbackVelocity.sound,
      parseBoolean,
      path + '.velocity.sound',
      VELOCITY_SHAPE.invalidMessage,
      diagnostics,
      missing,
    ),
  });
}

type ColorTargetReader<Target extends AppearanceTarget> = (
  fallback: AppearancePreferences[Target],
  value: unknown,
  path: string,
  missing: MissingFieldBehavior,
  diagnostics: ConfigIssue[],
) => AppearancePreferences[Target];

type ColorTargetDefinition<Target extends AppearanceTarget> = Readonly<{
  shape: PatchObjectShape;
  read: ColorTargetReader<Target>;
}>;

type ColorTargetDefinitionMap = {
  [Target in AppearanceTarget]: ColorTargetDefinition<Target>;
};

const COLOR_TARGET_DEFINITIONS: ColorTargetDefinitionMap = {
  keyboard: {
    shape: KEYBOARD_PATCH_SHAPE,
    read: (fallback, value, path, missing, diagnostics) =>
      parseTarget(
        fallback,
        value,
        path,
        SOUND_SOURCES.keyboard,
        KEYBOARD_PATCH_SHAPE,
        missing,
        diagnostics,
        (input, targetPath, issues, targetMissing) => ({
          blackKey: readBlackKey(
            input,
            fallback.blackKey,
            targetPath,
            issues,
            targetMissing,
          ),
        }),
      ),
  },
  tonnetz: {
    shape: TONNETZ_PATCH_SHAPE,
    read: (fallback, value, path, missing, diagnostics) =>
      parseTarget(
        fallback,
        value,
        path,
        SOUND_SOURCES.tonnetz,
        TONNETZ_PATCH_SHAPE,
        missing,
        diagnostics,
        (input, targetPath, issues, targetMissing) => ({
          blackKey: readBlackKey(
            input,
            fallback.blackKey,
            targetPath,
            issues,
            targetMissing,
          ),
        }),
      ),
  },
  background: {
    shape: BACKGROUND_PATCH_SHAPE,
    read: (fallback, value, path, missing, diagnostics) =>
      parseTarget(
        fallback,
        value,
        path,
        SOUND_SOURCES.background,
        BACKGROUND_PATCH_SHAPE,
        missing,
        diagnostics,
        () => ({}),
      ),
  },
  notes: {
    shape: NOTES_PATCH_SHAPE,
    read: (fallback, value, path, missing, diagnostics) =>
      parseTarget(
        fallback,
        value,
        path,
        SOUND_SOURCES.notes,
        NOTES_PATCH_SHAPE,
        missing,
        diagnostics,
        (input, targetPath, issues, targetMissing) => ({
          velocity: readVelocity(
            input,
            fallback.velocity,
            targetPath,
            issues,
            targetMissing,
          ),
          previewOpacity: readLeaf(
            input,
            'previewOpacity',
            fallback.previewOpacity,
            parseOpacity,
            targetPath + '.previewOpacity',
            '不透明度が不正です。',
            issues,
            targetMissing,
          ),
          selectionMixRatio: readLeaf(
            input,
            'selectionMixRatio',
            fallback.selectionMixRatio,
            parseOpacity,
            targetPath + '.selectionMixRatio',
            '選択混色率が不正です。',
            issues,
            targetMissing,
          ),
        }),
      ),
  },
  glow: {
    shape: GLOW_PATCH_SHAPE,
    read: (fallback, value, path, missing, diagnostics) =>
      parseTarget(
        fallback,
        value,
        path,
        SOUND_SOURCES.glow,
        GLOW_PATCH_SHAPE,
        missing,
        diagnostics,
        (input, targetPath, issues, targetMissing) => ({
          velocity: readVelocity(
            input,
            fallback.velocity,
            targetPath,
            issues,
            targetMissing,
          ),
          surfaceOpacity: readLeaf(
            input,
            'surfaceOpacity',
            fallback.surfaceOpacity,
            parseOpacityLevels,
            targetPath + '.surfaceOpacity',
            OPACITY_LEVELS_SHAPE.invalidMessage,
            issues,
            targetMissing,
          ),
          backgroundOpacity: readLeaf(
            input,
            'backgroundOpacity',
            fallback.backgroundOpacity,
            parseOpacityLevels,
            targetPath + '.backgroundOpacity',
            OPACITY_LEVELS_SHAPE.invalidMessage,
            issues,
            targetMissing,
          ),
        }),
      ),
  },
};

export const COLOR_TARGET_PATCH_SHAPES: Readonly<
  Record<AppearanceTarget, PatchObjectShape>
> = {
  keyboard: COLOR_TARGET_DEFINITIONS.keyboard.shape,
  tonnetz: COLOR_TARGET_DEFINITIONS.tonnetz.shape,
  background: COLOR_TARGET_DEFINITIONS.background.shape,
  notes: COLOR_TARGET_DEFINITIONS.notes.shape,
  glow: COLOR_TARGET_DEFINITIONS.glow.shape,
};

function readColorTarget<Target extends AppearanceTarget>(
  target: Target,
  fallback: AppearancePreferences[Target],
  value: unknown,
  path: string,
  missing: MissingFieldBehavior,
  diagnostics: ConfigIssue[],
): AppearancePreferences[Target] {
  const reader: ColorTargetReader<Target> =
    COLOR_TARGET_DEFINITIONS[target].read;
  return reader(fallback, value, path, missing, diagnostics);
}

export function parseColorTargets(
  fallbacks: Readonly<Pick<AppearancePreferences, AppearanceTarget>>,
  input: Readonly<Record<string, unknown>>,
  pathPrefix: string,
  missing: MissingFieldBehavior,
  diagnostics: ConfigIssue[],
): Pick<AppearancePreferences, AppearanceTarget> {
  const targets = {
    keyboard: fallbacks.keyboard,
    tonnetz: fallbacks.tonnetz,
    background: fallbacks.background,
    notes: fallbacks.notes,
    glow: fallbacks.glow,
  };
  for (const target of COLOR_TARGETS) {
    const path = pathPrefix ? `${pathPrefix}.${target}` : target;
    Object.assign(targets, {
      [target]: readColorTarget(
        target,
        fallbacks[target],
        input[target],
        path,
        missing,
        diagnostics,
      ),
    });
  }
  return Object.freeze(targets);
}

export function targetColorOverflowPath(
  target: AppearanceTarget,
  preferences: AppearancePreferences,
): string | null {
  const style = preferences[target];
  const background = preferences.themeOverrides.colors?.background;
  const colorTree: DeepPartial<PartColors> =
    style.baseSource === 'custom'
      ? { [target]: style.customBaseColor }
      : (preferences.themeOverrides.partColors ?? {});
  const baseCandidates = PART_COLOR_POSITIONS.filter(
    (position) => position.target === target,
  ).flatMap((position) => {
    const color = partColorAt(colorTree, position);
    return color === undefined ? [] : [color];
  });
  const sounds: readonly OklchValue[] | undefined =
    style.soundSource === 'none'
      ? []
      : style.soundSource === 'pitch-class'
        ? preferences.pitchClassColors
        : preferences.themeOverrides.trackPalette;
  let D: readonly (OklchValue | null)[] = [];
  if (style.baseIntensity === 0) D = background ? [background] : [];
  else if (style.baseIntensity === 1) D = baseCandidates;
  else if (background)
    D = baseCandidates.map((base) =>
      mixOklabPremultiplied(background, base, style.baseIntensity),
    );
  if (D.some((color) => color === null)) return `${target}.baseIntensity`;
  let mixedColors: readonly (OklchValue | null)[] = [];
  if (style.soundSource === 'none' || style.soundIntensity === 0) {
    mixedColors = D;
  } else if (style.soundIntensity === 1 && sounds !== undefined) {
    mixedColors = sounds;
  } else if (sounds !== undefined) {
    mixedColors = D.flatMap((base) =>
      base === null
        ? []
        : sounds.map((sound) =>
            mixOklabPremultiplied(base, sound, style.soundIntensity),
          ),
    );
  }
  if (mixedColors.some((color) => color === null))
    return `${target}.soundIntensity`;
  for (const color of mixedColors) {
    if (color === null) continue;
    const outside = style.outsideScale.enabled
      ? color.c * style.outsideScale.modulation.chromaScale
      : color.c;
    if (!Number.isFinite(outside)) return `${target}.outsideScale.modulation`;
    if ('blackKey' in style && style.blackKey.enabled) {
      const black = color.c * style.blackKey.modulation.chromaScale;
      if (!Number.isFinite(black)) return `${target}.blackKey.modulation`;
      if (
        style.outsideScale.enabled &&
        !Number.isFinite(outside * style.blackKey.modulation.chromaScale)
      )
        return `${target}.blackKey.modulation`;
    }
  }
  return null;
}

function parseTrackPalette(value: unknown): TrackPalette | null {
  if (!Array.isArray(value) || value.length !== 8) return null;
  const colors = value.map(parseOklchValue);
  if (colors.some((color) => color === null)) return null;
  return Object.freeze(colors) as unknown as TrackPalette;
}

export function parseThemeOverrides(
  defaults: ThemeOverrides,
  value: unknown,
  diagnostics: ConfigIssue[],
): ThemeOverrides {
  if (value === undefined) return defaults;
  if (!record(value)) {
    diagnostics.push(
      issue(
        'appearance.themeOverrides',
        'InvalidValue',
        'テーマ上書きが不正です。',
      ),
    );
    return defaults;
  }
  unknownKeys(
    value,
    ['colors', 'partColors', 'trackPalette'],
    'appearance.themeOverrides',
    diagnostics,
  );

  let colors = defaults.colors;
  if ('colors' in value) {
    if (!record(value.colors))
      diagnostics.push(
        issue(
          'appearance.themeOverrides.colors',
          'InvalidValue',
          'テーマ色が不正です。',
        ),
      );
    else {
      unknownKeys(
        value.colors,
        THEME_TOKENS,
        'appearance.themeOverrides.colors',
        diagnostics,
      );
      const next: Partial<Record<ThemeColorToken, OklchValue>> = { ...colors };
      for (const token of THEME_TOKENS) {
        const color = readLeaf(
          value.colors,
          token,
          colors?.[token],
          parseOklchValue,
          'appearance.themeOverrides.colors.' + token,
          'テーマ色が不正です。',
          diagnostics,
        );
        if (color !== undefined) next[token] = color;
      }
      colors = Object.freeze(next);
    }
  }

  let trackPalette = defaults.trackPalette;
  if ('trackPalette' in value)
    trackPalette = readLeaf(
      value,
      'trackPalette',
      defaults.trackPalette,
      parseTrackPalette,
      'appearance.themeOverrides.trackPalette',
      'トラック色は有効な8色で指定してください。',
      diagnostics,
    );

  let partColors = defaults.partColors;
  if ('partColors' in value) {
    if (!record(value.partColors))
      diagnostics.push(
        issue(
          'appearance.themeOverrides.partColors',
          'InvalidValue',
          '対象別テーマ色が不正です。',
        ),
      );
    else {
      unknownKeys(
        value.partColors,
        COLOR_TARGETS,
        'appearance.themeOverrides.partColors',
        diagnostics,
      );
      const next: Record<string, unknown> = {
        ...partColors,
      };
      for (const target of COLOR_TARGETS) {
        if (!(target in value.partColors)) continue;
        const color = readColorTree(
          value.partColors[target],
          undefined,
          PART_COLOR_SHAPES[target],
          'appearance.themeOverrides.partColors.' + target,
          '対象別テーマ色が不正です。',
          diagnostics,
          'use-fallback',
        );
        if (color !== undefined) next[target] = color;
      }
      partColors = Object.freeze(next) as ThemeOverrides['partColors'];
    }
  }

  return Object.freeze({
    ...(colors === undefined ? {} : { colors }),
    ...(trackPalette === undefined ? {} : { trackPalette }),
    ...(partColors === undefined ? {} : { partColors }),
  });
}
