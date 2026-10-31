export type ViewConfig = Readonly<{
  tonnetzHorizontalForm: readonly [number, number];
  tonnetzHorizontalRatio: number;
  tonnetzNodeRadiusPx: number;
  emphasisRingGapPx: number;
  tonnetzAreaWidthPx: number;
  keyboardAreaWidthPx: number;
  rulerHeightPx: number;
  minGridLineSpacingPx: number;
  minBarLabelSpacingPx: number;
}>;

export type OklchColor = `oklch(${string})`;

export type ThemeConfig = Readonly<{
  background: OklchColor;
  surface: OklchColor;
  text: OklchColor;
  mutedText: OklchColor;
  gridLine: OklchColor;
  rowLight: OklchColor;
  rowDark: OklchColor;
  keyboardWhite: OklchColor;
  keyboardBlack: OklchColor;
  keyboardBorder: OklchColor;
  nodeDiatonic: OklchColor;
  nodeChromatic: OklchColor;
  nodeBorder: OklchColor;
  notePalette: readonly [
    OklchColor,
    OklchColor,
    OklchColor,
    OklchColor,
    OklchColor,
    OklchColor,
    OklchColor,
    OklchColor,
  ];
  glow: OklchColor;
  selection: OklchColor;
  preview: OklchColor;
  audition: OklchColor;
  head: OklchColor;
}>;
