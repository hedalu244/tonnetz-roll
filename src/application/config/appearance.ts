import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import { cloneColor, parseOklchValue } from './color-values';
import { mixOklabPremultiplied } from './color-mix';
import { isRecord as record, issue, unknownKeys } from './config-diagnostics';
import { THEME_TOKENS } from './appearance-tokens';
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
  SurfaceColorPreferences,
  SurfaceSoundColorSource,
  ThemeColorToken,
  ThemeOverrides,
  TrackPalette,
} from './config';

const MODULATION_KEYS = ['lightnessScale', 'chromaScale'] as const;
const COLOR_TARGETS = [
  'keyboard',
  'tonnetz',
  'background',
  'notes',
  'glow',
] as const;

function parseModulation(value: unknown): ColorModulation | null {
  if (!record(value) || Object.keys(value).length !== 2) return null;
  const { lightnessScale: l, chromaScale: c } = value;
  if (
    typeof l !== 'number' ||
    !Number.isFinite(l) ||
    l < 0 ||
    l > 2 ||
    typeof c !== 'number' ||
    !Number.isFinite(c) ||
    c < 0 ||
    c > 2
  )
    return null;
  return Object.freeze({
    lightnessScale: l,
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

function parseTarget<Source extends 'none' | 'pitch-class' | 'track'>(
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
  const keys = [
    'baseSource',
    'customBaseColor',
    'baseIntensity',
    'soundSource',
    'soundIntensity',
    'outsideScale',
    'opacity',
  ];
  const hasBlackKey = 'blackKey' in fb;
  if (hasBlackKey) keys.push('blackKey');
  if ('velocity' in fb) keys.push('velocity');
  if ('previewOpacity' in fb) keys.push('previewOpacity');
  if ('selectionMixRatio' in fb) keys.push('selectionMixRatio');
  if ('surfaceOpacity' in fb) keys.push('surfaceOpacity', 'backgroundOpacity');
  unknownKeys(value, keys, path, diagnostics);
  let baseSource = fb.baseSource;
  if ('baseSource' in value) {
    if (value.baseSource === 'theme' || value.baseSource === 'custom')
      baseSource = value.baseSource;
    else
      diagnostics.push(
        issue(`${path}.baseSource`, 'InvalidValue', '基調色源が不正です。'),
      );
  }
  let customBaseColor = fb.customBaseColor;
  if ('customBaseColor' in value) {
    const parsed = parseOklchValue(value.customBaseColor);
    if (parsed !== null) customBaseColor = parsed;
    else
      diagnostics.push(
        issue(
          `${path}.customBaseColor`,
          'InvalidValue',
          'カスタム基調色が不正です。',
        ),
      );
  }
  let baseIntensity = fb.baseIntensity;
  if ('baseIntensity' in value) {
    if (
      typeof value.baseIntensity === 'number' &&
      Number.isFinite(value.baseIntensity) &&
      value.baseIntensity >= 0 &&
      value.baseIntensity <= 1
    )
      baseIntensity = value.baseIntensity;
    else
      diagnostics.push(
        issue(
          `${path}.baseIntensity`,
          'InvalidValue',
          '基調色強度が不正です。',
        ),
      );
  }
  let soundSource = fb.soundSource;
  if ('soundSource' in value) {
    if (sources.includes(value.soundSource as Source))
      soundSource = value.soundSource as Source;
    else
      diagnostics.push(
        issue(`${path}.soundSource`, 'InvalidValue', '音色源が不正です。'),
      );
  }
  let soundIntensity = fb.soundIntensity;
  if ('soundIntensity' in value) {
    if (
      typeof value.soundIntensity === 'number' &&
      Number.isFinite(value.soundIntensity) &&
      value.soundIntensity >= 0 &&
      value.soundIntensity <= 1
    )
      soundIntensity = value.soundIntensity;
    else
      diagnostics.push(
        issue(`${path}.soundIntensity`, 'InvalidValue', '音色強度が不正です。'),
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
    baseSource,
    customBaseColor: cloneColor(customBaseColor),
    baseIntensity,
    soundSource,
    soundIntensity,
    outsideScale,
    opacity,
  };
  if (blackKey) result.blackKey = blackKey;
  if ('velocity' in fb) {
    let velocity = fb.velocity;
    if ('velocity' in value) {
      const input = value.velocity;
      if (record(input)) {
        unknownKeys(input, ['base', 'sound'], `${path}.velocity`, diagnostics);
        let base = velocity.base,
          sound = velocity.sound;
        if ('base' in input) {
          if (typeof input.base === 'boolean') base = input.base;
          else
            diagnostics.push(
              issue(
                `${path}.velocity.base`,
                'InvalidValue',
                'ベロシティ設定が不正です。',
              ),
            );
        }
        if ('sound' in input) {
          if (typeof input.sound === 'boolean') sound = input.sound;
          else
            diagnostics.push(
              issue(
                `${path}.velocity.sound`,
                'InvalidValue',
                'ベロシティ設定が不正です。',
              ),
            );
        }
        velocity = Object.freeze({ base, sound });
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

function targetColorOverflowPath(
  target: AppearanceTarget,
  preferences: AppearancePreferences,
): string | null {
  const style = preferences[target];
  const background = preferences.themeOverrides.colors?.background;
  const base =
    style.baseSource === 'custom'
      ? style.customBaseColor
      : preferences.themeOverrides.partColors?.[target];
  const sounds: readonly OklchValue[] | undefined =
    style.soundSource === 'none'
      ? []
      : style.soundSource === 'pitch-class'
        ? preferences.pitchClassColors
        : preferences.themeOverrides.trackPalette;
  let D: OklchValue | null = null;
  if (style.baseIntensity === 0) D = background ?? null;
  else if (style.baseIntensity === 1) D = base ?? null;
  else if (background && base) {
    D = mixOklabPremultiplied(background, base, style.baseIntensity);
    if (D === null) return `${target}.baseIntensity`;
  }
  let mixedColors: readonly (OklchValue | null)[] = [];
  if (style.soundSource === 'none' || style.soundIntensity === 0) {
    if (D !== null) mixedColors = [D];
  } else if (style.soundIntensity === 1 && sounds !== undefined) {
    mixedColors = sounds;
  } else if (D !== null && sounds !== undefined) {
    const baseTone = D;
    mixedColors = sounds.map((sound) =>
      mixOklabPremultiplied(baseTone, sound, style.soundIntensity),
    );
  }
  if (mixedColors.some((color) => color === null))
    return `${target}.soundIntensity`;
  for (const color of mixedColors) {
    if (!color) continue;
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
      const next: Partial<Record<AppearanceTarget, OklchValue>> = {
        ...partColors,
      };
      for (const target of COLOR_TARGETS)
        if (target in value.partColors) {
          const color = parseOklchValue(value.partColors[target]);
          if (color) next[target] = color;
          else
            diagnostics.push(
              issue(
                `appearance.themeOverrides.partColors.${target}`,
                'InvalidValue',
                '対象別テーマ色が不正です。',
              ),
            );
        }
      partColors = Object.freeze(next);
    }
  }
  return Object.freeze({
    ...(colors === undefined ? {} : { colors }),
    ...(trackPalette === undefined ? {} : { trackPalette }),
    ...(partColors === undefined ? {} : { partColors }),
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
      ['none', 'pitch-class'],
      diagnostics,
    ) as AppearancePreferences['keyboard'],
    tonnetz: parseTarget(
      defaults.tonnetz,
      input.tonnetz,
      'appearance.tonnetz',
      ['none', 'pitch-class'],
      diagnostics,
    ) as AppearancePreferences['tonnetz'],
    background: parseTarget(
      defaults.background,
      input.background,
      'appearance.background',
      ['none', 'pitch-class'],
      diagnostics,
    ) as AppearancePreferences['background'],
    notes: parseTarget(
      defaults.notes,
      input.notes,
      'appearance.notes',
      ['none', 'pitch-class', 'track'],
      diagnostics,
    ) as NoteColorPreferences,
    glow: parseTarget(
      defaults.glow,
      input.glow,
      'appearance.glow',
      ['none', 'pitch-class', 'track'],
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
        ['colors', 'partColors', 'trackPalette'],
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
      if ('partColors' in patch.themeOverrides) {
        const colors = patch.themeOverrides.partColors;
        if (!record(colors))
          issues.push(
            issue(
              'appearance.themeOverrides.partColors',
              'InvalidValue',
              '対象別テーマ色が不正です。',
            ),
          );
        else {
          unknownKeys(
            colors,
            COLOR_TARGETS,
            'appearance.themeOverrides.partColors',
            issues,
          );
          for (const [target, color] of Object.entries(colors))
            if (
              !COLOR_TARGETS.includes(target as AppearanceTarget) ||
              parseOklchValue(color) === null
            )
              issues.push(
                issue(
                  `appearance.themeOverrides.partColors.${target}`,
                  'InvalidValue',
                  '対象別テーマ色が不正です。',
                ),
              );
        }
      }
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
        'baseSource',
        'customBaseColor',
        'baseIntensity',
        'soundSource',
        'soundIntensity',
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
        'baseIntensity' in value &&
        (typeof value.baseIntensity !== 'number' ||
          !Number.isFinite(value.baseIntensity) ||
          value.baseIntensity < 0 ||
          value.baseIntensity > 1)
      )
        issues.push(
          issue(
            `appearance.${key}.baseIntensity`,
            'InvalidValue',
            '強度が不正です。',
          ),
        );
      if (
        'soundIntensity' in value &&
        (typeof value.soundIntensity !== 'number' ||
          !Number.isFinite(value.soundIntensity) ||
          value.soundIntensity < 0 ||
          value.soundIntensity > 1)
      )
        issues.push(
          issue(
            `appearance.${key}.soundIntensity`,
            'InvalidValue',
            '音色強度が不正です。',
          ),
        );
      if (
        'baseSource' in value &&
        value.baseSource !== 'theme' &&
        value.baseSource !== 'custom'
      )
        issues.push(
          issue(
            `appearance.${key}.baseSource`,
            'InvalidValue',
            '基調色源が不正です。',
          ),
        );
      if (
        'customBaseColor' in value &&
        parseOklchValue(value.customBaseColor) === null
      )
        issues.push(
          issue(
            `appearance.${key}.customBaseColor`,
            'InvalidValue',
            'カスタム基調色が不正です。',
          ),
        );
      const validSounds =
        key === 'notes' || key === 'glow'
          ? ['none', 'pitch-class', 'track']
          : ['none', 'pitch-class'];
      if (
        'soundSource' in value &&
        !validSounds.includes(value.soundSource as string)
      )
        issues.push(
          issue(
            `appearance.${key}.soundSource`,
            'InvalidValue',
            '音色源が不正です。',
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
    const partColors = record(next.partColors)
      ? Object.freeze({ ...(existing.partColors ?? {}), ...next.partColors })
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
        ? (['none', 'pitch-class'] as const)
        : (['none', 'pitch-class', 'track'] as const);
    const value = profile[target];
    if (!record(value)) {
      diagnostics.push(issue(target, 'InvalidValue', '対象別配色が不正です。'));
      continue;
    }
    const required = [
      'baseSource',
      'customBaseColor',
      'baseIntensity',
      'soundSource',
      'soundIntensity',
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
    if (parseOklchValue(value.customBaseColor) === null) {
      diagnostics.push(
        issue(
          `${target}.customBaseColor`,
          'InvalidValue',
          'カスタム基調色が不正です。',
        ),
      );
      continue;
    }
    if (target === 'notes' || target === 'glow') {
      const velocity = (value as Record<string, unknown>).velocity;
      if (!record(velocity)) {
        diagnostics.push(
          issue(
            `${target}.velocity`,
            'InvalidValue',
            'ベロシティ設定が不正です。',
          ),
        );
        continue;
      }
      unknownKeys(
        velocity,
        ['base', 'sound'],
        `${target}.velocity`,
        diagnostics,
      );
      for (const key of ['base', 'sound'] as const)
        if (typeof velocity[key] !== 'boolean')
          diagnostics.push(
            issue(
              `${target}.velocity.${key}`,
              'InvalidValue',
              'ベロシティ設定が不正です。',
            ),
          );
      if (
        typeof velocity.base !== 'boolean' ||
        typeof velocity.sound !== 'boolean'
      )
        continue;
    }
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
        ? (value as unknown as SurfaceColorPreferences<SurfaceSoundColorSource>)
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
