import type {
  DurationPolicy,
  PitchAxis,
  Point,
  Rect,
  SnapPolicy,
  TimeAxis,
} from '../../core/geometry';
import type {
  PythagoreanMonzo,
  Note,
  NoteId,
  MusicalSpace,
  Tick,
  TickDuration,
  TrackId,
  RepresentativeProjection,
  Velocity,
} from '../../core/model';
import type { PointerHeadAfterEdit } from '../config';
import type { GestureOptions, MousePreferences } from '../config';
import type {
  LoopRange,
  HeadAfterInsert,
  TimelineMaps,
  TimelinePointRef,
} from '../editor';
import type { NotePreview } from '../scene';
import type { PointerButton } from './editor-types';
import type { GestureCommit, NoteEditTarget } from './note-commands';
import type { PitchSystem } from '../../core/pitch';
import type { GridMap } from '../../core/timeline';

export type NoteInputStart = Readonly<{
  kind: 'input';
  pointerId: number;
  startPoint: Point;
  pitch: PythagoreanMonzo;
  anchor: Tick;
  anchorOffsetPx: number;
  trackId: TrackId;
  velocity: Velocity;
  noteId: NoteId;
  pixelsPerTick: number;
  durationPolicy: DurationPolicy;
  headAfterInsert: HeadAfterInsert;
  afterInputSelection: MousePreferences['editing']['afterInputSelection'];
  direction: 'forward' | 'both';
  pitchTracking: Readonly<{
    pitchAxis: PitchAxis;
    pitchSystem: PitchSystem;
    space: MusicalSpace;
    projection: RepresentativeProjection;
  }> | null;
  options: GestureOptions;
}>;

export type MarqueeCandidate = Readonly<{ id: NoteId; rect: Rect }>;

export type EditorSelection = Readonly<{
  notes: readonly NoteId[];
  timelinePoints: readonly TimelinePointRef[];
}>;

export type MarqueeStart = Readonly<{
  kind: 'marquee';
  pointerId: number;
  startPoint: Point;
  button: PointerButton;
  selectionHit: MousePreferences['editing']['selectionHit'];
  baseSelection: EditorSelection;
  candidates: readonly MarqueeCandidate[];
  bounds: Rect;
  dragThresholdPx: number;
  options: GestureOptions;
}>;

export type TimeRangeCandidate = Readonly<{
  id: NoteId;
  start: Tick;
  end: Tick;
}>;

export type TimeRangeStart = Readonly<{
  kind: 'time-range';
  pointerId: number;
  startPoint: Point;
  selectionHit: MousePreferences['editing']['selectionHit'];
  baseSelection: EditorSelection;
  candidates: readonly TimeRangeCandidate[];
  timelineCandidates: readonly TimelinePointRef[];
  bounds: Rect;
  originTick: number;
  pixelsPerTick: number;
  dragThresholdPx: number;
  options: GestureOptions;
}>;

export type LoopRangeStart = Readonly<{
  kind: 'loop-range';
  pointerId: number;
  startPoint: Point;
  timeAxis: TimeAxis;
  snap: SnapPolicy;
  bounds: Rect;
  dragThresholdPx: number;
  fixedTick: Tick | null;
}>;

export type NoteEditStartBase = Readonly<{
  pointerId: number;
  startPoint: Point;
  targets: readonly NoteEditTarget[];
  clickSelection: EditorSelection | null;
  pixelsPerTick: number;
  grid: GridMap;
  dragThresholdPx: number;
  headAfterInsert: HeadAfterInsert;
  headAfterEdit: PointerHeadAfterEdit;
}>;

export type MoveGrab =
  | Readonly<{ kind: 'note'; id: NoteId }>
  | Readonly<{ kind: 'timeline-point'; point: TimelinePointRef }>;

export type NoteEditMoveStart = NoteEditStartBase &
  Readonly<{
    kind: 'move';
    timelineMaps: TimelineMaps;
    grab: MoveGrab;
    timelinePoints: readonly TimelinePointRef[];
    pitch: Readonly<{
      rowHeight: number;
      space: MusicalSpace;
      projection: RepresentativeProjection;
      pitchSystem: PitchSystem;
    }> | null;
    copyIds: readonly NoteId[];
    moveSnap: 'relative' | 'absolute';
    options: GestureOptions;
  }>;

export type NoteEditResizeStart = NoteEditStartBase &
  Readonly<{
    kind: 'resize-start' | 'resize-end';
    grabbedId: NoteId;
    resizeSnap: 'relative' | 'absolute';
    resizeCrossing: 'stop' | 'reverse';
    resizeMinimum: 'individual' | 'group';
    minDuration: TickDuration;
  }>;

export type NoteEditStart = NoteEditMoveStart | NoteEditResizeStart;

export type NoteMoveGestureState = Readonly<{
  status: 'active';
  kind: 'note-edit';
  context: NoteEditMoveStart;
  dragged: boolean;
  copy: boolean;
  initialAxis: 'time' | 'pitch' | null;
  steps: number;
  tickDelta: number;
  timelineMaps: TimelineMaps;
  results: readonly Note[];
  head: Tick | null;
}>;

export type NoteResizeGestureState = Readonly<{
  status: 'active';
  kind: 'note-edit';
  context: NoteEditResizeStart;
  dragged: boolean;
  resizeSide: 'left' | 'right';
  resizeNext: Tick | null;
  results: readonly Note[];
  head: Tick | null;
}>;

export type NoteEditGestureState =
  NoteMoveGestureState | NoteResizeGestureState;

export type VelocityEditStart = Readonly<{
  kind: 'velocity';
  pointerId: number;
  startPoint: Point;
  grabbedId: NoteId;
  targets: readonly Note[];
  area: Rect;
}>;

export type VelocityCurveStem = Readonly<{ x: number; note: Note }>;

export type VelocityCurveStart = Readonly<{
  kind: 'velocity-curve';
  pointerId: number;
  startPoint: Point;
  stems: readonly VelocityCurveStem[];
  area: Rect;
}>;

export type GestureStart =
  | NoteInputStart
  | NoteEditStart
  | VelocityEditStart
  | VelocityCurveStart
  | MarqueeStart
  | TimeRangeStart
  | LoopRangeStart;

export type GestureState =
  | Readonly<{ status: 'idle' }>
  | Readonly<{
      status: 'active';
      kind: 'input';
      context: NoteInputStart;
      preview: NotePreview;
      dragged: boolean;
    }>
  | NoteMoveGestureState
  | NoteResizeGestureState
  | Readonly<{
      status: 'active';
      kind: 'marquee';
      context: MarqueeStart;
      rect: Rect | null;
      selection: EditorSelection;
    }>
  | Readonly<{
      status: 'active';
      kind: 'time-range';
      context: TimeRangeStart;
      rect: Rect | null;
      selection: EditorSelection;
    }>
  | Readonly<{
      status: 'active';
      kind: 'loop-range';
      context: LoopRangeStart;
      rect: Rect | null;
      loopRange: LoopRange | null;
    }>
  | Readonly<{
      status: 'active';
      kind: 'velocity-edit';
      context: VelocityEditStart;
      results: readonly Note[];
    }>
  | Readonly<{
      status: 'active';
      kind: 'velocity-curve';
      context: VelocityCurveStart;
      lastPoint: Point;
      velocities: ReadonlyMap<NoteId, Velocity>;
    }>;

export type GestureInput =
  | Readonly<{ type: 'begin'; context: GestureStart }>
  | Readonly<{
      type: 'move';
      pointerId: number;
      point: Point;
      options: GestureOptions;
    }>
  | Readonly<{
      type: 'end';
      pointerId: number;
      point: Point;
      options: GestureOptions;
    }>
  | Readonly<{ type: 'cancel'; reason: import('./editor-types').CancelReason }>;

export type AuditionRequest =
  | Readonly<{
      type: 'start';
      pitch: PythagoreanMonzo;
      velocity: Velocity;
    }>
  | Readonly<{
      type: 'start-voice';
      key: string;
      trackId: TrackId;
      pitch: PythagoreanMonzo;
      velocity: Velocity;
    }>
  | Readonly<{
      type: 'stop-voice';
      key: string;
      mode: 'finish' | 'cut';
    }>
  | Readonly<{ type: 'stop-all'; mode: 'cut' }>
  | Readonly<{ type: 'stop'; mode: 'finish' | 'cut' }>;

export type GestureTransition = Readonly<{
  state: GestureState;
  commit: GestureCommit | null;
  audition: AuditionRequest | null;
}>;
