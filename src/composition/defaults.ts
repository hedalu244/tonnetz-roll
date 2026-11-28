import type {
  MeterPoint,
  MusicalSpace,
  PythagoreanMonzo,
  Project,
  ScaleDefinition,
  TrackId,
} from '../core/model';
import type { TimelineDefaults } from '../core/timeline';
import { microsecondsPerQuarterFromBpm } from '../core/timeline';
import { MIDI_NOTE_MAX, nextTrackColor, validateProject } from '../core/model';
import {
  MODIFIER_KEYS,
  TONNETZ_RING_WIDTH_RATIO_MAX,
} from '../application/config';
import type {
  TonnetzAxis,
  TonnetzDeformation,
  TonnetzShape,
} from '../core/geometry';
import {
  buildPitchSystem,
  type PitchSystem,
  type PitchSystemDefinition,
} from '../core/pitch';
import type { MidiPitchReference } from '../core/midi';
import type { EditorSession } from '../application/editor';
import type {
  AppConfig,
  ButtonPointerAction,
  ButtonPointerBinding,
  ButtonPointerTrigger,
  CancelPointerBinding,
  GestureModifierBinding,
  MousePreferences,
  PointerBinding,
  PointerContext,
  ModifierKey,
  PointerButton,
  WheelPointerAction,
  WheelPointerBinding,
  WheelSource,
  AudioConfig,
  HeadAfterInsert,
  InteractionConfig,
  Keymap,
  LayoutPreferences,
  PointerClickLengthVariants,
  OklchValue,
  PitchClassPalette,
  PitchClassPreset,
  PitchClassPresetParams,
  SoundPreferences,
  AppearancePreferences,
  AppearanceProfile,
  AppearanceProfiles,
  ColorModulation,
  ScaleColorAdjustment,
  ThemeColors,
  ThemeColorToken,
  ThemePresets,
  ThemeConfig,
  TonnetzShapePresets,
  TrackPalette,
  ViewConfig,
} from '../application/config';
import type { GridSpec } from '../core/timeline';

const DEFAULT_PPQ = 960 satisfies number;
export const DEMO_SONG = Object.freeze({
  path: 'demo/salut-d-amour.mid',
  fileName: "Salut d'Amour.mid",
} as const);
export const DEFAULT_SOUND_PREFERENCES: SoundPreferences = Object.freeze({
  output: 'built-in',
  soundFontName: null,
  outputLatencyMs: 0,
  outputDeviceName: null,
  recordingLatencyMs: 0,
});

const DEFAULT_TEMPO_BPM = 120 satisfies number;
const DEFAULT_MIN_TEMPO_BPM = 20 satisfies number;
const DEFAULT_MAX_TEMPO_BPM = 300 satisfies number;
const DEFAULT_MAX_METER_NUMERATOR = 32 satisfies number;
const DEFAULT_METER_DENOMINATORS = Object.freeze([1, 2, 4, 8, 16, 32] as const);
const DEFAULT_METER = Object.freeze({
  numerator: 4,
  denominator: 4,
} as const satisfies Omit<MeterPoint, 'at'>);
const DEFAULT_SCALE: ScaleDefinition = Object.freeze({
  fifths: 0,
  mode: 'major',
});

export function createDefaultTimelineDefaults(): TimelineDefaults {
  return Object.freeze({
    tempo: Object.freeze({
      microsecondsPerQuarter: microsecondsPerQuarterFromBpm(DEFAULT_TEMPO_BPM),
    }),
    meter: Object.freeze({ ...DEFAULT_METER }),
    scale: DEFAULT_SCALE,
  });
}
const DEFAULT_ORIGIN_MIDI_NOTE = 60 satisfies number;
const DEFAULT_GENERATOR_STEPS = Object.freeze([
  12, 19,
] as const satisfies readonly [number, number]);
const DEFAULT_GRID = Object.freeze({
  noteQuarters: 0.25,
  kind: 'straight',
  swing: 2 / 3,
} as const satisfies GridSpec);
const MIN_NOTE_DURATION_TICKS = 1 satisfies number;
const DEFAULT_VELOCITY = 96 as const satisfies number;
const DEFAULT_HEAD_AFTER_INSERT = 'drag-start' satisfies HeadAfterInsert;
const DEFAULT_SNAP_ENABLED = true satisfies boolean;
const DEFAULT_FOLLOW_PLAYBACK = true satisfies boolean;
const DEFAULT_BAR_NAVIGATION_FROM_PLAYBACK_HEAD = false satisfies boolean;
const DEFAULT_SEEK_PLAYBACK_ON_HEAD_MOVE = false satisfies boolean;
const DEFAULT_PLAY_FROM_INSERTED_NOTES = false satisfies boolean;
const DEFAULT_LOOP_ENABLED = false satisfies boolean;
const DEFAULT_METRONOME_ENABLED = false satisfies boolean;
export const DEFAULT_PASTE_TO_SOURCE_TRACK = false satisfies boolean;
const DEFAULT_VELOCITY_LANE_VISIBLE = true satisfies boolean;
const DEFAULT_VELOCITY_LANE_MINIMIZED = true satisfies boolean;
const DEFAULT_VELOCITY_LANE_HEIGHT_PX = 96 satisfies number;
const DEFAULT_VELOCITY_KEY_STEP = 10 satisfies number;
const DEFAULT_DRAG_THRESHOLD_PX = 4 satisfies number;
const DEFAULT_PREVIOUS_BAR_HEAD_THRESHOLD_MS = 500 satisfies number;
const DEFAULT_PITCH_ROW_HEIGHT_PX = 16 satisfies number;
const MIN_PITCH_ROW_HEIGHT_PX = 6 satisfies number;
const MAX_PITCH_ROW_HEIGHT_PX = 40 satisfies number;
const DEFAULT_PIXELS_PER_QUARTER = 120 satisfies number;
const DEFAULT_AUDIO_WAVEFORM = 'triangle' satisfies AudioConfig['waveform'];
const DEFAULT_AUDIO_VOLUME = 0.2 satisfies number;
const DEFAULT_AUDIO_ATTACK_SECONDS = 0.01 satisfies number;
const DEFAULT_AUDIO_RELEASE_SECONDS = 0.05 satisfies number;
const DEFAULT_AUDIO_SAFETY_SECONDS = 0.01 satisfies number;
const DEFAULT_AUDIO_MIN_ENVELOPE_SECONDS = 0.005 satisfies number;
const DEFAULT_AUDIO_VOICE_GAIN = 0.125 satisfies number;
const DEFAULT_AUDIO_LIMITER_THRESHOLD_DB = -1 satisfies number;
const DEFAULT_AUDIO_LIMITER_KNEE_DB = 0 satisfies number;
const DEFAULT_AUDIO_LIMITER_RATIO = 20 satisfies number;
const DEFAULT_AUDIO_LIMITER_ATTACK_SECONDS = 0.003 satisfies number;
const DEFAULT_AUDIO_LIMITER_RELEASE_SECONDS = 0.25 satisfies number;
export const DEFAULT_AUDITION_MIN_SECONDS = 0.3 satisfies number;
export const DEFAULT_AUDITION_MAX_SECONDS = 60 satisfies number;
const DEFAULT_SCHEDULE_AHEAD_SECONDS = 0.5 satisfies number;
const DEFAULT_MIDI_SCHEDULE_AHEAD_SECONDS = 0.05 satisfies number;
const DEFAULT_SCHEDULER_INTERVAL_MS = 25 satisfies number;
export const DEFAULT_AUTOSAVE_DELAY_MS = 3000 satisfies number;
export const DEFAULT_SOUNDFONT_LOAD_TIMEOUT_MS = 30000 satisfies number;
const DEFAULT_PLAYBACK_START_LEAD_SECONDS = 0.05 satisfies number;
const DEFAULT_METRONOME_BAR_HZ = 1760 satisfies number;
const DEFAULT_METRONOME_BEAT_HZ = 880 satisfies number;
const DEFAULT_METRONOME_CLICK_SECONDS = 0.03 satisfies number;
const DEFAULT_METRONOME_VELOCITY = 100 satisfies number;
const DEFAULT_TONNETZ_RING_GAP_RATIO = (1 / 14) satisfies number;
const DEFAULT_TONNETZ_NODE_BORDER_WIDTH_RATIO = (1 / 28) satisfies number;
const DEFAULT_TONNETZ_EDGE_WIDTH_RATIO = (1 / 28) satisfies number;
const DEFAULT_TONNETZ_LABEL_FONT_RATIO = (13 / 28) satisfies number;
const DEFAULT_TONNETZ_LABEL_MIN_FONT_PX = 9 satisfies number;
export const DEFAULT_NOTE_EDGE_HANDLE_PX = 6 satisfies number;
const DEFAULT_VELOCITY_TIP_HANDLE_PX = 6 satisfies number;
const DEFAULT_LAYOUT_SPLITTER_HIT_PX = 6 satisfies number;
// 127の先端の当たり判定を、境界の当たり幅のレーン側の半分と重ねないため。
const DEFAULT_VELOCITY_LANE_TOP_MARGIN_PX =
  DEFAULT_VELOCITY_TIP_HANDLE_PX + DEFAULT_LAYOUT_SPLITTER_HIT_PX / 2;
// 127を値の領域の上端にして、値の領域をほぼ4等分するため。
const DEFAULT_VELOCITY_LANE_VALUE_LINES = Object.freeze([
  31, 63, 95, 127,
] as const satisfies readonly number[]);
const DEFAULT_TONNETZ_WIDTH_PX = 440 satisfies number;
const DEFAULT_KEYBOARD_WIDTH_PX = 96 satisfies number;
// 鍵盤を広げても見える情報は増えないため。
const DEFAULT_KEYBOARD_MAX_WIDTH_RATIO = 1.5 satisfies number;
const DEFAULT_KEYBOARD_MAX_WIDTH_PX = (DEFAULT_KEYBOARD_WIDTH_PX *
  DEFAULT_KEYBOARD_MAX_WIDTH_RATIO) satisfies number;
const DEFAULT_RULER_BAR_ROW_HEIGHT_PX = 24 satisfies number;
const DEFAULT_RULER_LANE_HEIGHT_PX = 16 satisfies number;
const DEFAULT_RULER_LABEL_FONT_PX = 12 satisfies number;
const DEFAULT_RULER_LABEL_PADDING_PX = 3 satisfies number;
const DEFAULT_MINIMIZED_AREA_SIZE_PX = 24 satisfies number;
const DEFAULT_TRACK_PANEL_WIDTH_PX = 200 satisfies number;
const DEFAULT_TRACK_PANEL_MIN_WIDTH_PX = 160 satisfies number;
const DEFAULT_TONNETZ_MIN_WIDTH_PX = 120 satisfies number;
const DEFAULT_KEYBOARD_MIN_WIDTH_PX = 48 satisfies number;
const DEFAULT_ROLL_MIN_WIDTH_PX = 160 satisfies number;
const DEFAULT_VELOCITY_LANE_MIN_HEIGHT_PX = 48 satisfies number;
const DEFAULT_ROLL_MIN_HEIGHT_PX = 96 satisfies number;
const DEFAULT_LAYOUT_KEYBOARD_STEP_PX = 16 satisfies number;
const DEFAULT_TONNETZ_FIFTHS_START = -1 satisfies number;
const DEFAULT_SCROLLBAR_SIZE_PX = 12 satisfies number;
const DEFAULT_MIN_GRID_LINE_SPACING_PX = 10 satisfies number;
const DEFAULT_MIN_BAR_LABEL_SPACING_PX = 40 satisfies number;
const DEFAULT_MIN_PIXELS_PER_QUARTER = 10 satisfies number;
const DEFAULT_MAX_PIXELS_PER_QUARTER = 1000 satisfies number;
const DEFAULT_ZOOM_BUTTON_FACTOR = 1.25 satisfies number;
const DEFAULT_ZOOM_WHEEL_BASE = 1.2 satisfies number;
const DEFAULT_ZOOM_WHEEL_DELTA = 100 satisfies number;
const DEFAULT_VELOCITY_WHEEL_STEP_PX = DEFAULT_ZOOM_WHEEL_DELTA;
export const DEFAULT_WHEEL_LINE_PX = 16 satisfies number;
const DEFAULT_PLAY_HEAD_PAGE_RATIO = 0.1 satisfies number;
const DEFAULT_MOUSE_AUTO_SCROLL_MARGIN_PX = 24 satisfies number;
const DEFAULT_MOUSE_AUTO_SCROLL_MAX_SPEED_PX_PER_FRAME = 16 satisfies number;

export function createDefaultKeymap(): Keymap {
  const chord = (
    key: string,
    modifiers: Partial<Omit<Keymap[keyof Keymap][number], 'key'>> = {},
  ): Keymap[keyof Keymap][number] =>
    Object.freeze({
      key,
      ctrl: modifiers.ctrl ?? false,
      shift: modifiers.shift ?? false,
      alt: modifiers.alt ?? false,
      meta: modifiers.meta ?? false,
    });

  return Object.freeze({
    'save-project': Object.freeze([
      chord('s', { ctrl: true }),
      chord('s', { meta: true }),
    ]),
    'save-project-as': Object.freeze([
      chord('s', { ctrl: true, shift: true }),
      chord('s', { meta: true, shift: true }),
    ]),
    'open-file': Object.freeze([
      chord('o', { ctrl: true }),
      chord('o', { meta: true }),
    ]),
    'delete-selection': Object.freeze([chord('Delete'), chord('Backspace')]),
    'select-all': Object.freeze([
      chord('a', { ctrl: true }),
      chord('a', { meta: true }),
    ]),
    undo: Object.freeze([
      chord('z', { ctrl: true }),
      chord('z', { meta: true }),
    ]),
    redo: Object.freeze([
      chord('z', { ctrl: true, shift: true }),
      chord('y', { ctrl: true }),
      chord('z', { meta: true, shift: true }),
    ]),
    'toggle-playback': Object.freeze([chord('Space')]),
    'toggle-recording': Object.freeze([chord('r')]),
    'toggle-loop': Object.freeze([chord('l')]),
    'toggle-metronome': Object.freeze([chord('c')]),
    'toggle-snap': Object.freeze([chord('n')]),
    'seek-previous-grid': Object.freeze([chord('ArrowLeft')]),
    'seek-next-grid': Object.freeze([chord('ArrowRight')]),
    'head-start': Object.freeze([chord('Home')]),
    'head-end': Object.freeze([chord('End')]),
    'head-previous-bar': Object.freeze([chord('ArrowLeft', { ctrl: true })]),
    'head-next-bar': Object.freeze([chord('ArrowRight', { ctrl: true })]),
    'fit-song': Object.freeze([chord('f')]),
    'toggle-edit-track-mute': Object.freeze([chord('m')]),
    'toggle-edit-track-solo': Object.freeze([chord('s')]),
    'previous-edit-track': Object.freeze([chord('PageUp', { alt: true })]),
    'next-edit-track': Object.freeze([chord('PageDown', { alt: true })]),
    'transpose-up': Object.freeze([chord('ArrowUp')]),
    'transpose-down': Object.freeze([chord('ArrowDown')]),
    'transpose-octave-up': Object.freeze([chord('ArrowUp', { shift: true })]),
    'transpose-octave-down': Object.freeze([
      chord('ArrowDown', { shift: true }),
    ]),
    'move-selection-left': Object.freeze([
      chord('ArrowLeft', { shift: true }),
      chord('ArrowLeft', { meta: true, shift: true }),
    ]),
    'move-selection-right': Object.freeze([
      chord('ArrowRight', { shift: true }),
      chord('ArrowRight', { meta: true, shift: true }),
    ]),
    'shorten-selection': Object.freeze([
      chord('ArrowLeft', { ctrl: true, shift: true }),
      chord('ArrowLeft', { meta: true, ctrl: true, shift: true }),
    ]),
    'lengthen-selection': Object.freeze([
      chord('ArrowRight', { ctrl: true, shift: true }),
      chord('ArrowRight', { meta: true, ctrl: true, shift: true }),
    ]),
    'velocity-up': Object.freeze([
      chord('ArrowUp', { ctrl: true }),
      chord('ArrowUp', { meta: true }),
    ]),
    'velocity-down': Object.freeze([
      chord('ArrowDown', { ctrl: true }),
      chord('ArrowDown', { meta: true }),
    ]),
    'velocity-up-fine': Object.freeze([
      chord('ArrowUp', { ctrl: true, shift: true }),
      chord('ArrowUp', { meta: true, shift: true }),
    ]),
    'velocity-down-fine': Object.freeze([
      chord('ArrowDown', { ctrl: true, shift: true }),
      chord('ArrowDown', { meta: true, shift: true }),
    ]),
    'quantize-selection': Object.freeze([chord('q')]),
    'split-at-head': Object.freeze([
      chord('e', { ctrl: true }),
      chord('e', { meta: true }),
    ]),
    'join-selection': Object.freeze([
      chord('j', { ctrl: true }),
      chord('j', { meta: true }),
    ]),
    'move-selection-to-edit-track': Object.freeze([]),
    copy: Object.freeze([
      chord('c', { ctrl: true }),
      chord('c', { meta: true }),
    ]),
    cut: Object.freeze([
      chord('x', { ctrl: true }),
      chord('x', { meta: true }),
    ]),
    paste: Object.freeze([
      chord('v', { ctrl: true }),
      chord('v', { meta: true }),
    ]),
    duplicate: Object.freeze([
      chord('d', { ctrl: true }),
      chord('d', { meta: true }),
    ]),
    cancel: Object.freeze([chord('Escape')]),
  });
}

export function createDefaultInteractionConfig(): InteractionConfig {
  return Object.freeze({
    minDurationTicks: MIN_NOTE_DURATION_TICKS,
    velocityKeyStep: DEFAULT_VELOCITY_KEY_STEP,
    velocityWheelStepPx: DEFAULT_VELOCITY_WHEEL_STEP_PX,
    dragThresholdPx: DEFAULT_DRAG_THRESHOLD_PX,
    minTempoBpm: DEFAULT_MIN_TEMPO_BPM,
    maxTempoBpm: DEFAULT_MAX_TEMPO_BPM,
    maxMeterNumerator: DEFAULT_MAX_METER_NUMERATOR,
    meterDenominators: DEFAULT_METER_DENOMINATORS,
    previousBarHeadThresholdMs: DEFAULT_PREVIOUS_BAR_HEAD_THRESHOLD_MS,
  });
}

function oklch(l: number, c: number, h: number, alpha = 1): OklchValue {
  return Object.freeze({ l, c, h, alpha });
}

export const DEFAULT_PITCH_CLASS_COLORS: PitchClassPalette = Object.freeze([
  oklch(0.74, 0.18, 25),
  oklch(0.74, 0.18, 235),
  oklch(0.74, 0.18, 85),
  oklch(0.74, 0.18, 295),
  oklch(0.74, 0.18, 145),
  oklch(0.74, 0.18, 355),
  oklch(0.74, 0.18, 205),
  oklch(0.74, 0.18, 55),
  oklch(0.74, 0.18, 265),
  oklch(0.74, 0.18, 115),
  oklch(0.74, 0.18, 325),
  oklch(0.74, 0.18, 175),
]);

const DEFAULT_SCALE_OUTSIDE_LIGHTNESS_RATIO = 0.8 satisfies number;
const DEFAULT_BLACK_KEY_LIGHTNESS_RATIO = 0.45 satisfies number;
const DEFAULT_BACKGROUND_OUTSIDE_LIGHTNESS_RATIO = 0.9 satisfies number;
const DEFAULT_NOTE_SELECTION_MIX_RATIO = 0.4 satisfies number;
const DEFAULT_ANALYSIS_BACKGROUND_OPACITY = 0.12 satisfies number;
const DEFAULT_ANALYSIS_OUTSIDE_LIGHTNESS_RATIO = 0.7 satisfies number;
const DEFAULT_ANALYSIS_OUTSIDE_CHROMA_RATIO = 0.8 satisfies number;
export const DEFAULT_PITCH_CLASS_PRESET_PARAMS = Object.freeze({
  lightness: 0.75,
  chroma: 0.18,
  startHue: 30,
} satisfies PitchClassPresetParams);
export const DEFAULT_PITCH_CLASS_PRESET: PitchClassPreset = 'fifths-hues';
export const DEFAULT_APPEARANCE_UI_RANGES = Object.freeze({
  lightness: Object.freeze({ min: 0, max: 1, step: 0.01 }),
  chroma: Object.freeze({ min: 0, max: 0.4, step: 0.005 }),
  hue: Object.freeze({ min: 0, max: 360, step: 1 }),
  alpha: Object.freeze({ min: 0, max: 1, step: 0.01 }),
  modulationScale: Object.freeze({ min: 0, max: 2, step: 0.01 }),
  opacity: Object.freeze({ min: 0, max: 1, step: 0.01 }),
});

const DEFAULT_DARK_TRACK_PALETTE: TrackPalette = Object.freeze([
  oklch(0.72, 0.17, 145),
  oklch(0.72, 0.16, 195),
  oklch(0.73, 0.17, 265),
  oklch(0.76, 0.16, 315),
  oklch(0.75, 0.17, 35),
  oklch(0.78, 0.16, 85),
  oklch(0.7, 0.18, 225),
  oklch(0.73, 0.16, 165),
]);
const DEFAULT_TRACK_HUES = Object.freeze(
  DEFAULT_DARK_TRACK_PALETTE.map(({ h }) => h),
);

function createTrackPalette(light: boolean): ThemeConfig['trackPalette'] {
  if (!light) return DEFAULT_DARK_TRACK_PALETTE;
  return Object.freeze(
    DEFAULT_TRACK_HUES.map((hue) => oklch(0.63, 0.19, hue)),
  ) as ThemeConfig['trackPalette'];
}

function createThemeColors(
  entries: Readonly<Record<ThemeColorToken, OklchValue>>,
): ThemeColors {
  return Object.freeze(entries);
}

export function createThemePresets(): ThemePresets {
  const darkColors = createThemeColors({
    background: oklch(0.17, 0.02, 260),
    surface: oklch(0.22, 0.02, 260),
    text: oklch(0.93, 0.015, 260),
    mutedText: oklch(0.72, 0.025, 260),
    gridLine: oklch(0.37, 0.018, 260),
    keyboardBorder: oklch(0.48, 0.018, 260),
    nodeBorder: oklch(0.8, 0.025, 260),
    labelOnLight: oklch(0.2, 0.02, 260),
    labelOnDark: oklch(0.93, 0.015, 260),
    selectionOutline: oklch(1, 0, 0),
    head: oklch(0.82, 0.17, 35),
    playHead: oklch(0.93, 0.015, 260),
    recording: oklch(0.68, 0.19, 25),
    warning: oklch(0.83, 0.14, 35),
    dialogBackdrop: oklch(0, 0, 0, 0.55),
  });
  const lightColors = createThemeColors({
    background: oklch(0.97, 0.005, 260),
    surface: oklch(0.93, 0.008, 260),
    text: oklch(0.25, 0.02, 260),
    mutedText: oklch(0.45, 0.02, 260),
    gridLine: oklch(0.8, 0.01, 260),
    keyboardBorder: oklch(0.6, 0.015, 260),
    nodeBorder: oklch(0.45, 0.02, 260),
    labelOnLight: oklch(0.2, 0.02, 260),
    labelOnDark: oklch(0.97, 0.005, 260),
    selectionOutline: oklch(0.25, 0.03, 260),
    head: oklch(0.62, 0.19, 35),
    playHead: oklch(0.3, 0.02, 260),
    recording: oklch(0.55, 0.2, 25),
    warning: oklch(0.6, 0.17, 35),
    dialogBackdrop: oklch(0, 0, 0, 0.35),
  });
  const common = {
    selectedEmphasisRatio: 0.4,
    labelLightnessThreshold: 0.6,
  } as const;
  const dark: ThemeConfig = Object.freeze({
    ...common,
    colors: darkColors,
    partColors: Object.freeze({
      keyboard: oklch(0.86, 0.01, 260),
      tonnetz: oklch(0.86, 0.01, 260),
      background: oklch(0.27, 0.018, 260),
      notes: oklch(0.72, 0.17, 145),
      glow: oklch(0.72, 0.17, 145),
    }),
    trackPalette: createTrackPalette(false),
  });
  const light: ThemeConfig = Object.freeze({
    ...common,
    colors: lightColors,
    partColors: Object.freeze({
      keyboard: oklch(0.86, 0.01, 260),
      tonnetz: oklch(0.86, 0.01, 260),
      background: oklch(0.95, 0.006, 260),
      notes: oklch(0.63, 0.19, 145),
      glow: oklch(0.63, 0.19, 145),
    }),
    trackPalette: createTrackPalette(true),
  });
  return Object.freeze({ dark, light });
}

function createDefaultAppearance(): AppearancePreferences {
  const modulation: ColorModulation = Object.freeze({
    lightnessScale: 1,
    chromaScale: 1,
  });
  const velocity = Object.freeze({ base: false, sound: false });
  const outside = (modulationValue: ColorModulation): ScaleColorAdjustment =>
    Object.freeze({
      enabled: true,
      modulation: modulationValue,
    });
  const blackKey = (modulationValue: ColorModulation, enabled = false) =>
    Object.freeze({ enabled, modulation: modulationValue });
  const surface = <S extends 'none' | 'pitch-class' | 'track'>(
    soundSource: S,
    outsideValue: ReturnType<typeof outside>,
  ) =>
    Object.freeze({
      baseSource: 'theme' as const,
      customBaseColor: oklch(0.74, 0.18, 25),
      baseIntensity: 1,
      soundSource,
      soundIntensity: 1,
      outsideScale: outsideValue,
      opacity: 1,
    });
  return Object.freeze({
    themePreset: 'dark',
    themeOverrides: Object.freeze({}),
    pitchClassColors: DEFAULT_PITCH_CLASS_COLORS,
    keyboard: Object.freeze({
      ...surface(
        'none',
        outside(
          Object.freeze({
            ...modulation,
            lightnessScale: DEFAULT_SCALE_OUTSIDE_LIGHTNESS_RATIO,
          }),
        ),
      ),
      blackKey: blackKey(
        Object.freeze({
          ...modulation,
          lightnessScale: DEFAULT_BLACK_KEY_LIGHTNESS_RATIO,
        }),
        true,
      ),
    }),
    tonnetz: Object.freeze({
      ...surface(
        'none',
        outside(
          Object.freeze({
            ...modulation,
            lightnessScale: DEFAULT_SCALE_OUTSIDE_LIGHTNESS_RATIO,
          }),
        ),
      ),
      blackKey: blackKey(
        Object.freeze({
          ...modulation,
          lightnessScale: DEFAULT_BLACK_KEY_LIGHTNESS_RATIO,
        }),
        true,
      ),
    }),
    background: surface(
      'none',
      outside(
        Object.freeze({
          ...modulation,
          lightnessScale: DEFAULT_BACKGROUND_OUTSIDE_LIGHTNESS_RATIO,
        }),
      ),
    ),
    notes: Object.freeze({
      ...surface('track', Object.freeze({ enabled: false, modulation })),
      velocity,
      previewOpacity: 0.42,
      selectionMixRatio: DEFAULT_NOTE_SELECTION_MIX_RATIO,
    }),
    glow: Object.freeze({
      ...surface('track', Object.freeze({ enabled: false, modulation })),
      velocity,
      surfaceOpacity: Object.freeze({ preview: 0.45, active: 1, selected: 1 }),
      backgroundOpacity: Object.freeze({
        preview: 0.12,
        active: 0.22,
        selected: 0.34,
      }),
    }),
  });
}

export function createAppearanceProfiles(): AppearanceProfiles {
  const appearance = createDefaultAppearance();
  const modulation: ColorModulation = Object.freeze({
    lightnessScale: 1,
    chromaScale: 1,
  });
  const outside = (m: ColorModulation, enabled = true): ScaleColorAdjustment =>
    Object.freeze({ enabled, modulation: m });
  const blackKey = (m: ColorModulation, enabled: boolean) =>
    Object.freeze({ enabled, modulation: m });
  const scale: AppearanceProfile = Object.freeze({
    keyboard: appearance.keyboard,
    tonnetz: appearance.tonnetz,
    background: appearance.background,
    notes: appearance.notes,
    glow: appearance.glow,
  });
  const analysis: AppearanceProfile = Object.freeze({
    ...scale,
    keyboard: scale.keyboard,
    tonnetz: Object.freeze({
      ...scale.tonnetz,
      baseIntensity: 0,
      soundSource: 'pitch-class',
      soundIntensity: 0.18,
      outsideScale: outside(
        Object.freeze({
          lightnessScale: DEFAULT_ANALYSIS_OUTSIDE_LIGHTNESS_RATIO,
          chromaScale: DEFAULT_ANALYSIS_OUTSIDE_CHROMA_RATIO,
        }),
        false,
      ),
      blackKey: blackKey(modulation, false),
    }),
    background: Object.freeze({
      ...scale.background,
      baseIntensity: 0,
      soundSource: 'pitch-class',
      soundIntensity: 1,
      outsideScale: outside(
        Object.freeze({
          lightnessScale: DEFAULT_ANALYSIS_OUTSIDE_LIGHTNESS_RATIO,
          chromaScale: DEFAULT_ANALYSIS_OUTSIDE_CHROMA_RATIO,
        }),
        false,
      ),
      opacity: DEFAULT_ANALYSIS_BACKGROUND_OPACITY,
    }),
    notes: Object.freeze({
      ...scale.notes,
      soundSource: 'pitch-class',
      soundIntensity: 1,
      outsideScale: outside(
        Object.freeze({
          lightnessScale: DEFAULT_ANALYSIS_OUTSIDE_LIGHTNESS_RATIO,
          chromaScale: DEFAULT_ANALYSIS_OUTSIDE_CHROMA_RATIO,
        }),
        false,
      ),
    }),
    glow: Object.freeze({
      ...scale.glow,
      soundSource: 'pitch-class',
      soundIntensity: 1,
      outsideScale: outside(
        Object.freeze({
          lightnessScale: DEFAULT_ANALYSIS_OUTSIDE_LIGHTNESS_RATIO,
          chromaScale: DEFAULT_ANALYSIS_OUTSIDE_CHROMA_RATIO,
        }),
        false,
      ),
    }),
  });
  return Object.freeze({
    scale,
    'pitch-class': analysis,
  });
}

function pointerBindingFields(
  contexts: readonly PointerContext[],
  modifiers: readonly ModifierKey[],
  exact: boolean,
) {
  return Object.freeze({
    contexts: Object.freeze([...contexts]),
    modifiers: Object.freeze(
      MODIFIER_KEYS.filter((key) => modifiers.includes(key)),
    ),
    ...(exact ? { exact: true } : {}),
  });
}

function buttonPointerBinding(
  contexts: readonly PointerContext[],
  kind: ButtonPointerTrigger['kind'],
  action: ButtonPointerAction,
  modifiers: readonly ModifierKey[] = [],
  button: PointerButton = 'left',
  exact = false,
): ButtonPointerBinding {
  return Object.freeze({
    ...pointerBindingFields(contexts, modifiers, exact),
    trigger: Object.freeze({ kind, button }),
    action: Object.freeze({ ...action }),
  });
}

function wheelPointerBinding(
  contexts: readonly PointerContext[],
  source: WheelSource,
  action: WheelPointerAction,
  modifiers: readonly ModifierKey[] = [],
): WheelPointerBinding {
  return Object.freeze({
    ...pointerBindingFields(contexts, modifiers, false),
    trigger: Object.freeze({ kind: 'wheel', source }),
    action: Object.freeze({ ...action }),
  });
}

function cancelPointerBinding(
  contexts: readonly PointerContext[],
  modifiers: readonly ModifierKey[] = [],
  button: PointerButton = 'left',
): CancelPointerBinding {
  return Object.freeze({
    ...pointerBindingFields(contexts, modifiers, false),
    trigger: Object.freeze({ kind: 'press', button }),
    action: Object.freeze({ kind: 'cancel' }),
  });
}

export function createDefaultClickLengthVariants(): PointerClickLengthVariants {
  return Object.freeze({
    grid: Object.freeze({ kind: 'grid' }),
    fixed: Object.freeze({
      kind: 'fixed',
      beats: Object.freeze({ numerator: 1, denominator: 4 }),
    }),
    remember: Object.freeze({ kind: 'remember', from: 'input' }),
  });
}

export function createDefaultMousePreferences(): MousePreferences {
  const timelineContexts = [
    'timeline-lane',
    'time-marker',
    'bar-row',
    'loop-edge',
  ] as const;
  const headScrubContexts = ['timeline-lane', 'bar-row', 'loop-edge'] as const;
  const bindings: PointerBinding[] = [
    buttonPointerBinding(['roll-empty', 'keyboard', 'tonnetz-node'], 'click', {
      kind: 'input-note',
    }),
    buttonPointerBinding(['roll-empty', 'keyboard', 'tonnetz-node'], 'drag', {
      kind: 'input-note',
    }),
    buttonPointerBinding(['roll-empty'], 'drag', { kind: 'marquee' }, ['ctrl']),
    buttonPointerBinding(['roll-empty'], 'drag', { kind: 'marquee' }, ['meta']),
    buttonPointerBinding(
      ['roll-empty', 'note-body', 'note-left-edge', 'note-right-edge'],
      'drag',
      { kind: 'marquee' },
      [],
      'right',
    ),
    buttonPointerBinding(
      ['roll-empty', 'note-body', 'note-left-edge', 'note-right-edge'],
      'click',
      { kind: 'menu' },
      [],
      'right',
    ),
    buttonPointerBinding(
      ['roll-empty', 'note-body', 'note-left-edge', 'note-right-edge'],
      'drag',
      { kind: 'pan', axis: 'both' },
      [],
      'middle',
    ),
    buttonPointerBinding(
      ['note-body', 'note-left-edge', 'note-right-edge', 'time-marker'],
      'click',
      { kind: 'select', operation: 'replace' },
    ),
    buttonPointerBinding(
      ['note-body', 'note-left-edge', 'note-right-edge', 'time-marker'],
      'click',
      { kind: 'select', operation: 'toggle' },
      ['shift'],
    ),
    buttonPointerBinding(
      ['note-body', 'note-left-edge', 'note-right-edge', 'time-marker'],
      'click',
      { kind: 'select', operation: 'toggle' },
      ['ctrl'],
    ),
    buttonPointerBinding(
      ['note-body', 'note-left-edge', 'note-right-edge', 'time-marker'],
      'click',
      { kind: 'select', operation: 'toggle' },
      ['meta'],
    ),
    buttonPointerBinding(
      ['note-body'],
      'click',
      { kind: 'select', operation: 'toggle' },
      ['ctrl', 'shift'],
    ),
    buttonPointerBinding(
      ['note-body'],
      'click',
      { kind: 'select', operation: 'toggle' },
      ['shift', 'meta'],
    ),
    buttonPointerBinding(['note-body', 'time-marker'], 'drag', {
      kind: 'move-note',
    }),
    buttonPointerBinding(
      ['note-left-edge'],
      'drag',
      { kind: 'resize-left' },
      [],
      'left',
      true,
    ),
    buttonPointerBinding(
      ['note-right-edge'],
      'drag',
      { kind: 'resize-right' },
      [],
      'left',
      true,
    ),
    buttonPointerBinding(
      ['note-body', 'note-left-edge', 'note-right-edge'],
      'double-click',
      { kind: 'delete-note' },
      [],
      'left',
      true,
    ),
    buttonPointerBinding(headScrubContexts, 'click', { kind: 'head-scrub' }),
    buttonPointerBinding(
      ['timeline-lane', 'time-marker'],
      'click',
      {
        kind: 'edit-timeline-point',
      },
      [],
      'right',
    ),
    buttonPointerBinding(['timeline-lane', 'bar-row'], 'drag', {
      kind: 'head-scrub',
    }),
    buttonPointerBinding(timelineContexts, 'drag', { kind: 'time-range' }, [
      'ctrl',
    ]),
    buttonPointerBinding(timelineContexts, 'drag', { kind: 'time-range' }, [
      'meta',
    ]),
    buttonPointerBinding(
      timelineContexts,
      'drag',
      { kind: 'loop-range' },
      [],
      'right',
    ),
    buttonPointerBinding(
      ['bar-row', 'loop-edge'],
      'click',
      { kind: 'loop-clear' },
      [],
      'right',
    ),
    buttonPointerBinding(['loop-edge'], 'drag', { kind: 'loop-range' }),
    buttonPointerBinding(
      ['keyboard'],
      'click',
      { kind: 'select', operation: 'replace' },
      ['ctrl'],
    ),
    buttonPointerBinding(
      ['keyboard'],
      'click',
      { kind: 'select', operation: 'replace' },
      ['meta'],
    ),
    buttonPointerBinding(
      ['keyboard'],
      'click',
      { kind: 'select', operation: 'add' },
      ['ctrl', 'shift'],
    ),
    buttonPointerBinding(
      ['keyboard'],
      'click',
      { kind: 'select', operation: 'add' },
      ['shift', 'meta'],
    ),
    wheelPointerBinding(
      [
        'roll-empty',
        'note-body',
        'note-left-edge',
        'note-right-edge',
        'velocity-tip',
        'velocity-background',
      ],
      'y-or-x',
      { kind: 'pan', axis: 'time' },
      ['shift'],
    ),
    wheelPointerBinding(
      [
        'roll-empty',
        'note-body',
        'note-left-edge',
        'note-right-edge',
        'velocity-tip',
        'velocity-background',
      ],
      'y',
      { kind: 'zoom', axis: 'time' },
      ['ctrl'],
    ),
    wheelPointerBinding(
      [
        'roll-empty',
        'note-body',
        'note-left-edge',
        'note-right-edge',
        'velocity-tip',
        'velocity-background',
        'keyboard',
        'tonnetz-node',
      ],
      'y-or-x',
      { kind: 'zoom', axis: 'pitch' },
      ['ctrl', 'shift'],
    ),
    wheelPointerBinding(
      [
        'roll-empty',
        'note-body',
        'note-left-edge',
        'note-right-edge',
        'velocity-tip',
        'velocity-background',
      ],
      'x',
      { kind: 'pan', axis: 'time' },
    ),
    wheelPointerBinding(
      [
        'roll-empty',
        'note-body',
        'note-left-edge',
        'note-right-edge',
        'velocity-tip',
        'velocity-background',
        'keyboard',
        'tonnetz-node',
      ],
      'y',
      { kind: 'pan', axis: 'pitch' },
    ),
    wheelPointerBinding(
      ['keyboard', 'tonnetz-node'],
      'y-or-x',
      { kind: 'zoom', axis: 'pitch' },
      ['ctrl'],
    ),
    buttonPointerBinding(
      ['keyboard'],
      'drag',
      { kind: 'pan', axis: 'pitch' },
      [],
      'middle',
    ),
    buttonPointerBinding(
      ['tonnetz-node'],
      'drag',
      { kind: 'pan', axis: 'tonnetz-both' },
      [],
      'middle',
    ),
    wheelPointerBinding(['tonnetz-node'], 'x', {
      kind: 'pan',
      axis: 'tonnetz-x',
    }),
    wheelPointerBinding(
      ['tonnetz-node'],
      'y-or-x',
      { kind: 'pan', axis: 'tonnetz-x' },
      ['shift'],
    ),
    buttonPointerBinding(['velocity-tip'], 'drag', { kind: 'velocity-drag' }),
    buttonPointerBinding(['velocity-background'], 'drag', {
      kind: 'velocity-curve',
    }),
    buttonPointerBinding(['track-row'], 'click', { kind: 'select-track' }),
    buttonPointerBinding(['track-row'], 'double-click', {
      kind: 'rename-track',
    }),
    buttonPointerBinding(['track-row'], 'drag', { kind: 'reorder-track' }),
    buttonPointerBinding(['track-visibility'], 'click', {
      kind: 'toggle-track-visibility',
    }),
    buttonPointerBinding(
      ['track-visibility'],
      'click',
      { kind: 'show-only-track' },
      ['shift'],
    ),
    buttonPointerBinding(['track-solo'], 'click', {
      kind: 'toggle-track-solo',
    }),
    buttonPointerBinding(['track-solo'], 'click', { kind: 'solo-track' }, [
      'alt',
    ]),
    cancelPointerBinding(['active-gesture'], [], 'right'),
  ];
  const gestureModifiers: GestureModifierBinding[] = [
    Object.freeze({
      scopes: Object.freeze(['move'] as const),
      modifiers: Object.freeze(['ctrl'] as const),
      effect: Object.freeze({ kind: 'duplicate' as const }),
    }),
    Object.freeze({
      scopes: Object.freeze(['move'] as const),
      modifiers: Object.freeze(['meta'] as const),
      effect: Object.freeze({ kind: 'duplicate' as const }),
    }),
    Object.freeze({
      scopes: Object.freeze(['input', 'move', 'resize'] as const),
      modifiers: Object.freeze(['alt'] as const),
      effect: Object.freeze({ kind: 'snap' as const, value: 'off' as const }),
    }),
    Object.freeze({
      scopes: Object.freeze(['move'] as const),
      modifiers: Object.freeze(['shift'] as const),
      effect: Object.freeze({
        kind: 'axis' as const,
        value: 'dominant' as const,
      }),
    }),
    Object.freeze({
      scopes: Object.freeze(['marquee', 'time-range'] as const),
      modifiers: Object.freeze(['shift'] as const),
      effect: Object.freeze({
        kind: 'selection' as const,
        operation: 'add' as const,
      }),
    }),
    Object.freeze({
      scopes: Object.freeze(['marquee'] as const),
      modifiers: Object.freeze(['ctrl'] as const),
      effect: Object.freeze({
        kind: 'selection' as const,
        operation: 'toggle' as const,
      }),
    }),
    Object.freeze({
      scopes: Object.freeze(['marquee'] as const),
      modifiers: Object.freeze(['ctrl', 'shift'] as const),
      effect: Object.freeze({
        kind: 'selection' as const,
        operation: 'add' as const,
      }),
    }),
    Object.freeze({
      scopes: Object.freeze(['marquee'] as const),
      modifiers: Object.freeze(['meta'] as const),
      effect: Object.freeze({
        kind: 'selection' as const,
        operation: 'toggle' as const,
      }),
    }),
    Object.freeze({
      scopes: Object.freeze(['marquee'] as const),
      modifiers: Object.freeze(['shift', 'meta'] as const),
      effect: Object.freeze({
        kind: 'selection' as const,
        operation: 'add' as const,
      }),
    }),
  ];
  const response = Object.freeze({ gain: 1, reverse: false });
  return Object.freeze({
    bindings: Object.freeze(bindings),
    gestureModifiers: Object.freeze(gestureModifiers),
    editing: Object.freeze({
      inputPitch: 'start',
      inputStartSnap: 'floor',
      clickLength: createDefaultClickLengthVariants().grid,
      inputDirection: 'both',
      inputVelocityMode: 'fixed',
      inputVelocity: DEFAULT_VELOCITY,
      moveSnap: 'relative',
      resizeSnap: 'absolute',
      singleNoteResizeCrossing: 'stop',
      resizeLeftEnabled: true,
      noteEdgeHandlePx: DEFAULT_NOTE_EDGE_HANDLE_PX,
      moveAxis: 'free',
      selectionHit: 'intersect',
      selectedNoteClick: 'collapse',
      afterInputSelection: 'replace',
      resizeMinimum: 'individual',
      overlap: 'preserve',
      headAfterEdit: 'nearest-grid',
    }),
    navigation: Object.freeze({
      scroll: Object.freeze({
        time: response,
        pitch: response,
        tonnetz: response,
      }),
      pan: Object.freeze({
        time: response,
        pitch: response,
        tonnetz: response,
      }),
      wheelZoom: Object.freeze({ time: response, pitch: response }),
      dragZoom: Object.freeze({ time: response, pitch: response }),
      timeZoomAnchor: 'pointer',
      pitchZoomAnchor: 'pointer',
      autoScroll: Object.freeze({
        input: false,
        move: true,
        resize: true,
        marquee: true,
        timeRange: true,
        marginPx: DEFAULT_MOUSE_AUTO_SCROLL_MARGIN_PX,
        maxSpeedPxPerFrame: DEFAULT_MOUSE_AUTO_SCROLL_MAX_SPEED_PX_PER_FRAME,
      }),
      followResume: 'operation',
    }),
  }) as MousePreferences;
}

function makeTonnetzShape(
  first: TonnetzAxis,
  second: TonnetzAxis,
  extraEdges: readonly PythagoreanMonzo[],
): TonnetzShape {
  return Object.freeze({
    axes: Object.freeze([
      Object.freeze({
        ...first,
        interval: Object.freeze({ ...first.interval }),
      }),
      Object.freeze({
        ...second,
        interval: Object.freeze({ ...second.interval }),
      }),
    ] as const),
    extraEdges: Object.freeze(
      extraEdges.map((edge) => Object.freeze({ ...edge })),
    ),
  });
}

export const DEFAULT_TONNETZ_SHAPE_PRESETS: TonnetzShapePresets = Object.freeze(
  {
    orthogonal: makeTonnetzShape(
      {
        interval: { two: 5, three: -3 },
        horizontalPosition: 4,
        drawEdge: true,
      },
      {
        interval: { two: 13, three: -8 },
        horizontalPosition: -3,
        drawEdge: true,
      },
      [{ two: 18, three: -11 }],
    ),
    triangular: makeTonnetzShape(
      {
        interval: { two: 18, three: -11 },
        horizontalPosition: 1 / Math.sqrt(3),
        drawEdge: true,
      },
      {
        interval: { two: 13, three: -8 },
        horizontalPosition: -10 / Math.sqrt(3),
        drawEdge: true,
      },
      [{ two: 5, three: -3 }],
    ),
    'wicki-hayden': makeTonnetzShape(
      {
        interval: { two: -3, three: 2 },
        horizontalPosition: 4 * Math.sqrt(3),
        drawEdge: true,
      },
      {
        interval: { two: -1, three: 1 },
        horizontalPosition: Math.sqrt(3),
        drawEdge: true,
      },
      [{ two: 2, three: -1 }],
    ),
    'wicki-hayden-vertical': makeTonnetzShape(
      {
        interval: { two: -3, three: 2 },
        horizontalPosition: 2 * Math.sqrt(7),
        drawEdge: true,
      },
      {
        interval: { two: -1, three: 1 },
        horizontalPosition: Math.sqrt(7),
        drawEdge: true,
      },
      [{ two: 2, three: -1 }],
    ),
    janko: makeTonnetzShape(
      {
        interval: { two: -3, three: 2 },
        horizontalPosition: 0,
        drawEdge: true,
      },
      {
        interval: { two: 8, three: -5 },
        horizontalPosition: -Math.sqrt(3),
        drawEdge: true,
      },
      [{ two: -11, three: 7 }],
    ),
  },
);

export const DEFAULT_TONNETZ_SHAPE = DEFAULT_TONNETZ_SHAPE_PRESETS.orthogonal;
export const DEFAULT_TONNETZ_DISPLAY_PREFERENCES = Object.freeze({
  nodeSize: 0.7,
  pitchClassGlow: true,
  ringWidthRatio: 0.1,
  labelFontRatio: DEFAULT_TONNETZ_LABEL_FONT_RATIO,
  labelMinFontPx: DEFAULT_TONNETZ_LABEL_MIN_FONT_PX,
});
export const DEFAULT_TONNETZ_DEFORMATION: TonnetzDeformation = Object.freeze({
  mirrored: false,
  stretch: 1,
  shear: 0,
});
export const DEFAULT_TONNETZ_CONTROL_RANGES = Object.freeze({
  axisPosition: Object.freeze({ min: -12, max: 12, step: 0.05 }),
  nodeSize: Object.freeze({ min: 0.1, max: 2, step: 0.05 }),
  ringWidthRatio: Object.freeze({
    min: 0.02,
    max: TONNETZ_RING_WIDTH_RATIO_MAX,
    step: 0.01,
  }),
  labelFontRatio: Object.freeze({ min: 0.1, max: 1.5, step: 0.05 }),
  labelMinFontPx: Object.freeze({ min: 0, max: 24, step: 1 }),
  stretch: Object.freeze({ min: 0.25, max: 4, step: 0.05 }),
  shear: Object.freeze({ min: -2, max: 2, step: 0.05 }),
});

export function createDefaultAppConfig(): AppConfig {
  return Object.freeze({
    version: 0,
    preferences: Object.freeze({
      headAfterInsert: DEFAULT_HEAD_AFTER_INSERT,
      snapEnabled: DEFAULT_SNAP_ENABLED,
      grid: DEFAULT_GRID,
      followPlayback: DEFAULT_FOLLOW_PLAYBACK,
      barNavigationFromPlaybackHead: DEFAULT_BAR_NAVIGATION_FROM_PLAYBACK_HEAD,
      seekPlaybackOnHeadMove: DEFAULT_SEEK_PLAYBACK_ON_HEAD_MOVE,
      playFromInsertedNotes: DEFAULT_PLAY_FROM_INSERTED_NOTES,
      metronomeEnabled: DEFAULT_METRONOME_ENABLED,
      pasteToSourceTrack: DEFAULT_PASTE_TO_SOURCE_TRACK,
      velocityLaneVisible: DEFAULT_VELOCITY_LANE_VISIBLE,
      velocityLaneMinimized: DEFAULT_VELOCITY_LANE_MINIMIZED,
    }),
    keymap: createDefaultKeymap(),
    appearance: createDefaultAppearance(),
    mouse: createDefaultMousePreferences(),
    layout: createDefaultLayoutPreferences(),
    tonnetzShape: DEFAULT_TONNETZ_SHAPE,
    tonnetzDisplay: DEFAULT_TONNETZ_DISPLAY_PREFERENCES,
    tonnetzDeformation: DEFAULT_TONNETZ_DEFORMATION,
    sound: DEFAULT_SOUND_PREFERENCES,
  });
}

export function createDefaultLayoutPreferences(): LayoutPreferences {
  return Object.freeze({
    trackPanelWidthPx: DEFAULT_TRACK_PANEL_WIDTH_PX,
    tonnetzWidthPx: DEFAULT_TONNETZ_WIDTH_PX,
    keyboardWidthPx: DEFAULT_KEYBOARD_WIDTH_PX,
    velocityLaneHeightPx: DEFAULT_VELOCITY_LANE_HEIGHT_PX,
    trackPanelVisible: true,
    trackPanelMinimized: false,
    tonnetzVisible: true,
    tonnetzMinimized: false,
    keyboardVisible: true,
    keyboardMinimized: false,
    tonnetzSpelledLabels: false,
    tempoLaneVisible: true,
    meterLaneVisible: true,
    scaleLaneVisible: true,
    tonnetzFifthsStart: DEFAULT_TONNETZ_FIFTHS_START,
  });
}

export function createDefaultAudioConfig(): AudioConfig {
  return Object.freeze({
    waveform: DEFAULT_AUDIO_WAVEFORM,
    volume: DEFAULT_AUDIO_VOLUME,
    attackSeconds: DEFAULT_AUDIO_ATTACK_SECONDS,
    releaseSeconds: DEFAULT_AUDIO_RELEASE_SECONDS,
    safetySeconds: DEFAULT_AUDIO_SAFETY_SECONDS,
    minEnvelopeSeconds: DEFAULT_AUDIO_MIN_ENVELOPE_SECONDS,
    voiceGain: DEFAULT_AUDIO_VOICE_GAIN,
    limiter: Object.freeze({
      thresholdDb: DEFAULT_AUDIO_LIMITER_THRESHOLD_DB,
      kneeDb: DEFAULT_AUDIO_LIMITER_KNEE_DB,
      ratio: DEFAULT_AUDIO_LIMITER_RATIO,
      attackSeconds: DEFAULT_AUDIO_LIMITER_ATTACK_SECONDS,
      releaseSeconds: DEFAULT_AUDIO_LIMITER_RELEASE_SECONDS,
    }),
    auditionMinSeconds: DEFAULT_AUDITION_MIN_SECONDS,
    auditionMaxSeconds: DEFAULT_AUDITION_MAX_SECONDS,
    scheduleAheadSeconds: DEFAULT_SCHEDULE_AHEAD_SECONDS,
    midiScheduleAheadSeconds: DEFAULT_MIDI_SCHEDULE_AHEAD_SECONDS,
    schedulerIntervalMs: DEFAULT_SCHEDULER_INTERVAL_MS,
    startLeadSeconds: DEFAULT_PLAYBACK_START_LEAD_SECONDS,
    metronomeBarHz: DEFAULT_METRONOME_BAR_HZ,
    metronomeBeatHz: DEFAULT_METRONOME_BEAT_HZ,
    metronomeClickSeconds: DEFAULT_METRONOME_CLICK_SECONDS,
    metronomeVelocity: DEFAULT_METRONOME_VELOCITY,
  });
}

export const DEFAULT_MIDI_REFERENCE: MidiPitchReference = Object.freeze({
  note: 69,
  hz: 440,
  toleranceSemitones: 1e-6,
});

export const DEFAULT_PITCH_SYSTEM_DEFINITION: PitchSystemDefinition =
  Object.freeze({
    nameReference: Object.freeze({
      frequencyHz: DEFAULT_MIDI_REFERENCE.hz,
      classInPeriod: 9,
      octave: 4,
    }),
    editableFrequencyRange: Object.freeze({
      minHz:
        DEFAULT_MIDI_REFERENCE.hz *
        2 ** ((0 - DEFAULT_MIDI_REFERENCE.note) / 12),
      maxHz:
        DEFAULT_MIDI_REFERENCE.hz *
        2 ** ((MIDI_NOTE_MAX - DEFAULT_MIDI_REFERENCE.note) / 12),
    }),
  });

export function createDefaultViewConfig(): ViewConfig {
  return Object.freeze({
    tonnetzRingGapRatio: DEFAULT_TONNETZ_RING_GAP_RATIO,
    tonnetzNodeBorderWidthRatio: DEFAULT_TONNETZ_NODE_BORDER_WIDTH_RATIO,
    tonnetzEdgeWidthRatio: DEFAULT_TONNETZ_EDGE_WIDTH_RATIO,
    velocityTipHandlePx: DEFAULT_VELOCITY_TIP_HANDLE_PX,
    velocityLaneTopMarginPx: DEFAULT_VELOCITY_LANE_TOP_MARGIN_PX,
    velocityLaneValueLines: DEFAULT_VELOCITY_LANE_VALUE_LINES,
    layoutSplitterHitPx: DEFAULT_LAYOUT_SPLITTER_HIT_PX,
    loopEdgeHitPx: DEFAULT_LAYOUT_SPLITTER_HIT_PX,
    rulerBarRowHeightPx: DEFAULT_RULER_BAR_ROW_HEIGHT_PX,
    rulerLaneHeightPx: DEFAULT_RULER_LANE_HEIGHT_PX,
    rulerLabelFontPx: DEFAULT_RULER_LABEL_FONT_PX,
    rulerLabelPaddingPx: DEFAULT_RULER_LABEL_PADDING_PX,
    minimizedAreaSizePx: DEFAULT_MINIMIZED_AREA_SIZE_PX,
    trackPanelMinWidthPx: DEFAULT_TRACK_PANEL_MIN_WIDTH_PX,
    tonnetzMinWidthPx: DEFAULT_TONNETZ_MIN_WIDTH_PX,
    keyboardMinWidthPx: DEFAULT_KEYBOARD_MIN_WIDTH_PX,
    keyboardMaxWidthPx: DEFAULT_KEYBOARD_MAX_WIDTH_PX,
    rollMinWidthPx: DEFAULT_ROLL_MIN_WIDTH_PX,
    velocityLaneMinHeightPx: DEFAULT_VELOCITY_LANE_MIN_HEIGHT_PX,
    rollMinHeightPx: DEFAULT_ROLL_MIN_HEIGHT_PX,
    layoutKeyboardStepPx: DEFAULT_LAYOUT_KEYBOARD_STEP_PX,
    scrollbarSizePx: DEFAULT_SCROLLBAR_SIZE_PX,
    minPitchRowHeightPx: MIN_PITCH_ROW_HEIGHT_PX,
    maxPitchRowHeightPx: MAX_PITCH_ROW_HEIGHT_PX,
    minGridLineSpacingPx: DEFAULT_MIN_GRID_LINE_SPACING_PX,
    minBarLabelSpacingPx: DEFAULT_MIN_BAR_LABEL_SPACING_PX,
    minPixelsPerQuarter: DEFAULT_MIN_PIXELS_PER_QUARTER,
    maxPixelsPerQuarter: DEFAULT_MAX_PIXELS_PER_QUARTER,
    zoomButtonFactor: DEFAULT_ZOOM_BUTTON_FACTOR,
    zoomWheelBase: DEFAULT_ZOOM_WHEEL_BASE,
    zoomWheelDelta: DEFAULT_ZOOM_WHEEL_DELTA,
    playHeadPageRatio: DEFAULT_PLAY_HEAD_PAGE_RATIO,
  });
}

const DEFAULT_TRACK_ID = 'track-1' as TrackId;

export function createDefaultSpace(): MusicalSpace {
  return {
    tuning: {
      kind: 'equal-step',
      originHz:
        DEFAULT_MIDI_REFERENCE.hz *
        2 ** ((DEFAULT_ORIGIN_MIDI_NOTE - DEFAULT_MIDI_REFERENCE.note) / 12),
      periodRatio: { numerator: 2, denominator: 1 },
      stepsPerPeriod: 12,
      generatorSteps: DEFAULT_GENERATOR_STEPS,
    },
  };
}

export function createDefaultPitchSystem(
  space: MusicalSpace = createDefaultSpace(),
): PitchSystem {
  const result = buildPitchSystem(space, DEFAULT_PITCH_SYSTEM_DEFINITION);
  if (!result.ok) throw new Error('既定音高体系の設定が不正です。');
  return result.value;
}

export function createDefaultProject(
  // 省略は既定設定(ダークテーマ)の並び。起動と新規作成は有効なテーマの並びを渡す。
  trackPalette: TrackPalette = DEFAULT_DARK_TRACK_PALETTE,
): Project {
  const project: Project = {
    schemaVersion: 0,
    title: 'Untitled',
    ppq: DEFAULT_PPQ,
    space: createDefaultSpace(),
    tracks: [
      {
        id: DEFAULT_TRACK_ID,
        name: 'Track 1',
        midiChannel: 0,
        color: nextTrackColor([], trackPalette),
        passthrough: [],
      },
    ],
    conductorEvents: [],
    notes: [],
    tempoMap: [],
    meterMap: [],
    scaleMap: [],
  };
  const validation = validateProject(project);
  if (!validation.ok) throw new Error('既定 Project の設定が不正です。');
  return validation.value;
}

export function createDefaultSession(project: Project): EditorSession {
  const editTrackId = project.tracks[0]?.id;
  if (editTrackId === undefined)
    throw new Error('既定セッションには track が必要です。');
  const pitchSystem = createDefaultPitchSystem(project.space);
  const stepRange = pitchSystem.editableStepRange;
  const stepsPerPeriod = pitchSystem.stepsPerPeriod;
  if (stepRange === null || stepsPerPeriod === null) {
    throw new Error('既定セッションには離散音高体系が必要です。');
  }

  return {
    editHead: 0 as EditorSession['editHead'],
    selection: [],
    timelineSelection: [],
    editTrackId,
    trackViews: Object.freeze({}),
    headAfterInsert: DEFAULT_HEAD_AFTER_INSERT,
    snapEnabled: DEFAULT_SNAP_ENABLED,
    followPlayback: DEFAULT_FOLLOW_PLAYBACK,
    barNavigationFromPlaybackHead: DEFAULT_BAR_NAVIGATION_FROM_PLAYBACK_HEAD,
    seekPlaybackOnHeadMove: DEFAULT_SEEK_PLAYBACK_ON_HEAD_MOVE,
    playFromInsertedNotes: DEFAULT_PLAY_FROM_INSERTED_NOTES,
    loop: null,
    loopEnabled: DEFAULT_LOOP_ENABLED,
    metronomeEnabled: DEFAULT_METRONOME_ENABLED,
    pasteToSourceTrack: DEFAULT_PASTE_TO_SOURCE_TRACK,
    velocityLaneVisible: DEFAULT_VELOCITY_LANE_VISIBLE,
    velocityLaneMinimized: DEFAULT_VELOCITY_LANE_MINIMIZED,
    grid: DEFAULT_GRID,
    viewport: {
      scrollTick: 0 as EditorSession['viewport']['scrollTick'],
      pixelsPerTick: DEFAULT_PIXELS_PER_QUARTER / project.ppq,
      pitchRowHeight: DEFAULT_PITCH_ROW_HEIGHT_PX,
      scrollY: (stepRange.max - stepsPerPeriod) * DEFAULT_PITCH_ROW_HEIGHT_PX,
      tonnetzPanX: 0,
    },
  };
}
