import { err, makeOklchColor, ok } from '../../core/model';
import type { Result, Track } from '../../core/model';
import { normalizeHue, parseOklchValue } from './appearance';
import type {
  NoteStyle,
  NoteStyleInput,
  OklchValue,
  PitchClassStyle,
  PitchClassStyleInput,
  ResolvedAppearance,
  RowStyle,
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

function modulate(
  color: OklchValue,
  modulation: ResolvedAppearance['idleModulation'],
): OklchValue | null {
  if (
    !Number.isFinite(modulation.lightnessScale) ||
    modulation.lightnessScale < 0 ||
    modulation.lightnessScale > 2 ||
    !Number.isFinite(modulation.lightnessOffset) ||
    modulation.lightnessOffset < -1 ||
    modulation.lightnessOffset > 1 ||
    !Number.isFinite(modulation.chromaScale) ||
    modulation.chromaScale < 0 ||
    modulation.chromaScale > 2
  )
    return null;
  const lightness = Math.max(
    0,
    Math.min(
      1,
      color.l * modulation.lightnessScale + modulation.lightnessOffset,
    ),
  );
  const chroma = color.c * modulation.chromaScale;
  if (!Number.isFinite(lightness) || !Number.isFinite(chroma)) return null;
  return colorCopy({ ...color, l: lightness, c: chroma });
}

function invalidAppearance(appearance: ResolvedAppearance): boolean {
  const validModulation = (
    modulation: ResolvedAppearance['idleModulation'],
  ): boolean =>
    Number.isFinite(modulation.lightnessScale) &&
    modulation.lightnessScale >= 0 &&
    modulation.lightnessScale <= 2 &&
    Number.isFinite(modulation.lightnessOffset) &&
    modulation.lightnessOffset >= -1 &&
    modulation.lightnessOffset <= 1 &&
    Number.isFinite(modulation.chromaScale) &&
    modulation.chromaScale >= 0 &&
    modulation.chromaScale <= 2;
  return (
    !validModulation(appearance.idleModulation) ||
    !validModulation(appearance.glowModulation) ||
    typeof appearance.dimOutOfScaleKeys !== 'boolean' ||
    typeof appearance.dimOutOfScaleNotes !== 'boolean' ||
    !Number.isFinite(appearance.outsideScaleLightnessRatio) ||
    appearance.outsideScaleLightnessRatio <= 0 ||
    appearance.outsideScaleLightnessRatio >= 1 ||
    !Number.isFinite(appearance.outsideScaleChromaRatio) ||
    appearance.outsideScaleChromaRatio < 0 ||
    appearance.outsideScaleChromaRatio > 1 ||
    !Number.isFinite(appearance.velocityMinLightnessRatio) ||
    appearance.velocityMinLightnessRatio <= 0 ||
    appearance.velocityMinLightnessRatio > 1 ||
    !Number.isFinite(appearance.backgroundTintOpacity) ||
    appearance.backgroundTintOpacity < 0 ||
    appearance.backgroundTintOpacity > 1 ||
    !Number.isFinite(appearance.theme.selectedEmphasisRatio) ||
    appearance.theme.selectedEmphasisRatio < 0 ||
    appearance.theme.selectedEmphasisRatio > 1 ||
    !Number.isFinite(appearance.theme.labelLightnessThreshold) ||
    appearance.theme.labelLightnessThreshold < 0 ||
    appearance.theme.labelLightnessThreshold > 1 ||
    !Number.isFinite(appearance.theme.previewNoteOpacity) ||
    appearance.theme.previewNoteOpacity < 0 ||
    appearance.theme.previewNoteOpacity > 1 ||
    (appearance.velocityShading !== 'none' &&
      appearance.velocityShading !== 'lightness')
  );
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
  const idle = modulate(source, appearance.idleModulation);
  if (idle === null)
    return styleError('InvalidColor', '変調後の基準色が不正です。');
  const fill =
    !input.inScale && appearance.dimOutOfScaleKeys
      ? colorCopy({
          ...idle,
          l: idle.l * appearance.outsideScaleLightnessRatio,
          c: idle.c * appearance.outsideScaleChromaRatio,
        })
      : idle;
  const label = labelForLightness(fill.l, appearance);
  if (label === null) return styleError('InvalidColor', 'ラベル色が不正です。');
  return Object.freeze({ fill, label });
}

export function resolvePitchClassStyle(
  input: PitchClassStyleInput,
  appearance: ResolvedAppearance,
): Result<PitchClassStyle, StyleError> {
  if (invalidAppearance(appearance))
    return err(styleError('InvalidStyleInput', '配色設定が不正です。'));
  const style = pitchClassStyle(input, appearance);
  return 'code' in style ? err(style) : ok(style);
}

export function resolveRowStyle(
  input: PitchClassStyleInput,
  appearance: ResolvedAppearance,
): Result<RowStyle, StyleError> {
  if (invalidAppearance(appearance))
    return err(styleError('InvalidStyleInput', '配色設定が不正です。'));
  if (!validPitchClass(input.pitchClass))
    return err(
      styleError(
        'InvalidPitchClass',
        'ピッチクラスは0から11で指定してください。',
      ),
    );
  if (typeof input.inScale !== 'boolean')
    return err(styleError('InvalidStyleInput', 'スケール判定が不正です。'));
  const source = appearance.pitchClassColors[input.pitchClass];
  if (source === undefined || parseOklchValue(source) === null)
    return err(styleError('InvalidColor', '基準色が不正です。'));
  const fill = input.inScale
    ? appearance.theme.colors.rowLight
    : appearance.theme.colors.rowDark;
  if (parseOklchValue(fill) === null)
    return err(styleError('InvalidColor', '背景色が不正です。'));
  return ok(
    Object.freeze({
      fill: colorCopy(fill),
      tint: colorCopy({
        ...source,
        alpha: source.alpha * appearance.backgroundTintOpacity,
      }),
    }),
  );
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
  if (invalidAppearance(appearance))
    return err(styleError('InvalidStyleInput', '配色設定が不正です。'));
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

  const trackColorResult =
    appearance.noteColorSource === 'track'
      ? resolveTrackColor(
          {
            colorIndex: input.trackColorIndex,
            color: input.trackColor ?? null,
          },
          appearance.theme,
        )
      : null;
  if (trackColorResult !== null && !trackColorResult.ok)
    return err(trackColorResult.error);
  const selectedPaletteColor =
    trackColorResult?.value ??
    (appearance.noteColorSource === 'pitch-class'
      ? appearance.pitchClassColors[input.pitchClass]
      : undefined);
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

  const velocityColor = colorCopy({ ...selectedPaletteColor, l: lightness });
  const glowBase = modulate(velocityColor, appearance.glowModulation);
  if (glowBase === null)
    return err(styleError('InvalidColor', '変調後の基準色が不正です。'));
  const outOfScale = appearance.dimOutOfScaleNotes && !input.inScale;
  const base = outOfScale
    ? colorCopy({
        ...velocityColor,
        l: velocityColor.l * appearance.outsideScaleLightnessRatio,
        c: velocityColor.c * appearance.outsideScaleChromaRatio,
      })
    : velocityColor;
  const glowColor = outOfScale
    ? colorCopy({
        ...glowBase,
        l: glowBase.l * appearance.outsideScaleLightnessRatio,
        c: glowBase.c * appearance.outsideScaleChromaRatio,
      })
    : glowBase;

  const selectionOutline = appearance.theme.colors.selectionOutline;
  if (parseOklchValue(selectionOutline) === null)
    return err(styleError('InvalidColor', '選択輪郭色が不正です。'));
  const emphasized = emphasize(
    base,
    selectionOutline,
    appearance.theme.selectedEmphasisRatio,
  );
  const fill = input.selected ? emphasized : base;
  const glow =
    input.glowLevel === 'selected'
      ? emphasize(
          glowColor,
          selectionOutline,
          appearance.theme.selectedEmphasisRatio,
        )
      : glowColor;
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

export function resolveTrackColor(
  track: Pick<Track, 'colorIndex' | 'color'>,
  theme: ResolvedAppearance['theme'],
): Result<OklchValue, StyleError> {
  if (
    !Number.isSafeInteger(track.colorIndex) ||
    track.colorIndex < 0 ||
    !Array.isArray(theme.notePalette)
  )
    return err(
      styleError('InvalidStyleInput', 'トラックの配色設定が不正です。'),
    );
  const color =
    track.color ??
    theme.notePalette[track.colorIndex % theme.notePalette.length];
  if (color === undefined)
    return err(styleError('InvalidColor', 'トラックの色が不正です。'));
  const validated = makeOklchColor(color);
  return validated.ok
    ? ok(colorCopy(validated.value))
    : err(styleError('InvalidColor', 'トラックの色が不正です。'));
}
