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
  version: 0;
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
  partColors: Readonly<Record<AppearanceTarget, OklchValue>>;
  trackPalette: TrackPalette;
  selectedEmphasisRatio: number;
  labelLightnessThreshold: number;
}>;

export type ThemeOverrides = Readonly<{
  colors?: Partial<ThemeColors>;
  partColors?: Partial<Readonly<Record<AppearanceTarget, OklchValue>>>;
  trackPalette?: TrackPalette;
}>;

export type BaseColorSource = 'theme' | 'custom';
export type SurfaceSoundColorSource = 'none' | 'pitch-class';
export type NoteSoundColorSource = SurfaceSoundColorSource | 'track';
export type AppearanceTarget =
  'keyboard' | 'tonnetz' | 'background' | 'notes' | 'glow';
export type ColorModulation = Readonly<{
  lightnessScale: number;
  chromaScale: number;
}>;
export type ScaleColorAdjustment = Readonly<{
  enabled: boolean;
  modulation: ColorModulation;
}>;
export type BlackKeyColorAdjustment = Readonly<{
  enabled: boolean;
  modulation: ColorModulation;
}>;
export type VelocityPreferences = Readonly<{ base: boolean; sound: boolean }>;
export type ColorStylePreferences<Source extends NoteSoundColorSource> =
  Readonly<{
    baseSource: BaseColorSource;
    customBaseColor: OklchValue;
    baseIntensity: number;
    soundSource: Source;
    soundIntensity: number;
    outsideScale: ScaleColorAdjustment;
    opacity: number;
  }>;
export type SurfaceColorPreferences<Source extends SurfaceSoundColorSource> =
  ColorStylePreferences<Source> &
    Readonly<{ blackKey: BlackKeyColorAdjustment }>;
export type NoteColorPreferences = ColorStylePreferences<NoteSoundColorSource> &
  Readonly<{
    velocity: VelocityPreferences;
    previewOpacity: number;
    selectionMixRatio: number;
  }>;
export type GlowColorPreferences = ColorStylePreferences<NoteSoundColorSource> &
  Readonly<{
    velocity: VelocityPreferences;
    surfaceOpacity: GlowOpacity;
    backgroundOpacity: GlowOpacity;
  }>;
export type AppearancePreferences = Readonly<{
  themePreset: ThemePreset;
  themeOverrides: ThemeOverrides;
  pitchClassColors: PitchClassPalette;
  keyboard: SurfaceColorPreferences<SurfaceSoundColorSource>;
  tonnetz: SurfaceColorPreferences<SurfaceSoundColorSource>;
  background: ColorStylePreferences<SurfaceSoundColorSource>;
  notes: NoteColorPreferences;
  glow: GlowColorPreferences;
}>;
export type AppearanceProfile = Omit<
  AppearancePreferences,
  'themePreset' | 'themeOverrides' | 'pitchClassColors'
>;
export type AppearanceProfileId = 'scale' | 'pitch-class';
export type AppearanceProfiles = Readonly<
  Record<AppearanceProfileId, AppearanceProfile>
>;

export type ColorStylePatch<Source extends NoteSoundColorSource> = Readonly<{
  baseSource?: BaseColorSource;
  customBaseColor?: OklchValue;
  baseIntensity?: number;
  soundSource?: Source;
  soundIntensity?: number;
  outsideScale?: Readonly<Partial<ScaleColorAdjustment>>;
  opacity?: number;
}>;
export type NoteColorPatch = ColorStylePatch<NoteSoundColorSource> &
  Readonly<{
    velocity?: Readonly<Partial<VelocityPreferences>>;
    previewOpacity?: number;
    selectionMixRatio?: number;
  }>;
export type GlowColorPatch = ColorStylePatch<NoteSoundColorSource> &
  Readonly<{
    velocity?: Readonly<Partial<VelocityPreferences>>;
    surfaceOpacity?: Readonly<Partial<GlowOpacity>>;
    backgroundOpacity?: Readonly<Partial<GlowOpacity>>;
  }>;
export type AppearancePatch = Readonly<{
  themePreset?: ThemePreset;
  themeOverrides?: ThemeOverrides;
  pitchClassColors?: PitchClassPalette;
  keyboard?: SurfaceColorPatch<SurfaceSoundColorSource>;
  tonnetz?: SurfaceColorPatch<SurfaceSoundColorSource>;
  background?: ColorStylePatch<SurfaceSoundColorSource>;
  notes?: NoteColorPatch;
  glow?: GlowColorPatch;
}>;
export type SurfaceColorPatch<Source extends SurfaceSoundColorSource> =
  ColorStylePatch<Source> &
    Readonly<{
      blackKey?: Readonly<Partial<BlackKeyColorAdjustment>>;
    }>;

export type ThemePresets = Readonly<Record<ThemePreset, ThemeConfig>>;
export type ResolvedAppearance = Readonly<{
  themePreset: ThemePreset;
  themeOverrides: ThemeOverrides;
  theme: ThemeConfig;
  pitchClassColors: PitchClassPalette;
  keyboard: SurfaceColorPreferences<SurfaceSoundColorSource>;
  tonnetz: SurfaceColorPreferences<SurfaceSoundColorSource>;
  background: ColorStylePreferences<SurfaceSoundColorSource>;
  notes: NoteColorPreferences;
  glow: GlowColorPreferences;
  baseColors: Readonly<Record<AppearanceTarget, OklchValue>>;
}>;

export type SurfaceStyleInput = Readonly<{
  pitchClass: number;
  inScale: boolean;
}>;
export type SurfaceStyle = Readonly<{
  fill: OklchValue;
  label: OklchValue;
  opacity: number;
}>;
export type RowStyle = Readonly<{
  fill: OklchValue;
  opacity: number;
}>;
export type GlowStyleLevel = 'preview' | 'active' | 'selected';
export type NoteStyleInput = Readonly<{
  pitchClass: number;
  inScale: boolean;
  trackColor?: OklchValue | null | undefined;
  velocity: number;
  selected: boolean;
  preview: boolean;
}>;
export type NoteStyle = Readonly<{
  fill: OklchValue;
  outline: OklchValue;
  label: OklchValue;
  opacity: number;
}>;
export type GlowStyleInput = Readonly<{
  pitchClass: number;
  inScale: boolean;
  trackColor?: OklchValue | null | undefined;
  velocity: number;
  level: GlowStyleLevel;
}>;
export type GlowStyle = Readonly<{
  fill: OklchValue;
  label: OklchValue;
  opacity: number;
  backgroundOpacity: number;
}>;
export type StyleError = Readonly<{
  code: 'InvalidPitchClass' | 'InvalidColor' | 'InvalidStyleInput';
  message: string;
}>;
