import type {
  BasisDefinition,
  BasisId,
  MeterPoint,
  MusicalSpace,
  Project,
  ScaleDefinition,
  TrackId,
} from '../core/model';
import type { TimelineDefaults } from '../core/timeline';
import { MIDI_NOTE_MAX, validateProject } from '../core/model';
import type { MidiPitchReference } from '../core/pitch';
import type { EditorSession } from '../application/editor';
import type {
  AppConfig,
  GestureModifierBinding,
  MousePreferences,
  PointerBinding,
  AudioConfig,
  HeadAfterInsert,
  InteractionConfig,
  Keymap,
  PointerClickLengthVariants,
  OklchValue,
  PitchClassPalette,
  PitchClassPreset,
  PitchClassPresetParams,
  AppearancePreferences,
  AppearanceProfile,
  AppearanceProfiles,
  ColorModulation,
  ScaleColorAdjustment,
  ThemeColors,
  ThemeColorToken,
  ThemePresets,
  ThemeConfig,
  TrackPalette,
  ViewConfig,
} from '../application/config';
import type { GridSpec } from '../core/timeline';

export const DEFAULT_PPQ = 960 satisfies number;
export const DEFAULT_TEMPO_BPM = 120 satisfies number;
export const DEFAULT_MIN_TEMPO_BPM = 20 satisfies number;
export const DEFAULT_MAX_TEMPO_BPM = 300 satisfies number;
export const DEFAULT_MAX_METER_NUMERATOR = 32 satisfies number;
export const DEFAULT_METER_DENOMINATORS = Object.freeze([
  1, 2, 4, 8, 16, 32,
] as const);
export const DEFAULT_METER = Object.freeze({
  numerator: 4,
  denominator: 4,
} as const satisfies Omit<MeterPoint, 'at'>);
export const DEFAULT_SCALE: ScaleDefinition = Object.freeze({
  fifths: 0,
  mode: 'major',
});

export function createDefaultTimelineDefaults(): TimelineDefaults {
  return Object.freeze({
    tempo: Object.freeze({
      microsecondsPerQuarter: 60_000_000 / DEFAULT_TEMPO_BPM,
    }),
    meter: Object.freeze({ ...DEFAULT_METER }),
    scale: DEFAULT_SCALE,
  });
}
export const DEFAULT_ORIGIN_MIDI_NOTE = 60 satisfies number;
export const DEFAULT_GENERATOR_STEPS = Object.freeze([
  3, 4,
] as const satisfies readonly [number, number]);
export const DEFAULT_BASIS_GENERATORS = Object.freeze([
  Object.freeze({ two: 5, three: -3 }),
  Object.freeze({ two: -6, three: 4 }),
] as const satisfies BasisDefinition['generators']);
export const DEFAULT_TONNETZ_HORIZONTAL = Object.freeze([
  4, -3,
] as const satisfies readonly [number, number]);
export const DEFAULT_GRID = Object.freeze({
  noteQuarters: 0.25,
  kind: 'straight',
  swing: 0,
} as const satisfies GridSpec);
export const MIN_NOTE_DURATION_TICKS = 1 satisfies number;
export const DEFAULT_VELOCITY = 96 as const satisfies number;
export const DEFAULT_HEAD_AFTER_INSERT = 'drag-start' satisfies HeadAfterInsert;
export const DEFAULT_SNAP_ENABLED = true satisfies boolean;
export const DEFAULT_FOLLOW_PLAYBACK = true satisfies boolean;
export const DEFAULT_LOOP_ENABLED = false satisfies boolean;
export const DEFAULT_METRONOME_ENABLED = false satisfies boolean;
export const DEFAULT_PASTE_TO_SOURCE_TRACK = false satisfies boolean;
export const DEFAULT_VELOCITY_LANE_VISIBLE = false satisfies boolean;
export const DEFAULT_VELOCITY_LANE_HEIGHT_PX = 96 satisfies number;
export const DEFAULT_VELOCITY_KEY_STEP = 10 satisfies number;
export const DEFAULT_DRAG_THRESHOLD_PX = 4 satisfies number;
export const DEFAULT_PITCH_ROW_HEIGHT_PX = 16 satisfies number;
export const MIN_PITCH_ROW_HEIGHT_PX = 6 satisfies number;
export const MAX_PITCH_ROW_HEIGHT_PX = 40 satisfies number;
export const DEFAULT_PIXELS_PER_QUARTER = 120 satisfies number;
export const DEFAULT_AUDIO_WAVEFORM =
  'triangle' satisfies AudioConfig['waveform'];
export const DEFAULT_AUDIO_VOLUME = 0.2 satisfies number;
export const DEFAULT_AUDIO_ATTACK_SECONDS = 0.01 satisfies number;
export const DEFAULT_AUDIO_RELEASE_SECONDS = 0.05 satisfies number;
export const DEFAULT_AUDITION_MIN_SECONDS = 0.3 satisfies number;
export const DEFAULT_AUDITION_MAX_SECONDS = 60 satisfies number;
export const DEFAULT_SCHEDULE_AHEAD_SECONDS = 0.5 satisfies number;
export const DEFAULT_SCHEDULER_INTERVAL_MS = 25 satisfies number;
export const DEFAULT_AUTOSAVE_DELAY_MS = 3000 satisfies number;
export const DEFAULT_PLAYBACK_START_LEAD_SECONDS = 0.05 satisfies number;
export const DEFAULT_METRONOME_BAR_HZ = 1760 satisfies number;
export const DEFAULT_METRONOME_BEAT_HZ = 880 satisfies number;
export const DEFAULT_METRONOME_CLICK_SECONDS = 0.03 satisfies number;
export const DEFAULT_METRONOME_VELOCITY = 100 satisfies number;
export const DEFAULT_TONNETZ_HORIZONTAL_RATIO = 1 satisfies number;
export const DEFAULT_TONNETZ_NODE_RADIUS_RATIO = 1.75 satisfies number;
export const DEFAULT_TONNETZ_RING_GAP_RATIO = 0.1875 satisfies number;
export const DEFAULT_TONNETZ_RING_WIDTH_RATIO = 0.125 satisfies number;
export const DEFAULT_TONNETZ_NODE_BORDER_WIDTH_RATIO = 0.0625 satisfies number;
export const DEFAULT_TONNETZ_EDGE_WIDTH_RATIO = 0.0625 satisfies number;
export const DEFAULT_TONNETZ_LABEL_FONT_RATIO = 0.8125 satisfies number;
export const DEFAULT_TONNETZ_LABEL_MIN_FONT_PX = 9 satisfies number;
export const DEFAULT_NOTE_EDGE_HANDLE_PX = 6 satisfies number;
export const DEFAULT_VELOCITY_TIP_HANDLE_PX = 6 satisfies number;
export const DEFAULT_TONNETZ_AREA_WIDTH_PX = 440 satisfies number;
export const DEFAULT_KEYBOARD_AREA_WIDTH_PX = 96 satisfies number;
export const DEFAULT_RULER_HEIGHT_PX = 28 satisfies number;
export const DEFAULT_TRACK_PANEL_WIDTH_PX = 200 satisfies number;
export const DEFAULT_TRACK_PANEL_COLLAPSED_WIDTH_PX = 44 satisfies number;
export const DEFAULT_SCROLLBAR_SIZE_PX = 12 satisfies number;
export const DEFAULT_MIN_GRID_LINE_SPACING_PX = 10 satisfies number;
export const DEFAULT_MIN_BAR_LABEL_SPACING_PX = 40 satisfies number;
export const DEFAULT_MIN_PIXELS_PER_QUARTER = 10 satisfies number;
export const DEFAULT_MAX_PIXELS_PER_QUARTER = 1000 satisfies number;
export const DEFAULT_ZOOM_BUTTON_FACTOR = 1.25 satisfies number;
export const DEFAULT_ZOOM_WHEEL_BASE = 1.2 satisfies number;
export const DEFAULT_ZOOM_WHEEL_DELTA = 100 satisfies number;
export const DEFAULT_VELOCITY_WHEEL_STEP_PX = DEFAULT_ZOOM_WHEEL_DELTA;
export const DEFAULT_WHEEL_LINE_PX = 16 satisfies number;
export const DEFAULT_PLAY_HEAD_PAGE_RATIO = 0.1 satisfies number;
export const DEFAULT_MOUSE_AUTO_SCROLL_MARGIN_PX = 24 satisfies number;
export const DEFAULT_MOUSE_AUTO_SCROLL_MAX_SPEED_PX_PER_FRAME =
  16 satisfies number;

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
    'open-project': Object.freeze([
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

export const DEFAULT_SCALE_OUTSIDE_LIGHTNESS_RATIO = 0.8 satisfies number;
export const DEFAULT_BLACK_KEY_LIGHTNESS_RATIO = 0.45 satisfies number;
export const DEFAULT_BACKGROUND_OUTSIDE_LIGHTNESS_RATIO = 0.9 satisfies number;
export const DEFAULT_NOTE_SELECTION_MIX_RATIO = 0.4 satisfies number;
export const DEFAULT_OUTSIDE_SCALE_CHROMA_RATIO = 1 satisfies number;
export const DEFAULT_ANALYSIS_BACKGROUND_OPACITY = 0.12 satisfies number;
export const DEFAULT_ANALYSIS_OUTSIDE_LIGHTNESS_RATIO = 0.7 satisfies number;
export const DEFAULT_ANALYSIS_OUTSIDE_CHROMA_RATIO = 0.8 satisfies number;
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

export function createDefaultAppearance(): AppearancePreferences {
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

function pointerBinding(
  context: PointerBinding['context'],
  kind: 'click' | 'double-click' | 'drag' | 'wheel' | 'press',
  action: PointerBinding['action'],
  modifiers: PointerBinding['modifiers'] = [],
  button: 'left' | 'middle' | 'right' = 'left',
  source: 'x' | 'y' | 'y-or-x' | 'xy' = 'y',
): PointerBinding {
  return Object.freeze({
    context,
    trigger:
      kind === 'wheel'
        ? Object.freeze({ kind, source })
        : Object.freeze({ kind, button }),
    modifiers: Object.freeze(
      (['ctrl', 'shift', 'alt', 'meta'] as const).filter((key) =>
        modifiers.includes(key),
      ),
    ),
    action: Object.freeze({ ...action }),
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
  const bindings: PointerBinding[] = [
    pointerBinding('roll-empty', 'click', { kind: 'input-note' }),
    pointerBinding('roll-empty', 'click', { kind: 'none' }, ['ctrl']),
    pointerBinding('roll-empty', 'click', { kind: 'none' }, ['meta']),
    pointerBinding('roll-empty', 'drag', { kind: 'input-note' }),
    pointerBinding('roll-empty', 'drag', { kind: 'marquee' }, ['ctrl']),
    pointerBinding('roll-empty', 'drag', { kind: 'marquee' }, ['meta']),
    pointerBinding('roll-empty', 'drag', { kind: 'marquee' }, [], 'right'),
    pointerBinding('roll-empty', 'click', { kind: 'menu' }, [], 'right'),
    pointerBinding(
      'roll-empty',
      'drag',
      { kind: 'pan', axis: 'both' },
      [],
      'middle',
    ),
    pointerBinding('note-body', 'click', {
      kind: 'select',
      operation: 'replace',
    }),
    pointerBinding(
      'note-body',
      'click',
      { kind: 'select', operation: 'toggle' },
      ['shift'],
    ),
    pointerBinding(
      'note-body',
      'click',
      { kind: 'select', operation: 'toggle' },
      ['ctrl'],
    ),
    pointerBinding(
      'note-body',
      'click',
      { kind: 'select', operation: 'toggle' },
      ['meta'],
    ),
    pointerBinding(
      'note-body',
      'click',
      { kind: 'select', operation: 'toggle' },
      ['ctrl', 'shift'],
    ),
    pointerBinding(
      'note-body',
      'click',
      { kind: 'select', operation: 'toggle' },
      ['meta', 'shift'],
    ),
    pointerBinding('note-body', 'drag', { kind: 'move-note' }),
    pointerBinding('note-body', 'drag', { kind: 'none' }, ['shift']),
    pointerBinding('note-left-edge', 'drag', { kind: 'resize-left' }),
    pointerBinding('note-right-edge', 'drag', { kind: 'resize-right' }),
    ...(['note-left-edge', 'note-right-edge'] as const).flatMap((context) => [
      pointerBinding(context, 'click', {
        kind: 'select',
        operation: 'replace',
      }),
      pointerBinding(
        context,
        'click',
        { kind: 'select', operation: 'toggle' },
        ['shift'],
      ),
      pointerBinding(
        context,
        'click',
        { kind: 'select', operation: 'toggle' },
        ['ctrl'],
      ),
      pointerBinding(
        context,
        'click',
        { kind: 'select', operation: 'toggle' },
        ['meta'],
      ),
      pointerBinding(context, 'drag', { kind: 'none' }, ['shift']),
    ]),
    ...(['note-body', 'note-left-edge', 'note-right-edge'] as const).flatMap(
      (context) => [
        pointerBinding(context, 'drag', { kind: 'marquee' }, [], 'right'),
        pointerBinding(context, 'click', { kind: 'menu' }, [], 'right'),
        pointerBinding(
          context,
          'drag',
          { kind: 'pan', axis: 'both' },
          [],
          'middle',
        ),
      ],
    ),
    pointerBinding('note-body', 'double-click', { kind: 'delete-note' }),
    pointerBinding('note-left-edge', 'double-click', { kind: 'delete-note' }),
    pointerBinding('note-right-edge', 'double-click', { kind: 'delete-note' }),
    pointerBinding('time-axis', 'click', { kind: 'head-scrub' }),
    pointerBinding('time-axis', 'click', { kind: 'none' }, ['ctrl']),
    pointerBinding('time-axis', 'click', { kind: 'none' }, ['meta']),
    pointerBinding('time-axis', 'drag', { kind: 'head-scrub' }),
    pointerBinding('time-axis', 'drag', { kind: 'time-range' }, ['ctrl']),
    pointerBinding('time-axis', 'drag', { kind: 'time-range' }, ['meta']),
    pointerBinding('time-axis', 'drag', { kind: 'loop-range' }, [], 'right'),
    pointerBinding('time-axis', 'click', { kind: 'loop-clear' }, [], 'right'),
    pointerBinding('time-marker', 'click', { kind: 'head-scrub' }),
    pointerBinding('time-marker', 'click', { kind: 'none' }, ['ctrl']),
    pointerBinding('time-marker', 'click', { kind: 'none' }, ['meta']),
    pointerBinding('time-marker', 'drag', { kind: 'none' }),
    pointerBinding('time-marker', 'drag', { kind: 'time-range' }, ['ctrl']),
    pointerBinding('time-marker', 'drag', { kind: 'time-range' }, ['meta']),
    pointerBinding('time-marker', 'drag', { kind: 'loop-range' }, [], 'right'),
    pointerBinding('time-marker', 'click', { kind: 'loop-clear' }, [], 'right'),
    pointerBinding('keyboard', 'click', { kind: 'input-note' }),
    pointerBinding(
      'keyboard',
      'click',
      { kind: 'select', operation: 'replace' },
      ['ctrl'],
    ),
    pointerBinding(
      'keyboard',
      'click',
      { kind: 'select', operation: 'replace' },
      ['meta'],
    ),
    pointerBinding('keyboard', 'click', { kind: 'select', operation: 'add' }, [
      'ctrl',
      'shift',
    ]),
    pointerBinding('keyboard', 'click', { kind: 'select', operation: 'add' }, [
      'meta',
      'shift',
    ]),
    pointerBinding('keyboard', 'drag', { kind: 'input-note' }),
    pointerBinding('keyboard', 'drag', { kind: 'none' }, ['ctrl']),
    pointerBinding('keyboard', 'drag', { kind: 'none' }, ['meta']),
    pointerBinding('tonnetz-node', 'click', { kind: 'input-note' }),
    pointerBinding('tonnetz-node', 'drag', { kind: 'input-note' }),
    pointerBinding(
      'roll-empty',
      'wheel',
      { kind: 'pan', axis: 'time' },
      ['shift'],
      'left',
      'y-or-x',
    ),
    pointerBinding(
      'roll-empty',
      'wheel',
      { kind: 'zoom', axis: 'time' },
      ['ctrl'],
      'left',
      'y',
    ),
    pointerBinding(
      'roll-empty',
      'wheel',
      { kind: 'none' },
      ['ctrl'],
      'left',
      'x',
    ),
    pointerBinding(
      'roll-empty',
      'wheel',
      { kind: 'zoom', axis: 'pitch' },
      ['ctrl', 'shift'],
      'left',
      'y-or-x',
    ),
    pointerBinding(
      'roll-empty',
      'wheel',
      { kind: 'pan', axis: 'time' },
      [],
      'left',
      'x',
    ),
    pointerBinding(
      'roll-empty',
      'wheel',
      { kind: 'pan', axis: 'pitch' },
      [],
      'left',
      'y',
    ),
    ...(
      [
        'note-body',
        'note-left-edge',
        'note-right-edge',
        'velocity-tip',
        'velocity-background',
      ] as const
    ).flatMap((context) => [
      pointerBinding(
        context,
        'wheel',
        { kind: 'pan', axis: 'time' },
        [],
        'left',
        'x',
      ),
      pointerBinding(
        context,
        'wheel',
        { kind: 'pan', axis: 'pitch' },
        [],
        'left',
        'y',
      ),
      pointerBinding(
        context,
        'wheel',
        { kind: 'pan', axis: 'time' },
        ['shift'],
        'left',
        'y-or-x',
      ),
      pointerBinding(
        context,
        'wheel',
        { kind: 'zoom', axis: 'time' },
        ['ctrl'],
        'left',
        'y',
      ),
      pointerBinding(context, 'wheel', { kind: 'none' }, ['ctrl'], 'left', 'x'),
      pointerBinding(
        context,
        'wheel',
        { kind: 'zoom', axis: 'pitch' },
        ['ctrl', 'shift'],
        'left',
        'y-or-x',
      ),
    ]),
    ...(['keyboard', 'tonnetz-node'] as const).flatMap((context) => [
      pointerBinding(
        context,
        'wheel',
        { kind: 'pan', axis: 'pitch' },
        [],
        'left',
        'y',
      ),
      pointerBinding(
        context,
        'wheel',
        context === 'keyboard'
          ? { kind: 'none' }
          : { kind: 'pan', axis: 'tonnetz-x' },
        [],
        'left',
        'x',
      ),
      pointerBinding(
        context,
        'wheel',
        context === 'keyboard'
          ? { kind: 'none' }
          : { kind: 'pan', axis: 'tonnetz-x' },
        ['shift'],
        'left',
        'y-or-x',
      ),
      pointerBinding(
        context,
        'wheel',
        { kind: 'zoom', axis: 'pitch' },
        ['ctrl'],
        'left',
        'y-or-x',
      ),
      pointerBinding(context, 'wheel', { kind: 'none' }, ['ctrl'], 'left', 'x'),
      pointerBinding(
        context,
        'wheel',
        { kind: 'zoom', axis: 'pitch' },
        ['ctrl', 'shift'],
        'left',
        'y-or-x',
      ),
      pointerBinding(
        context,
        'drag',
        { kind: 'pan', axis: 'pitch' },
        [],
        'middle',
      ),
    ]),
    pointerBinding('velocity-tip', 'drag', { kind: 'velocity-drag' }),
    pointerBinding('velocity-background', 'drag', { kind: 'velocity-curve' }),
    pointerBinding('track-row', 'click', { kind: 'select-track' }),
    pointerBinding('track-row', 'double-click', { kind: 'rename-track' }),
    pointerBinding('track-row', 'drag', { kind: 'reorder-track' }),
    pointerBinding('track-visibility', 'click', {
      kind: 'toggle-track-visibility',
    }),
    pointerBinding('track-visibility', 'click', { kind: 'show-only-track' }, [
      'shift',
    ]),
    pointerBinding('track-solo', 'click', { kind: 'toggle-track-solo' }),
    pointerBinding('track-solo', 'click', { kind: 'solo-track' }, ['alt']),
    pointerBinding('active-gesture', 'press', { kind: 'cancel' }, [], 'right'),
  ];
  const gestureModifiers: GestureModifierBinding[] = [
    Object.freeze({
      scope: 'move',
      modifiers: Object.freeze(['ctrl'] as const),
      effect: Object.freeze({ kind: 'duplicate' as const }),
    }),
    Object.freeze({
      scope: 'move',
      modifiers: Object.freeze(['meta'] as const),
      effect: Object.freeze({ kind: 'duplicate' as const }),
    }),
    ...(['input', 'move', 'resize'] as const).map((scope) =>
      Object.freeze({
        scope,
        modifiers: Object.freeze(['alt'] as const),
        effect: Object.freeze({ kind: 'snap' as const, value: 'off' as const }),
      }),
    ),
    Object.freeze({
      scope: 'move',
      modifiers: Object.freeze(['shift'] as const),
      effect: Object.freeze({
        kind: 'axis' as const,
        value: 'dominant' as const,
      }),
    }),
    ...(['marquee', 'time-range'] as const).map((scope) =>
      Object.freeze({
        scope,
        modifiers: Object.freeze(['shift'] as const),
        effect: Object.freeze({
          kind: 'selection' as const,
          operation: 'add' as const,
        }),
      }),
    ),
    ...(['ctrl', 'meta'] as const).flatMap((modifier) => [
      Object.freeze({
        scope: 'marquee' as const,
        modifiers: Object.freeze([modifier] as const),
        effect: Object.freeze({
          kind: 'selection' as const,
          operation: 'toggle' as const,
        }),
      }),
      Object.freeze({
        scope: 'marquee' as const,
        modifiers: Object.freeze(
          modifier === 'ctrl'
            ? (['ctrl', 'shift'] as const)
            : (['shift', 'meta'] as const),
        ),
        effect: Object.freeze({
          kind: 'selection' as const,
          operation: 'add' as const,
        }),
      }),
    ]),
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

export function createDefaultAppConfig(): AppConfig {
  return Object.freeze({
    version: 0,
    preferences: Object.freeze({
      headAfterInsert: DEFAULT_HEAD_AFTER_INSERT,
      snapEnabled: DEFAULT_SNAP_ENABLED,
      grid: DEFAULT_GRID,
      followPlayback: DEFAULT_FOLLOW_PLAYBACK,
      metronomeEnabled: DEFAULT_METRONOME_ENABLED,
      pasteToSourceTrack: DEFAULT_PASTE_TO_SOURCE_TRACK,
      velocityLaneVisible: DEFAULT_VELOCITY_LANE_VISIBLE,
    }),
    keymap: createDefaultKeymap(),
    appearance: createDefaultAppearance(),
    mouse: createDefaultMousePreferences(),
  });
}

export function createDefaultAudioConfig(): AudioConfig {
  return Object.freeze({
    waveform: DEFAULT_AUDIO_WAVEFORM,
    volume: DEFAULT_AUDIO_VOLUME,
    attackSeconds: DEFAULT_AUDIO_ATTACK_SECONDS,
    releaseSeconds: DEFAULT_AUDIO_RELEASE_SECONDS,
    auditionMinSeconds: DEFAULT_AUDITION_MIN_SECONDS,
    auditionMaxSeconds: DEFAULT_AUDITION_MAX_SECONDS,
    scheduleAheadSeconds: DEFAULT_SCHEDULE_AHEAD_SECONDS,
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

export function createDefaultViewConfig(): ViewConfig {
  return Object.freeze({
    tonnetzHorizontalForm: DEFAULT_TONNETZ_HORIZONTAL,
    tonnetzHorizontalRatio: DEFAULT_TONNETZ_HORIZONTAL_RATIO,
    tonnetzNodeRadiusRatio: DEFAULT_TONNETZ_NODE_RADIUS_RATIO,
    tonnetzRingGapRatio: DEFAULT_TONNETZ_RING_GAP_RATIO,
    tonnetzRingWidthRatio: DEFAULT_TONNETZ_RING_WIDTH_RATIO,
    tonnetzNodeBorderWidthRatio: DEFAULT_TONNETZ_NODE_BORDER_WIDTH_RATIO,
    tonnetzEdgeWidthRatio: DEFAULT_TONNETZ_EDGE_WIDTH_RATIO,
    tonnetzLabelFontRatio: DEFAULT_TONNETZ_LABEL_FONT_RATIO,
    tonnetzLabelMinFontPx: DEFAULT_TONNETZ_LABEL_MIN_FONT_PX,
    velocityTipHandlePx: DEFAULT_VELOCITY_TIP_HANDLE_PX,
    tonnetzAreaWidthPx: DEFAULT_TONNETZ_AREA_WIDTH_PX,
    keyboardAreaWidthPx: DEFAULT_KEYBOARD_AREA_WIDTH_PX,
    rulerHeightPx: DEFAULT_RULER_HEIGHT_PX,
    velocityLaneHeightPx: DEFAULT_VELOCITY_LANE_HEIGHT_PX,
    trackPanelWidthPx: DEFAULT_TRACK_PANEL_WIDTH_PX,
    trackPanelCollapsedWidthPx: DEFAULT_TRACK_PANEL_COLLAPSED_WIDTH_PX,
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

const DEFAULT_BASIS_ID = 'minor-major-thirds' as BasisId;
const DEFAULT_TRACK_ID = 'track-1' as TrackId;

export function createDefaultSpace(): MusicalSpace {
  return {
    basis: {
      id: DEFAULT_BASIS_ID,
      generators: DEFAULT_BASIS_GENERATORS,
    },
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

export function createDefaultProject(): Project {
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
        colorIndex: 0,
        color: null,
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

  return {
    editHead: 0 as EditorSession['editHead'],
    selection: [],
    editTrackId,
    trackViews: Object.freeze({}),
    headAfterInsert: DEFAULT_HEAD_AFTER_INSERT,
    snapEnabled: DEFAULT_SNAP_ENABLED,
    followPlayback: DEFAULT_FOLLOW_PLAYBACK,
    loop: null,
    loopEnabled: DEFAULT_LOOP_ENABLED,
    metronomeEnabled: DEFAULT_METRONOME_ENABLED,
    pasteToSourceTrack: DEFAULT_PASTE_TO_SOURCE_TRACK,
    velocityLaneVisible: DEFAULT_VELOCITY_LANE_VISIBLE,
    grid: DEFAULT_GRID,
    viewport: {
      scrollTick: 0 as EditorSession['viewport']['scrollTick'],
      pixelsPerTick: DEFAULT_PIXELS_PER_QUARTER / project.ppq,
      pitchRowHeight: DEFAULT_PITCH_ROW_HEIGHT_PX,
      scrollY:
        (MIDI_NOTE_MAX - DEFAULT_ORIGIN_MIDI_NOTE - 12) *
        DEFAULT_PITCH_ROW_HEIGHT_PX,
      tonnetzPanX: 0,
    },
  };
}
