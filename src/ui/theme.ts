import type { ThemeConfig } from '../application/config';

export function themeToCssVariables(
  theme: ThemeConfig,
): Readonly<Record<string, string>> {
  const variables: Record<string, string> = {
    '--color-background': theme.background,
    '--color-surface': theme.surface,
    '--color-text': theme.text,
    '--color-muted-text': theme.mutedText,
    '--color-grid-line': theme.gridLine,
    '--color-row-light': theme.rowLight,
    '--color-row-dark': theme.rowDark,
    '--color-keyboard-white': theme.keyboardWhite,
    '--color-keyboard-black': theme.keyboardBlack,
    '--color-keyboard-border': theme.keyboardBorder,
    '--color-node-diatonic': theme.nodeDiatonic,
    '--color-node-chromatic': theme.nodeChromatic,
    '--color-node-diatonic-text': theme.nodeDiatonicText,
    '--color-node-chromatic-text': theme.nodeChromaticText,
    '--color-node-border': theme.nodeBorder,
    '--color-selection-outline': theme.selectionOutline,
    '--pitch-band-opacity-preview': String(theme.pitchBandOpacity.preview),
    '--pitch-band-opacity-active': String(theme.pitchBandOpacity.active),
    '--pitch-band-opacity-selected': String(theme.pitchBandOpacity.selected),
    '--preview-note-mix-ratio': `${theme.previewNoteOpacity * 100}%`,
    '--keyboard-band-opacity-preview': String(
      theme.keyboardBandOpacity.preview,
    ),
    '--keyboard-band-opacity-active': String(theme.keyboardBandOpacity.active),
    '--keyboard-band-opacity-selected': String(
      theme.keyboardBandOpacity.selected,
    ),
    '--preview-note-opacity': String(theme.previewNoteOpacity),
    '--color-head': theme.head,
    '--color-play-head': theme.playHead,
    '--color-warning': theme.warning,
    '--color-dialog-backdrop': theme.dialogBackdrop,
    '--color-transparent': theme.transparent,
  };
  theme.notePalette.forEach((color, index) => {
    variables[`--color-note-${index}`] = color;
  });
  return Object.freeze(variables);
}
