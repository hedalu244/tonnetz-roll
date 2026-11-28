import { err, ok, VELOCITY_MAX, VELOCITY_MIN } from '../../core/model';
import type { Result } from '../../core/model';
import { standardPitchClassInfo } from '../../core/pitch';
import { cloneColor, parseOklchValue } from './color-values';
import {
  COLOR_TARGETS,
  everyColorLeaf,
  PART_COLOR_SHAPES,
} from './appearance-fields';
import { partColorAt } from './part-colors';
import type { PartColorPosition } from './part-colors';
import { mixOklabPremultiplied } from './color-mix';
import { fromOklab, toOklab } from './oklab';
import type {
  AppearanceTarget,
  ColorModulation,
  GlowStyle,
  GlowStyleInput,
  NoteStyle,
  NoteStyleInput,
  OklchValue,
  ResolvedAppearance,
  RowStyle,
  ScaleColorAdjustment,
  StyleError,
  SurfaceStyle,
  SurfaceStyleInput,
} from './config';

function failure(code: StyleError['code'], message: string): StyleError {
  return Object.freeze({ code, message });
}
function validColorIndex(colorIndex: number | null): boolean {
  return (
    colorIndex === null ||
    (Number.isInteger(colorIndex) && colorIndex >= 0 && colorIndex < 12)
  );
}
function validModulation(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  const m = value as ColorModulation;
  return (
    Number.isFinite(m.lightnessScale) &&
    m.lightnessScale >= 0 &&
    m.lightnessScale <= 2 &&
    Number.isFinite(m.chromaScale) &&
    m.chromaScale >= 0 &&
    m.chromaScale <= 2
  );
}
function invalidAppearance(a: ResolvedAppearance): boolean {
  return (
    !a ||
    !a.theme ||
    typeof a.theme !== 'object' ||
    !a.theme.colors ||
    typeof a.theme.colors !== 'object' ||
    parseOklchValue(a.theme.colors.background) === null ||
    !a.theme.partColors ||
    !COLOR_TARGETS.every((target) =>
      everyColorLeaf(a.theme.partColors[target], PART_COLOR_SHAPES[target]),
    ) ||
    !a.pitchClassColors ||
    !a.baseColors ||
    !COLOR_TARGETS.every((target) =>
      everyColorLeaf(a.baseColors[target], PART_COLOR_SHAPES[target]),
    ) ||
    !['dark', 'light'].includes(a.themePreset) ||
    !Number.isFinite(a.theme.selectedEmphasisRatio) ||
    a.theme.selectedEmphasisRatio < 0 ||
    a.theme.selectedEmphasisRatio > 1 ||
    !Number.isFinite(a.theme.labelLightnessThreshold) ||
    a.theme.labelLightnessThreshold < 0 ||
    a.theme.labelLightnessThreshold > 1
  );
}

function validTarget(
  target: AppearanceTarget,
  prefs:
    | ResolvedAppearance['keyboard']
    | ResolvedAppearance['tonnetz']
    | ResolvedAppearance['background']
    | ResolvedAppearance['notes']
    | ResolvedAppearance['glow'],
  sourceOptions: readonly string[],
): boolean {
  if (!prefs || typeof prefs !== 'object') return false;
  if (!prefs.outsideScale || typeof prefs.outsideScale !== 'object')
    return false;
  if (
    !sourceOptions.includes(prefs.soundSource) ||
    !Number.isFinite(prefs.opacity) ||
    prefs.opacity < 0 ||
    prefs.opacity > 1 ||
    !['theme', 'custom'].includes(prefs.baseSource) ||
    !everyColorLeaf(prefs.customBaseColor, PART_COLOR_SHAPES[target]) ||
    !Number.isFinite(prefs.baseIntensity) ||
    prefs.baseIntensity < 0 ||
    prefs.baseIntensity > 1 ||
    !Number.isFinite(prefs.soundIntensity) ||
    prefs.soundIntensity < 0 ||
    prefs.soundIntensity > 1 ||
    typeof prefs.outsideScale.enabled !== 'boolean' ||
    !validModulation(prefs.outsideScale.modulation)
  )
    return false;
  if (
    'blackKey' in prefs &&
    (!prefs.blackKey ||
      typeof prefs.blackKey.enabled !== 'boolean' ||
      !validModulation(prefs.blackKey.modulation))
  )
    return false;
  if (
    'velocity' in prefs &&
    (!prefs.velocity ||
      typeof prefs.velocity !== 'object' ||
      typeof prefs.velocity.base !== 'boolean' ||
      typeof prefs.velocity.sound !== 'boolean')
  )
    return false;
  if (sourceOptions.includes('track') && !('velocity' in prefs)) return false;
  if (
    'previewOpacity' in prefs &&
    (!Number.isFinite(prefs.previewOpacity) ||
      prefs.previewOpacity < 0 ||
      prefs.previewOpacity > 1)
  )
    return false;
  if (
    'previewOpacity' in prefs &&
    (!('selectionMixRatio' in prefs) ||
      !Number.isFinite(prefs.selectionMixRatio) ||
      prefs.selectionMixRatio < 0 ||
      prefs.selectionMixRatio > 1)
  )
    return false;
  if (
    sourceOptions.includes('track') &&
    !('surfaceOpacity' in prefs) &&
    !('previewOpacity' in prefs)
  )
    return false;
  if ('surfaceOpacity' in prefs) {
    if (
      !prefs.surfaceOpacity ||
      typeof prefs.surfaceOpacity !== 'object' ||
      !prefs.backgroundOpacity ||
      typeof prefs.backgroundOpacity !== 'object'
    )
      return false;
    for (const level of ['preview', 'active', 'selected'] as const)
      if (
        !Number.isFinite(prefs.surfaceOpacity[level]) ||
        prefs.surfaceOpacity[level] < 0 ||
        prefs.surfaceOpacity[level] > 1 ||
        !Number.isFinite(prefs.backgroundOpacity[level]) ||
        prefs.backgroundOpacity[level] < 0 ||
        prefs.backgroundOpacity[level] > 1
      )
        return false;
  }
  return true;
}
function modulate(
  color: OklchValue,
  modulation: ColorModulation,
): OklchValue | null {
  if (!validModulation(modulation)) return null;
  const l = Math.max(0, Math.min(1, color.l * modulation.lightnessScale));
  const c = color.c * modulation.chromaScale;
  return Number.isFinite(l) && Number.isFinite(c)
    ? cloneColor({ ...color, l, c })
    : null;
}
function sourceColor(
  colorIndex: number | null,
  source: 'none' | 'pitch-class' | 'track',
  appearance: ResolvedAppearance,
  trackColor?: OklchValue | null,
): OklchValue | null {
  if (source === 'none') return null;
  if (source === 'pitch-class')
    return colorIndex === null
      ? null
      : (appearance.pitchClassColors[colorIndex] ?? null);
  return trackColor ?? null;
}
function mixedTargetColor(
  target: AppearanceTarget,
  baseColor: OklchValue,
  colorIndex: number | null,
  trackColor: OklchValue | null | undefined,
  velocity: number | undefined,
  appearance: ResolvedAppearance,
): OklchValue | null {
  const preferences = appearance[target];
  const ratio = velocity === undefined ? 1 : velocity / VELOCITY_MAX;
  const baseWeight =
    preferences.baseIntensity *
    (velocity !== undefined &&
    'velocity' in preferences &&
    preferences.velocity.base
      ? ratio
      : 1);
  if (parseOklchValue(baseColor) === null) return null;
  const base = mixOklabPremultiplied(
    appearance.theme.colors.background,
    baseColor,
    baseWeight,
  );
  if (base === null || preferences.soundSource === 'none') return base;
  const sound = sourceColor(
    colorIndex,
    preferences.soundSource,
    appearance,
    trackColor,
  );
  if (sound === null) {
    return preferences.soundSource === 'pitch-class' && colorIndex === null
      ? base
      : null;
  }
  const soundWeight =
    preferences.soundIntensity *
    (velocity !== undefined &&
    'velocity' in preferences &&
    preferences.velocity.sound
      ? ratio
      : 1);
  return mixOklabPremultiplied(base, sound, soundWeight);
}

function baseColorPosition(
  target: AppearanceTarget,
  preferences: ResolvedAppearance[typeof target],
  inScale: boolean | null,
  keyShape: 'white' | 'black' | null,
): PartColorPosition {
  if (target === 'keyboard' || target === 'tonnetz')
    return {
      target,
      keyShape:
        'blackKey' in preferences &&
        preferences.blackKey.enabled &&
        keyShape === 'black'
          ? 'black'
          : 'white',
      scale:
        preferences.outsideScale.enabled && inScale === false
          ? 'outsideScale'
          : 'inScale',
    };
  if (target === 'background')
    return {
      target,
      scale:
        preferences.outsideScale.enabled && inScale === false
          ? 'outsideScale'
          : 'inScale',
    };
  return { target };
}
function labelFor(
  color: OklchValue,
  appearance: ResolvedAppearance,
): OklchValue {
  return cloneColor(
    color.l >= appearance.theme.labelLightnessThreshold
      ? appearance.theme.colors.labelOnLight
      : appearance.theme.colors.labelOnDark,
  );
}
function validLabelColors(appearance: ResolvedAppearance): boolean {
  return (
    parseOklchValue(appearance.theme.colors.labelOnLight) !== null &&
    parseOklchValue(appearance.theme.colors.labelOnDark) !== null
  );
}
function emphasize(
  color: OklchValue,
  outline: OklchValue,
  ratio: number,
): OklchValue {
  if (ratio === 0) return color;
  if (ratio === 1) return cloneColor(outline);
  const inverse = 1 - ratio;
  const colorLab = toOklab(color);
  const outlineLab = toOklab(outline);
  const mixed = fromOklab(
    colorLab.l * inverse + outlineLab.l * ratio,
    colorLab.a * inverse + outlineLab.a * ratio,
    colorLab.b * inverse + outlineLab.b * ratio,
    color.alpha * inverse + outline.alpha * ratio,
  );
  return mixed === null || mixed.c < 1e-9
    ? mixed === null
      ? color
      : Object.freeze({ ...mixed, h: color.h })
    : mixed;
}
function applyOutside(
  color: OklchValue,
  inScale: boolean | null,
  prefs: Readonly<{ outsideScale: ScaleColorAdjustment }>,
): OklchValue | null {
  return inScale === false && prefs.outsideScale.enabled
    ? modulate(color, prefs.outsideScale.modulation)
    : color;
}
function validateSurfaceInput(input: SurfaceStyleInput): StyleError | null {
  if (!validColorIndex(input.colorIndex))
    return failure(
      'InvalidColorIndex',
      '色添字は0から11または未対応値で指定してください。',
    );
  if (typeof input.inScale !== 'boolean' && input.inScale !== null)
    return failure('InvalidStyleInput', 'スケール判定が不正です。');
  if (
    'keyShape' in input &&
    input.keyShape !== null &&
    input.keyShape !== 'white' &&
    input.keyShape !== 'black'
  )
    return failure('InvalidStyleInput', '鍵の形が不正です。');
  return null;
}
function surfaceKeyShape(input: SurfaceStyleInput): 'white' | 'black' | null {
  if ('keyShape' in input) return input.keyShape ?? null;
  if (input.colorIndex === null) return null;
  const info = standardPitchClassInfo(input.colorIndex);
  return info.ok ? info.value.keyShape : null;
}
export function resolveSurfaceStyle(
  input: SurfaceStyleInput,
  target: 'keyboard' | 'tonnetz',
  appearance: ResolvedAppearance,
): Result<SurfaceStyle, StyleError> {
  if (invalidAppearance(appearance))
    return err(failure('InvalidStyleInput', '配色設定が不正です。'));
  const invalid = validateSurfaceInput(input);
  if (invalid) return err(invalid);
  const prefs = appearance[target];
  if (!validTarget(target, prefs, ['none', 'pitch-class']))
    return err(failure('InvalidStyleInput', '対象別配色設定が不正です。'));
  if (
    !prefs.blackKey ||
    typeof prefs.blackKey.enabled !== 'boolean' ||
    !validModulation(prefs.blackKey.modulation)
  )
    return err(failure('InvalidStyleInput', '対象別配色設定が不正です。'));
  if (!validLabelColors(appearance))
    return err(failure('InvalidColor', '文字色が不正です。'));
  const position = baseColorPosition(
    target,
    prefs,
    input.inScale,
    surfaceKeyShape(input),
  );
  const base = mixedTargetColor(
    target,
    partColorAt(appearance.baseColors, position),
    input.colorIndex,
    undefined,
    undefined,
    appearance,
  );
  if (
    base === null ||
    parseOklchValue(base) === null ||
    !Number.isFinite(prefs.opacity) ||
    prefs.opacity < 0 ||
    prefs.opacity > 1
  )
    return err(failure('InvalidColor', '基準色または配色設定が不正です。'));
  const outside = applyOutside(base, input.inScale, prefs);
  const fill = outside
    ? prefs.blackKey.enabled && surfaceKeyShape(input) === 'black'
      ? modulate(outside, prefs.blackKey.modulation)
      : outside
    : null;
  if (!fill) return err(failure('InvalidColor', '変調後の基準色が不正です。'));
  return ok(
    Object.freeze({
      fill,
      label: labelFor(fill, appearance),
      opacity: prefs.opacity,
    }),
  );
}
export function resolveRowStyle(
  input: SurfaceStyleInput,
  appearance: ResolvedAppearance,
): Result<RowStyle, StyleError> {
  if (invalidAppearance(appearance))
    return err(failure('InvalidStyleInput', '配色設定が不正です。'));
  const invalid = validateSurfaceInput(input);
  if (invalid) return err(invalid);
  const prefs = appearance.background;
  if (!validTarget('background', prefs, ['none', 'pitch-class']))
    return err(failure('InvalidStyleInput', '背景配色設定が不正です。'));
  const position = baseColorPosition('background', prefs, input.inScale, null);
  const base = mixedTargetColor(
    'background',
    partColorAt(appearance.baseColors, position),
    input.colorIndex,
    undefined,
    undefined,
    appearance,
  );
  if (
    !base ||
    parseOklchValue(base) === null ||
    !Number.isFinite(prefs.opacity) ||
    prefs.opacity < 0 ||
    prefs.opacity > 1
  )
    return err(failure('InvalidColor', '背景色または配色設定が不正です。'));
  const fill = applyOutside(base, input.inScale, prefs);
  return fill
    ? ok(Object.freeze({ fill, opacity: prefs.opacity }))
    : err(failure('InvalidColor', '変調後の背景色が不正です。'));
}
function validateColorInput(
  input: NoteStyleInput | GlowStyleInput,
): StyleError | null {
  if (!validColorIndex(input.colorIndex))
    return failure(
      'InvalidColorIndex',
      '色添字は0から11または未対応値で指定してください。',
    );
  if (
    (typeof input.inScale !== 'boolean' && input.inScale !== null) ||
    !Number.isInteger(input.velocity) ||
    input.velocity < VELOCITY_MIN ||
    input.velocity > VELOCITY_MAX
  )
    return failure('InvalidStyleInput', 'スタイル入力が不正です。');
  if ('level' in input) {
    if (!['preview', 'active', 'selected'].includes(input.level))
      return failure('InvalidStyleInput', '発光段階が不正です。');
  } else if (
    typeof input.selected !== 'boolean' ||
    typeof input.preview !== 'boolean'
  )
    return failure('InvalidStyleInput', 'ノート状態が不正です。');
  return null;
}
function resolveColor(
  input: NoteStyleInput | GlowStyleInput,
  target: 'notes' | 'glow',
  appearance: ResolvedAppearance,
): Result<OklchValue, StyleError> {
  const prefs = appearance[target];
  if (!validTarget(target, prefs, ['none', 'pitch-class', 'track']))
    return err(failure('InvalidStyleInput', '対象別配色設定が不正です。'));
  const position = baseColorPosition(target, prefs, input.inScale, null);
  const base = mixedTargetColor(
    target,
    partColorAt(appearance.baseColors, position),
    input.colorIndex,
    input.trackColor,
    input.velocity,
    appearance,
  );
  if (base === null || parseOklchValue(base) === null)
    return err(failure('InvalidColor', '基準色が不正です。'));
  if (prefs.soundSource === 'track' && !input.trackColor)
    return err(failure('InvalidColor', 'トラック色が必要です。'));
  const fill = applyOutside(base, input.inScale, prefs);
  return fill
    ? ok(fill)
    : err(failure('InvalidColor', '変調後の色が不正です。'));
}
export function resolveNoteStyle(
  input: NoteStyleInput,
  appearance: ResolvedAppearance,
): Result<NoteStyle, StyleError> {
  if (invalidAppearance(appearance))
    return err(failure('InvalidStyleInput', '配色設定が不正です。'));
  const invalid = validateColorInput(input);
  if (invalid) return err(invalid);
  const color = resolveColor(input, 'notes', appearance);
  if (!color.ok) return color;
  if (!validLabelColors(appearance))
    return err(failure('InvalidColor', '文字色が不正です。'));
  if (parseOklchValue(appearance.theme.colors.selectionOutline) === null)
    return err(failure('InvalidColor', '選択輪郭色が不正です。'));
  const fill = input.selected
    ? emphasize(
        color.value,
        appearance.theme.colors.selectionOutline,
        appearance.notes.selectionMixRatio,
      )
    : color.value;
  const activeOutline = emphasize(
    color.value,
    appearance.theme.colors.selectionOutline,
    appearance.theme.selectedEmphasisRatio,
  );
  if (parseOklchValue(fill) === null || parseOklchValue(activeOutline) === null)
    return err(failure('InvalidColor', '強調後の色が不正です。'));
  return ok(
    Object.freeze({
      fill,
      outline: input.selected
        ? cloneColor(appearance.theme.colors.selectionOutline)
        : activeOutline,
      label: labelFor(fill, appearance),
      opacity:
        appearance.notes.opacity *
        (input.preview ? appearance.notes.previewOpacity : 1),
    }),
  );
}
export function resolveGlowStyle(
  input: GlowStyleInput,
  appearance: ResolvedAppearance,
): Result<GlowStyle, StyleError> {
  if (invalidAppearance(appearance))
    return err(failure('InvalidStyleInput', '配色設定が不正です。'));
  const invalid = validateColorInput(input);
  if (invalid) return err(invalid);
  const color = resolveColor(input, 'glow', appearance);
  if (!color.ok) return color;
  if (parseOklchValue(color.value) === null)
    return err(failure('InvalidColor', '発光色が不正です。'));
  if (!validLabelColors(appearance))
    return err(failure('InvalidColor', '文字色が不正です。'));
  if (
    !['preview', 'active', 'selected'].every(
      (level) =>
        Number.isFinite(
          appearance.glow.surfaceOpacity[
            level as 'preview' | 'active' | 'selected'
          ],
        ) &&
        Number.isFinite(
          appearance.glow.backgroundOpacity[
            level as 'preview' | 'active' | 'selected'
          ],
        ),
    )
  )
    return err(failure('InvalidStyleInput', '発光不透明度が不正です。'));
  return ok(
    Object.freeze({
      fill: color.value,
      label: labelFor(color.value, appearance),
      opacity:
        appearance.glow.opacity * appearance.glow.surfaceOpacity[input.level],
      backgroundOpacity:
        appearance.glow.opacity *
        appearance.glow.backgroundOpacity[input.level],
    }),
  );
}
