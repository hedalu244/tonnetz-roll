import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import { normalizeHue, parseOklchValue } from './appearance';
import type {
  NoteStyle,
  NoteStyleInput,
  OklchValue,
  PitchClassStyle,
  PitchClassStyleInput,
  ResolvedAppearance,
  StyleError,
} from './config';

function styleError(code: StyleError['code'], message: string): StyleError {
  return Object.freeze({ code, message });
}

function validPitchClass(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value < 12;
}

function colorCopy(color: OklchValue): OklchValue {
  return Object.freeze({
    l: color.l === 0 ? 0 : color.l,
    c: color.c === 0 ? 0 : color.c,
    h: color.h === 0 ? 0 : color.h,
    alpha: color.alpha === 0 ? 0 : color.alpha,
  });
}

function labelForLightness(
  lightness: number,
  appearance: ResolvedAppearance,
): OklchValue | null {
  const token =
    lightness >= appearance.theme.labelLightnessThreshold
      ? appearance.theme.colors.labelOnLight
      : appearance.theme.colors.labelOnDark;
  return parseOklchValue(token) === null ? null : colorCopy(token);
}

function pitchClassStyle(
  input: PitchClassStyleInput,
  appearance: ResolvedAppearance,
): PitchClassStyle | StyleError {
  if (!validPitchClass(input.pitchClass))
    return styleError(
      'InvalidPitchClass',
      'ピッチクラスは0から11で指定してください。',
    );
  if (typeof input.inScale !== 'boolean')
    return styleError('InvalidStyleInput', 'スケール判定が不正です。');
  const source = appearance.pitchClassColors[input.pitchClass];
  if (source === undefined || parseOklchValue(source) === null)
    return styleError('InvalidColor', '基準色が不正です。');
  const fill = colorCopy({
    ...source,
    l: input.inScale
      ? source.l
      : source.l * appearance.outsideScaleLightnessRatio,
  });
  const label = labelForLightness(fill.l, appearance);
  if (label === null) return styleError('InvalidColor', 'ラベル色が不正です。');
  return Object.freeze({ fill, label });
}

export function resolvePitchClassStyle(
  input: PitchClassStyleInput,
  appearance: ResolvedAppearance,
): Result<PitchClassStyle, StyleError> {
  const style = pitchClassStyle(input, appearance);
  return 'code' in style ? err(style) : ok(style);
}

function emphasize(
  color: OklchValue,
  outline: OklchValue,
  ratio: number,
): OklchValue {
  const colorAngle = (color.h * Math.PI) / 180;
  const outlineAngle = (outline.h * Math.PI) / 180;
  const aColor = color.c * Math.cos(colorAngle);
  const bColor = color.c * Math.sin(colorAngle);
  const aOutline = outline.c * Math.cos(outlineAngle);
  const bOutline = outline.c * Math.sin(outlineAngle);
  const inverse = 1 - ratio;
  const l = color.l * inverse + outline.l * ratio;
  const a = aColor * inverse + aOutline * ratio;
  const b = bColor * inverse + bOutline * ratio;
  const c = Math.hypot(a, b);
  return Object.freeze({
    l: l === 0 ? 0 : l,
    c: c === 0 ? 0 : c,
    h: c < 1e-9 ? color.h : normalizeHue((Math.atan2(b, a) * 180) / Math.PI),
    alpha: color.alpha * inverse + outline.alpha * ratio,
  });
}

function invalidNoteInput(input: NoteStyleInput): boolean {
  return (
    !validPitchClass(input.pitchClass) ||
    typeof input.inScale !== 'boolean' ||
    !Number.isSafeInteger(input.trackColorIndex) ||
    input.trackColorIndex < 0 ||
    !Number.isInteger(input.velocity) ||
    input.velocity < 1 ||
    input.velocity > 127 ||
    typeof input.selected !== 'boolean' ||
    (input.glowLevel !== 'none' &&
      input.glowLevel !== 'active' &&
      input.glowLevel !== 'selected') ||
    typeof input.preview !== 'boolean'
  );
}

export function resolveNoteStyle(
  input: NoteStyleInput,
  appearance: ResolvedAppearance,
): Result<NoteStyle, StyleError> {
  if (!validPitchClass(input.pitchClass))
    return err(
      styleError(
        'InvalidPitchClass',
        'ピッチクラスは0から11で指定してください。',
      ),
    );
  if (invalidNoteInput(input))
    return err(
      styleError('InvalidStyleInput', 'ノートのスタイル入力が不正です。'),
    );

  const selectedPaletteColor =
    appearance.noteColorSource === 'track'
      ? appearance.theme.notePalette[
          input.trackColorIndex % appearance.theme.notePalette.length
        ]
      : appearance.noteColorSource === 'pitch-class'
        ? appearance.pitchClassColors[input.pitchClass]
        : undefined;
  if (
    selectedPaletteColor === undefined ||
    parseOklchValue(selectedPaletteColor) === null
  )
    return err(styleError('InvalidColor', '基準色が不正です。'));

  let lightness = selectedPaletteColor.l;
  if (appearance.velocityShading === 'lightness') {
    const ratio =
      appearance.velocityMinLightnessRatio +
      ((1 - appearance.velocityMinLightnessRatio) * (input.velocity - 1)) / 126;
    lightness *= ratio;
  } else if (appearance.velocityShading !== 'none')
    return err(
      styleError('InvalidStyleInput', 'ベロシティ明暗設定が不正です。'),
    );

  if (appearance.dimOutOfScaleNotes && !input.inScale)
    lightness *= appearance.outsideScaleLightnessRatio;
  const base = colorCopy({ ...selectedPaletteColor, l: lightness });

  const selectionOutline = appearance.theme.colors.selectionOutline;
  if (parseOklchValue(selectionOutline) === null)
    return err(styleError('InvalidColor', '選択輪郭色が不正です。'));
  const emphasized = emphasize(
    base,
    selectionOutline,
    appearance.theme.selectedEmphasisRatio,
  );
  const fill = input.selected ? emphasized : base;
  const glow = input.glowLevel === 'selected' ? emphasized : base;
  const outline = input.selected ? colorCopy(selectionOutline) : emphasized;
  const label = labelForLightness(glow.l, appearance);
  if (label === null)
    return err(styleError('InvalidColor', 'ラベル色が不正です。'));

  return ok(
    Object.freeze({
      fill,
      glow,
      outline,
      label,
      opacity: input.preview ? appearance.theme.previewNoteOpacity : 1,
    }),
  );
}
