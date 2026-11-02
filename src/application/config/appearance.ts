import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import type {
  AppearancePreferences,
  ConfigIssue,
  ColorModulation,
  NoteAppearance,
  NoteAppearancePreset,
  NoteAppearancePresets,
  OklchValue,
  PitchClassPalette,
  ThemeColorToken,
  ThemeConfig,
  ThemeOverrides,
  ThemePresets,
  TrackPalette,
  ResolvedAppearance,
} from './config';

export type PitchClassPreset =
  'mono' | 'chromatic-hues' | 'fifths-hues' | 'dim7-triad' | 'aug-tetrad';
export type PitchClassPresetParams = Readonly<{
  lightness: number;
  chroma: number;
  startHue: number;
}>;

const themeTokens: readonly ThemeColorToken[] = Object.freeze([
  'background',
  'surface',
  'text',
  'mutedText',
  'gridLine',
  'rowLight',
  'rowDark',
  'keyboardBorder',
  'nodeBorder',
  'labelOnLight',
  'labelOnDark',
  'selectionOutline',
  'head',
  'playHead',
  'warning',
  'dialogBackdrop',
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function issue(path: string, code: string, message: string): ConfigIssue {
  return Object.freeze({ path, code, message });
}

function unknownKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  diagnostics: ConfigIssue[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key))
      diagnostics.push(
        issue(
          path === '' ? key : `${path}.${key}`,
          'UnknownKey',
          '未知の設定項目を無視しました。',
        ),
      );
  }
}

export function normalizeHue(value: number): number {
  const normalized = ((value % 360) + 360) % 360;
  return normalized === 0 ? 0 : normalized;
}

function normalizedZero(value: number): number {
  return value === 0 ? 0 : value;
}

function parseColorModulation(value: unknown): ColorModulation | null {
  if (!isRecord(value) || Object.keys(value).length !== 3) return null;
  const { lightnessScale, lightnessOffset, chromaScale } = value;
  if (
    typeof lightnessScale !== 'number' ||
    !Number.isFinite(lightnessScale) ||
    lightnessScale < 0 ||
    lightnessScale > 2 ||
    typeof lightnessOffset !== 'number' ||
    !Number.isFinite(lightnessOffset) ||
    lightnessOffset < -1 ||
    lightnessOffset > 1 ||
    typeof chromaScale !== 'number' ||
    !Number.isFinite(chromaScale) ||
    chromaScale < 0 ||
    chromaScale > 2
  )
    return null;
  return Object.freeze({
    lightnessScale: normalizedZero(lightnessScale),
    lightnessOffset: normalizedZero(lightnessOffset),
    chromaScale: normalizedZero(chromaScale),
  });
}

export function parseOklchValue(
  value: unknown,
  path?: string,
  diagnostics?: ConfigIssue[],
): OklchValue | null {
  if (!isRecord(value)) return null;
  if (path !== undefined && diagnostics !== undefined)
    unknownKeys(value, ['l', 'c', 'h', 'alpha'], path, diagnostics);
  if (
    Object.keys(value).length !== 4 ||
    !('l' in value) ||
    !('c' in value) ||
    !('h' in value) ||
    !('alpha' in value)
  )
    return null;
  const { l, c, h, alpha } = value;
  if (
    typeof l !== 'number' ||
    !Number.isFinite(l) ||
    l < 0 ||
    l > 1 ||
    typeof c !== 'number' ||
    !Number.isFinite(c) ||
    c < 0 ||
    typeof h !== 'number' ||
    !Number.isFinite(h) ||
    typeof alpha !== 'number' ||
    !Number.isFinite(alpha) ||
    alpha < 0 ||
    alpha > 1
  )
    return null;
  return Object.freeze({
    l: normalizedZero(l),
    c: normalizedZero(c),
    h: normalizeHue(h),
    alpha: normalizedZero(alpha),
  });
}

function parsePalette<T extends readonly OklchValue[]>(
  value: unknown,
  length: number,
  path?: string,
  diagnostics?: ConfigIssue[],
): T | null {
  if (!Array.isArray(value) || value.length !== length) return null;
  const colors = value.map((color, index) =>
    parseOklchValue(
      color,
      path === undefined ? undefined : `${path}.${index}`,
      diagnostics,
    ),
  );
  if (colors.some((color) => color === null)) return null;
  return Object.freeze(colors) as unknown as T;
}

function parseThemeOverrides(
  defaults: ThemeOverrides,
  value: unknown,
  diagnostics: ConfigIssue[],
): ThemeOverrides {
  if (value === undefined) return defaults;
  const path = 'appearance.themeOverrides';
  if (!isRecord(value)) {
    diagnostics.push(issue(path, 'InvalidValue', 'テーマ上書きが不正です。'));
    return defaults;
  }
  unknownKeys(value, ['colors', 'notePalette'], path, diagnostics);

  let colors: Partial<ThemeConfig['colors']> | undefined;
  if ('colors' in value) {
    if (!isRecord(value.colors)) {
      diagnostics.push(
        issue(`${path}.colors`, 'InvalidValue', 'テーマ色の上書きが不正です。'),
      );
    } else {
      unknownKeys(value.colors, themeTokens, `${path}.colors`, diagnostics);
      const validColors: Partial<Record<ThemeColorToken, OklchValue>> = {};
      for (const token of themeTokens) {
        if (!(token in value.colors)) continue;
        const color = parseOklchValue(
          value.colors[token],
          `${path}.colors.${token}`,
          diagnostics,
        );
        if (color === null) {
          diagnostics.push(
            issue(
              `${path}.colors.${token}`,
              'InvalidValue',
              'OKLCH色の値が不正です。',
            ),
          );
        } else validColors[token] = color;
      }
      colors = Object.freeze(validColors);
    }
  }

  let notePalette: TrackPalette | undefined;
  if ('notePalette' in value) {
    const parsed = parsePalette<TrackPalette>(
      value.notePalette,
      8,
      `${path}.notePalette`,
      diagnostics,
    );
    if (parsed === null)
      diagnostics.push(
        issue(
          `${path}.notePalette`,
          'InvalidValue',
          'トラック色は8色で指定してください。',
        ),
      );
    else notePalette = parsed;
  }

  const result: {
    colors?: Partial<ThemeConfig['colors']>;
    notePalette?: TrackPalette;
  } = {};
  if (colors !== undefined) result.colors = colors;
  if (notePalette !== undefined) result.notePalette = notePalette;
  return Object.freeze(result);
}

export function appearanceFrom(
  defaults: AppearancePreferences,
  input: unknown,
  diagnostics: ConfigIssue[],
): AppearancePreferences {
  if (input === undefined) return defaults;
  if (!isRecord(input)) {
    diagnostics.push(
      issue('appearance', 'InvalidValue', '配色設定が不正です。'),
    );
    return defaults;
  }

  const path = 'appearance';
  unknownKeys(
    input,
    [
      'themePreset',
      'themeOverrides',
      'pitchClassColors',
      'noteColorSource',
      'dimOutOfScaleNotes',
      'velocityShading',
      'outsideScaleLightnessRatio',
      'velocityMinLightnessRatio',
      'dimOutOfScaleKeys',
      'outsideScaleChromaRatio',
      'idleModulation',
      'glowModulation',
      'backgroundTintOpacity',
    ],
    path,
    diagnostics,
  );

  let themePreset = defaults.themePreset;
  if ('themePreset' in input) {
    if (input.themePreset === 'dark' || input.themePreset === 'light')
      themePreset = input.themePreset;
    else
      diagnostics.push(
        issue(`${path}.themePreset`, 'InvalidValue', 'テーマが不正です。'),
      );
  }

  const themeOverrides = parseThemeOverrides(
    defaults.themeOverrides,
    input.themeOverrides,
    diagnostics,
  );

  let pitchClassColors = defaults.pitchClassColors;
  if ('pitchClassColors' in input) {
    const parsed = parsePalette<PitchClassPalette>(
      input.pitchClassColors,
      12,
      `${path}.pitchClassColors`,
      diagnostics,
    );
    if (parsed === null)
      diagnostics.push(
        issue(
          `${path}.pitchClassColors`,
          'InvalidValue',
          'ピッチクラス色は有効な12色で指定してください。',
        ),
      );
    else pitchClassColors = parsed;
  }

  let noteColorSource = defaults.noteColorSource;
  if ('noteColorSource' in input) {
    if (
      input.noteColorSource === 'track' ||
      input.noteColorSource === 'pitch-class'
    )
      noteColorSource = input.noteColorSource;
    else
      diagnostics.push(
        issue(
          `${path}.noteColorSource`,
          'InvalidValue',
          'ノートの色源が不正です。',
        ),
      );
  }

  let dimOutOfScaleNotes = defaults.dimOutOfScaleNotes;
  if ('dimOutOfScaleNotes' in input) {
    if (typeof input.dimOutOfScaleNotes === 'boolean')
      dimOutOfScaleNotes = input.dimOutOfScaleNotes;
    else
      diagnostics.push(
        issue(
          `${path}.dimOutOfScaleNotes`,
          'InvalidValue',
          'スケール外の減光設定が不正です。',
        ),
      );
  }

  let velocityShading = defaults.velocityShading;
  if ('velocityShading' in input) {
    if (
      input.velocityShading === 'none' ||
      input.velocityShading === 'lightness'
    )
      velocityShading = input.velocityShading;
    else
      diagnostics.push(
        issue(
          `${path}.velocityShading`,
          'InvalidValue',
          'ベロシティ明暗設定が不正です。',
        ),
      );
  }

  const ratio = (
    key:
      | 'outsideScaleLightnessRatio'
      | 'velocityMinLightnessRatio'
      | 'outsideScaleChromaRatio'
      | 'backgroundTintOpacity',
    fallback: number,
    allowOne: boolean,
  ): number => {
    if (!(key in input)) return fallback;
    const value = input[key];
    const allowZero =
      key === 'outsideScaleChromaRatio' || key === 'backgroundTintOpacity';
    if (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      (allowZero ? value >= 0 : value > 0) &&
      (allowOne ? value <= 1 : value < 1)
    )
      return normalizedZero(value);
    diagnostics.push(
      issue(`appearance.${key}`, 'InvalidValue', '比率の値が不正です。'),
    );
    return fallback;
  };

  const dimOutOfScaleKeys =
    'dimOutOfScaleKeys' in input && typeof input.dimOutOfScaleKeys === 'boolean'
      ? input.dimOutOfScaleKeys
      : defaults.dimOutOfScaleKeys;
  if (
    'dimOutOfScaleKeys' in input &&
    typeof input.dimOutOfScaleKeys !== 'boolean'
  )
    diagnostics.push(
      issue(
        'appearance.dimOutOfScaleKeys',
        'InvalidValue',
        '鍵盤の減光設定が不正です。',
      ),
    );
  const modulation = (
    key: 'idleModulation' | 'glowModulation',
    fallback: ColorModulation,
  ): ColorModulation => {
    if (!(key in input)) return fallback;
    const value = input[key];
    if (isRecord(value))
      unknownKeys(
        value,
        ['lightnessScale', 'lightnessOffset', 'chromaScale'],
        `appearance.${key}`,
        diagnostics,
      );
    const parsed = parseColorModulation(value);
    if (parsed !== null) return parsed;
    diagnostics.push(
      issue(`appearance.${key}`, 'InvalidValue', '色変調の値が不正です。'),
    );
    return fallback;
  };

  return Object.freeze({
    themePreset,
    themeOverrides,
    pitchClassColors,
    noteColorSource,
    dimOutOfScaleNotes,
    velocityShading,
    outsideScaleLightnessRatio: ratio(
      'outsideScaleLightnessRatio',
      defaults.outsideScaleLightnessRatio,
      false,
    ),
    velocityMinLightnessRatio: ratio(
      'velocityMinLightnessRatio',
      defaults.velocityMinLightnessRatio,
      true,
    ),
    dimOutOfScaleKeys,
    outsideScaleChromaRatio: ratio(
      'outsideScaleChromaRatio',
      defaults.outsideScaleChromaRatio,
      true,
    ),
    idleModulation: modulation('idleModulation', defaults.idleModulation),
    glowModulation: modulation('glowModulation', defaults.glowModulation),
    backgroundTintOpacity: ratio(
      'backgroundTintOpacity',
      defaults.backgroundTintOpacity,
      true,
    ),
  });
}

export function appearancePatchShapeIssues(
  patch: unknown,
): readonly ConfigIssue[] {
  const diagnostics: ConfigIssue[] = [];
  if (!isRecord(patch))
    return Object.freeze([
      issue('appearance', 'InvalidValue', '配色設定の更新内容が不正です。'),
    ]);
  unknownKeys(
    patch,
    [
      'themePreset',
      'themeOverrides',
      'pitchClassColors',
      'noteColorSource',
      'dimOutOfScaleNotes',
      'velocityShading',
      'outsideScaleLightnessRatio',
      'velocityMinLightnessRatio',
      'dimOutOfScaleKeys',
      'outsideScaleChromaRatio',
      'idleModulation',
      'glowModulation',
      'backgroundTintOpacity',
    ],
    'appearance',
    diagnostics,
  );
  for (const key of ['idleModulation', 'glowModulation'] as const) {
    if (!(key in patch)) continue;
    if (isRecord(patch[key]))
      unknownKeys(
        patch[key],
        ['lightnessScale', 'lightnessOffset', 'chromaScale'],
        `appearance.${key}`,
        diagnostics,
      );
    if (parseColorModulation(patch[key]) === null)
      diagnostics.push(
        issue(
          `appearance.${key}`,
          'InvalidValue',
          '色変調の更新内容が不正です。',
        ),
      );
  }
  if ('themeOverrides' in patch) {
    if (!isRecord(patch.themeOverrides))
      diagnostics.push(
        issue(
          'appearance.themeOverrides',
          'InvalidValue',
          'テーマ上書きの更新内容が不正です。',
        ),
      );
    else {
      unknownKeys(
        patch.themeOverrides,
        ['colors', 'notePalette'],
        'appearance.themeOverrides',
        diagnostics,
      );
      if (
        'colors' in patch.themeOverrides &&
        !isRecord(patch.themeOverrides.colors)
      )
        diagnostics.push(
          issue(
            'appearance.themeOverrides.colors',
            'InvalidValue',
            'テーマ色の更新内容が不正です。',
          ),
        );
      else if (isRecord(patch.themeOverrides.colors))
        unknownKeys(
          patch.themeOverrides.colors,
          themeTokens,
          'appearance.themeOverrides.colors',
          diagnostics,
        );
    }
  }
  return Object.freeze(diagnostics);
}

export function mergeAppearancePatch(
  current: AppearancePreferences,
  patch: unknown,
): unknown {
  if (!isRecord(patch)) return current;
  const switchingPreset =
    'themePreset' in patch && patch.themePreset !== current.themePreset;
  const baseOverrides: ThemeOverrides = switchingPreset
    ? Object.freeze({})
    : current.themeOverrides;
  let themeOverrides = baseOverrides;
  if ('themeOverrides' in patch && isRecord(patch.themeOverrides)) {
    const nextOverrides = patch.themeOverrides;
    const currentColors = baseOverrides.colors ?? {};
    const mergedColors =
      'colors' in nextOverrides && isRecord(nextOverrides.colors)
        ? Object.freeze({ ...currentColors, ...nextOverrides.colors })
        : baseOverrides.colors;
    const nextPalette =
      'notePalette' in nextOverrides
        ? nextOverrides.notePalette
        : baseOverrides.notePalette;
    const combined: {
      colors?: Partial<ThemeConfig['colors']>;
      notePalette?: TrackPalette;
    } = {};
    if (mergedColors !== undefined) combined.colors = mergedColors;
    if (nextPalette !== undefined)
      combined.notePalette = nextPalette as TrackPalette;
    themeOverrides = Object.freeze(combined);
  }

  const merged: Record<string, unknown> = {
    ...current,
    themeOverrides,
  };
  for (const key of [
    'themePreset',
    'pitchClassColors',
    'noteColorSource',
    'dimOutOfScaleNotes',
    'velocityShading',
    'outsideScaleLightnessRatio',
    'velocityMinLightnessRatio',
    'dimOutOfScaleKeys',
    'outsideScaleChromaRatio',
    'idleModulation',
    'glowModulation',
    'backgroundTintOpacity',
  ]) {
    if (key in patch) merged[key] = patch[key];
  }
  return merged;
}

function freezeColor(value: OklchValue): OklchValue {
  return Object.freeze({
    l: value.l,
    c: value.c,
    h: value.h,
    alpha: value.alpha,
  });
}

function freezePalette<T extends readonly OklchValue[]>(palette: T): T {
  return Object.freeze(palette.map(freezeColor)) as unknown as T;
}

function freezeTheme(theme: ThemeConfig): ThemeConfig {
  const colors = Object.fromEntries(
    themeTokens.map((token) => [token, freezeColor(theme.colors[token])]),
  ) as Record<ThemeColorToken, OklchValue>;
  return Object.freeze({
    colors: Object.freeze(colors),
    notePalette: freezePalette(theme.notePalette),
    pitchBandOpacity: Object.freeze({ ...theme.pitchBandOpacity }),
    keyboardBandOpacity: Object.freeze({ ...theme.keyboardBandOpacity }),
    previewNoteOpacity: theme.previewNoteOpacity,
    selectedEmphasisRatio: theme.selectedEmphasisRatio,
    labelLightnessThreshold: theme.labelLightnessThreshold,
  });
}

export function resolveAppearance(
  preferences: AppearancePreferences,
  presets: ThemePresets,
): ResolvedAppearance {
  const preset = presets[preferences.themePreset];
  const theme = freezeTheme({
    ...preset,
    colors: {
      ...preset.colors,
      ...preferences.themeOverrides.colors,
    },
    notePalette: preferences.themeOverrides.notePalette ?? preset.notePalette,
  });
  return Object.freeze({
    themePreset: preferences.themePreset,
    theme,
    pitchClassColors: freezePalette(preferences.pitchClassColors),
    noteColorSource: preferences.noteColorSource,
    dimOutOfScaleNotes: preferences.dimOutOfScaleNotes,
    velocityShading: preferences.velocityShading,
    outsideScaleLightnessRatio: preferences.outsideScaleLightnessRatio,
    velocityMinLightnessRatio: preferences.velocityMinLightnessRatio,
    dimOutOfScaleKeys: preferences.dimOutOfScaleKeys,
    outsideScaleChromaRatio: preferences.outsideScaleChromaRatio,
    idleModulation: Object.freeze({ ...preferences.idleModulation }),
    glowModulation: Object.freeze({ ...preferences.glowModulation }),
    backgroundTintOpacity: preferences.backgroundTintOpacity,
  });
}

export function resolveNoteAppearancePreset(
  preset: NoteAppearancePreset,
  presets: NoteAppearancePresets,
): Result<NoteAppearance, readonly ConfigIssue[]> {
  const diagnostics: ConfigIssue[] = [];
  const allowed = ['classic', 'pitch-lightness', 'track-lightness'] as const;
  if (!allowed.includes(preset as (typeof allowed)[number]))
    diagnostics.push(
      issue('preset', 'InvalidValue', '配色プリセットIDが不正です。'),
    );
  const candidate = presets[preset];
  const keys = [
    'pitchClassColors',
    'noteColorSource',
    'dimOutOfScaleNotes',
    'velocityShading',
    'outsideScaleLightnessRatio',
    'velocityMinLightnessRatio',
    'dimOutOfScaleKeys',
    'outsideScaleChromaRatio',
    'idleModulation',
    'glowModulation',
    'backgroundTintOpacity',
  ];
  if (!isRecord(candidate))
    diagnostics.push(
      issue('preset', 'InvalidValue', '配色プリセットが不正です。'),
    );
  else {
    unknownKeys(candidate, keys, '', diagnostics);
    for (const key of keys)
      if (!(key in candidate))
        diagnostics.push(
          issue(key, 'InvalidValue', '配色プリセットの項目が不足しています。'),
        );
    const fallback = candidate as unknown as AppearancePreferences;
    appearanceFrom(
      { ...fallback, themePreset: 'dark', themeOverrides: Object.freeze({}) },
      { ...candidate, themePreset: 'dark', themeOverrides: {} },
      diagnostics,
    );
  }
  if (diagnostics.length > 0)
    return err(
      Object.freeze(
        diagnostics.map((entry) =>
          Object.freeze({
            ...entry,
            path: entry.path.startsWith('appearance.')
              ? entry.path.slice('appearance.'.length)
              : entry.path,
          }),
        ),
      ),
    );
  const value = candidate as unknown as NoteAppearance;
  const pitchClassColors = parsePalette<PitchClassPalette>(
    value.pitchClassColors,
    12,
  );
  const modulationCopy = (modulation: ColorModulation): ColorModulation =>
    Object.freeze({ ...modulation });
  const frozen = Object.freeze({
    ...value,
    pitchClassColors: pitchClassColors as PitchClassPalette,
    idleModulation: modulationCopy(value.idleModulation),
    glowModulation: modulationCopy(value.glowModulation),
  });
  return ok(frozen);
}

function presetHueStep(preset: PitchClassPreset, pitchClass: number): number {
  switch (preset) {
    case 'mono':
      return 0;
    case 'chromatic-hues':
      return 30 * pitchClass;
    case 'fifths-hues':
      return 30 * ((7 * pitchClass) % 12);
    case 'dim7-triad':
      return 120 * (pitchClass % 3);
    case 'aug-tetrad':
      return 90 * (pitchClass % 4);
  }
}

export function expandPitchClassPreset(
  preset: PitchClassPreset,
  params: PitchClassPresetParams,
): Result<PitchClassPalette, readonly ConfigIssue[]> {
  const diagnostics: ConfigIssue[] = [];
  if (
    ![
      'mono',
      'chromatic-hues',
      'fifths-hues',
      'dim7-triad',
      'aug-tetrad',
    ].includes(preset)
  )
    diagnostics.push(
      issue('preset', 'InvalidValue', '色プリセットが不正です。'),
    );
  if (
    !isRecord(params) ||
    Object.keys(params).length !== 3 ||
    !('lightness' in params) ||
    !('chroma' in params) ||
    !('startHue' in params)
  )
    diagnostics.push(
      issue('params', 'InvalidValue', '色プリセットの値が不正です。'),
    );
  else {
    const valid = parseOklchValue({
      l: params.lightness,
      c: params.chroma,
      h: params.startHue,
      alpha: 1,
    });
    if (valid === null)
      diagnostics.push(
        issue('params', 'InvalidValue', '色プリセットの値が不正です。'),
      );
  }
  if (diagnostics.length > 0) return err(Object.freeze(diagnostics));

  const colors = Array.from({ length: 12 }, (_, pitchClass) =>
    parseOklchValue({
      l: params.lightness,
      c: params.chroma,
      h: params.startHue + presetHueStep(preset, pitchClass),
      alpha: 1,
    }),
  );
  if (colors.some((color) => color === null))
    return err(
      Object.freeze([
        issue('params', 'InvalidValue', '色プリセットの値が不正です。'),
      ]),
    );
  return ok(Object.freeze(colors) as unknown as PitchClassPalette);
}
