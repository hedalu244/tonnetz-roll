import {
  err,
  makeOklchColor,
  ok,
  VELOCITY_MAX,
  VELOCITY_MIN,
} from '../../core/model';
import type { Result, Track } from '../../core/model';
import { cloneColor, normalizeHue, parseOklchValue } from './color-values';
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
function validPc(pc: number): boolean {
  return Number.isInteger(pc) && pc >= 0 && pc < 12;
}
function validModulation(value: unknown): boolean {
  if (value === null || typeof value !== 'object') return false;
  const m = value as ColorModulation;
  return (
    Number.isFinite(m.lightnessScale) &&
    m.lightnessScale >= 0 &&
    m.lightnessScale <= 2 &&
    Number.isFinite(m.lightnessOffset) &&
    m.lightnessOffset >= -1 &&
    m.lightnessOffset <= 1 &&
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
    parseOklchValue(a.theme.colors.intensityBase) === null ||
    !a.pitchClassColors ||
    !a.solidColors ||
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
  prefs:
    | ResolvedAppearance['keyboard']
    | ResolvedAppearance['background']
    | ResolvedAppearance['notes']
    | ResolvedAppearance['glow'],
  sourceOptions: readonly string[],
): boolean {
  if (!prefs || typeof prefs !== 'object') return false;
  if (!prefs.outsideScale || typeof prefs.outsideScale !== 'object')
    return false;
  if (
    !sourceOptions.includes(prefs.source) ||
    !Number.isFinite(prefs.opacity) ||
    prefs.opacity < 0 ||
    prefs.opacity > 1 ||
    (prefs.solidColor !== null && parseOklchValue(prefs.solidColor) === null) ||
    !Number.isFinite(prefs.intensity) ||
    prefs.intensity < 0 ||
    prefs.intensity > 1 ||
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
      !['none', 'lightness'].includes(prefs.velocity.mode) ||
      !Number.isFinite(prefs.velocity.minLightnessRatio) ||
      prefs.velocity.minLightnessRatio <= 0 ||
      prefs.velocity.minLightnessRatio > 1)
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
  const l = Math.max(
    0,
    Math.min(
      1,
      color.l * modulation.lightnessScale + modulation.lightnessOffset,
    ),
  );
  const c = color.c * modulation.chromaScale;
  return Number.isFinite(l) && Number.isFinite(c)
    ? cloneColor({ ...color, l, c })
    : null;
}
function mixIntensity(
  source: OklchValue,
  base: OklchValue,
  intensity: number,
): OklchValue {
  if (intensity === 1) return source;
  if (intensity === 0) return cloneColor({ ...base, alpha: source.alpha });
  const bothAchromatic = source.c === 0 && base.c === 0;
  const sourceHue = source.c === 0 ? base.h : source.h;
  const baseHue = base.c === 0 ? source.h : base.h;
  const delta = ((sourceHue - baseHue + 540) % 360) - 180;
  return cloneColor({
    l: base.l + (source.l - base.l) * intensity,
    c: base.c + (source.c - base.c) * intensity,
    h: bothAchromatic
      ? normalizeHue(source.h)
      : normalizeHue(baseHue + delta * intensity),
    alpha: source.alpha,
  });
}
function sourceColor(
  pc: number,
  source: 'solid' | 'pitch-class' | 'track',
  target: AppearanceTarget,
  appearance: ResolvedAppearance,
  trackColor?: OklchValue | null,
): OklchValue | null {
  if (source === 'solid') return appearance.solidColors[target] ?? null;
  if (source === 'pitch-class') return appearance.pitchClassColors[pc] ?? null;
  return trackColor ?? null;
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
  const ca = (color.h * Math.PI) / 180,
    oa = (outline.h * Math.PI) / 180,
    inverse = 1 - ratio;
  const a = color.c * Math.cos(ca) * inverse + outline.c * Math.cos(oa) * ratio;
  const b = color.c * Math.sin(ca) * inverse + outline.c * Math.sin(oa) * ratio;
  const c = Math.hypot(a, b);
  return Object.freeze({
    l: color.l * inverse + outline.l * ratio,
    c,
    h: c < 1e-9 ? color.h : normalizeHue((Math.atan2(b, a) * 180) / Math.PI),
    alpha: color.alpha * inverse + outline.alpha * ratio,
  });
}
function applyOutside(
  color: OklchValue,
  inScale: boolean,
  prefs: Readonly<{ outsideScale: ScaleColorAdjustment }>,
): OklchValue | null {
  return !inScale && prefs.outsideScale.enabled
    ? modulate(color, prefs.outsideScale.modulation)
    : color;
}
function validateSurfaceInput(input: SurfaceStyleInput): StyleError | null {
  if (!validPc(input.pitchClass))
    return failure(
      'InvalidPitchClass',
      'ピッチクラスは0から11で指定してください。',
    );
  if (typeof input.inScale !== 'boolean')
    return failure('InvalidStyleInput', 'スケール判定が不正です。');
  return null;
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
  if (!validTarget(prefs, ['solid', 'pitch-class']))
    return err(failure('InvalidStyleInput', '対象別配色設定が不正です。'));
  if (
    !prefs.blackKey ||
    typeof prefs.blackKey.enabled !== 'boolean' ||
    !validModulation(prefs.blackKey.modulation)
  )
    return err(failure('InvalidStyleInput', '対象別配色設定が不正です。'));
  if (!validLabelColors(appearance))
    return err(failure('InvalidColor', '文字色が不正です。'));
  const base = sourceColor(input.pitchClass, prefs.source, target, appearance);
  if (
    base === null ||
    parseOklchValue(base) === null ||
    !Number.isFinite(prefs.intensity) ||
    prefs.intensity < 0 ||
    prefs.intensity > 1 ||
    !Number.isFinite(prefs.opacity) ||
    prefs.opacity < 0 ||
    prefs.opacity > 1
  )
    return err(failure('InvalidColor', '基準色または配色設定が不正です。'));
  const transformed = mixIntensity(
    base,
    appearance.theme.colors.intensityBase,
    prefs.intensity,
  );
  const outside =
    transformed && applyOutside(transformed, input.inScale, prefs);
  const fill = outside
    ? prefs.blackKey.enabled && [1, 3, 6, 8, 10].includes(input.pitchClass)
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
  if (!validTarget(prefs, ['solid', 'pitch-class']))
    return err(failure('InvalidStyleInput', '背景配色設定が不正です。'));
  const base = sourceColor(
    input.pitchClass,
    prefs.source,
    'background',
    appearance,
  );
  if (
    !base ||
    parseOklchValue(base) === null ||
    !Number.isFinite(prefs.intensity) ||
    prefs.intensity < 0 ||
    prefs.intensity > 1 ||
    !Number.isFinite(prefs.opacity) ||
    prefs.opacity < 0 ||
    prefs.opacity > 1
  )
    return err(failure('InvalidColor', '背景色または配色設定が不正です。'));
  const transformed = mixIntensity(
    base,
    appearance.theme.colors.intensityBase,
    prefs.intensity,
  );
  const fill = transformed && applyOutside(transformed, input.inScale, prefs);
  return fill
    ? ok(Object.freeze({ fill, opacity: prefs.opacity }))
    : err(failure('InvalidColor', '変調後の背景色が不正です。'));
}
function validateColorInput(
  input: NoteStyleInput | GlowStyleInput,
  kind: 'notes' | 'glow',
): StyleError | null {
  if (!validPc(input.pitchClass))
    return failure(
      'InvalidPitchClass',
      'ピッチクラスは0から11で指定してください。',
    );
  if (
    typeof input.inScale !== 'boolean' ||
    !Number.isInteger(input.velocity) ||
    input.velocity < VELOCITY_MIN ||
    input.velocity > VELOCITY_MAX
  )
    return failure('InvalidStyleInput', 'スタイル入力が不正です.');
  if (
    kind === 'notes' &&
    (typeof (input as NoteStyleInput).selected !== 'boolean' ||
      typeof (input as NoteStyleInput).preview !== 'boolean')
  )
    return failure('InvalidStyleInput', 'ノート状態が不正です。');
  if (
    kind === 'glow' &&
    !['preview', 'active', 'selected'].includes((input as GlowStyleInput).level)
  )
    return failure('InvalidStyleInput', '発光段階が不正です。');
  return null;
}
function resolveColor(
  input: NoteStyleInput | GlowStyleInput,
  target: 'notes' | 'glow',
  appearance: ResolvedAppearance,
): Result<OklchValue, StyleError> {
  const prefs = appearance[target];
  if (!validTarget(prefs, ['solid', 'pitch-class', 'track']))
    return err(failure('InvalidStyleInput', '対象別配色設定が不正です。'));
  const base = sourceColor(
    input.pitchClass,
    prefs.source,
    target,
    appearance,
    input.trackColor,
  );
  if (base === null || parseOklchValue(base) === null)
    return err(failure('InvalidColor', '基準色が不正です。'));
  if (prefs.source === 'track' && !input.trackColor)
    return err(failure('InvalidColor', 'トラック色が必要です。'));
  let color = cloneColor(base);
  if (
    !Number.isFinite(prefs.velocity.minLightnessRatio) ||
    prefs.velocity.minLightnessRatio <= 0 ||
    prefs.velocity.minLightnessRatio > 1
  )
    return err(failure('InvalidStyleInput', 'ベロシティ設定が不正です。'));
  if (prefs.velocity.mode === 'lightness') {
    const ratio =
      prefs.velocity.minLightnessRatio +
      ((1 - prefs.velocity.minLightnessRatio) *
        (input.velocity - VELOCITY_MIN)) /
        (VELOCITY_MAX - VELOCITY_MIN);
    color = cloneColor({ ...color, l: color.l * ratio });
  } else if (
    prefs.velocity.mode !== 'none' ||
    !Number.isFinite(prefs.velocity.minLightnessRatio) ||
    prefs.velocity.minLightnessRatio <= 0 ||
    prefs.velocity.minLightnessRatio > 1
  )
    return err(failure('InvalidStyleInput', 'ベロシティ設定が不正です。'));
  const transformed = mixIntensity(
    color,
    appearance.theme.colors.intensityBase,
    prefs.intensity,
  );
  const fill = transformed && applyOutside(transformed, input.inScale, prefs);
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
  const invalid = validateColorInput(input, 'notes');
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
  const invalid = validateColorInput(input, 'glow');
  if (invalid) return err(invalid);
  const color = resolveColor(input, 'glow', appearance);
  if (!color.ok) return color;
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
export function resolveTrackColor(
  track: Pick<Track, 'colorIndex' | 'color'>,
  theme: ResolvedAppearance['theme'],
): Result<OklchValue, StyleError> {
  if (
    !Number.isSafeInteger(track.colorIndex) ||
    track.colorIndex < 0 ||
    !Array.isArray(theme.trackPalette)
  )
    return err(failure('InvalidStyleInput', 'トラックの配色設定が不正です。'));
  const color =
    track.color ??
    theme.trackPalette[track.colorIndex % theme.trackPalette.length];
  const parsed = color ? makeOklchColor(color) : null;
  return parsed?.ok
    ? ok(cloneColor(parsed.value))
    : err(failure('InvalidColor', 'トラックの色が不正です。'));
}
