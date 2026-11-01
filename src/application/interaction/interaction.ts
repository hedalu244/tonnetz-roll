import { spanFromDrag } from '../../core/geometry';
import type { GridSpec } from '../../core/timeline';
import type { DragSpan, DurationPolicy, Point } from '../../core/geometry';
import type { KeyChord, Keymap, ShortcutCommand } from '../config';
import type { EditCommand } from '../../core/edit';
import type {
  LatticePitch,
  Note,
  NoteId,
  Tick,
  TrackId,
  Velocity,
} from '../../core/model';
import { makeDuration } from '../../core/model';
import type {
  EditSessionPatch,
  EditorState,
  HeadAfterInsert,
  TrackRow,
  TrackView,
} from '../editor';
import type { EditorArea, EditorScene, NotePreview, SceneSize } from '../scene';

export type CancelReason =
  | 'escape'
  | 'pointer-cancel'
  | 'capture-lost'
  | 'window-blur'
  | 'playback-start';

export type GestureStart = Readonly<{
  pointerId: number;
  startPoint: Point;
  pitch: LatticePitch;
  anchor: Tick;
  trackId: TrackId;
  velocity: Velocity;
  noteId: NoteId;
  pixelsPerTick: number;
  durationPolicy: DurationPolicy;
  headAfterInsert: HeadAfterInsert;
}>;

export type GestureState =
  | Readonly<{ status: 'idle' }>
  | Readonly<{
      status: 'active';
      context: GestureStart;
      preview: NotePreview;
      dragged: boolean;
    }>;

export type GestureInput =
  | Readonly<{ type: 'begin'; context: GestureStart }>
  | Readonly<{ type: 'move'; pointerId: number; point: Point }>
  | Readonly<{ type: 'end'; pointerId: number; point: Point }>
  | Readonly<{ type: 'cancel'; reason: CancelReason }>;

export type GestureCommit = Readonly<{
  command: EditCommand;
  after: EditSessionPatch;
}>;

export type AuditionRequest =
  | Readonly<{
      type: 'start';
      pitch: LatticePitch;
      velocity: Velocity;
    }>
  | Readonly<{ type: 'stop'; mode: 'finish' | 'cut' }>;

export type GestureTransition = Readonly<{
  state: GestureState;
  preview: NotePreview | null;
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
  playing: boolean;
}>;

export type EditorIntent =
  | Readonly<{
      type: 'pointer-down';
      area: EditorArea;
      point: Point;
      pointerId: number;
    }>
  | Readonly<{ type: 'pointer-move'; pointerId: number; point: Point }>
  | Readonly<{ type: 'pointer-up'; pointerId: number; point: Point }>
  | Readonly<{ type: 'cancel-gesture'; reason: CancelReason }>
  | Readonly<{ type: 'app-hidden' }>
  | Readonly<{ type: 'open-midi' }>
  | Readonly<{ type: 'confirm-replace' }>
  | Readonly<{ type: 'cancel-replace' }>
  | Readonly<{ type: 'set-edit-track'; trackId: TrackId }>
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
  | Readonly<{ type: 'set-snap-enabled'; value: boolean }>
  | Readonly<{ type: 'set-follow-playback'; value: boolean }>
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

export type AppSnapshot = Readonly<{
  editor: EditorState;
  scene: EditorScene;
  gridRounded: boolean;
  gestureActive: boolean;
  playing: boolean;
  canUndo: boolean;
  canRedo: boolean;
  pendingReplace: boolean;
  loading: boolean;
  notices: readonly Notice[];
  trackRows: readonly TrackRow[];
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
  preview: NotePreview | null = null,
  commit: GestureCommit | null = null,
  audition: AuditionRequest | null = null,
): GestureTransition {
  return Object.freeze({ state, preview, commit, audition });
}

function snapshotContext(context: GestureStart): GestureStart {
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
  });
}

function previewFor(context: GestureStart, span: DragSpan): NotePreview {
  if (span.direction === 'forward') {
    return Object.freeze({
      pitch: context.pitch,
      direction: span.direction,
      start: context.anchor,
      duration: span.duration,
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
    pitch: context.pitch,
    direction: span.direction,
    start: valid
      ? ((context.anchor - clippedDuration) as Tick)
      : context.anchor,
    duration: valid ? durationResult.value : null,
    sourcePoint: context.startPoint,
  });
}

function previewAt(
  context: GestureStart,
  point: Point,
  alreadyDragged: boolean,
): Readonly<{
  preview: NotePreview;
  span: DragSpan;
}> {
  const span = spanFromDrag(
    point.x - context.startPoint.x,
    context.pixelsPerTick,
    context.anchor,
    context.durationPolicy,
    alreadyDragged,
  );
  return Object.freeze({ preview: previewFor(context, span), span });
}

function commitFor(
  context: GestureStart,
  preview: NotePreview,
): GestureCommit | null {
  const duration = preview.duration;
  if (duration === null) return null;
  const end = preview.start + duration;
  if (!Number.isSafeInteger(end)) return null;

  const note: Note = Object.freeze({
    id: context.noteId,
    trackId: context.trackId,
    pitch: context.pitch,
    start: preview.start,
    duration,
    velocity: context.velocity,
  });
  const command: EditCommand = Object.freeze({
    type: 'insert-notes',
    notes: Object.freeze([note]),
  });
  const dragEnd =
    preview.direction === 'forward' ? (end as Tick) : preview.start;
  const after: EditSessionPatch = Object.freeze({
    selection: 'affected',
    editHead:
      context.headAfterInsert === 'drag-start' ? context.anchor : dragEnd,
  });
  return Object.freeze({ command, after });
}

export function gestureHead(state: GestureState): Tick | null {
  if (state.status === 'idle') return null;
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

export function reduceGesture(
  state: GestureState,
  input: GestureInput,
): GestureTransition {
  if (input.type === 'begin') {
    if (state.status !== 'idle') return transition(state, state.preview);
    const context = snapshotContext(input.context);
    const preview = previewFor(context, {
      direction: 'forward',
      duration: context.durationPolicy.clickDuration,
      dragged: false,
    });
    const nextState: GestureState = Object.freeze({
      status: 'active',
      context,
      preview,
      dragged: false,
    });
    const audition: AuditionRequest = Object.freeze({
      type: 'start',
      pitch: context.pitch,
      velocity: context.velocity,
    });
    return transition(nextState, preview, null, audition);
  }

  if (state.status === 'idle') return transition(state);
  if (input.type === 'cancel')
    return transition(IDLE_STATE, null, null, CUT_AUDITION);

  const { context } = state;
  if (input.pointerId !== context.pointerId)
    return transition(state, state.preview);

  if (input.type === 'move') {
    const { preview, span } = previewAt(context, input.point, state.dragged);
    const nextState: GestureState = Object.freeze({
      status: 'active',
      context,
      preview,
      dragged: span.dragged,
    });
    return transition(nextState, preview);
  }

  const { preview } = previewAt(context, input.point, state.dragged);
  return transition(
    IDLE_STATE,
    null,
    preview.duration === null ? null : commitFor(context, preview),
    FINISH_AUDITION,
  );
}

function sameChord(left: KeyChord, right: KeyChord): boolean {
  return (
    left.key.toLowerCase() === right.key.toLowerCase() &&
    left.ctrl === right.ctrl &&
    left.shift === right.shift &&
    left.alt === right.alt &&
    left.meta === right.meta
  );
}

const SHORTCUT_COMMANDS: readonly ShortcutCommand[] = Object.freeze([
  'delete-selection',
  'undo',
  'redo',
  'toggle-playback',
  'toggle-snap',
  'seek-previous-grid',
  'seek-next-grid',
  'head-start',
  'head-end',
  'head-previous-bar',
  'head-next-bar',
  'toggle-edit-track-mute',
  'toggle-edit-track-solo',
  'previous-edit-track',
  'next-edit-track',
  'cancel',
]);

export function resolveShortcut(
  chord: KeyChord,
  context: ShortcutContext,
  keymap: Keymap,
): ShortcutCommand | null {
  if (context.textInputFocused || context.imeComposing) return null;

  for (const command of SHORTCUT_COMMANDS) {
    if (!keymap[command].some((candidate) => sameChord(chord, candidate)))
      continue;
    if (context.gestureActive)
      return command === 'cancel' || command === 'toggle-playback'
        ? command
        : null;
    if (
      context.playing &&
      (command === 'delete-selection' ||
        command === 'undo' ||
        command === 'redo')
    ) {
      return null;
    }
    return command;
  }
  return null;
}
