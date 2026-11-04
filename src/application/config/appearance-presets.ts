import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import type { ConfigIssue, PitchClassPalette } from './config';
import { parseOklchValue } from './color-values';
import { isRecord, issue } from './config-diagnostics';

export type PitchClassPreset =
  'chromatic-hues' | 'fifths-hues' | 'dim7-triad' | 'aug-tetrad';
export type PitchClassPresetParams = Readonly<{
  lightness: number;
  chroma: number;
  startHue: number;
}>;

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
    !isRecord(params) ||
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
