import { err, ok, makeOklchColor } from '../../core/model';
import type { Result } from '../../core/model';
import type {
  AppearancePreferences,
  AppearanceProfile,
  AppearanceProfileId,
  AppearanceProfiles,
  AppearanceTarget,
  ColorModulation,
  ColorStylePreferences,
  ConfigIssue,
  GlowColorPreferences,
  GlowOpacity,
  NoteColorPreferences,
  BlackKeyColorAdjustment,
  OklchValue,
  PitchClassPalette,
  ResolvedAppearance,
  SurfaceColorPreferences,
  SurfaceColorSource,
  ThemeColorToken,
  ThemeConfig,
  ThemeOverrides,
  ThemePresets,
  TrackPalette,
} from './config';

export type PitchClassPreset =
  'chromatic-hues' | 'fifths-hues' | 'dim7-triad' | 'aug-tetrad';
export type PitchClassPresetParams = Readonly<{
  lightness: number;
  chroma: number;
  startHue: number;
}>;

const THEME_TOKENS: readonly ThemeColorToken[] = Object.freeze([
  'background',
  'intensityBase',
  'surface',
  'text',
  'mutedText',
  'gridLine',
  'rowBackground',
  'idleSurface',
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
const MODULATION_KEYS = [
  'lightnessScale',
  'lightnessOffset',
  'chromaScale',
] as const;
const COLOR_TARGETS = [
  'keyboard',
  'tonnetz',
  'background',
  'notes',
  'glow',
] as const;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function issue(path: string, code: string, message: string): ConfigIssue {
  return Object.freeze({ path, code, message });
}
function unknownKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  out: ConfigIssue[],
): void {
  for (const key of Object.keys(value))
    if (!allowed.includes(key))
      out.push(
        issue(
          path ? `${path}.${key}` : key,
          'UnknownKey',
          '未知の設定項目を無視しました。',
        ),
      );
}
function cloneColor(color: OklchValue): OklchValue {
  return Object.freeze({
    l: color.l,
    c: color.c,
    h: color.h,
    alpha: color.alpha,
  });
}
export function normalizeHue(value: number): number {
  const hue = ((value % 360) + 360) % 360;
  return hue === 0 ? 0 : hue;
}
export function parseOklchValue(value: unknown): OklchValue | null {
  if (!record(value)) return null;
  const result = makeOklchColor(value);
  return result.ok ? result.value : null;
}
function parseModulation(value: unknown): ColorModulation | null {
  if (!record(value) || Object.keys(value).length !== 3) return null;
  const { lightnessScale: l, lightnessOffset: o, chromaScale: c } = value;
  if (
    typeof l !== 'number' ||
    !Number.isFinite(l) ||
    l < 0 ||
    l > 2 ||
    typeof o !== 'number' ||
    !Number.isFinite(o) ||
    o < -1 ||
    o > 1 ||
    typeof c !== 'number' ||
    !Number.isFinite(c) ||
    c < 0 ||
    c > 2
  )
    return null;
  return Object.freeze({
    lightnessScale: l,
    lightnessOffset: o,
    chromaScale: c,
  });
}
function parseOpacity(value: unknown): number | null {
  return typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1
    ? value
    : null;
}
function parseOpacityLevels(value: unknown): GlowOpacity | null {
  if (!record(value) || Object.keys(value).length !== 3) return null;
  const preview = parseOpacity(value.preview),
    active = parseOpacity(value.active),
    selected = parseOpacity(value.selected);
  return preview === null || active === null || selected === null
    ? null
    : Object.freeze({ preview, active, selected });
}
function colorCopy(color: OklchValue | null): OklchValue | null {
  return color === null ? null : cloneColor(color);
}

function parseTarget<Source extends 'solid' | 'pitch-class' | 'track'>(
  fallback:
    ColorStylePreferences<Source> | NoteColorPreferences | GlowColorPreferences,
  value: unknown,
  path: string,
  sources: readonly Source[],
  diagnostics: ConfigIssue[],
): ColorStylePreferences<Source> | NoteColorPreferences | GlowColorPreferences {
  const fb = fallback as ColorStylePreferences<Source> &
    Partial<NoteColorPreferences & GlowColorPreferences> & {
      blackKey?: BlackKeyColorAdjustment;
    };
  if (value === undefined) return fallback;
  if (!record(value)) {
    diagnostics.push(issue(path, 'InvalidValue', '対象別配色が不正です。'));
    return fallback;
  }
  const keys = ['source', 'solidColor', 'intensity', 'outsideScale', 'opacity'];
  const hasBlackKey = 'blackKey' in fb;
  if (hasBlackKey) keys.push('blackKey');
  if ('velocity' in fb) keys.push('velocity');
  if ('previewOpacity' in fb) keys.push('previewOpacity');
  if ('selectionMixRatio' in fb) keys.push('selectionMixRatio');
  if ('surfaceOpacity' in fb) keys.push('surfaceOpacity', 'backgroundOpacity');
  unknownKeys(value, keys, path, diagnostics);
  let source = fb.source;
  if ('source' in value) {
    if (sources.includes(value.source as Source))
      source = value.source as Source;
    else
      diagnostics.push(
        issue(`${path}.source`, 'InvalidValue', '色源が不正です。'),
      );
  }
  let solidColor = fb.solidColor;
  if ('solidColor' in value) {
    const parsed =
      value.solidColor === null ? null : parseOklchValue(value.solidColor);
    if (parsed !== null || value.solidColor === null) solidColor = parsed;
    else
      diagnostics.push(
        issue(`${path}.solidColor`, 'InvalidValue', '単色が不正です。'),
      );
  }
  let intensity = fb.intensity;
  if ('intensity' in value) {
    if (
      typeof value.intensity === 'number' &&
      Number.isFinite(value.intensity) &&
      value.intensity >= 0 &&
      value.intensity <= 1
    )
      intensity = value.intensity;
    else
      diagnostics.push(
        issue(`${path}.intensity`, 'InvalidValue', '強度が不正です。'),
      );
  }
  let outsideScale = fb.outsideScale;
  if ('outsideScale' in value) {
    if (!record(value.outsideScale))
      diagnostics.push(
        issue(
          `${path}.outsideScale`,
          'InvalidValue',
          'スケール外設定が不正です.',
        ),
      );
    else {
      unknownKeys(
        value.outsideScale,
        ['enabled', 'modulation'],
        `${path}.outsideScale`,
        diagnostics,
      );
      let enabled = fb.outsideScale.enabled,
        outsideMod = fb.outsideScale.modulation;
      if ('enabled' in value.outsideScale) {
        if (typeof value.outsideScale.enabled === 'boolean')
          enabled = value.outsideScale.enabled;
        else
          diagnostics.push(
            issue(
              `${path}.outsideScale.enabled`,
              'InvalidValue',
              'スケール外設定が不正です。',
            ),
          );
      }
      if ('modulation' in value.outsideScale) {
        const parsed = parseModulation(value.outsideScale.modulation);
        if (parsed) outsideMod = parsed;
        else
          diagnostics.push(
            issue(
              `${path}.outsideScale.modulation`,
              'InvalidValue',
              '色変調が不正です。',
            ),
          );
      }
      outsideScale = Object.freeze({ enabled, modulation: outsideMod });
    }
  }
  let blackKey = 'blackKey' in fb ? fb.blackKey : undefined;
  if (hasBlackKey && 'blackKey' in value) {
    if (!record(value.blackKey))
      diagnostics.push(
        issue(`${path}.blackKey`, 'InvalidValue', '黒鍵設定が不正です。'),
      );
    else {
      unknownKeys(
        value.blackKey,
        ['enabled', 'modulation'],
        `${path}.blackKey`,
        diagnostics,
      );
      const fallbackBlackKey = fb.blackKey;
      if (!fallbackBlackKey) {
        diagnostics.push(
          issue(`${path}.blackKey`, 'InvalidValue', '黒鍵設定が不正です。'),
        );
      } else {
        let enabled = fallbackBlackKey.enabled,
          blackKeyMod = fallbackBlackKey.modulation;
        if ('enabled' in value.blackKey) {
          if (typeof value.blackKey.enabled === 'boolean')
            enabled = value.blackKey.enabled;
          else
            diagnostics.push(
              issue(
                `${path}.blackKey.enabled`,
                'InvalidValue',
                '黒鍵設定が不正です。',
              ),
            );
        }
        if ('modulation' in value.blackKey) {
          const parsed = parseModulation(value.blackKey.modulation);
          if (parsed) blackKeyMod = parsed;
          else
            diagnostics.push(
              issue(
                `${path}.blackKey.modulation`,
                'InvalidValue',
                '黒鍵設定が不正です。',
              ),
            );
        }
        blackKey = Object.freeze({ enabled, modulation: blackKeyMod });
      }
    }
  }
  let opacity = fb.opacity;
  if ('opacity' in value) {
    const parsed = parseOpacity(value.opacity);
    if (parsed !== null) opacity = parsed;
    else
      diagnostics.push(
        issue(`${path}.opacity`, 'InvalidValue', '不透明度が不正です。'),
      );
  }
  const result: Record<string, unknown> = {
    source,
    solidColor: colorCopy(solidColor),
    intensity,
    outsideScale,
    opacity,
  };
  if (blackKey) result.blackKey = blackKey;
  if ('velocity' in fb) {
    let velocity = fb.velocity;
    if ('velocity' in value) {
      const input = value.velocity;
      if (record(input)) {
        unknownKeys(
          input,
          ['mode', 'minLightnessRatio'],
          `${path}.velocity`,
          diagnostics,
        );
        let mode = velocity.mode,
          minLightnessRatio = velocity.minLightnessRatio;
        if ('mode' in input) {
          if (input.mode === 'none' || input.mode === 'lightness')
            mode = input.mode;
          else
            diagnostics.push(
              issue(
                `${path}.velocity.mode`,
                'InvalidValue',
                'ベロシティ設定が不正です。',
              ),
            );
        }
        if ('minLightnessRatio' in input) {
          const ratio = parseOpacity(input.minLightnessRatio);
          if (ratio !== null && ratio > 0) minLightnessRatio = ratio;
          else
            diagnostics.push(
              issue(
                `${path}.velocity.minLightnessRatio`,
                'InvalidValue',
                'ベロシティ設定が不正です。',
              ),
            );
        }
        velocity = Object.freeze({ mode, minLightnessRatio });
      } else
        diagnostics.push(
          issue(
            `${path}.velocity`,
            'InvalidValue',
            'ベロシティ設定が不正です。',
          ),
        );
    }
    result.velocity = velocity;
  }
  if ('previewOpacity' in fb) {
    let previewOpacity = fb.previewOpacity;
    if ('previewOpacity' in value) {
      const parsed = parseOpacity(value.previewOpacity);
      if (parsed !== null) previewOpacity = parsed;
      else
        diagnostics.push(
          issue(
            `${path}.previewOpacity`,
            'InvalidValue',
            '不透明度が不正です。',
          ),
        );
    }
    result.previewOpacity = previewOpacity;
  }
  if ('selectionMixRatio' in fb) {
    let selectionMixRatio = fb.selectionMixRatio;
    if ('selectionMixRatio' in value) {
      const parsed = parseOpacity(value.selectionMixRatio);
      if (parsed !== null) selectionMixRatio = parsed;
      else
        diagnostics.push(
          issue(
            `${path}.selectionMixRatio`,
            'InvalidValue',
            '選択混色率が不正です。',
          ),
        );
    }
    result.selectionMixRatio = selectionMixRatio;
  }
  if ('surfaceOpacity' in fb) {
    let surfaceOpacity = fb.surfaceOpacity,
      backgroundOpacity = fb.backgroundOpacity;
    for (const key of ['surfaceOpacity', 'backgroundOpacity'] as const)
      if (key in value) {
        const parsed = parseOpacityLevels(value[key]);
        if (parsed) {
          if (key === 'surfaceOpacity') surfaceOpacity = parsed;
          else backgroundOpacity = parsed;
        } else
          diagnostics.push(
            issue(`${path}.${key}`, 'InvalidValue', '発光不透明度が不正です。'),
          );
      }
    result.surfaceOpacity = surfaceOpacity;
    result.backgroundOpacity = backgroundOpacity;
  }
  return Object.freeze(result) as unknown as
    ColorStylePreferences<Source> | NoteColorPreferences | GlowColorPreferences;
}

export function migrateLegacyAppearance(
  input: unknown,
  version: 4 | 5,
  defaults: AppearancePreferences,
  diagnostics: ConfigIssue[],
): unknown {
  if (!record(input)) return input;
  const migrated: Record<string, unknown> = { ...input };
  for (const target of COLOR_TARGETS) {
    const value = input[target];
    if (!record(value)) continue;
    const enabled =
      typeof value.modulationEnabled === 'boolean'
        ? value.modulationEnabled
        : version === 4 && !('modulationEnabled' in value)
          ? true
          : null;
    if (enabled === null)
      diagnostics.push(
        issue(
          `appearance.${target}.modulationEnabled`,
          'InvalidValue',
          '旧色調整の有効状態が不正です。',
        ),
      );
    const modulation = parseModulation(value.modulation);
    if (modulation === null)
      diagnostics.push(
        issue(
          `appearance.${target}.modulation`,
          'InvalidValue',
          '旧色調整が不正です。',
        ),
      );
    const intensity =
      enabled === null || modulation === null
        ? defaults[target].intensity
        : enabled
          ? Math.max(0, Math.min(1, modulation.lightnessScale))
          : 1;
    const rest = Object.fromEntries(
      Object.entries(value).filter(
        ([key]) => key !== 'modulationEnabled' && key !== 'modulation',
      ),
    );
    migrated[target] = { ...rest, intensity };
  }
  diagnostics.push(
    issue(
      'appearance',
      'AppearanceMigrated',
      '通常色の設定を強度へ移行しました。',
    ),
  );
  return migrated;
}

function targetColorOverflowPath(
  target: AppearanceTarget,
  preferences: AppearancePreferences,
): string | null {
  const style = preferences[target];
  let colors: readonly OklchValue[] = [];
  if (style.source === 'pitch-class') colors = preferences.pitchClassColors;
  else if (style.source === 'solid') {
    if (style.solidColor !== null) colors = [style.solidColor];
    else {
      const token =
        target === 'background'
          ? 'rowBackground'
          : target === 'notes' || target === 'glow'
            ? undefined
            : 'idleSurface';
      const color = token
        ? preferences.themeOverrides.colors?.[token]
        : preferences.themeOverrides.trackPalette?.[0];
      if (color) colors = [color];
    }
  } else if (
    style.source === 'track' &&
    preferences.themeOverrides.trackPalette
  ) {
    colors = preferences.themeOverrides.trackPalette;
  }
  if (colors.length === 0)
    colors = [Object.freeze({ l: 0, c: 0, h: 0, alpha: 1 })];
  const baseChroma = preferences.themeOverrides.colors?.intensityBase?.c ?? 0;
  for (const color of colors) {
    const chroma =
      style.intensity === 0
        ? baseChroma
        : style.intensity === 1
          ? color.c
          : baseChroma + (color.c - baseChroma) * style.intensity;
    if (!Number.isFinite(chroma)) return `${target}.intensity`;
    const outsideChroma = style.outsideScale.enabled
      ? chroma * style.outsideScale.modulation.chromaScale
      : chroma;
    if (!Number.isFinite(outsideChroma))
      return `${target}.outsideScale.modulation`;
    if (!('blackKey' in style) || !style.blackKey.enabled) continue;
    const blackKeyChroma = chroma * style.blackKey.modulation.chromaScale;
    if (!Number.isFinite(blackKeyChroma))
      return `${target}.blackKey.modulation`;
    if (style.outsideScale.enabled) {
      const outsideBlackKeyChroma =
        outsideChroma * style.blackKey.modulation.chromaScale;
      if (!Number.isFinite(outsideBlackKeyChroma))
        return `${target}.blackKey.modulation`;
    }
  }
  return null;
}

function parseThemeOverrides(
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
    ['colors', 'trackPalette'],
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
      for (const token of THEME_TOKENS)
        if (token in value.colors) {
          const color = parseOklchValue(value.colors[token]);
          if (color) next[token] = color;
          else
            diagnostics.push(
              issue(
                `appearance.themeOverrides.colors.${token}`,
                'InvalidValue',
                'テーマ色が不正です。',
              ),
            );
        }
      colors = Object.freeze(next);
    }
  }
  let trackPalette = defaults.trackPalette;
  if ('trackPalette' in value) {
    if (
      !Array.isArray(value.trackPalette) ||
      value.trackPalette.length !== 8 ||
      value.trackPalette.some((color) => parseOklchValue(color) === null)
    )
      diagnostics.push(
        issue(
          'appearance.themeOverrides.trackPalette',
          'InvalidValue',
          'トラック色は有効な8色で指定してください。',
        ),
      );
    else
      trackPalette = Object.freeze(
        value.trackPalette.map((color) => parseOklchValue(color)!),
      ) as unknown as TrackPalette;
  }
  return Object.freeze({
    ...(colors === undefined ? {} : { colors }),
    ...(trackPalette === undefined ? {} : { trackPalette }),
  });
}

export function appearanceFrom(
  defaults: AppearancePreferences,
  input: unknown,
  diagnostics: ConfigIssue[],
): AppearancePreferences {
  if (input === undefined) return defaults;
  if (!record(input)) {
    diagnostics.push(
      issue('appearance', 'InvalidValue', '配色設定が不正です。'),
    );
    return defaults;
  }
  unknownKeys(
    input,
    ['themePreset', 'themeOverrides', 'pitchClassColors', ...COLOR_TARGETS],
    'appearance',
    diagnostics,
  );
  const themePreset =
    input.themePreset === undefined ||
    input.themePreset === 'dark' ||
    input.themePreset === 'light'
      ? (input.themePreset ?? defaults.themePreset)
      : (diagnostics.push(
          issue('appearance.themePreset', 'InvalidValue', 'テーマが不正です。'),
        ),
        defaults.themePreset);
  let pitchClassColors = defaults.pitchClassColors;
  if ('pitchClassColors' in input) {
    if (
      Array.isArray(input.pitchClassColors) &&
      input.pitchClassColors.length === 12 &&
      input.pitchClassColors.every((c) => parseOklchValue(c) !== null)
    )
      pitchClassColors = Object.freeze(
        input.pitchClassColors.map((c) => parseOklchValue(c)!),
      ) as unknown as PitchClassPalette;
    else
      diagnostics.push(
        issue(
          'appearance.pitchClassColors',
          'InvalidValue',
          'ピッチクラス色は有効な12色で指定してください。',
        ),
      );
  }
  const themeOverridesFallback =
    themePreset === defaults.themePreset
      ? defaults.themeOverrides
      : Object.freeze({});
  const appearance: AppearancePreferences = Object.freeze({
    themePreset,
    themeOverrides: parseThemeOverrides(
      themeOverridesFallback,
      input.themeOverrides,
      diagnostics,
    ),
    pitchClassColors,
    keyboard: parseTarget(
      defaults.keyboard,
      input.keyboard,
      'appearance.keyboard',
      ['solid', 'pitch-class'],
      diagnostics,
    ) as AppearancePreferences['keyboard'],
    tonnetz: parseTarget(
      defaults.tonnetz,
      input.tonnetz,
      'appearance.tonnetz',
      ['solid', 'pitch-class'],
      diagnostics,
    ) as AppearancePreferences['tonnetz'],
    background: parseTarget(
      defaults.background,
      input.background,
      'appearance.background',
      ['solid', 'pitch-class'],
      diagnostics,
    ) as AppearancePreferences['background'],
    notes: parseTarget(
      defaults.notes,
      input.notes,
      'appearance.notes',
      ['solid', 'pitch-class', 'track'],
      diagnostics,
    ) as NoteColorPreferences,
    glow: parseTarget(
      defaults.glow,
      input.glow,
      'appearance.glow',
      ['solid', 'pitch-class', 'track'],
      diagnostics,
    ) as GlowColorPreferences,
  });
  const checked: Record<string, unknown> = { ...appearance };
  for (const target of COLOR_TARGETS) {
    const overflowPath = targetColorOverflowPath(target, appearance);
    if (overflowPath) {
      diagnostics.push(
        issue(
          `appearance.${overflowPath}`,
          'InvalidValue',
          '色変調の結果が有限値の範囲を超えます。',
        ),
      );
      checked[target] = defaults[target];
    }
  }
  return Object.freeze(checked) as unknown as AppearancePreferences;
}

export function appearancePatchShapeIssues(
  patch: unknown,
): readonly ConfigIssue[] {
  const issues: ConfigIssue[] = [];
  if (!record(patch))
    return Object.freeze([
      issue('appearance', 'InvalidValue', '配色更新が不正です。'),
    ]);
  unknownKeys(
    patch,
    ['themePreset', 'themeOverrides', 'pitchClassColors', ...COLOR_TARGETS],
    'appearance',
    issues,
  );
  if ('themeOverrides' in patch) {
    if (!record(patch.themeOverrides))
      issues.push(
        issue(
          'appearance.themeOverrides',
          'InvalidValue',
          'テーマ上書きが不正です。',
        ),
      );
    else {
      unknownKeys(
        patch.themeOverrides,
        ['colors', 'trackPalette'],
        'appearance.themeOverrides',
        issues,
      );
      if ('colors' in patch.themeOverrides) {
        if (!record(patch.themeOverrides.colors))
          issues.push(
            issue(
              'appearance.themeOverrides.colors',
              'InvalidValue',
              'テーマ色が不正です。',
            ),
          );
        else {
          unknownKeys(
            patch.themeOverrides.colors,
            THEME_TOKENS,
            'appearance.themeOverrides.colors',
            issues,
          );
          for (const [token, color] of Object.entries(
            patch.themeOverrides.colors,
          ))
            if (
              !THEME_TOKENS.includes(token as ThemeColorToken) ||
              parseOklchValue(color) === null
            )
              issues.push(
                issue(
                  `appearance.themeOverrides.colors.${token}`,
                  'InvalidValue',
                  'テーマ色が不正です。',
                ),
              );
        }
      }
      if (
        'trackPalette' in patch.themeOverrides &&
        (!Array.isArray(patch.themeOverrides.trackPalette) ||
          patch.themeOverrides.trackPalette.length !== 8 ||
          patch.themeOverrides.trackPalette.some(
            (color) => parseOklchValue(color) === null,
          ))
      )
        issues.push(
          issue(
            'appearance.themeOverrides.trackPalette',
            'InvalidValue',
            'トラック色は有効な8色で指定してください。',
          ),
        );
    }
  }
  for (const key of COLOR_TARGETS)
    if (key in patch) {
      const value = patch[key];
      if (!record(value)) {
        issues.push(
          issue(`appearance.${key}`, 'InvalidValue', '対象別配色が不正です。'),
        );
        continue;
      }
      const allowed = [
        'source',
        'solidColor',
        'intensity',
        'outsideScale',
        'opacity',
        ...(key === 'notes'
          ? ['velocity', 'previewOpacity', 'selectionMixRatio']
          : []),
        ...(key === 'glow'
          ? ['velocity', 'surfaceOpacity', 'backgroundOpacity']
          : []),
      ];
      if (key === 'keyboard' || key === 'tonnetz') allowed.push('blackKey');
      unknownKeys(value, allowed, `appearance.${key}`, issues);
      if (
        'intensity' in value &&
        (typeof value.intensity !== 'number' ||
          !Number.isFinite(value.intensity) ||
          value.intensity < 0 ||
          value.intensity > 1)
      )
        issues.push(
          issue(
            `appearance.${key}.intensity`,
            'InvalidValue',
            '強度が不正です。',
          ),
        );
      if ('outsideScale' in value) {
        if (!record(value.outsideScale))
          issues.push(
            issue(
              `appearance.${key}.outsideScale`,
              'InvalidValue',
              'スケール外設定が不正です。',
            ),
          );
        else {
          unknownKeys(
            value.outsideScale,
            ['enabled', 'modulation'],
            `appearance.${key}.outsideScale`,
            issues,
          );
          if ('modulation' in value.outsideScale) {
            if (record(value.outsideScale.modulation))
              unknownKeys(
                value.outsideScale.modulation,
                MODULATION_KEYS,
                `appearance.${key}.outsideScale.modulation`,
                issues,
              );
            if (!parseModulation(value.outsideScale.modulation))
              issues.push(
                issue(
                  `appearance.${key}.outsideScale.modulation`,
                  'InvalidValue',
                  '色変調が不正です。',
                ),
              );
          }
        }
      }
      if ((key === 'keyboard' || key === 'tonnetz') && 'blackKey' in value) {
        if (!record(value.blackKey))
          issues.push(
            issue(
              `appearance.${key}.blackKey`,
              'InvalidValue',
              '黒鍵設定が不正です。',
            ),
          );
        else {
          unknownKeys(
            value.blackKey,
            ['enabled', 'modulation'],
            `appearance.${key}.blackKey`,
            issues,
          );
          if ('modulation' in value.blackKey) {
            if (record(value.blackKey.modulation))
              unknownKeys(
                value.blackKey.modulation,
                MODULATION_KEYS,
                `appearance.${key}.blackKey.modulation`,
                issues,
              );
            if (!parseModulation(value.blackKey.modulation))
              issues.push(
                issue(
                  `appearance.${key}.blackKey.modulation`,
                  'InvalidValue',
                  '黒鍵設定が不正です。',
                ),
              );
          }
          if (
            'enabled' in value.blackKey &&
            typeof value.blackKey.enabled !== 'boolean'
          )
            issues.push(
              issue(
                `appearance.${key}.blackKey.enabled`,
                'InvalidValue',
                '黒鍵設定が不正です。',
              ),
            );
        }
      }
    }
  return Object.freeze(issues);
}

export function mergeAppearancePatch(
  current: AppearancePreferences,
  patch: unknown,
): unknown {
  if (!record(patch)) return current;
  const switchingTheme =
    'themePreset' in patch && patch.themePreset !== current.themePreset;
  const themeOverrides = switchingTheme
    ? Object.freeze({})
    : parseThemeOverrides(current.themeOverrides, patch.themeOverrides, []);
  const merged: Record<string, unknown> = { ...current, themeOverrides };
  for (const key of ['themePreset', 'pitchClassColors'] as const)
    if (key in patch) merged[key] = patch[key];
  for (const target of COLOR_TARGETS)
    if (target in patch && record(patch[target])) {
      const next = patch[target] as Record<string, unknown>;
      const previous = current[target] as unknown as Record<string, unknown>;
      merged[target] = Object.freeze({
        ...previous,
        ...next,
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
    const existing = switchingTheme ? {} : current.themeOverrides;
    const colors = record(next.colors)
      ? Object.freeze({ ...(existing.colors ?? {}), ...next.colors })
      : existing.colors;
    merged.themeOverrides = Object.freeze({
      ...(colors ? { colors } : {}),
      ...('trackPalette' in next
        ? { trackPalette: next.trackPalette }
        : existing.trackPalette
          ? { trackPalette: existing.trackPalette }
          : {}),
    });
  }
  return merged;
}

function freezeTheme(theme: ThemeConfig): ThemeConfig {
  const colors = Object.fromEntries(
    THEME_TOKENS.map((token) => [token, cloneColor(theme.colors[token])]),
  ) as Record<ThemeColorToken, OklchValue>;
  return Object.freeze({
    colors: Object.freeze(colors),
    trackPalette: Object.freeze(
      theme.trackPalette.map(cloneColor),
    ) as unknown as TrackPalette,
    selectedEmphasisRatio: theme.selectedEmphasisRatio,
    labelLightnessThreshold: theme.labelLightnessThreshold,
  });
}
function copyTarget<
  T extends
    | ColorStylePreferences<'solid' | 'pitch-class' | 'track'>
    | NoteColorPreferences
    | GlowColorPreferences,
>(value: T): T {
  const copied: Record<string, unknown> = {
    ...value,
    solidColor: colorCopy(value.solidColor),
    outsideScale: Object.freeze({
      ...value.outsideScale,
      modulation: Object.freeze({ ...value.outsideScale.modulation }),
    }),
  };
  const blackKey = (value as { blackKey?: unknown }).blackKey;
  if (record(blackKey))
    copied.blackKey = Object.freeze({
      ...blackKey,
      modulation: Object.freeze({
        ...(blackKey.modulation as ColorModulation),
      }),
    });
  if ('velocity' in value)
    copied.velocity = Object.freeze({ ...value.velocity });
  if ('previewOpacity' in value) copied.previewOpacity = value.previewOpacity;
  if ('selectionMixRatio' in value)
    copied.selectionMixRatio = value.selectionMixRatio;
  if ('surfaceOpacity' in value) {
    copied.surfaceOpacity = Object.freeze({ ...value.surfaceOpacity });
    copied.backgroundOpacity = Object.freeze({ ...value.backgroundOpacity });
  }
  return Object.freeze(copied) as T;
}
export function resolveAppearance(
  preferences: AppearancePreferences,
  presets: ThemePresets,
): ResolvedAppearance {
  const base = presets[preferences.themePreset];
  const theme = freezeTheme({
    ...base,
    colors: { ...base.colors, ...preferences.themeOverrides.colors },
    trackPalette: preferences.themeOverrides.trackPalette ?? base.trackPalette,
  });
  const themeOverrides: ThemeOverrides = Object.freeze({
    ...(preferences.themeOverrides.colors === undefined
      ? {}
      : {
          colors: Object.freeze(
            Object.fromEntries(
              Object.entries(preferences.themeOverrides.colors).map(
                ([key, value]) => [key, cloneColor(value)],
              ),
            ) as Partial<ThemeConfig['colors']>,
          ),
        }),
    ...(preferences.themeOverrides.trackPalette === undefined
      ? {}
      : {
          trackPalette: Object.freeze(
            preferences.themeOverrides.trackPalette.map(cloneColor),
          ) as unknown as TrackPalette,
        }),
  });
  const keyboard = copyTarget(preferences.keyboard),
    tonnetz = copyTarget(preferences.tonnetz),
    background = copyTarget(preferences.background),
    notes = copyTarget(preferences.notes),
    glow = copyTarget(preferences.glow);
  const solidColors = Object.freeze({
    keyboard: keyboard.solidColor ?? theme.colors.idleSurface,
    tonnetz: tonnetz.solidColor ?? theme.colors.idleSurface,
    background: background.solidColor ?? theme.colors.rowBackground,
    notes: notes.solidColor ?? theme.trackPalette[0]!,
    glow: glow.solidColor ?? theme.trackPalette[0]!,
  });
  return Object.freeze({
    themePreset: preferences.themePreset,
    themeOverrides,
    theme,
    pitchClassColors: Object.freeze(
      preferences.pitchClassColors.map(cloneColor),
    ) as unknown as PitchClassPalette,
    keyboard,
    tonnetz,
    background,
    notes,
    glow,
    solidColors,
  });
}

export function resolveAppearanceProfile(
  id: AppearanceProfileId,
  profiles: AppearanceProfiles,
  current: Pick<
    AppearancePreferences,
    'themePreset' | 'themeOverrides' | 'pitchClassColors'
  >,
): Result<AppearanceProfile, readonly ConfigIssue[]> {
  if (id !== 'scale' && id !== 'pitch-class')
    return err(
      Object.freeze([
        issue('profile', 'InvalidValue', '配色プリセットIDが不正です。'),
      ]),
    );
  const profile = profiles[id];
  if (!record(profile))
    return err(
      Object.freeze([
        issue('profile', 'InvalidValue', '配色プリセットが不正です。'),
      ]),
    );
  const diagnostics: ConfigIssue[] = [];
  if (
    !Array.isArray(current.pitchClassColors) ||
    current.pitchClassColors.length !== 12 ||
    current.pitchClassColors.some((color) => parseOklchValue(color) === null)
  )
    diagnostics.push(
      issue('pitchClassColors', 'InvalidValue', 'ピッチクラス色が不正です。'),
    );
  const keys = [...COLOR_TARGETS];
  unknownKeys(profile, keys, 'profile', diagnostics);
  for (const key of keys)
    if (!(key in profile))
      diagnostics.push(
        issue(key, 'InvalidValue', '配色プリセットの項目が不足しています。'),
      );
  const checked: Record<string, unknown> = {};
  for (const target of COLOR_TARGETS) {
    const source =
      target === 'keyboard' || target === 'tonnetz' || target === 'background'
        ? (['solid', 'pitch-class'] as const)
        : (['solid', 'pitch-class', 'track'] as const);
    const value = profile[target];
    if (!record(value)) {
      diagnostics.push(issue(target, 'InvalidValue', '対象別配色が不正です。'));
      continue;
    }
    const required = [
      'source',
      'solidColor',
      'intensity',
      'outsideScale',
      'opacity',
      ...(target === 'notes'
        ? ['velocity', 'previewOpacity', 'selectionMixRatio']
        : []),
      ...(target === 'glow'
        ? ['velocity', 'surfaceOpacity', 'backgroundOpacity']
        : []),
    ];
    if (target === 'keyboard' || target === 'tonnetz')
      required.push('blackKey');
    const missingRequired = required.filter((key) => !(key in value));
    for (const key of missingRequired)
      diagnostics.push(
        issue(
          `${target}.${key}`,
          'InvalidValue',
          '配色プリセットの項目が不足しています。',
        ),
      );
    if (missingRequired.length > 0) continue;
    if (!record(value.outsideScale)) {
      diagnostics.push(
        issue(
          `${target}.outsideScale`,
          'InvalidValue',
          'スケール外設定が不正です。',
        ),
      );
      continue;
    }
    if (
      (target === 'keyboard' || target === 'tonnetz') &&
      !record((value as unknown as Record<string, unknown>).blackKey)
    ) {
      diagnostics.push(
        issue(`${target}.blackKey`, 'InvalidValue', '黒鍵設定が不正です。'),
      );
      continue;
    }
    if (target === 'keyboard' || target === 'tonnetz') {
      const blackKey = (value as unknown as Record<string, unknown>)
        .blackKey as Record<string, unknown>;
      unknownKeys(
        blackKey,
        ['enabled', 'modulation'],
        `${target}.blackKey`,
        diagnostics,
      );
      const missingBlackKey = ['enabled', 'modulation'].filter(
        (key) => !(key in blackKey),
      );
      for (const key of missingBlackKey)
        diagnostics.push(
          issue(
            `${target}.blackKey.${key}`,
            'InvalidValue',
            '配色プリセットの項目が不足しています。',
          ),
        );
      if ('enabled' in blackKey && typeof blackKey.enabled !== 'boolean')
        diagnostics.push(
          issue(
            `${target}.blackKey.enabled`,
            'InvalidValue',
            '黒鍵設定が不正です。',
          ),
        );
      if ('modulation' in blackKey) {
        if (record(blackKey.modulation))
          unknownKeys(
            blackKey.modulation,
            MODULATION_KEYS,
            `${target}.blackKey.modulation`,
            diagnostics,
          );
        if (!parseModulation(blackKey.modulation))
          diagnostics.push(
            issue(
              `${target}.blackKey.modulation`,
              'InvalidValue',
              '黒鍵設定が不正です。',
            ),
          );
      }
      if (missingBlackKey.length > 0 || diagnostics.length > 0) continue;
    }
    const missingOutside = ['enabled', 'modulation'].filter(
      (key) => !(key in value.outsideScale!),
    );
    for (const key of missingOutside)
      diagnostics.push(
        issue(
          `${target}.outsideScale.${key}`,
          'InvalidValue',
          '配色プリセットの項目が不足しています。',
        ),
      );
    if (missingOutside.length > 0) continue;
    const fallback =
      target === 'keyboard' || target === 'tonnetz'
        ? (value as unknown as SurfaceColorPreferences<SurfaceColorSource>)
        : (value as unknown as
            | ColorStylePreferences<(typeof source)[number]>
            | NoteColorPreferences
            | GlowColorPreferences);
    checked[target] = parseTarget(fallback, value, target, source, diagnostics);
  }
  if (diagnostics.length === 0) {
    const candidate = {
      ...current,
      keyboard: checked.keyboard,
      tonnetz: checked.tonnetz,
      background: checked.background,
      notes: checked.notes,
      glow: checked.glow,
    } as AppearancePreferences;
    for (const target of COLOR_TARGETS) {
      const overflowPath = targetColorOverflowPath(target, candidate);
      if (overflowPath) {
        diagnostics.push(
          issue(
            overflowPath,
            'InvalidValue',
            '色変調の結果が有限値の範囲を超えます。',
          ),
        );
      }
    }
  }
  if (diagnostics.length > 0) return err(Object.freeze(diagnostics));
  return ok(
    Object.freeze({
      keyboard: checked.keyboard,
      tonnetz: checked.tonnetz,
      background: checked.background,
      notes: checked.notes,
      glow: checked.glow,
    }) as AppearanceProfile,
  );
}

function presetHueStep(preset: PitchClassPreset, pc: number): number {
  switch (preset) {
    case 'chromatic-hues':
      return 30 * pc;
    case 'fifths-hues':
      return 30 * ((7 * pc) % 12);
    case 'dim7-triad':
      return 120 * (pc % 3);
    case 'aug-tetrad':
      return 90 * (pc % 4);
  }
}
export function expandPitchClassPreset(
  preset: PitchClassPreset,
  params: PitchClassPresetParams,
): Result<PitchClassPalette, readonly ConfigIssue[]> {
  if (
    !['chromatic-hues', 'fifths-hues', 'dim7-triad', 'aug-tetrad'].includes(
      preset,
    ) ||
    !record(params) ||
    Object.keys(params).length !== 3 ||
    parseOklchValue({
      l: params.lightness,
      c: params.chroma,
      h: params.startHue,
      alpha: 1,
    }) === null
  )
    return err(
      Object.freeze([
        issue('preset', 'InvalidValue', '色プリセットまたは基準色が不正です。'),
      ]),
    );
  const colors = Array.from({ length: 12 }, (_, pc) =>
    parseOklchValue({
      l: params.lightness,
      c: params.chroma,
      h: params.startHue + presetHueStep(preset, pc),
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
