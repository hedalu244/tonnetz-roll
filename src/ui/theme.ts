import type { CSSProperties } from 'react';
import type { OklchValue, ResolvedAppearance } from '../application/config';

export function oklchCss(value: OklchValue): string {
  return `oklch(${value.l} ${value.c} ${value.h} / ${value.alpha})`;
}

export function noteColorStyle(
  fill: OklchValue,
  outline?: OklchValue,
): CSSProperties {
  return {
    '--note-color': oklchCss(fill),
    ...(outline === undefined ? {} : { '--note-outline': oklchCss(outline) }),
  } as CSSProperties;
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
    '--color-row-background': oklchCss(theme.partColors.background.inScale),
    '--color-keyboard-border': oklchCss(theme.colors.keyboardBorder),
    '--color-node-border': oklchCss(theme.colors.nodeBorder),
    '--color-selection-outline': oklchCss(theme.colors.selectionOutline),
    '--color-head': oklchCss(theme.colors.head),
    '--color-play-head': oklchCss(theme.colors.playHead),
    '--color-recording': oklchCss(theme.colors.recording),
    '--color-warning': oklchCss(theme.colors.warning),
    '--color-dialog-backdrop': oklchCss(theme.colors.dialogBackdrop),
  };
  theme.trackPalette.forEach((color, index) => {
    variables[`--color-note-${index}`] = oklchCss(color);
  });

  return Object.freeze(variables);
}
