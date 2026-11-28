import type { GridSpec } from '../../core/timeline';
import type { OklchColor } from '../../core/model';
import type { TonnetzDeformation, TonnetzShape } from '../../core/geometry';

export type {
  TonnetzAxis,
  TonnetzDeformation,
  TonnetzShape,
} from '../../core/geometry';

export const SHORTCUT_COMMAND_IDS = [
  'save-project',
  'save-project-as',
  'open-file',
  'delete-selection',
  'select-all',
  'undo',
  'redo',
  'toggle-playback',
  'toggle-recording',
  'toggle-loop',
  'toggle-metronome',
  'toggle-snap',
  'seek-previous-grid',
  'seek-next-grid',
  'head-start',
  'head-end',
  'head-previous-bar',
  'head-next-bar',
  'fit-song',
  'toggle-edit-track-mute',
  'toggle-edit-track-solo',
  'previous-edit-track',
  'next-edit-track',
  'transpose-up',
  'transpose-down',
  'transpose-octave-up',
  'transpose-octave-down',
  'move-selection-left',
  'move-selection-right',
  'shorten-selection',
  'lengthen-selection',
  'velocity-up',
  'velocity-down',
  'velocity-up-fine',
  'velocity-down-fine',
  'quantize-selection',
  'split-at-head',
  'join-selection',
  'move-selection-to-edit-track',
  'copy',
  'cut',
  'paste',
  'duplicate',
  'cancel',
] as const;

export const MODIFIER_KEYS = ['ctrl', 'shift', 'alt', 'meta'] as const;
export const POINTER_BUTTONS = ['left', 'middle', 'right'] as const;
export const BUTTON_TRIGGER_KINDS = ['click', 'double-click', 'drag'] as const;
export const POINTER_CONTEXTS = [
  'roll-empty',
  'note-body',
  'note-left-edge',
  'note-right-edge',
  'velocity-tip',
  'velocity-background',
  'timeline-lane',
  'time-marker',
  'bar-row',
  'loop-edge',
  'keyboard',
  'tonnetz-node',
  'track-row',
  'track-visibility',
  'track-solo',
  'active-gesture',
] as const;
export const POINTER_TRIGGER_KINDS = [
  ...BUTTON_TRIGGER_KINDS,
  'press',
] as const;
export const WHEEL_SOURCES = ['x', 'y', 'y-or-x', 'xy'] as const;
export const POINTER_SIMPLE_ACTION_KINDS = [
  'input-note',
  'clear-selection',
  'marquee',
  'move-note',
  'resize-left',
  'resize-right',
  'delete-note',
  'velocity-drag',
  'velocity-curve',
  'head-scrub',
  'edit-timeline-point',
  'time-range',
  'loop-range',
  'loop-clear',
  'menu',
  'cancel',
  'select-track',
  'rename-track',
  'reorder-track',
  'toggle-track-visibility',
  'toggle-track-solo',
  'solo-track',
  'show-only-track',
] as const;
export const POINTER_SELECTION_OPERATIONS = [
  'replace',
  'add',
  'remove',
  'toggle',
] as const;
export const POINTER_PAN_AXES = [
  'time',
  'pitch',
  'both',
  'tonnetz-x',
  'tonnetz-both',
] as const;
export const POINTER_ZOOM_AXES = ['time', 'pitch'] as const;
export const POINTER_INPUT_AXES = ['x', 'y'] as const;
export const GESTURE_MODIFIER_SCOPES = [
  'input',
  'move',
  'resize',
  'marquee',
  'time-range',
] as const;
export const GESTURE_MODIFIER_AXES = [
  'free',
  'time',
  'pitch',
  'dominant',
  'initial',
] as const;
export const GESTURE_MODIFIER_SNAP_VALUES = ['on', 'off', 'toggle'] as const;
export const POINTER_CLICK_LENGTH_SOURCES = [
  'input',
  'resize',
  'selection',
] as const;
export const POINTER_INPUT_PITCHES = ['start', 'end'] as const;
export const POINTER_INPUT_START_SNAPS = ['floor', 'nearest'] as const;
export const POINTER_INPUT_DIRECTIONS = ['forward', 'both'] as const;
export const POINTER_INPUT_VELOCITY_MODES = ['fixed', 'remember'] as const;
export const POINTER_EDIT_SNAP_POLICIES = ['relative', 'absolute'] as const;
export const POINTER_RESIZE_CROSSING_POLICIES = ['stop', 'reverse'] as const;
export const POINTER_SELECTION_HITS = [
  'intersect',
  'contain',
  'onset',
] as const;
export const POINTER_SELECTED_NOTE_CLICKS = ['collapse', 'preserve'] as const;
export const POINTER_AFTER_INPUT_SELECTIONS = [
  'replace',
  'add',
  'preserve',
] as const;
export const POINTER_RESIZE_MINIMUMS = ['individual', 'group'] as const;
export const POINTER_OVERLAP_POLICIES = [
  'preserve',
  'truncate-earlier',
  'replace-existing',
] as const;
export const POINTER_HEAD_AFTER_EDIT_POLICIES = [
  'position',
  'nearest-grid',
  'preserve',
] as const;
export const POINTER_TIME_ZOOM_ANCHORS = [
  'pointer',
  'edit-head',
  'center',
] as const;
export const POINTER_PITCH_ZOOM_ANCHORS = ['pointer', 'center'] as const;
export const POINTER_FOLLOW_RESUME_POLICIES = [
  'operation',
  'stop',
  'manual',
] as const;

export type PointerSimpleActionKind =
  (typeof POINTER_SIMPLE_ACTION_KINDS)[number];
export type PointerSelectionOperation =
  (typeof POINTER_SELECTION_OPERATIONS)[number];
export type PointerPanAxis = (typeof POINTER_PAN_AXES)[number];
export type PointerZoomAxis = (typeof POINTER_ZOOM_AXES)[number];
export type PointerInputAxis = (typeof POINTER_INPUT_AXES)[number];
export type PointerTriggerKind = (typeof POINTER_TRIGGER_KINDS)[number];
export type WheelSource = (typeof WHEEL_SOURCES)[number];
export type GestureModifierAxis = (typeof GESTURE_MODIFIER_AXES)[number];
export type GestureModifierSnapValue =
  (typeof GESTURE_MODIFIER_SNAP_VALUES)[number];
export type PointerClickLengthSource =
  (typeof POINTER_CLICK_LENGTH_SOURCES)[number];
export type PointerInputPitch = (typeof POINTER_INPUT_PITCHES)[number];
export type PointerInputStartSnap = (typeof POINTER_INPUT_START_SNAPS)[number];
export type PointerInputDirection = (typeof POINTER_INPUT_DIRECTIONS)[number];
export type PointerInputVelocityMode =
  (typeof POINTER_INPUT_VELOCITY_MODES)[number];
export type PointerEditSnapPolicy = (typeof POINTER_EDIT_SNAP_POLICIES)[number];
export type PointerResizeCrossingPolicy =
  (typeof POINTER_RESIZE_CROSSING_POLICIES)[number];
export type PointerSelectionHit = (typeof POINTER_SELECTION_HITS)[number];
export type PointerSelectedNoteClick =
  (typeof POINTER_SELECTED_NOTE_CLICKS)[number];
export type PointerAfterInputSelection =
  (typeof POINTER_AFTER_INPUT_SELECTIONS)[number];
export type PointerResizeMinimum = (typeof POINTER_RESIZE_MINIMUMS)[number];
export type PointerOverlapPolicy = (typeof POINTER_OVERLAP_POLICIES)[number];
export type PointerHeadAfterEdit =
  (typeof POINTER_HEAD_AFTER_EDIT_POLICIES)[number];
export type PointerTimeZoomAnchor = (typeof POINTER_TIME_ZOOM_ANCHORS)[number];
export type PointerPitchZoomAnchor =
  (typeof POINTER_PITCH_ZOOM_ANCHORS)[number];
export type PointerFollowResumePolicy =
  (typeof POINTER_FOLLOW_RESUME_POLICIES)[number];

export type HeadAfterInsert = 'drag-start' | 'drag-end';

export const SOUND_OUTPUTS = ['built-in', 'soundfont', 'midi-device'] as const;
export type SoundOutput = (typeof SOUND_OUTPUTS)[number];

export type SoundPreferences = Readonly<{
  output: SoundOutput;
  soundFontName: string | null;
  outputLatencyMs: number;
  outputDeviceName: string | null;
  recordingLatencyMs: number;
}>;

export type TonnetzDisplayPreferences = Readonly<{
  nodeSize: number;
  pitchClassGlow: boolean;
  ringWidthRatio: number;
  labelFontRatio: number;
  labelMinFontPx: number;
}>;

export const LATENCY_COMPENSATION_MS_MAX = 1000;
export const TONNETZ_RING_WIDTH_RATIO_MAX = 0.5;

export const TONNETZ_SHAPE_PRESET_IDS = [
  'orthogonal',
  'triangular',
  'wicki-hayden',
  'wicki-hayden-vertical',
  'janko',
] as const;
export type TonnetzShapePresetId = (typeof TONNETZ_SHAPE_PRESET_IDS)[number];
export type TonnetzShapePresets = Readonly<
  Record<TonnetzShapePresetId, TonnetzShape>
>;

export const TONNETZ_SHAPE_MAX_EXTRA_EDGES = 12;

export type ViewConfig = Readonly<{
  tonnetzRingGapRatio: number;
  tonnetzNodeBorderWidthRatio: number;
  tonnetzEdgeWidthRatio: number;
  velocityTipHandlePx: number;
  velocityLaneTopMarginPx: number;
  velocityLaneValueLines: readonly number[];
  layoutSplitterHitPx: number;
  loopEdgeHitPx: number;
  rulerBarRowHeightPx: number;
  rulerLaneHeightPx: number;
  rulerLabelFontPx: number;
  rulerLabelPaddingPx: number;
  minimizedAreaSizePx: number;
  trackPanelMinWidthPx: number;
  tonnetzMinWidthPx: number;
  keyboardMinWidthPx: number;
  keyboardMaxWidthPx: number;
  rollMinWidthPx: number;
  velocityLaneMinHeightPx: number;
  rollMinHeightPx: number;
  layoutKeyboardStepPx: number;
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

export type ShortcutCommand = (typeof SHORTCUT_COMMAND_IDS)[number];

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
  barNavigationFromPlaybackHead: boolean;
  seekPlaybackOnHeadMove: boolean;
  playFromInsertedNotes: boolean;
  metronomeEnabled: boolean;
  pasteToSourceTrack: boolean;
  velocityLaneVisible: boolean;
  velocityLaneMinimized: boolean;
}>;

export type LayoutSizeKey =
  | 'trackPanelWidthPx'
  | 'tonnetzWidthPx'
  | 'keyboardWidthPx'
  | 'velocityLaneHeightPx';

export type LayoutFlagKey =
  | 'trackPanelVisible'
  | 'trackPanelMinimized'
  | 'tonnetzVisible'
  | 'tonnetzMinimized'
  | 'keyboardVisible'
  | 'keyboardMinimized'
  | 'tonnetzSpelledLabels'
  | 'tempoLaneVisible'
  | 'meterLaneVisible'
  | 'scaleLaneVisible';

export type LayoutPreferences = Readonly<
  Record<LayoutSizeKey, number> &
    Record<LayoutFlagKey, boolean> &
    Readonly<{ tonnetzFifthsStart: number }>
>;

export type ModifierKey = (typeof MODIFIER_KEYS)[number];
export type PointerButton = (typeof POINTER_BUTTONS)[number];
const POINTER_BUTTON_MASKS: Readonly<Record<PointerButton, number>> =
  Object.freeze({ left: 1, right: 2, middle: 4 });

export function pointerButtonMask(button: PointerButton): number {
  return POINTER_BUTTON_MASKS[button];
}

export type PointerContext = (typeof POINTER_CONTEXTS)[number];
export type ButtonPointerTrigger = Readonly<{
  kind: (typeof BUTTON_TRIGGER_KINDS)[number];
  button: PointerButton;
}>;
export type WheelPointerTrigger = Readonly<{
  kind: 'wheel';
  source: WheelSource;
}>;
export type PressPointerTrigger = Readonly<{
  kind: 'press';
  button: PointerButton;
}>;
export type PointerTrigger =
  ButtonPointerTrigger | WheelPointerTrigger | PressPointerTrigger;
export type ButtonPointerAction =
  | Readonly<{ kind: Exclude<PointerSimpleActionKind, 'cancel'> }>
  | Readonly<{
      kind: 'select';
      operation: PointerSelectionOperation;
    }>
  | Readonly<{
      kind: 'pan';
      axis: PointerPanAxis;
    }>
  | Readonly<{
      kind: 'zoom';
      axis: PointerZoomAxis;
      inputAxis: PointerInputAxis;
    }>
  | Readonly<{ kind: 'command'; command: ShortcutCommand }>;
export type WheelPointerAction =
  | Readonly<{
      kind: 'pan';
      axis: PointerPanAxis;
    }>
  | Readonly<{
      kind: 'zoom';
      axis: PointerZoomAxis;
    }>
  | Readonly<{ kind: 'velocity-wheel'; fine: boolean }>;
export type CancelPointerAction = Readonly<{ kind: 'cancel' }>;
export type PointerAction =
  ButtonPointerAction | WheelPointerAction | CancelPointerAction;
type PointerBindingBase = Readonly<{
  contexts: readonly PointerContext[];
  modifiers: readonly ModifierKey[];
  key?: string;
  exact?: boolean;
}>;
export type ButtonPointerBinding = PointerBindingBase &
  Readonly<{ trigger: ButtonPointerTrigger; action: ButtonPointerAction }>;
export type WheelPointerBinding = PointerBindingBase &
  Readonly<{ trigger: WheelPointerTrigger; action: WheelPointerAction }>;
export type CancelPointerBinding = PointerBindingBase &
  Readonly<{ trigger: PressPointerTrigger; action: CancelPointerAction }>;
export type PointerBinding =
  ButtonPointerBinding | WheelPointerBinding | CancelPointerBinding;
export type PointerTriggerAction = PointerBinding extends infer Binding
  ? Binding extends PointerBinding
    ? Readonly<{
        trigger: Binding['trigger'];
        action: Binding['action'];
      }>
    : never
  : never;
export type EditablePointerContext = Exclude<PointerContext, 'active-gesture'>;

export function isButtonPointerInput<
  T extends Readonly<{ trigger: PointerTrigger }>,
>(value: T): value is Extract<T, Readonly<{ trigger: ButtonPointerTrigger }>> {
  return (
    value.trigger.kind === 'click' ||
    value.trigger.kind === 'double-click' ||
    value.trigger.kind === 'drag'
  );
}

export type GestureModifierScope = (typeof GESTURE_MODIFIER_SCOPES)[number];
export type GestureModifierEffect =
  | Readonly<{ kind: 'duplicate' }>
  | Readonly<{
      kind: 'axis';
      value: GestureModifierAxis;
    }>
  | Readonly<{
      kind: 'snap';
      value: GestureModifierSnapValue;
    }>
  | Readonly<{
      kind: 'selection';
      operation: PointerSelectionOperation;
    }>;
export const GESTURE_EFFECT_SCOPES = {
  duplicate: ['move'],
  axis: ['move'],
  snap: ['input', 'move', 'resize'],
  selection: ['marquee', 'time-range'],
} as const satisfies Readonly<
  Record<GestureModifierEffect['kind'], readonly GestureModifierScope[]>
>;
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
  | Readonly<{
      kind: 'remember';
      from: PointerClickLengthSource;
    }>;
export type PointerClickLengthVariants = Readonly<{
  [K in PointerClickLength['kind']]: Extract<PointerClickLength, { kind: K }>;
}>;
export type PointerEditingPreferences = Readonly<{
  inputPitch: PointerInputPitch;
  inputStartSnap: PointerInputStartSnap;
  clickLength: PointerClickLength;
  inputDirection: PointerInputDirection;
  inputVelocityMode: PointerInputVelocityMode;
  inputVelocity: number;
  moveSnap: PointerEditSnapPolicy;
  resizeSnap: PointerEditSnapPolicy;
  singleNoteResizeCrossing: PointerResizeCrossingPolicy;
  resizeLeftEnabled: boolean;
  noteEdgeHandlePx: number;
  moveAxis: GestureModifierAxis;
  selectionHit: PointerSelectionHit;
  selectedNoteClick: PointerSelectedNoteClick;
  afterInputSelection: PointerAfterInputSelection;
  resizeMinimum: PointerResizeMinimum;
  overlap: PointerOverlapPolicy;
  headAfterEdit: PointerHeadAfterEdit;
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
  timeZoomAnchor: PointerTimeZoomAnchor;
  pitchZoomAnchor: PointerPitchZoomAnchor;
  autoScroll: Readonly<{
    input: boolean;
    move: boolean;
    resize: boolean;
    marquee: boolean;
    timeRange: boolean;
    marginPx: number;
    maxSpeedPxPerFrame: number;
  }>;
  followResume: PointerFollowResumePolicy;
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
  layout: LayoutPreferences;
  tonnetzShape: TonnetzShape;
  tonnetzDisplay: TonnetzDisplayPreferences;
  tonnetzDeformation: TonnetzDeformation;
  sound: SoundPreferences;
}>;

export type ConfigIssue = Readonly<{
  path: string;
  code:
    | 'InvalidConfig'
    | 'InvalidValue'
    | 'UnknownVersion'
    | 'UnknownKey'
    | 'ConflictingKey'
    | 'ConflictingPointerBinding';
  message: string;
}>;

export type ConfigResolution = Readonly<{
  config: AppConfig;
  diagnostics: readonly ConfigIssue[];
}>;

export type ConfigPatch = Readonly<{
  tonnetzShape?: Partial<TonnetzShape>;
  tonnetzDisplay?: Partial<TonnetzDisplayPreferences>;
  tonnetzDeformation?: Partial<TonnetzDeformation>;
  sound?: Partial<SoundPreferences>;
  preferences?: Partial<UserPreferences>;
  keymap?: Partial<Keymap>;
  appearance?: AppearancePatch;
  layout?: Partial<LayoutPreferences>;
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
  previousBarHeadThresholdMs: number;
}>;

export type AudioConfig = Readonly<{
  waveform: 'sine' | 'square' | 'sawtooth' | 'triangle';
  volume: number;
  attackSeconds: number;
  releaseSeconds: number;
  safetySeconds: number;
  minEnvelopeSeconds: number;
  voiceGain: number;
  limiter: Readonly<{
    thresholdDb: number;
    kneeDb: number;
    ratio: number;
    attackSeconds: number;
    releaseSeconds: number;
  }>;
  auditionMinSeconds: number;
  auditionMaxSeconds: number;
  scheduleAheadSeconds: number;
  midiScheduleAheadSeconds: number;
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
  | 'recording'
  | 'warning'
  | 'dialogBackdrop';
export type ThemeColors = Readonly<Record<ThemeColorToken, OklchValue>>;

export type ScaleBaseColors = Readonly<{
  inScale: OklchValue;
  outsideScale: OklchValue;
}>;
export type KeyBaseColors = Readonly<{
  white: ScaleBaseColors;
  black: ScaleBaseColors;
}>;
export type PartColors = Readonly<{
  keyboard: KeyBaseColors;
  tonnetz: KeyBaseColors;
  background: ScaleBaseColors;
  notes: OklchValue;
  glow: OklchValue;
}>;
export type DeepPartial<T> = T extends OklchValue
  ? T
  : T extends object
    ? { readonly [K in keyof T]?: DeepPartial<T[K]> }
    : T;

export type GlowOpacity = Readonly<{
  preview: number;
  active: number;
  selected: number;
}>;

export type ThemeConfig = Readonly<{
  colors: ThemeColors;
  partColors: PartColors;
  trackPalette: TrackPalette;
  selectedEmphasisRatio: number;
  labelLightnessThreshold: number;
}>;

export type ThemeOverrides = Readonly<{
  colors?: Partial<ThemeColors>;
  partColors?: DeepPartial<PartColors>;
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
export type ColorStylePreferences<
  Source extends NoteSoundColorSource,
  Base,
> = Readonly<{
  baseSource: BaseColorSource;
  customBaseColor: Base;
  baseIntensity: number;
  soundSource: Source;
  soundIntensity: number;
  outsideScale: ScaleColorAdjustment;
  opacity: number;
}>;
export type SurfaceColorPreferences<
  Source extends SurfaceSoundColorSource,
  Base,
> = ColorStylePreferences<Source, Base> &
  Readonly<{ blackKey: BlackKeyColorAdjustment }>;
export type NoteColorPreferences = ColorStylePreferences<
  NoteSoundColorSource,
  OklchValue
> &
  Readonly<{
    velocity: VelocityPreferences;
    previewOpacity: number;
    selectionMixRatio: number;
  }>;
export type GlowColorPreferences = ColorStylePreferences<
  NoteSoundColorSource,
  OklchValue
> &
  Readonly<{
    velocity: VelocityPreferences;
    surfaceOpacity: GlowOpacity;
    backgroundOpacity: GlowOpacity;
  }>;
export type AppearancePreferences = Readonly<{
  themePreset: ThemePreset;
  themeOverrides: ThemeOverrides;
  pitchClassColors: PitchClassPalette;
  keyboard: SurfaceColorPreferences<SurfaceSoundColorSource, KeyBaseColors>;
  tonnetz: SurfaceColorPreferences<SurfaceSoundColorSource, KeyBaseColors>;
  background: ColorStylePreferences<SurfaceSoundColorSource, ScaleBaseColors>;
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

export type ColorStylePatch<
  Source extends NoteSoundColorSource,
  Base,
> = Readonly<{
  baseSource?: BaseColorSource;
  customBaseColor?: Base;
  baseIntensity?: number;
  soundSource?: Source;
  soundIntensity?: number;
  outsideScale?: Readonly<Partial<ScaleColorAdjustment>>;
  opacity?: number;
}>;
export type NoteColorPatch = ColorStylePatch<NoteSoundColorSource, OklchValue> &
  Readonly<{
    velocity?: Readonly<Partial<VelocityPreferences>>;
    previewOpacity?: number;
    selectionMixRatio?: number;
  }>;
export type GlowColorPatch = ColorStylePatch<NoteSoundColorSource, OklchValue> &
  Readonly<{
    velocity?: Readonly<Partial<VelocityPreferences>>;
    surfaceOpacity?: Readonly<Partial<GlowOpacity>>;
    backgroundOpacity?: Readonly<Partial<GlowOpacity>>;
  }>;
export type AppearancePatch = Readonly<{
  themePreset?: ThemePreset;
  themeOverrides?: ThemeOverrides;
  pitchClassColors?: PitchClassPalette;
  keyboard?: SurfaceColorPatch<
    SurfaceSoundColorSource,
    DeepPartial<KeyBaseColors>
  >;
  tonnetz?: SurfaceColorPatch<
    SurfaceSoundColorSource,
    DeepPartial<KeyBaseColors>
  >;
  background?: ColorStylePatch<
    SurfaceSoundColorSource,
    DeepPartial<ScaleBaseColors>
  >;
  notes?: NoteColorPatch;
  glow?: GlowColorPatch;
}>;
export type SurfaceColorPatch<
  Source extends SurfaceSoundColorSource,
  Base,
> = ColorStylePatch<Source, Base> &
  Readonly<{
    blackKey?: Readonly<Partial<BlackKeyColorAdjustment>>;
  }>;

export type ThemePresets = Readonly<Record<ThemePreset, ThemeConfig>>;
export type ResolvedAppearance = Readonly<{
  themePreset: ThemePreset;
  themeOverrides: ThemeOverrides;
  theme: ThemeConfig;
  pitchClassColors: PitchClassPalette;
  keyboard: SurfaceColorPreferences<SurfaceSoundColorSource, KeyBaseColors>;
  tonnetz: SurfaceColorPreferences<SurfaceSoundColorSource, KeyBaseColors>;
  background: ColorStylePreferences<SurfaceSoundColorSource, ScaleBaseColors>;
  notes: NoteColorPreferences;
  glow: GlowColorPreferences;
  baseColors: PartColors;
}>;

export type SurfaceStyleInput = Readonly<{
  colorIndex: number | null;
  inScale: boolean | null;
  keyShape?: 'white' | 'black' | null;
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
  colorIndex: number | null;
  inScale: boolean | null;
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
  colorIndex: number | null;
  inScale: boolean | null;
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
  code: 'InvalidColorIndex' | 'InvalidColor' | 'InvalidStyleInput';
  message: string;
}>;
