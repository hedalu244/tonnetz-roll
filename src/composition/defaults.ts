import type { HeadAfterInsert } from '../application/editor';
import type {
  BasisDefinition,
  BasisId,
  MeterPoint,
  MusicalSpace,
  Project,
  TrackId,
} from '../core/model';
import { MIDI_NOTE_MAX, validateProject } from '../core/model';
import type { MidiPitchReference } from '../core/pitch';
import type { EditorSession } from '../application/editor';
import type { ViewConfig } from '../application/config';

export const DEFAULT_PPQ = 960 satisfies number;
export const DEFAULT_TEMPO_BPM = 120 satisfies number;
export const DEFAULT_METER = Object.freeze({
  numerator: 4,
  denominator: 4,
} as const satisfies Omit<MeterPoint, 'at'>);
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
export const DEFAULT_NOTE_LENGTH_QUARTERS = 0.25 satisfies number;
export const DEFAULT_SNAP_QUARTERS = 0.25 satisfies number;
export const MIN_NOTE_DURATION_TICKS = 1 satisfies number;
export const DEFAULT_VELOCITY = 96 as const satisfies number;
export const DEFAULT_HEAD_AFTER_INSERT = 'hold' satisfies HeadAfterInsert;
export const DEFAULT_DRAG_THRESHOLD_PX = 4 satisfies number;
export const DEFAULT_PITCH_ROW_HEIGHT_PX = 16 satisfies number;
export const DEFAULT_PIXELS_PER_QUARTER = 120 satisfies number;
export const DEFAULT_TONNETZ_HORIZONTAL_RATIO = 1 satisfies number;
export const DEFAULT_TONNETZ_NODE_RADIUS_PX = 28 satisfies number;
export const DEFAULT_TONNETZ_AREA_WIDTH_PX = 440 satisfies number;
export const DEFAULT_KEYBOARD_AREA_WIDTH_PX = 96 satisfies number;
export const DEFAULT_RULER_HEIGHT_PX = 28 satisfies number;
export const DEFAULT_MIN_GRID_LINE_SPACING_PX = 10 satisfies number;
export const DEFAULT_MIN_BAR_LABEL_SPACING_PX = 40 satisfies number;

export const DEFAULT_MIDI_REFERENCE: MidiPitchReference = Object.freeze({
  note: 69,
  hz: 440,
  toleranceSemitones: 1e-6,
});

export function createDefaultViewConfig(): ViewConfig {
  return Object.freeze({
    tonnetzHorizontalForm: DEFAULT_TONNETZ_HORIZONTAL,
    tonnetzHorizontalRatio: DEFAULT_TONNETZ_HORIZONTAL_RATIO,
    tonnetzNodeRadiusPx: DEFAULT_TONNETZ_NODE_RADIUS_PX,
    tonnetzAreaWidthPx: DEFAULT_TONNETZ_AREA_WIDTH_PX,
    keyboardAreaWidthPx: DEFAULT_KEYBOARD_AREA_WIDTH_PX,
    rulerHeightPx: DEFAULT_RULER_HEIGHT_PX,
    minGridLineSpacingPx: DEFAULT_MIN_GRID_LINE_SPACING_PX,
    minBarLabelSpacingPx: DEFAULT_MIN_BAR_LABEL_SPACING_PX,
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
    schemaVersion: 1,
    title: 'Untitled',
    ppq: DEFAULT_PPQ,
    space: createDefaultSpace(),
    tracks: [{ id: DEFAULT_TRACK_ID, name: 'Track 1', midiChannel: 0 }],
    notes: [],
    tempoMap: [
      {
        at: 0 as Project['tempoMap'][number]['at'],
        microsecondsPerQuarter: 60_000_000 / DEFAULT_TEMPO_BPM,
      },
    ],
    meterMap: [{ at: 0 as MeterPoint['at'], ...DEFAULT_METER }],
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
    analysisTrack: 'all',
    headAfterInsert: DEFAULT_HEAD_AFTER_INSERT,
    snapEnabled: true,
    snapQuarters: DEFAULT_SNAP_QUARTERS,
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
