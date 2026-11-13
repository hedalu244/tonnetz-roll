import {
  midiNoteAtY,
  spanFromDrag,
  tickToX,
  xToTick,
} from '../../core/geometry';
import type { PitchAxis } from '../../core/geometry';
import type { GridMap, GridSpec } from '../../core/timeline';
import type {
  DragSpan,
  DurationPolicy,
  Point,
  Rect,
  SnapPolicy,
  TimeAxis,
} from '../../core/geometry';
import type {
  AppearancePatch,
  KeyChord,
  Keymap,
  ConfigPatch,
  MousePreferences,
  GestureOptions,
  ResolvedAppearance,
  ShortcutCommand,
  PointerButton,
  PointerContext,
  PointerModifiers,
} from '../config';
import { normalizeKeyChord, sameKeyChord } from '../config';
import { sameNote } from '../../core/edit';
import type { EditCommand } from '../../core/edit';
import type {
  LatticePitch,
  Note,
  NoteId,
  OklchColor,
  ScaleDefinition,
  MusicalSpace,
  Tick,
  TickDuration,
  TrackId,
  RepresentativeProjection,
  Velocity,
} from '../../core/model';
import {
  makeDuration,
  makeTick,
  MIDI_NOTE_MAX,
  VELOCITY_MAX,
} from '../../core/model';
import {
  gridLineAfter,
  gridLineAt,
  gridLineBefore,
  gridShiftNear,
} from '../../core/timeline';
import { pitchFromMidi, pitchOffset } from '../../core/pitch';
import type { MidiPitchReference } from '../../core/pitch';
import { addNoteOffset, noteRangeHead, withVelocity } from './note-commands';
import type { GestureCommit, NoteEditTarget } from './note-commands';

export type { GestureCommit, NoteEditTarget } from './note-commands';
import type {
  EditSessionPatch,
  EditorState,
  HeadAfterInsert,
  LoopRange,
  TrackRow,
  TrackView,
} from '../editor';
import type { EditorArea, EditorScene, NotePreview, SceneSize } from '../scene';
import type { MidiDeviceInfo } from '../../ports';

export type CancelReason =
  'escape' | 'pointer-cancel' | 'capture-lost' | 'window-blur' | 'right-button';

export type GestureModifiers = import('../config').PointerModifiers;
export type { PointerButton } from '../config';
export type TrackPointerContext = Extract<
  PointerContext,
  'track-row' | 'track-visibility' | 'track-solo'
>;

export type NoteInputStart = Readonly<{
  kind: 'input';
  pointerId: number;
  startPoint: Point;
  pitch: LatticePitch;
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
    midiReference: MidiPitchReference;
    space: MusicalSpace;
    projection: RepresentativeProjection;
  }> | null;
  options: GestureOptions;
}>;

export type MarqueeCandidate = Readonly<{ id: NoteId; rect: Rect }>;

export type MarqueeStart = Readonly<{
  kind: 'marquee';
  pointerId: number;
  startPoint: Point;
  button: PointerButton;
  selectionHit: MousePreferences['editing']['selectionHit'];
  baseSelection: readonly NoteId[];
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
  baseSelection: readonly NoteId[];
  candidates: readonly TimeRangeCandidate[];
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
}>;

type NoteEditStartBase = Readonly<{
  pointerId: number;
  startPoint: Point;
  grabbedId: NoteId;
  targets: readonly NoteEditTarget[];
  clickSelection: readonly NoteId[] | null;
  pixelsPerTick: number;
  grid: GridMap;
  dragThresholdPx: number;
  headAfterInsert: HeadAfterInsert;
  velocity: Velocity;
}>;

type NoteEditMoveStart = NoteEditStartBase &
  Readonly<{
    kind: 'move';
    copyIds: readonly NoteId[];
    rowHeight: number;
    moveSnap: 'relative' | 'absolute';
    space: MusicalSpace;
    projection: RepresentativeProjection;
    options: GestureOptions;
  }>;

type NoteEditResizeStart = NoteEditStartBase &
  Readonly<{
    kind: 'resize-start' | 'resize-end';
    resizeSnap: 'relative' | 'absolute';
    resizeCrossing: 'stop' | 'reverse';
    resizeMinimum: 'individual' | 'group';
    minDuration: TickDuration;
  }>;

export type NoteEditStart = NoteEditMoveStart | NoteEditResizeStart;

type NoteMoveGestureState = Readonly<{
  status: 'active';
  kind: 'note-edit';
  context: NoteEditMoveStart;
  dragged: boolean;
  copy: boolean;
  initialAxis: 'time' | 'pitch' | null;
  semitones: number;
  results: readonly Note[];
}>;

type NoteResizeGestureState = Readonly<{
  status: 'active';
  kind: 'note-edit';
  context: NoteEditResizeStart;
  dragged: boolean;
  resizeSide: 'left' | 'right';
  resizeNext: Tick | null;
  results: readonly Note[];
}>;

type NoteEditGestureState = NoteMoveGestureState | NoteResizeGestureState;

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
      selection: readonly NoteId[];
    }>
  | Readonly<{
      status: 'active';
      kind: 'time-range';
      context: TimeRangeStart;
      rect: Rect | null;
      selection: readonly NoteId[];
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
  | Readonly<{ type: 'cancel'; reason: CancelReason }>;

export type AuditionRequest =
  | Readonly<{
      type: 'start';
      pitch: LatticePitch;
      velocity: Velocity;
    }>
  | Readonly<{ type: 'stop'; mode: 'finish' | 'cut' }>;

export type GestureTransition = Readonly<{
  state: GestureState;
  commit: GestureCommit | null;
  audition: AuditionRequest | null;
}>;

export type HeadScrubState =
  | Readonly<{ status: 'idle' }>
  | Readonly<{
      status: 'active';
      pointerId: number;
      originHead: Tick;
    }>;

export type HeadScrubInput =
  | Readonly<{ type: 'begin'; pointerId: number; originHead: Tick }>
  | Readonly<{ type: 'end'; pointerId: number }>
  | Readonly<{ type: 'cancel' }>;

export type HeadScrubTransition = Readonly<{
  state: HeadScrubState;
  restoreHead: Tick | null;
}>;

export type ShortcutContext = Readonly<{
  textInputFocused: boolean;
  imeComposing: boolean;
  gestureActive: boolean;
}>;

export type EditorIntent =
  | Readonly<{ type: 'update-appearance'; patch: AppearancePatch }>
  | Readonly<{ type: 'update-keymap'; patch: Partial<Keymap> }>
  | Readonly<{ type: 'update-mouse'; patch: NonNullable<ConfigPatch['mouse']> }>
  | Readonly<{ type: 'set-tempo-at-head'; bpm: number }>
  | Readonly<{ type: 'delete-tempo-at-head' }>
  | Readonly<{ type: 'add-tempo-point-at-head' }>
  | Readonly<{
      type: 'set-meter-at-head';
      numerator: number;
      denominator: number;
    }>
  | Readonly<{ type: 'delete-meter-at-head' }>
  | Readonly<{ type: 'add-meter-point-at-head' }>
  | Readonly<{ type: 'set-scale-at-head'; scale: ScaleDefinition }>
  | Readonly<{ type: 'delete-scale-at-head' }>
  | Readonly<{ type: 'add-scale-point-at-head' }>
  | Readonly<{
      type: 'pointer-down';
      area: EditorArea;
      point: Point;
      pointerId: number;
      button: PointerButton;
      buttons: number;
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'pointer-move';
      pointerId: number;
      point: Point;
      buttons: number;
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'pointer-up';
      pointerId: number;
      point: Point;
      buttons: number;
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'pointer-modifiers';
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'pointer-wheel';
      area: EditorArea;
      point: Point;
      deltaX: number;
      deltaY: number;
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'pointer-click-count';
      area: EditorArea;
      point: Point;
      pointerId: number;
      button: PointerButton;
      detail: number;
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'track-pointer-down';
      trackId: TrackId;
      context: TrackPointerContext;
      point: Point;
      pointerId: number;
      button: PointerButton;
      buttons: number;
      modifiers: PointerModifiers;
    }>
  | Readonly<{
      type: 'track-pointer-move';
      pointerId: number;
      point: Point;
      buttons: number;
      modifiers: PointerModifiers;
      toIndex: number;
    }>
  | Readonly<{
      type: 'track-pointer-up';
      pointerId: number;
      point: Point;
      buttons: number;
      modifiers: PointerModifiers;
      toIndex: number;
    }>
  | Readonly<{ type: 'track-pointer-cancel'; pointerId: number }>
  | Readonly<{
      type: 'track-click-count';
      trackId: TrackId;
      context: TrackPointerContext;
      pointerId: number;
      button: PointerButton;
      detail: number;
    }>
  | Readonly<{ type: 'cancel-track-rename' }>
  | Readonly<{ type: 'close-context-menu' }>
  | Readonly<{ type: 'cancel-gesture'; reason: CancelReason }>
  | Readonly<{ type: 'app-hidden' }>
  | Readonly<{ type: 'refresh-midi-devices' }>
  | Readonly<{ type: 'connect-midi-device'; deviceId: string }>
  | Readonly<{ type: 'disconnect-midi-device' }>
  | Readonly<{ type: 'new-project' }>
  | Readonly<{ type: 'open-project' }>
  | Readonly<{ type: 'save-project' }>
  | Readonly<{ type: 'save-project-as' }>
  | Readonly<{ type: 'open-midi' }>
  | Readonly<{ type: 'open-dropped-file'; name: string; bytes: Uint8Array }>
  | Readonly<{ type: 'export-midi' }>
  | Readonly<{ type: 'confirm-replace' }>
  | Readonly<{ type: 'cancel-replace' }>
  | Readonly<{ type: 'restore-autosave' }>
  | Readonly<{ type: 'discard-autosave' }>
  | Readonly<{ type: 'set-edit-track'; trackId: TrackId }>
  | Readonly<{ type: 'add-track' }>
  | Readonly<{ type: 'delete-track'; trackId: TrackId }>
  | Readonly<{ type: 'rename-track'; trackId: TrackId; name: string }>
  | Readonly<{ type: 'move-track'; trackId: TrackId; toIndex: number }>
  | Readonly<{
      type: 'set-track-channel';
      trackId: TrackId;
      channel: number;
    }>
  | Readonly<{
      type: 'set-track-color';
      trackId: TrackId;
      color: OklchColor | null;
    }>
  | Readonly<{
      type: 'set-track-view';
      trackId: TrackId;
      changes: Partial<TrackView>;
    }>
  | Readonly<{ type: 'set-track-solo-exclusive'; trackId: TrackId }>
  | Readonly<{ type: 'show-only-track'; trackId: TrackId }>
  | Readonly<{ type: 'show-all-tracks' }>
  | Readonly<{ type: 'shortcut'; command: ShortcutCommand }>
  | Readonly<{ type: 'set-head-after-insert'; value: HeadAfterInsert }>
  | Readonly<{ type: 'set-paste-to-source-track'; value: boolean }>
  | Readonly<{ type: 'confirm-paste-unlock' }>
  | Readonly<{ type: 'cancel-paste-unlock' }>
  | Readonly<{ type: 'set-snap-enabled'; value: boolean }>
  | Readonly<{ type: 'set-follow-playback'; value: boolean }>
  | Readonly<{ type: 'resume-follow-playback' }>
  | Readonly<{ type: 'set-velocity-lane-visible'; value: boolean }>
  | Readonly<{ type: 'zoom-time'; factor: number; anchorX: number }>
  | Readonly<{ type: 'zoom-pitch'; factor: number; anchorY: number }>
  | Readonly<{ type: 'scroll-to'; axis: 'time' | 'pitch'; ratio: number }>
  | Readonly<{ type: 'scroll-pitch'; deltaY: number }>
  | Readonly<{ type: 'scroll-time'; deltaX: number }>
  | Readonly<{ type: 'pan-tonnetz'; deltaX: number }>
  | Readonly<{ type: 'set-grid'; value: GridSpec }>
  | Readonly<{ type: 'dismiss-notice'; id: string }>
  | Readonly<{ type: 'dismiss-all-notices' }>
  | Readonly<{ type: 'resize'; size: SceneSize }>;

export type Notice = Readonly<{
  id: string;
  severity: 'info' | 'warning';
  message: string;
}>;

export type MidiInputSnapshot = Readonly<{
  status: 'off' | 'connected';
  devices: readonly MidiDeviceInfo[];
  deviceId: string | null;
}>;

export type AppSnapshot = Readonly<{
  editor: EditorState;
  scene: EditorScene;
  appearance: ResolvedAppearance;
  keymap: Keymap;
  mouse: MousePreferences;
  contextMenu: Readonly<{ point: Point; targetId: NoteId | null }> | null;
  gridRounded: boolean;
  gestureActive: boolean;
  trackDrag: Readonly<{ trackId: TrackId; toIndex: number }> | null;
  renamingTrackId: TrackId | null;
  playing: boolean;
  followPlayback: 'on' | 'suspended' | 'off';
  canUndo: boolean;
  canRedo: boolean;
  pendingReplace: boolean;
  pendingRecovery: string | null;
  dirty: boolean;
  fileName: string;
  canPaste: boolean;
  pendingPasteUnlock: readonly string[] | null;
  loading: boolean;
  notices: readonly Notice[];
  midiInput: MidiInputSnapshot;
  trackRows: readonly TrackRow[];
  headTempo: Readonly<{
    bpm: number;
    hasPoint: boolean;
    isChangePoint: boolean;
  }>;
  headMeter: Readonly<{
    numerator: number;
    denominator: number;
    hasPoint: boolean;
    isChangePoint: boolean;
  }>;
  headScale: Readonly<{
    scale: ScaleDefinition;
    hasPoint: boolean;
    isChangePoint: boolean;
  }>;
}>;

export interface EditorController {
  getSnapshot(): AppSnapshot;
  subscribe(listener: () => void): () => void;
  dispatch(intent: EditorIntent): void;
  dispose(): void;
}

const IDLE_STATE: GestureState = Object.freeze({ status: 'idle' });
const FINISH_AUDITION: AuditionRequest = Object.freeze({
  type: 'stop',
  mode: 'finish',
});
const CUT_AUDITION: AuditionRequest = Object.freeze({
  type: 'stop',
  mode: 'cut',
});
const IDLE_HEAD_SCRUB: HeadScrubState = Object.freeze({ status: 'idle' });

export function reduceHeadScrub(
  state: HeadScrubState,
  input: HeadScrubInput,
): HeadScrubTransition {
  if (input.type === 'cancel') {
    return state.status === 'active'
      ? Object.freeze({ state: IDLE_HEAD_SCRUB, restoreHead: state.originHead })
      : Object.freeze({ state, restoreHead: null });
  }

  if (input.type === 'begin') {
    if (state.status !== 'idle')
      return Object.freeze({ state, restoreHead: null });
    return Object.freeze({
      state: Object.freeze({
        status: 'active',
        pointerId: input.pointerId,
        originHead: input.originHead,
      }),
      restoreHead: null,
    });
  }

  if (state.status !== 'active' || state.pointerId !== input.pointerId)
    return Object.freeze({ state, restoreHead: null });
  return Object.freeze({ state: IDLE_HEAD_SCRUB, restoreHead: null });
}

function transition(
  state: GestureState,
  commit: GestureCommit | null = null,
  audition: AuditionRequest | null = null,
): GestureTransition {
  return Object.freeze({ state, commit, audition });
}

function snapshotMarqueeContext(
  context: Extract<GestureStart, { kind: 'marquee' }>,
): Extract<GestureStart, { kind: 'marquee' }> {
  return Object.freeze({
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    selectionHit: context.selectionHit,
    baseSelection: Object.freeze([...context.baseSelection]),
    candidates: Object.freeze(
      context.candidates.map((candidate) =>
        Object.freeze({
          id: candidate.id,
          rect: Object.freeze({ ...candidate.rect }),
        }),
      ),
    ),
    bounds: Object.freeze({ ...context.bounds }),
    options: Object.freeze({ ...context.options }),
  });
}

function snapshotTimeRangeContext(
  context: Extract<GestureStart, { kind: 'time-range' }>,
): Extract<GestureStart, { kind: 'time-range' }> {
  return Object.freeze({
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    selectionHit: context.selectionHit,
    baseSelection: Object.freeze([...context.baseSelection]),
    candidates: Object.freeze(
      context.candidates.map((candidate) => Object.freeze({ ...candidate })),
    ),
    bounds: Object.freeze({ ...context.bounds }),
    options: Object.freeze({ ...context.options }),
  });
}

function snapshotLoopRangeContext(
  context: Extract<GestureStart, { kind: 'loop-range' }>,
): Extract<GestureStart, { kind: 'loop-range' }> {
  return Object.freeze({
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    timeAxis: Object.freeze({ ...context.timeAxis }),
    snap: Object.freeze({
      ...context.snap,
      grid: Object.freeze({ ...context.snap.grid }),
    }),
    bounds: Object.freeze({ ...context.bounds }),
  });
}

function snapshotVelocityContext(
  context: Extract<GestureStart, { kind: 'velocity' }>,
): Extract<GestureStart, { kind: 'velocity' }> {
  return Object.freeze({
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    targets: Object.freeze([...context.targets]),
    area: Object.freeze({ ...context.area }),
  });
}

function snapshotVelocityCurveContext(
  context: VelocityCurveStart,
): VelocityCurveStart {
  return Object.freeze({
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    stems: Object.freeze(
      context.stems.map((stem) => Object.freeze({ ...stem })),
    ),
    area: Object.freeze({ ...context.area }),
  });
}

function snapshotNoteEditContext(context: NoteEditStart): NoteEditStart {
  const snapshot = {
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    targets: Object.freeze([...context.targets]),
    clickSelection:
      context.clickSelection === null
        ? null
        : Object.freeze([...context.clickSelection]),
  };
  return context.kind === 'move'
    ? Object.freeze({
        ...snapshot,
        copyIds: Object.freeze([...context.copyIds]),
        options: Object.freeze({ ...context.options }),
      })
    : Object.freeze(snapshot);
}

function snapshotInputContext(
  context: Extract<GestureStart, { kind: 'input' }>,
): Extract<GestureStart, { kind: 'input' }> {
  const tracking = context.pitchTracking;
  const pitchTracking =
    tracking === null
      ? null
      : Object.freeze({
          ...tracking,
          pitchAxis: Object.freeze({ ...tracking.pitchAxis }),
          midiReference: Object.freeze({ ...tracking.midiReference }),
        });
  return Object.freeze({
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    pitch: Object.freeze({
      ...context.pitch,
      coord: Object.freeze({ ...context.pitch.coord }),
    }),
    durationPolicy: Object.freeze({
      ...context.durationPolicy,
      snap: Object.freeze({ ...context.durationPolicy.snap }),
    }),
    pitchTracking,
    afterInputSelection: context.afterInputSelection,
    options: Object.freeze({ ...context.options }),
  });
}

function snapshotContext(context: GestureStart): GestureStart {
  switch (context.kind) {
    case 'marquee':
      return snapshotMarqueeContext(context);
    case 'time-range':
      return snapshotTimeRangeContext(context);
    case 'loop-range':
      return snapshotLoopRangeContext(context);
    case 'velocity':
      return snapshotVelocityContext(context);
    case 'velocity-curve':
      return snapshotVelocityCurveContext(context);
    case 'input':
      return snapshotInputContext(context);
    default:
      return snapshotNoteEditContext(context);
  }
}

function previewFor(
  context: NoteInputStart,
  span: DragSpan,
  pitch: LatticePitch,
): NotePreview {
  if (span.direction === 'forward') {
    return Object.freeze({
      trackId: context.trackId,
      pitch,
      direction: span.direction,
      start: context.anchor,
      duration: span.duration,
      velocity: context.velocity,
      sourcePoint: context.startPoint,
    });
  }

  if (context.direction === 'forward') {
    return Object.freeze({
      trackId: context.trackId,
      pitch,
      direction: span.direction,
      start: context.anchor,
      duration: null,
      velocity: context.velocity,
      sourcePoint: context.startPoint,
    });
  }

  const clippedDuration = Math.min(span.duration, context.anchor);
  const durationResult = makeDuration(clippedDuration);
  const valid =
    context.anchor > 0 &&
    durationResult.ok &&
    durationResult.value >= context.durationPolicy.minDuration;
  return Object.freeze({
    trackId: context.trackId,
    pitch,
    direction: span.direction,
    start: valid
      ? ((context.anchor - clippedDuration) as Tick)
      : context.anchor,
    duration: valid ? durationResult.value : null,
    velocity: context.velocity,
    sourcePoint: context.startPoint,
  });
}

function previewAt(
  context: NoteInputStart,
  point: Point,
  alreadyDragged: boolean,
  options: GestureOptions,
  previousPitch: LatticePitch,
): Readonly<{
  preview: NotePreview;
  span: DragSpan;
}> {
  const span = spanFromDrag(
    point.x - context.startPoint.x,
    context.pixelsPerTick,
    context.anchor,
    {
      ...context.durationPolicy,
      snap: { ...context.durationPolicy.snap, enabled: options.snap },
    },
    alreadyDragged,
    context.anchorOffsetPx,
  );
  let pitch = previousPitch;
  if (context.pitchTracking !== null) {
    const midi = midiNoteAtY(
      context.pitchTracking.pitchAxis,
      context.pitchTracking.midiReference,
      point.y,
    );
    if (midi.ok) {
      const result = pitchFromMidi(
        context.pitchTracking.space,
        midi.value,
        context.pitchTracking.midiReference,
        context.pitchTracking.projection,
      );
      if (result.ok) pitch = result.value;
    }
  }
  return Object.freeze({ preview: previewFor(context, span, pitch), span });
}

function sameLatticePitch(left: LatticePitch, right: LatticePitch): boolean {
  return (
    left.basisId === right.basisId &&
    left.coord.u === right.coord.u &&
    left.coord.v === right.coord.v
  );
}

function commitFor(
  context: NoteInputStart,
  preview: NotePreview,
): GestureCommit | null {
  const duration = preview.duration;
  if (duration === null) return null;
  const end = preview.start + duration;
  if (!Number.isSafeInteger(end)) return null;

  const note: Note = Object.freeze({
    id: context.noteId,
    trackId: context.trackId,
    pitch: preview.pitch,
    start: preview.start,
    duration,
    velocity: preview.velocity,
  });
  const command: EditCommand = Object.freeze({
    type: 'insert-notes',
    notes: Object.freeze([note]),
  });
  const dragEnd =
    preview.direction === 'forward' ? (end as Tick) : preview.start;
  const after: EditSessionPatch = Object.freeze({
    ...(context.afterInputSelection === 'replace'
      ? { selection: 'affected' as const }
      : context.afterInputSelection === 'add'
        ? { selection: 'add-affected' as const }
        : {}),
    editHead:
      context.headAfterInsert === 'drag-start' ? context.anchor : dragEnd,
  });
  return Object.freeze({ command, after });
}

function unchangedNoteEdit(state: NoteEditGestureState): boolean {
  return state.results.every((note, index) => {
    const original = state.context.targets[index]?.note;
    return original !== undefined && sameNote(note, original);
  });
}

function unchangedNoteResults(
  context: Pick<NoteEditStartBase, 'targets'>,
): readonly Note[] {
  return Object.freeze(context.targets.map(({ note }) => note));
}

function moveNoteResults(
  context: NoteEditMoveStart,
  dx: number,
  dy: number,
  options: GestureOptions,
  initialAxis: 'time' | 'pitch' | null,
): Readonly<{ results: readonly Note[]; semitones: number }> {
  if (!Number.isFinite(dx) || !Number.isFinite(dy))
    return Object.freeze({
      results: unchangedNoteResults(context),
      semitones: 0,
    });

  let moveX = dx;
  let moveY = dy;
  if (
    options.axis === 'time' ||
    (options.axis === 'initial' && initialAxis === 'time')
  )
    moveY = 0;
  else if (
    options.axis === 'pitch' ||
    (options.axis === 'initial' && initialAxis === 'pitch')
  )
    moveX = 0;
  else if (options.axis === 'dominant') {
    if (Math.abs(moveX) >= Math.abs(moveY)) moveY = 0;
    else moveX = 0;
  }
  let lowestMidi = Number.POSITIVE_INFINITY;
  let highestMidi = Number.NEGATIVE_INFINITY;
  let minimumStart = Number.POSITIVE_INFINITY;
  let maxDelta = Number.POSITIVE_INFINITY;
  for (const { midi, note } of context.targets) {
    lowestMidi = Math.min(lowestMidi, midi);
    highestMidi = Math.max(highestMidi, midi);
    minimumStart = Math.min(minimumStart, note.start);
    maxDelta = Math.min(
      maxDelta,
      Number.MAX_SAFE_INTEGER - note.start - note.duration,
    );
  }
  const requestedSemitones = -Math.round(moveY / context.rowHeight);
  const semitones = Math.max(
    -lowestMidi,
    Math.min(MIDI_NOTE_MAX - highestMidi, requestedSemitones),
  );
  const offset = pitchOffset(context.space, semitones, context.projection);
  if (!offset.ok)
    return Object.freeze({
      results: unchangedNoteResults(context),
      semitones: 0,
    });

  const minDelta = -minimumStart;
  const snap = options.snap;
  const requestedDelta = moveX / context.pixelsPerTick;
  const grabbed = context.targets.find(
    ({ note }) => note.id === context.grabbedId,
  );
  if (grabbed === undefined)
    return Object.freeze({
      results: unchangedNoteResults(context),
      semitones: 0,
    });
  const rawDelta = snap
    ? context.moveSnap === 'relative'
      ? gridShiftNear(
          context.grid,
          grabbed.note.start,
          requestedDelta,
          minDelta,
        )
      : gridLineAt(
          context.grid,
          grabbed.note.start + requestedDelta,
          'nearest',
        ) - grabbed.note.start
    : Math.floor(requestedDelta + 0.5);
  const delta = Math.max(minDelta, Math.min(maxDelta, rawDelta));
  const results = context.targets.map(
    ({ note }) => addNoteOffset(note, offset.value, delta) ?? note,
  );
  return Object.freeze({ results: Object.freeze(results), semitones });
}

function resizeNoteResults(
  context: NoteEditResizeStart,
  dx: number,
  dy: number,
  options: GestureOptions,
  previousResizeSide: 'left' | 'right',
): Readonly<{
  results: readonly Note[];
  resizeSide: 'left' | 'right';
  resizeNext: Tick | null;
}> {
  if (!Number.isFinite(dx) || !Number.isFinite(dy))
    return Object.freeze({
      results: unchangedNoteResults(context),
      resizeSide: previousResizeSide,
      resizeNext: null,
    });

  const snap = options.snap;
  const grabbed = context.targets.find(
    ({ note }) => note.id === context.grabbedId,
  )?.note;
  if (grabbed === undefined)
    return Object.freeze({
      results: unchangedNoteResults(context),
      resizeSide: previousResizeSide,
      resizeNext: null,
    });
  const grabbedEnd = grabbed.start + grabbed.duration;
  const resizingEnd = context.kind === 'resize-end';
  const edge = resizingEnd ? grabbedEnd : grabbed.start;
  const raw = edge + dx / context.pixelsPerTick;
  let next = snap
    ? context.resizeSnap === 'absolute'
      ? gridLineAt(context.grid, raw, 'nearest')
      : edge +
        gridShiftNear(
          context.grid,
          edge as Tick,
          dx / context.pixelsPerTick,
          resizingEnd ? -Number.MAX_SAFE_INTEGER : -edge,
        )
    : Math.floor(raw + 0.5);
  const requestedNext = Math.min(Number.MAX_SAFE_INTEGER, next);
  next = resizingEnd ? requestedNext : Math.max(0, requestedNext);

  const canReverse =
    context.resizeCrossing === 'reverse' && context.targets.length === 1;
  const pivot = resizingEnd ? grabbed.start : grabbedEnd;
  if (canReverse) {
    next = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, next));
    let resizeSide =
      next > pivot ? 'right' : next < pivot ? 'left' : previousResizeSide;
    let start: number;
    let end: number;
    if (next !== pivot) {
      start = Math.min(next, pivot);
      end = Math.max(next, pivot);
    } else {
      const sideLength = (side: 'left' | 'right') => {
        if (!snap) return context.minDuration;
        return side === 'right'
          ? gridLineAfter(context.grid, pivot as Tick) - pivot
          : pivot - gridLineBefore(context.grid, pivot as Tick);
      };
      const length = sideLength(resizeSide);
      start = resizeSide === 'right' ? pivot : pivot - length;
      end = resizeSide === 'right' ? pivot + length : pivot;
      if (start < 0 || end > Number.MAX_SAFE_INTEGER) {
        const otherSide = resizeSide === 'right' ? 'left' : 'right';
        const otherLength = sideLength(otherSide);
        const otherStart = otherSide === 'right' ? pivot : pivot - otherLength;
        const otherEnd = otherSide === 'right' ? pivot + otherLength : pivot;
        if (otherStart >= 0 && otherEnd <= Number.MAX_SAFE_INTEGER) {
          resizeSide = otherSide;
          start = otherStart;
          end = otherEnd;
        }
      }
    }
    const startTick = makeTick(start);
    const duration = makeDuration(end - start);
    const results =
      startTick.ok && duration.ok
        ? Object.freeze([
            Object.freeze({
              ...grabbed,
              start: startTick.value,
              duration: duration.value,
            }),
          ])
        : Object.freeze([grabbed]);
    return Object.freeze({ results, resizeSide, resizeNext: next as Tick });
  }

  const groupMinimum =
    context.resizeMinimum === 'group' && context.targets.length > 1;
  if (!groupMinimum && resizingEnd && next <= grabbed.start) {
    next = snap
      ? gridLineAfter(context.grid, grabbed.start)
      : grabbed.start + context.minDuration;
  } else if (!groupMinimum && !resizingEnd && next >= grabbedEnd) {
    next = Math.max(
      0,
      snap
        ? gridLineBefore(context.grid, grabbedEnd as Tick)
        : grabbedEnd - context.minDuration,
    );
  }
  const requestedDelta = requestedNext - edge;
  const grabbedDelta = next - edge;
  let resizeDelta = requestedDelta;
  if (groupMinimum && resizingEnd) {
    const minimumDelta = Math.max(
      ...context.targets.map(({ note }) => context.minDuration - note.duration),
    );
    const maximumDelta = Math.min(
      ...context.targets.map(
        ({ note }) => Number.MAX_SAFE_INTEGER - note.start - note.duration,
      ),
    );
    resizeDelta = Math.max(
      minimumDelta,
      Math.min(maximumDelta, requestedDelta),
    );
  } else if (groupMinimum) {
    const minimumDelta = Math.max(
      ...context.targets.map(({ note }) => -note.start),
    );
    const maximumDelta = Math.min(
      ...context.targets.map(({ note }) => note.duration - context.minDuration),
    );
    resizeDelta = Math.max(
      minimumDelta,
      Math.min(maximumDelta, requestedDelta),
    );
  }

  const results = context.targets.map(({ note }) => {
    const end = note.start + note.duration;
    const delta = groupMinimum ? resizeDelta : grabbedDelta;
    if (resizingEnd) {
      const nextEnd = groupMinimum
        ? end + delta
        : Math.max(
            note.start + context.minDuration,
            Math.min(Number.MAX_SAFE_INTEGER, end + delta),
          );
      const duration = makeDuration(nextEnd - note.start);
      return duration.ok
        ? Object.freeze({ ...note, duration: duration.value })
        : note;
    }
    const start = groupMinimum
      ? note.start + delta
      : Math.max(0, Math.min(end - context.minDuration, note.start + delta));
    const tick = makeTick(start);
    const duration = makeDuration(end - start);
    return tick.ok && duration.ok
      ? Object.freeze({ ...note, start: tick.value, duration: duration.value })
      : note;
  });
  return Object.freeze({
    results: Object.freeze(results),
    resizeSide: previousResizeSide,
    resizeNext: next as Tick,
  });
}

function velocityEditResults(
  context: VelocityEditStart,
  point: Point,
): readonly Note[] {
  const grabbed = context.targets.find(({ id }) => id === context.grabbedId);
  if (
    grabbed === undefined ||
    !Number.isFinite(point.y) ||
    !Number.isFinite(context.area.height) ||
    context.area.height <= 0
  )
    return Object.freeze([...context.targets]);
  const grabbedVelocity = withVelocity(
    grabbed,
    grabbed.velocity +
      (VELOCITY_MAX * (context.startPoint.y - point.y)) / context.area.height,
  ).velocity;
  const delta = grabbedVelocity - grabbed.velocity;
  return Object.freeze(
    context.targets.map((note) => withVelocity(note, note.velocity + delta)),
  );
}

function velocityEditCommit(
  state: Extract<GestureState, { kind: 'velocity-edit' }>,
): GestureCommit | null {
  if (
    state.results.every(
      (note, index) => note.velocity === state.context.targets[index]?.velocity,
    )
  )
    return null;
  return Object.freeze({
    command: Object.freeze({
      type: 'replace-notes',
      notes: state.results,
    }),
    after: Object.freeze({}),
  });
}

function crossedVelocities(
  context: VelocityCurveStart,
  from: Point,
  to: Point,
  velocities: ReadonlyMap<NoteId, Velocity>,
): ReadonlyMap<NoteId, Velocity> {
  if (
    !Number.isFinite(from.x) ||
    !Number.isFinite(from.y) ||
    !Number.isFinite(to.x) ||
    !Number.isFinite(to.y) ||
    !Number.isFinite(context.area.height) ||
    context.area.height <= 0 ||
    from.x === to.x
  )
    return velocities;

  const minX = Math.min(from.x, to.x);
  const maxX = Math.max(from.x, to.x);
  let next: Map<NoteId, Velocity> | null = null;
  for (const stem of context.stems) {
    if (stem.x < minX || stem.x > maxX) continue;
    const y = from.y + ((to.y - from.y) * (stem.x - from.x)) / (to.x - from.x);
    const velocity = withVelocity(
      stem.note,
      VELOCITY_MAX * (1 - (y - context.area.y) / context.area.height),
    ).velocity;
    const previous = velocities.get(stem.note.id) ?? stem.note.velocity;
    if (velocity === previous) continue;
    if (next === null) next = new Map(velocities);
    next.set(stem.note.id, velocity);
  }
  return next ?? velocities;
}

function velocityCurveCommit(
  state: Extract<GestureState, { kind: 'velocity-curve' }>,
): GestureCommit | null {
  const notes: Note[] = [];
  for (const stem of state.context.stems) {
    const velocity = state.velocities.get(stem.note.id);
    if (velocity !== undefined && velocity !== stem.note.velocity)
      notes.push(withVelocity(stem.note, velocity));
  }
  if (notes.length === 0) return null;
  return Object.freeze({
    command: Object.freeze({
      type: 'replace-notes',
      notes: Object.freeze(notes),
    }),
    after: Object.freeze({}),
  });
}

export function isNoteMoveGesture(
  state: GestureState,
): state is NoteMoveGestureState {
  return (
    state.status === 'active' &&
    state.kind === 'note-edit' &&
    state.context.kind === 'move'
  );
}

function noteEditHead(state: NoteEditGestureState): Tick | null {
  if (!state.dragged || state.results.length === 0) return null;
  const grabbedIndex = state.context.targets.findIndex(
    ({ note }) => note.id === state.context.grabbedId,
  );
  const grabbed = state.results[grabbedIndex];
  if (grabbed === undefined) return null;
  if (isNoteMoveGesture(state))
    return noteRangeHead(
      state.results,
      state.context.headAfterInsert === 'drag-start'
        ? 'drag-start'
        : 'drag-end',
    );

  const original = state.context.targets[grabbedIndex]?.note;
  if (state.context.kind === 'resize-end') {
    if (
      state.context.resizeCrossing === 'reverse' &&
      state.context.targets.length === 1
    )
      return state.context.headAfterInsert === 'drag-start'
        ? (original?.start ?? null)
        : state.resizeNext;
    return (
      state.context.headAfterInsert === 'drag-start'
        ? grabbed.start
        : grabbed.start + grabbed.duration
    ) as Tick;
  }

  if (
    state.context.resizeCrossing === 'reverse' &&
    state.context.targets.length === 1
  )
    return state.context.headAfterInsert === 'drag-start'
      ? original === undefined
        ? null
        : ((original.start + original.duration) as Tick)
      : state.resizeNext;
  return (
    state.context.headAfterInsert === 'drag-start'
      ? grabbed.start + grabbed.duration
      : grabbed.start
  ) as Tick;
}

function commitNoteEdit(state: NoteEditGestureState): GestureCommit | null {
  if (!state.dragged) {
    return state.context.clickSelection === null
      ? null
      : Object.freeze({
          command: null,
          after: Object.freeze({ selection: state.context.clickSelection }),
        });
  }
  if (unchangedNoteEdit(state)) return null;

  const head = noteEditHead(state);
  if (head === null) return null;
  if (isNoteMoveGesture(state) && state.copy) {
    const notes = state.results.map((note, index) => {
      const id = state.context.copyIds[index];
      return id === undefined ? note : Object.freeze({ ...note, id });
    });
    return Object.freeze({
      command: Object.freeze({
        type: 'insert-notes',
        notes: Object.freeze(notes),
      }),
      after: Object.freeze({ selection: 'affected', editHead: head }),
    });
  }
  return Object.freeze({
    command: Object.freeze({ type: 'replace-notes', notes: state.results }),
    after: Object.freeze({
      selection: Object.freeze(
        state.context.targets.map(({ note }) => note.id),
      ),
      editHead: head,
    }),
  });
}

export function gestureNoteCommit(state: GestureState): GestureCommit | null {
  if (state.status !== 'active') return null;
  if (state.kind === 'input') return commitFor(state.context, state.preview);
  if (state.kind !== 'note-edit' || !state.dragged) return null;
  const commit = commitNoteEdit(state);
  return commit?.command === null ? null : commit;
}

function gestureEndCommit(state: GestureState): GestureCommit | null {
  const commit = gestureNoteCommit(state);
  if (commit !== null) return commit;
  return state.status === 'active' &&
    state.kind === 'note-edit' &&
    !state.dragged
    ? commitNoteEdit(state)
    : null;
}

export function gestureHead(state: GestureState): Tick | null {
  if (
    state.status === 'idle' ||
    state.kind === 'marquee' ||
    state.kind === 'time-range' ||
    state.kind === 'loop-range' ||
    state.kind === 'velocity-edit' ||
    state.kind === 'velocity-curve'
  )
    return null;
  if (state.kind === 'note-edit') return noteEditHead(state);
  if (
    state.context.headAfterInsert === 'drag-start' ||
    !state.dragged ||
    state.preview.duration === null
  ) {
    return state.context.anchor;
  }
  return state.preview.direction === 'forward'
    ? ((state.preview.start + state.preview.duration) as Tick)
    : state.preview.start;
}

const EMPTY_GESTURE_VELOCITIES: ReadonlyMap<NoteId, Velocity> = new Map();
const EMPTY_GESTURE_HIDDEN_NOTE_IDS: readonly NoteId[] = Object.freeze([]);

export function gestureVelocities(
  state: GestureState,
): ReadonlyMap<NoteId, Velocity> {
  if (state.status === 'active' && state.kind === 'velocity-curve')
    return state.velocities;
  if (state.status !== 'active' || state.kind !== 'velocity-edit')
    return EMPTY_GESTURE_VELOCITIES;
  return new Map(state.results.map((note) => [note.id, note.velocity]));
}

export function gesturePreviews(
  state: GestureState,
  replacements: ReadonlyMap<NoteId, Note> = new Map(),
): readonly NotePreview[] {
  if (state.status !== 'active') return Object.freeze([]);
  if (state.kind === 'input') {
    const replacement = replacements.get(state.context.noteId);
    return Object.freeze([
      replacement === undefined
        ? state.preview
        : Object.freeze({
            ...state.preview,
            start: replacement.start,
            duration: replacement.duration,
            pitch: replacement.pitch,
            velocity: replacement.velocity,
          }),
    ]);
  }
  if (state.kind !== 'note-edit' || !state.dragged) return Object.freeze([]);
  const direction = isNoteMoveGesture(state)
    ? 'backward'
    : state.resizeSide === 'right'
      ? 'forward'
      : 'backward';
  return Object.freeze(
    state.results.map((result, index) => {
      const id =
        isNoteMoveGesture(state) && state.copy
          ? (state.context.copyIds[index] ?? result.id)
          : result.id;
      const note = replacements.get(id) ?? result;
      return Object.freeze({
        trackId: note.trackId,
        pitch: note.pitch,
        direction,
        start: note.start,
        duration: note.duration,
        velocity: note.velocity,
        sourcePoint: state.context.startPoint,
      });
    }),
  );
}

export function gestureHiddenNoteIds(state: GestureState): readonly NoteId[] {
  if (
    state.status !== 'active' ||
    state.kind !== 'note-edit' ||
    !state.dragged ||
    (isNoteMoveGesture(state) && state.copy)
  )
    return EMPTY_GESTURE_HIDDEN_NOTE_IDS;
  return Object.freeze(state.context.targets.map(({ note }) => note.id));
}

export function gestureMarquee(state: GestureState): Rect | null {
  return state.status === 'active' &&
    (state.kind === 'marquee' || state.kind === 'time-range')
    ? state.rect
    : null;
}

export function gestureLoopRange(state: GestureState): LoopRange | null {
  return state.status === 'active' && state.kind === 'loop-range'
    ? state.loopRange
    : null;
}

export function gestureSelection(
  state: GestureState,
): readonly NoteId[] | null {
  return state.status === 'active' &&
    (state.kind === 'marquee' || state.kind === 'time-range') &&
    state.rect !== null
    ? state.selection
    : null;
}

function boundedPoint(point: Point, bounds: Rect): Point {
  return Object.freeze({
    x: Math.max(bounds.x, Math.min(bounds.x + bounds.width, point.x)),
    y: Math.max(bounds.y, Math.min(bounds.y + bounds.height, point.y)),
  });
}

function marqueeRect(context: MarqueeStart, point: Point): Rect {
  const start = boundedPoint(context.startPoint, context.bounds);
  const end = boundedPoint(point, context.bounds);
  return Object.freeze({
    x: Math.min(start.x, end.x),
    y: Math.min(start.y, end.y),
    width: Math.abs(end.x - start.x),
    height: Math.abs(end.y - start.y),
  });
}

function rectanglesOverlap(left: Rect, right: Rect): boolean {
  return (
    left.x < right.x + right.width &&
    left.x + left.width > right.x &&
    left.y < right.y + right.height &&
    left.y + left.height > right.y
  );
}

function rectangleSelectionHit(
  mode: MousePreferences['editing']['selectionHit'],
  region: Rect,
  note: Rect,
): boolean {
  if (mode === 'intersect') return rectanglesOverlap(region, note);
  if (mode === 'contain')
    return (
      note.x >= region.x &&
      note.x + note.width <= region.x + region.width &&
      note.y >= region.y &&
      note.y + note.height <= region.y + region.height
    );
  const onsetX = note.x;
  const onsetY = note.y + note.height / 2;
  return (
    onsetX >= region.x &&
    onsetX < region.x + region.width &&
    onsetY >= region.y &&
    onsetY < region.y + region.height
  );
}

function timeSelectionHit(
  mode: MousePreferences['editing']['selectionHit'],
  region: Readonly<{ start: number; end: number }>,
  note: Readonly<{ start: number; end: number }>,
): boolean {
  if (mode === 'intersect')
    return note.start < region.end && note.end > region.start;
  if (mode === 'contain')
    return note.start >= region.start && note.end <= region.end;
  return note.start >= region.start && note.start < region.end;
}

export function applySelectionOperation(
  base: readonly NoteId[],
  matches: readonly NoteId[],
  operation: GestureOptions['selectionOperation'],
): readonly NoteId[] {
  if (operation === 'replace') return Object.freeze([...matches]);
  if (operation === 'add') {
    const selected = [...base];
    for (const id of matches) {
      if (!selected.includes(id)) selected.push(id);
    }
    return Object.freeze(selected);
  }
  if (operation === 'remove') {
    const matchedIds = new Set(matches);
    return Object.freeze(base.filter((id) => !matchedIds.has(id)));
  }

  const selected = [...base];
  for (const id of matches) {
    const index = selected.indexOf(id);
    if (index < 0) selected.push(id);
    else selected.splice(index, 1);
  }
  return Object.freeze(selected);
}

function marqueeSelection(
  context: MarqueeStart,
  rect: Rect,
  options: GestureOptions,
): readonly NoteId[] {
  const selectedCandidates = context.candidates
    .filter(({ rect: candidateRect }) =>
      rectangleSelectionHit(context.selectionHit, rect, candidateRect),
    )
    .map(({ id }) => id);
  return applySelectionOperation(
    context.baseSelection,
    selectedCandidates,
    options.selectionOperation,
  );
}

function moveMarquee(
  context: MarqueeStart,
  previousRect: Rect | null,
  point: Point,
  options: GestureOptions,
): Readonly<{ rect: Rect | null; selection: readonly NoteId[] }> {
  const dx = point.x - context.startPoint.x;
  const dy = point.y - context.startPoint.y;
  if (previousRect === null && Math.hypot(dx, dy) <= context.dragThresholdPx)
    return Object.freeze({ rect: null, selection: context.baseSelection });
  const rect = marqueeRect(context, point);
  if (rect.width === 0 || rect.height === 0)
    return Object.freeze({ rect, selection: context.baseSelection });
  return Object.freeze({
    rect,
    selection: marqueeSelection(context, rect, options),
  });
}

function moveTimeRange(
  context: TimeRangeStart,
  previousRect: Rect | null,
  point: Point,
  options: GestureOptions,
): Readonly<{ rect: Rect | null; selection: readonly NoteId[] }> {
  const dx = point.x - context.startPoint.x;
  if (previousRect === null && Math.abs(dx) <= context.dragThresholdPx)
    return Object.freeze({ rect: null, selection: context.baseSelection });
  const startX = Math.max(
    context.bounds.x,
    Math.min(context.bounds.x + context.bounds.width, context.startPoint.x),
  );
  const endX = Math.max(
    context.bounds.x,
    Math.min(context.bounds.x + context.bounds.width, point.x),
  );
  const left = Math.min(startX, endX);
  const right = Math.max(startX, endX);
  const rect = Object.freeze({
    x: left,
    y: context.bounds.y,
    width: right - left,
    height: context.bounds.height,
  });
  const startTick =
    context.originTick + (left - context.bounds.x) / context.pixelsPerTick;
  const endTick =
    context.originTick + (right - context.bounds.x) / context.pixelsPerTick;
  if (right === left)
    return Object.freeze({ rect, selection: context.baseSelection });
  const overlapping = context.candidates
    .filter(({ start, end }) =>
      timeSelectionHit(
        context.selectionHit,
        { start: startTick, end: endTick },
        { start, end },
      ),
    )
    .map(({ id }) => id);
  return Object.freeze({
    rect,
    selection: applySelectionOperation(
      context.baseSelection,
      overlapping,
      options.selectionOperation,
    ),
  });
}

function moveLoopRange(
  context: LoopRangeStart,
  previousRect: Rect | null,
  point: Point,
): Readonly<{ rect: Rect | null; loopRange: LoopRange | null }> {
  if (
    previousRect === null &&
    Math.abs(point.x - context.startPoint.x) <= context.dragThresholdPx
  )
    return Object.freeze({ rect: null, loopRange: null });

  const clampX = (x: number) =>
    Math.max(
      context.bounds.x,
      Math.min(context.bounds.x + context.bounds.width, x),
    );
  const startX = clampX(context.startPoint.x);
  const endX = clampX(point.x);
  const first = xToTick(context.timeAxis, Math.min(startX, endX), context.snap);
  const last = xToTick(context.timeAxis, Math.max(startX, endX), context.snap);
  if (first === last)
    return Object.freeze({
      rect: Object.freeze({
        x: tickToX(context.timeAxis, first),
        y: context.bounds.y,
        width: 0,
        height: context.bounds.height,
      }),
      loopRange: null,
    });

  const start = first < last ? first : last;
  const end = first < last ? last : first;
  const x = tickToX(context.timeAxis, start);
  const right = tickToX(context.timeAxis, end);
  return Object.freeze({
    rect: Object.freeze({
      x,
      y: context.bounds.y,
      width: right - x,
      height: context.bounds.height,
    }),
    loopRange: Object.freeze({ start, end }),
  });
}

function reduceNoteMove(
  state: NoteMoveGestureState,
  input: Extract<GestureInput, { type: 'move' | 'end' }>,
): GestureTransition {
  const context = state.context;
  const dx = input.point.x - context.startPoint.x;
  const dy = input.point.y - context.startPoint.y;
  const crossedThreshold =
    Math.abs(dx) > context.dragThresholdPx ||
    Math.abs(dy) > context.dragThresholdPx;
  const dragged = state.dragged || crossedThreshold;
  const initialAxis =
    state.initialAxis ??
    (crossedThreshold
      ? Math.abs(dx) >= Math.abs(dy)
        ? 'time'
        : 'pitch'
      : null);
  const updated = dragged
    ? moveNoteResults(context, dx, dy, input.options, initialAxis)
    : { results: state.results, semitones: state.semitones };
  const nextState: NoteMoveGestureState = Object.freeze({
    status: 'active',
    kind: 'note-edit',
    context,
    dragged,
    copy: input.options.duplicate,
    initialAxis,
    semitones: updated.semitones,
    results: updated.results,
  });
  if (input.type === 'move') {
    let audition: AuditionRequest | null = null;
    if (nextState.semitones !== state.semitones) {
      const grabbed = context.targets.find(
        ({ note }) => note.id === context.grabbedId,
      );
      const offset = pitchOffset(
        context.space,
        nextState.semitones,
        context.projection,
      );
      if (grabbed !== undefined && offset.ok) {
        audition = Object.freeze({
          type: 'start',
          pitch: Object.freeze({
            ...grabbed.note.pitch,
            coord: Object.freeze({
              u: grabbed.note.pitch.coord.u + offset.value.u,
              v: grabbed.note.pitch.coord.v + offset.value.v,
            }),
          }),
          velocity: context.velocity,
        });
      }
    }
    return transition(nextState, null, audition);
  }
  return transition(IDLE_STATE, gestureEndCommit(nextState), FINISH_AUDITION);
}

function reduceNoteResize(
  state: NoteResizeGestureState,
  input: Extract<GestureInput, { type: 'move' | 'end' }>,
): GestureTransition {
  const context = state.context;
  const dx = input.point.x - context.startPoint.x;
  const dy = input.point.y - context.startPoint.y;
  const crossedThreshold = Math.abs(dx) > context.dragThresholdPx;
  const dragged = state.dragged || crossedThreshold;
  const updated = dragged
    ? resizeNoteResults(context, dx, dy, input.options, state.resizeSide)
    : {
        results: state.results,
        resizeSide: state.resizeSide,
        resizeNext: state.resizeNext,
      };
  const nextState: NoteResizeGestureState = Object.freeze({
    status: 'active',
    kind: 'note-edit',
    context,
    dragged,
    resizeSide: updated.resizeSide,
    resizeNext: updated.resizeNext,
    results: updated.results,
  });
  if (input.type === 'move') return transition(nextState);
  return transition(IDLE_STATE, gestureEndCommit(nextState), FINISH_AUDITION);
}

export function reduceGesture(
  state: GestureState,
  input: GestureInput,
): GestureTransition {
  if (input.type === 'begin') {
    if (state.status !== 'idle') return transition(state);
    const context = snapshotContext(input.context);
    if (context.kind === 'marquee') {
      const nextState: GestureState = Object.freeze({
        status: 'active',
        kind: 'marquee',
        context,
        rect: null,
        selection: context.baseSelection,
      });
      return transition(nextState);
    }
    if (context.kind === 'time-range') {
      const nextState: GestureState = Object.freeze({
        status: 'active',
        kind: 'time-range',
        context,
        rect: null,
        selection: context.baseSelection,
      });
      return transition(nextState);
    }
    if (context.kind === 'loop-range') {
      const nextState: GestureState = Object.freeze({
        status: 'active',
        kind: 'loop-range',
        context,
        rect: null,
        loopRange: null,
      });
      return transition(nextState);
    }
    if (context.kind === 'velocity') {
      const nextState: GestureState = Object.freeze({
        status: 'active',
        kind: 'velocity-edit',
        context,
        results: velocityEditResults(context, context.startPoint),
      });
      return transition(nextState);
    }
    if (context.kind === 'velocity-curve') {
      const nextState: GestureState = Object.freeze({
        status: 'active',
        kind: 'velocity-curve',
        context,
        lastPoint: context.startPoint,
        velocities: EMPTY_GESTURE_VELOCITIES,
      });
      return transition(nextState);
    }
    if (context.kind !== 'input') {
      const nextState: NoteEditGestureState =
        context.kind === 'move'
          ? Object.freeze({
              status: 'active',
              kind: 'note-edit',
              context,
              dragged: false,
              copy: context.options.duplicate,
              initialAxis: null,
              semitones: 0,
              results: unchangedNoteResults(context),
            })
          : Object.freeze({
              status: 'active',
              kind: 'note-edit',
              context,
              dragged: false,
              resizeSide: context.kind === 'resize-end' ? 'right' : 'left',
              resizeNext: null,
              results: unchangedNoteResults(context),
            });
      const grabbed = context.targets.find(
        ({ note }) => note.id === context.grabbedId,
      );
      const audition: AuditionRequest | null =
        grabbed === undefined
          ? null
          : Object.freeze({
              type: 'start',
              pitch: grabbed.note.pitch,
              velocity: context.velocity,
            });
      return transition(nextState, null, audition);
    }
    const preview = previewAt(
      context,
      context.startPoint,
      false,
      context.options,
      context.pitch,
    ).preview;
    const nextState: GestureState = Object.freeze({
      status: 'active',
      kind: 'input',
      context,
      preview,
      dragged: false,
    });
    const audition: AuditionRequest = Object.freeze({
      type: 'start',
      pitch: context.pitch,
      velocity: context.velocity,
    });
    return transition(nextState, null, audition);
  }

  if (state.status === 'idle') return transition(state);
  if (input.type === 'cancel')
    return transition(
      IDLE_STATE,
      null,
      state.kind === 'input' || state.kind === 'note-edit'
        ? CUT_AUDITION
        : null,
    );

  if (input.pointerId !== state.context.pointerId) return transition(state);

  if (state.kind === 'marquee') {
    const context = state.context;
    if (input.type === 'move') {
      const next = moveMarquee(context, state.rect, input.point, input.options);
      return transition(
        Object.freeze({
          status: 'active',
          kind: 'marquee',
          context,
          ...next,
        }),
      );
    }
    const next = moveMarquee(context, state.rect, input.point, input.options);
    return transition(
      IDLE_STATE,
      next.rect === null
        ? null
        : Object.freeze({
            command: null,
            after: Object.freeze({ selection: next.selection }),
          }),
    );
  }

  if (state.kind === 'time-range') {
    const context = state.context;
    if (input.type === 'move') {
      const next = moveTimeRange(
        context,
        state.rect,
        input.point,
        input.options,
      );
      return transition(
        Object.freeze({
          status: 'active',
          kind: 'time-range',
          context,
          ...next,
        }),
      );
    }
    const next = moveTimeRange(context, state.rect, input.point, input.options);
    return transition(
      IDLE_STATE,
      next.rect === null
        ? null
        : Object.freeze({
            command: null,
            after: Object.freeze({ selection: next.selection }),
          }),
    );
  }

  if (state.kind === 'loop-range') {
    const context = state.context;
    const next = moveLoopRange(context, state.rect, input.point);
    if (input.type === 'move')
      return transition(
        Object.freeze({
          status: 'active',
          kind: 'loop-range',
          context,
          ...next,
        }),
      );
    return transition(
      IDLE_STATE,
      Object.freeze({
        command: null,
        after: Object.freeze({}),
        loopRange: next.loopRange,
      }),
    );
  }

  if (state.kind === 'note-edit') {
    if (isNoteMoveGesture(state)) return reduceNoteMove(state, input);
    return reduceNoteResize(state, input);
  }

  if (state.kind === 'velocity-edit') {
    const nextState: GestureState = Object.freeze({
      status: 'active',
      kind: 'velocity-edit',
      context: state.context,
      results: velocityEditResults(state.context, input.point),
    });
    return input.type === 'move'
      ? transition(nextState)
      : transition(IDLE_STATE, velocityEditCommit(nextState));
  }

  if (state.kind === 'velocity-curve') {
    const nextState: GestureState = Object.freeze({
      status: 'active',
      kind: 'velocity-curve',
      context: state.context,
      lastPoint: Object.freeze({ ...input.point }),
      velocities: crossedVelocities(
        state.context,
        state.lastPoint,
        input.point,
        state.velocities,
      ),
    });
    return input.type === 'move'
      ? transition(nextState)
      : transition(IDLE_STATE, velocityCurveCommit(nextState));
  }

  const context = state.context;
  if (input.type === 'move') {
    const { preview, span } = previewAt(
      context,
      input.point,
      state.dragged,
      input.options,
      state.preview.pitch,
    );
    const nextState: GestureState = Object.freeze({
      status: 'active',
      kind: 'input',
      context,
      preview,
      dragged: span.dragged,
    });
    const audition = sameLatticePitch(preview.pitch, state.preview.pitch)
      ? null
      : Object.freeze({
          type: 'start' as const,
          pitch: preview.pitch,
          velocity: context.velocity,
        });
    return transition(nextState, null, audition);
  }

  const { preview } = previewAt(
    context,
    input.point,
    state.dragged,
    input.options,
    state.preview.pitch,
  );
  const nextState: GestureState = Object.freeze({
    status: 'active',
    kind: 'input',
    context,
    preview,
    dragged: state.dragged,
  });
  return transition(IDLE_STATE, gestureEndCommit(nextState), FINISH_AUDITION);
}

const SHORTCUT_COMMANDS: readonly ShortcutCommand[] = Object.freeze([
  'save-project',
  'save-project-as',
  'open-project',
  'delete-selection',
  'select-all',
  'undo',
  'redo',
  'toggle-playback',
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
]);

export function resolveShortcut(
  chord: KeyChord,
  context: ShortcutContext,
  keymap: Keymap,
): ShortcutCommand | null {
  if (context.textInputFocused || context.imeComposing) return null;
  const normalizedChord = normalizeKeyChord(chord);
  if (!normalizedChord.ok) return null;

  for (const command of SHORTCUT_COMMANDS) {
    if (
      !keymap[command].some((candidate) =>
        sameKeyChord(normalizedChord.value, candidate),
      )
    )
      continue;
    if (context.gestureActive)
      return command === 'cancel' || command === 'toggle-playback'
        ? command
        : null;
    return command;
  }
  return null;
}
