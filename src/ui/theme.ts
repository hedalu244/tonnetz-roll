import type { OklchValue, ResolvedAppearance } from '../application/config';

export function oklchCss(value: OklchValue): string {
  return `oklch(${value.l} ${value.c} ${value.h} / ${value.alpha})`;
}

export function themeToCssVariables(
  appearance: ResolvedAppearance,
): Readonly<Record<string, string>> {
  const { theme } = appearance;
  const variables: Record<string, string> = {
    '--color-background': oklchCss(theme.colors.background),
    '--color-surface': oklchCss(theme.colors.surface),
    '--color-text': oklchCss(theme.colors.text),
    '--color-muted-text': oklchCss(theme.colors.mutedText),
    '--color-grid-line': oklchCss(theme.colors.gridLine),
    '--color-row-light': oklchCss(theme.colors.rowLight),
    '--color-row-dark': oklchCss(theme.colors.rowDark),
    '--color-keyboard-border': oklchCss(theme.colors.keyboardBorder),
    '--color-node-border': oklchCss(theme.colors.nodeBorder),
    '--color-selection-outline': oklchCss(theme.colors.selectionOutline),
    '--pitch-band-opacity-preview': String(theme.pitchBandOpacity.preview),
    '--pitch-band-opacity-active': String(theme.pitchBandOpacity.active),
    '--pitch-band-opacity-selected': String(theme.pitchBandOpacity.selected),
    '--keyboard-band-opacity-preview': String(
      theme.keyboardBandOpacity.preview,
    ),
    '--keyboard-band-opacity-active': String(theme.keyboardBandOpacity.active),
    '--keyboard-band-opacity-selected': String(
      theme.keyboardBandOpacity.selected,
    ),
    '--color-head': oklchCss(theme.colors.head),
    '--color-play-head': oklchCss(theme.colors.playHead),
    '--color-warning': oklchCss(theme.colors.warning),
    '--color-dialog-backdrop': oklchCss(theme.colors.dialogBackdrop),
  };
  theme.notePalette.forEach((color, index) => {
    variables[`--color-note-${index}`] = oklchCss(color);
  });

  return Object.freeze(variables);
}
