import {
  resolvePitchClassStyle,
  type OklchValue,
  type ResolvedAppearance,
} from '../application/config';

export function oklchCss(value: OklchValue): string {
  return `oklch(${value.l} ${value.c} ${value.h} / ${value.alpha})`;
}

export function themeToCssVariables(
  appearance: ResolvedAppearance,
): Readonly<Record<string, string>> {
  const { theme } = appearance;
  const diatonic = resolvePitchClassStyle(
    { pitchClass: 0, inScale: true },
    appearance,
  );
  const chromatic = resolvePitchClassStyle(
    { pitchClass: 1, inScale: false },
    appearance,
  );
  const diatonicStyle = diatonic.ok ? diatonic.value : undefined;
  const chromaticStyle = chromatic.ok ? chromatic.value : undefined;
  const diatonicFill = diatonicStyle?.fill ?? appearance.pitchClassColors[0];
  const chromaticFill = chromaticStyle?.fill ?? appearance.pitchClassColors[1];
  const diatonicLabel = diatonicStyle?.label ?? theme.colors.labelOnLight;
  const chromaticLabel = chromaticStyle?.label ?? theme.colors.labelOnDark;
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
    '--preview-note-opacity': String(theme.previewNoteOpacity),
    '--color-head': oklchCss(theme.colors.head),
    '--color-play-head': oklchCss(theme.colors.playHead),
    '--color-warning': oklchCss(theme.colors.warning),
    '--color-dialog-backdrop': oklchCss(theme.colors.dialogBackdrop),
  };
  theme.notePalette.forEach((color, index) => {
    variables[`--color-note-${index}`] = oklchCss(color);
  });

  // タスク5でSceneの描画DTOに置き換えるまでの暫定。
  variables['--color-keyboard-white'] = oklchCss(diatonicFill);
  variables['--color-node-diatonic'] = oklchCss(diatonicFill);
  variables['--color-keyboard-black'] = oklchCss(chromaticFill);
  variables['--color-node-chromatic'] = oklchCss(chromaticFill);
  variables['--color-node-diatonic-text'] = oklchCss(diatonicLabel);
  variables['--color-node-chromatic-text'] = oklchCss(chromaticLabel);
  return Object.freeze(variables);
}
