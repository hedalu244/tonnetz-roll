import type { GridSpec } from '../../core/timeline';

export type HeadAfterInsert = 'drag-start' | 'drag-end';

export type ViewConfig = Readonly<{
  tonnetzHorizontalForm: readonly [number, number];
  tonnetzHorizontalRatio: number;
  tonnetzNodeRadiusRatio: number;
  tonnetzRingGapRatio: number;
  tonnetzRingWidthRatio: number;
  tonnetzNodeBorderWidthRatio: number;
  tonnetzEdgeWidthRatio: number;
  tonnetzLabelFontRatio: number;
  tonnetzLabelMinFontPx: number;
  noteEdgeHandlePx: number;
  velocityTipHandlePx: number;
  tonnetzAreaWidthPx: number;
  keyboardAreaWidthPx: number;
  rulerHeightPx: number;
  velocityLaneHeightPx: number;
  trackPanelWidthPx: number;
  trackPanelCollapsedWidthPx: number;
  scrollbarSizePx: number;
  minPitchRowHeightPx: number;
  maxPitchRowHeightPx: number;
  minGridLineSpacingPx: number;
  minBarLabelSpacingPx: number;
  minPixelsPerQuarter: number;
  maxPixelsPerQuarter: number;
  zoomButtonFactor: number;
  zoomWheelBase: number;
  zoomWheelDelta: number;
  playHeadPageRatio: number;
  autoScrollMarginPx: number;
  autoScrollMaxSpeedPxPerFrame: number;
}>;

export type ShortcutCommand =
  | 'save-project'
  | 'save-project-as'
  | 'open-project'
  | 'delete-selection'
  | 'select-all'
  | 'undo'
  | 'redo'
  | 'toggle-playback'
  | 'toggle-loop'
  | 'toggle-metronome'
  | 'toggle-snap'
  | 'seek-previous-grid'
  | 'seek-next-grid'
  | 'head-start'
  | 'head-end'
  | 'head-previous-bar'
  | 'head-next-bar'
  | 'fit-song'
  | 'toggle-edit-track-mute'
  | 'toggle-edit-track-solo'
  | 'previous-edit-track'
  | 'next-edit-track'
  | 'transpose-up'
  | 'transpose-down'
  | 'transpose-octave-up'
  | 'transpose-octave-down'
  | 'move-selection-left'
  | 'move-selection-right'
  | 'shorten-selection'
  | 'lengthen-selection'
  | 'velocity-up'
  | 'velocity-down'
  | 'velocity-up-fine'
  | 'velocity-down-fine'
  | 'quantize-selection'
  | 'split-at-head'
  | 'join-selection'
  | 'move-selection-to-edit-track'
  | 'copy'
  | 'cut'
  | 'paste'
  | 'duplicate'
  | 'cancel';

export type KeyChord = Readonly<{
  key: string;
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
}>;

export type Keymap = Readonly<Record<ShortcutCommand, readonly KeyChord[]>>;

export type UserPreferences = Readonly<{
  headAfterInsert: HeadAfterInsert;
  snapEnabled: boolean;
  grid: GridSpec;
  followPlayback: boolean;
  metronomeEnabled: boolean;
  pasteToSourceTrack: boolean;
  velocityLaneVisible: boolean;
}>;

export type AppConfig = Readonly<{
  version: 1;
  preferences: UserPreferences;
  keymap: Keymap;
}>;

export type ConfigIssue = Readonly<{
  path: string;
  code: string;
  message: string;
}>;

export type ConfigResolution = Readonly<{
  config: AppConfig;
  diagnostics: readonly ConfigIssue[];
}>;

export type ConfigPatch = Readonly<{
  preferences?: Partial<UserPreferences>;
  keymap?: Partial<Keymap>;
}>;

export type InteractionConfig = Readonly<{
  minDurationTicks: number;
  defaultVelocity: number;
  velocityKeyStep: number;
  dragThresholdPx: number;
  minTempoBpm: number;
  maxTempoBpm: number;
  maxMeterNumerator: number;
  meterDenominators: readonly number[];
  keymap: Keymap;
}>;

export type AudioConfig = Readonly<{
  waveform: 'sine' | 'square' | 'sawtooth' | 'triangle';
  volume: number;
  attackSeconds: number;
  releaseSeconds: number;
  auditionMinSeconds: number;
  auditionMaxSeconds: number;
  scheduleAheadSeconds: number;
  schedulerIntervalMs: number;
  startLeadSeconds: number;
  metronomeBarHz: number;
  metronomeBeatHz: number;
  metronomeClickSeconds: number;
  metronomeVelocity: number;
}>;

export type OklchColor = `oklch(${string})`;

export type GlowOpacity = Readonly<{
  preview: number;
  active: number;
  selected: number;
}>;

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
  nodeDiatonicText: OklchColor;
  nodeChromaticText: OklchColor;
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
  pitchBandOpacity: GlowOpacity;
  keyboardBandOpacity: GlowOpacity;
  previewNoteOpacity: number;
  selectionOutline: OklchColor;
  head: OklchColor;
  playHead: OklchColor;
  warning: OklchColor;
  dialogBackdrop: OklchColor;
  transparent: OklchColor;
}>;
