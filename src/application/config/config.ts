import type { GridSpec } from '../../core/timeline';
import type { OklchColor } from '../../core/model';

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
  version: 3;
  preferences: UserPreferences;
  keymap: Keymap;
  appearance: AppearancePreferences;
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
  appearance?: AppearancePatch;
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

export type OklchValue = OklchColor;

export type PitchClassPalette = readonly [
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
];

export type TrackPalette = readonly [
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
  OklchValue,
];

export type ThemePreset = 'dark' | 'light';
export type ThemeColorToken =
  | 'background'
  | 'surface'
  | 'text'
  | 'mutedText'
  | 'gridLine'
  | 'rowLight'
  | 'rowDark'
  | 'keyboardBorder'
  | 'nodeBorder'
  | 'labelOnLight'
  | 'labelOnDark'
  | 'selectionOutline'
  | 'head'
  | 'playHead'
  | 'warning'
  | 'dialogBackdrop';
export type ThemeColors = Readonly<Record<ThemeColorToken, OklchValue>>;

export type GlowOpacity = Readonly<{
  preview: number;
  active: number;
  selected: number;
}>;

export type ThemeConfig = Readonly<{
  colors: ThemeColors;
  notePalette: TrackPalette;
  pitchBandOpacity: GlowOpacity;
  keyboardBandOpacity: GlowOpacity;
  previewNoteOpacity: number;
  selectedEmphasisRatio: number;
  labelLightnessThreshold: number;
}>;

export type ThemeOverrides = Readonly<{
  colors?: Partial<ThemeColors>;
  notePalette?: TrackPalette;
}>;

export type NoteColorSource = 'track' | 'pitch-class';
export type VelocityShading = 'none' | 'lightness';
export type ColorModulation = Readonly<{
  lightnessScale: number;
  lightnessOffset: number;
  chromaScale: number;
}>;
export type NoteAppearancePreset =
  'classic' | 'pitch-lightness' | 'track-lightness';
export type NoteAppearance = Omit<
  AppearancePreferences,
  'themePreset' | 'themeOverrides'
>;
export type NoteAppearancePresets = Readonly<
  Record<NoteAppearancePreset, NoteAppearance>
>;
export type AppearancePreferences = Readonly<{
  themePreset: ThemePreset;
  themeOverrides: ThemeOverrides;
  pitchClassColors: PitchClassPalette;
  noteColorSource: NoteColorSource;
  dimOutOfScaleNotes: boolean;
  velocityShading: VelocityShading;
  outsideScaleLightnessRatio: number;
  velocityMinLightnessRatio: number;
  dimOutOfScaleKeys: boolean;
  outsideScaleChromaRatio: number;
  idleModulation: ColorModulation;
  glowModulation: ColorModulation;
  backgroundTintOpacity: number;
}>;

export type AppearancePatch = Readonly<{
  themePreset?: ThemePreset;
  themeOverrides?: ThemeOverrides;
  pitchClassColors?: PitchClassPalette;
  noteColorSource?: NoteColorSource;
  dimOutOfScaleNotes?: boolean;
  velocityShading?: VelocityShading;
  outsideScaleLightnessRatio?: number;
  velocityMinLightnessRatio?: number;
  dimOutOfScaleKeys?: boolean;
  outsideScaleChromaRatio?: number;
  idleModulation?: ColorModulation;
  glowModulation?: ColorModulation;
  backgroundTintOpacity?: number;
}>;

export type ThemePresets = Readonly<Record<ThemePreset, ThemeConfig>>;
export type ResolvedAppearance = Readonly<{
  themePreset: ThemePreset;
  theme: ThemeConfig;
  pitchClassColors: PitchClassPalette;
  noteColorSource: NoteColorSource;
  dimOutOfScaleNotes: boolean;
  velocityShading: VelocityShading;
  outsideScaleLightnessRatio: number;
  velocityMinLightnessRatio: number;
  dimOutOfScaleKeys: boolean;
  outsideScaleChromaRatio: number;
  idleModulation: ColorModulation;
  glowModulation: ColorModulation;
  backgroundTintOpacity: number;
}>;

export type PitchClassStyleInput = Readonly<{
  pitchClass: number;
  inScale: boolean;
}>;
export type PitchClassStyle = Readonly<{
  fill: OklchValue;
  label: OklchValue;
}>;
export type RowStyle = Readonly<{
  fill: OklchValue;
  tint: OklchValue;
}>;
export type GlowStyleLevel = 'none' | 'active' | 'selected';
export type NoteStyleInput = Readonly<{
  pitchClass: number;
  inScale: boolean;
  trackColorIndex: number;
  trackColor?: OklchValue | null | undefined;
  velocity: number;
  selected: boolean;
  glowLevel: GlowStyleLevel;
  preview: boolean;
}>;
export type NoteStyle = Readonly<{
  fill: OklchValue;
  glow: OklchValue;
  outline: OklchValue;
  label: OklchValue;
  opacity: number;
}>;
export type StyleError = Readonly<{
  code: 'InvalidPitchClass' | 'InvalidColor' | 'InvalidStyleInput';
  message: string;
}>;
