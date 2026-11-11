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

export type ModifierKey = 'ctrl' | 'shift' | 'alt' | 'meta';
export type PointerButton = 'left' | 'middle' | 'right';
export type PointerContext =
  | 'roll-empty'
  | 'note-body'
  | 'note-left-edge'
  | 'note-right-edge'
  | 'velocity-tip'
  | 'velocity-background'
  | 'time-axis'
  | 'time-marker'
  | 'keyboard'
  | 'tonnetz-node'
  | 'track-row'
  | 'track-visibility'
  | 'track-solo'
  | 'active-gesture';
export type PointerTrigger =
  | Readonly<{
      kind: 'click' | 'double-click' | 'drag' | 'press';
      button: PointerButton;
    }>
  | Readonly<{ kind: 'wheel'; source: 'x' | 'y' | 'y-or-x' | 'xy' }>;
export type PointerAction =
  | Readonly<{
      kind:
        | 'input-note'
        | 'clear-selection'
        | 'marquee'
        | 'move-note'
        | 'resize-left'
        | 'resize-right'
        | 'delete-note'
        | 'velocity-drag'
        | 'velocity-curve'
        | 'head-scrub'
        | 'time-range'
        | 'loop-range'
        | 'loop-clear'
        | 'menu'
        | 'cancel'
        | 'select-track'
        | 'rename-track'
        | 'reorder-track'
        | 'toggle-track-visibility'
        | 'toggle-track-solo'
        | 'solo-track'
        | 'show-only-track';
    }>
  | Readonly<{
      kind: 'select';
      operation: 'replace' | 'add' | 'remove' | 'toggle';
    }>
  | Readonly<{ kind: 'pan'; axis: 'time' | 'pitch' | 'both' | 'tonnetz-x' }>
  | Readonly<{ kind: 'zoom'; axis: 'time' | 'pitch'; inputAxis?: 'x' | 'y' }>
  | Readonly<{ kind: 'velocity-wheel'; fine: boolean }>
  | Readonly<{ kind: 'command'; command: ShortcutCommand }>;
export type PointerBinding = Readonly<{
  contexts: readonly PointerContext[];
  trigger: PointerTrigger;
  modifiers: readonly ModifierKey[];
  key?: string;
  exact?: boolean;
  action: PointerAction;
}>;
export type GestureModifierScope =
  'input' | 'move' | 'resize' | 'marquee' | 'time-range';
export type GestureModifierEffect =
  | Readonly<{ kind: 'duplicate' }>
  | Readonly<{
      kind: 'axis';
      value: 'free' | 'time' | 'pitch' | 'dominant' | 'initial';
    }>
  | Readonly<{ kind: 'snap'; value: 'on' | 'off' | 'toggle' }>
  | Readonly<{
      kind: 'selection';
      operation: 'replace' | 'add' | 'remove' | 'toggle';
    }>;
export type GestureModifierBinding = Readonly<{
  scopes: readonly GestureModifierScope[];
  modifiers: readonly ModifierKey[];
  key?: string;
  effect: GestureModifierEffect;
}>;
export type PointerClickLength =
  | Readonly<{ kind: 'grid' }>
  | Readonly<{
      kind: 'fixed';
      beats: Readonly<{ numerator: number; denominator: number }>;
    }>
  | Readonly<{ kind: 'remember'; from: 'input' | 'resize' | 'selection' }>;
export type PointerClickLengthVariants = Readonly<{
  [K in PointerClickLength['kind']]: Extract<PointerClickLength, { kind: K }>;
}>;
export type PointerEditingPreferences = Readonly<{
  inputPitch: 'start' | 'end';
  inputStartSnap: 'floor' | 'nearest';
  clickLength: PointerClickLength;
  inputDirection: 'forward' | 'both';
  inputVelocityMode: 'fixed' | 'remember';
  inputVelocity: number;
  moveSnap: 'relative' | 'absolute';
  resizeSnap: 'relative' | 'absolute';
  singleNoteResizeCrossing: 'stop' | 'reverse';
  resizeLeftEnabled: boolean;
  noteEdgeHandlePx: number;
  moveAxis: 'free' | 'dominant' | 'initial' | 'time' | 'pitch';
  selectionHit: 'intersect' | 'contain' | 'onset';
  selectedNoteClick: 'collapse' | 'preserve';
  afterInputSelection: 'replace' | 'add' | 'preserve';
  resizeMinimum: 'individual' | 'group';
  overlap: 'preserve' | 'truncate-earlier' | 'replace-existing';
}>;
export type PointerAxisResponse = Readonly<{ gain: number; reverse: boolean }>;
export type PointerNavigationPreferences = Readonly<{
  scroll: Readonly<{
    time: PointerAxisResponse;
    pitch: PointerAxisResponse;
    tonnetz: PointerAxisResponse;
  }>;
  pan: Readonly<{
    time: PointerAxisResponse;
    pitch: PointerAxisResponse;
    tonnetz: PointerAxisResponse;
  }>;
  wheelZoom: Readonly<{
    time: PointerAxisResponse;
    pitch: PointerAxisResponse;
  }>;
  dragZoom: Readonly<{ time: PointerAxisResponse; pitch: PointerAxisResponse }>;
  timeZoomAnchor: 'pointer' | 'edit-head' | 'center';
  pitchZoomAnchor: 'pointer' | 'center';
  autoScroll: Readonly<{
    input: boolean;
    move: boolean;
    resize: boolean;
    marquee: boolean;
    timeRange: boolean;
    marginPx: number;
    maxSpeedPxPerFrame: number;
  }>;
  followResume: 'operation' | 'stop' | 'manual';
}>;
export type MousePreferences = Readonly<{
  bindings: readonly PointerBinding[];
  gestureModifiers: readonly GestureModifierBinding[];
  editing: PointerEditingPreferences;
  navigation: PointerNavigationPreferences;
}>;

export type AppConfig = Readonly<{
  version: 0;
  preferences: UserPreferences;
  keymap: Keymap;
  appearance: AppearancePreferences;
  mouse: MousePreferences;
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
  mouse?: Readonly<{
    bindings?: readonly PointerBinding[];
    gestureModifiers?: readonly GestureModifierBinding[];
    editing?: Partial<PointerEditingPreferences>;
    navigation?: Readonly<{
      scroll?: Readonly<{
        time?: Partial<PointerAxisResponse>;
        pitch?: Partial<PointerAxisResponse>;
        tonnetz?: Partial<PointerAxisResponse>;
      }>;
      pan?: Readonly<{
        time?: Partial<PointerAxisResponse>;
        pitch?: Partial<PointerAxisResponse>;
        tonnetz?: Partial<PointerAxisResponse>;
      }>;
      wheelZoom?: Readonly<{
        time?: Partial<PointerAxisResponse>;
        pitch?: Partial<PointerAxisResponse>;
      }>;
      dragZoom?: Readonly<{
        time?: Partial<PointerAxisResponse>;
        pitch?: Partial<PointerAxisResponse>;
      }>;
      timeZoomAnchor?: PointerNavigationPreferences['timeZoomAnchor'];
      pitchZoomAnchor?: PointerNavigationPreferences['pitchZoomAnchor'];
      autoScroll?: Partial<PointerNavigationPreferences['autoScroll']>;
      followResume?: PointerNavigationPreferences['followResume'];
    }>;
  }>;
}>;

export type InteractionConfig = Readonly<{
  minDurationTicks: number;
  velocityKeyStep: number;
  velocityWheelStepPx: number;
  dragThresholdPx: number;
  minTempoBpm: number;
  maxTempoBpm: number;
  maxMeterNumerator: number;
  meterDenominators: readonly number[];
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
