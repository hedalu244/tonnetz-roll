import {
  resolveGlowStyle,
  resolveNoteStyle,
  resolveRowStyle,
  resolveSurfaceStyle,
} from '../config';
import type {
  GlowStyle,
  GlowStyleInput,
  NoteStyle,
  NoteStyleInput,
  ResolvedAppearance,
  RowStyle,
  SurfaceStyle,
  SurfaceStyleInput,
} from '../config';

export type SceneStyleResolver = Readonly<{
  note(input: NoteStyleInput): NoteStyle;
  glow(input: GlowStyleInput): GlowStyle;
  surface(
    input: SurfaceStyleInput,
    target: 'keyboard' | 'tonnetz',
  ): SurfaceStyle;
  row(input: SurfaceStyleInput): RowStyle;
}>;

export function createSceneStyleResolver(
  appearance: ResolvedAppearance,
): SceneStyleResolver {
  const noteStyles = new Map<string, NoteStyle>();
  const glowStyles = new Map<string, GlowStyle>();
  const surfaceStyles = new Map<string, SurfaceStyle>();
  const rowStyles = new Map<string, RowStyle>();
  const fallbackNote = Object.freeze({
    fill: appearance.theme.colors.text,
    outline: appearance.theme.colors.text,
    label: appearance.theme.colors.background,
    opacity: 1,
  });
  const fallbackGlow = Object.freeze({
    fill: appearance.theme.colors.text,
    label: appearance.theme.colors.background,
    opacity: 1,
    backgroundOpacity: 1,
  });
  const fallbackSurface = Object.freeze({
    fill: appearance.theme.colors.text,
    label: appearance.theme.colors.background,
    opacity: 1,
  });

  const note = (input: NoteStyleInput): NoteStyle => {
    const key = [
      input.pitchClass,
      Number(input.inScale),
      input.trackColor === null || input.trackColor === undefined
        ? ''
        : `${input.trackColor.l},${input.trackColor.c},${input.trackColor.h},${input.trackColor.alpha}`,
      input.velocity,
      Number(input.selected),
      Number(input.preview),
    ].join(':');
    const cached = noteStyles.get(key);
    if (cached !== undefined) return cached;
    const resolved = resolveNoteStyle(input, appearance);
    const style = resolved.ok ? resolved.value : fallbackNote;
    noteStyles.set(key, style);
    return style;
  };
  const glow = (input: GlowStyleInput): GlowStyle => {
    const key = [
      input.pitchClass,
      Number(input.inScale),
      input.trackColor
        ? `${input.trackColor.l},${input.trackColor.c},${input.trackColor.h},${input.trackColor.alpha}`
        : '',
      input.velocity,
      input.level,
    ].join(':');
    const cached = glowStyles.get(key);
    if (cached !== undefined) return cached;
    const resolved = resolveGlowStyle(input, appearance);
    const style = resolved.ok ? resolved.value : fallbackGlow;
    glowStyles.set(key, style);
    return style;
  };
  const surface = (
    input: SurfaceStyleInput,
    target: 'keyboard' | 'tonnetz',
  ): SurfaceStyle => {
    const key = `${target}:${input.pitchClass}:${Number(input.inScale)}`;
    const cached = surfaceStyles.get(key);
    if (cached !== undefined) return cached;
    const resolved = resolveSurfaceStyle(input, target, appearance);
    const style = resolved.ok ? resolved.value : fallbackSurface;
    surfaceStyles.set(key, style);
    return style;
  };
  const row = (input: SurfaceStyleInput): RowStyle => {
    const key = `${input.pitchClass}:${Number(input.inScale)}`;
    const cached = rowStyles.get(key);
    if (cached !== undefined) return cached;
    const resolved = resolveRowStyle(input, appearance);
    const style = resolved.ok
      ? resolved.value
      : Object.freeze({
          fill: appearance.theme.partColors.background,
          opacity: 1,
        });
    rowStyles.set(key, style);
    return style;
  };
  return Object.freeze({ note, glow, surface, row });
}
