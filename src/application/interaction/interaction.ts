import { durationFromDrag } from '../../core/geometry';
import type { DurationPolicy, Point } from '../../core/geometry';
import type { KeyChord, Keymap, ShortcutCommand } from '../config';
import type { EditCommand } from '../../core/edit';
import type {
  LatticePitch,
  MidiNote,
  Note,
  NoteId,
  Tick,
  TrackId,
  Velocity,
} from '../../core/model';
import type { EditSessionPatch, EditorState, HeadAfterInsert } from '../editor';
import type { EditorArea, EditorScene, NotePreview, SceneSize } from '../scene';

export type GestureSource = 'tonnetz' | 'keyboard' | 'roll';
export type CancelReason =
  | 'escape'
  | 'pointer-cancel'
  | 'capture-lost'
  | 'window-blur'
  | 'playback-start';

export type GestureStart = Readonly<{
  source: GestureSource;
  pointerId: number;
  startPoint: Point;
  pitch: LatticePitch;
  midi: MidiNote;
  start: Tick;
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
      midi: MidiNote;
      velocity: Velocity;
    }>
  | Readonly<{ type: 'stop'; mode: 'finish' | 'cut' }>;

export type GestureTransition = Readonly<{
  state: GestureState;
  preview: NotePreview | null;
  commit: GestureCommit | null;
  audition: AuditionRequest | null;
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
  | Readonly<{ type: 'set-analysis-track'; value: 'all' | TrackId }>
  | Readonly<{ type: 'shortcut'; command: ShortcutCommand }>
  | Readonly<{ type: 'set-head-after-insert'; value: HeadAfterInsert }>
  | Readonly<{ type: 'set-snap-enabled'; value: boolean }>
  | Readonly<{ type: 'zoom-time'; factor: number; anchorX: number }>
  | Readonly<{ type: 'scroll-pitch'; deltaY: number }>
  | Readonly<{ type: 'scroll-time'; deltaX: number }>
  | Readonly<{ type: 'pan-tonnetz'; deltaX: number }>
  | Readonly<{ type: 'set-snap-quarters'; value: number }>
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
  gestureActive: boolean;
  playing: boolean;
  canUndo: boolean;
  canRedo: boolean;
  pendingReplace: boolean;
  loading: boolean;
  notices: readonly Notice[];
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

function previewFor(
  context: GestureStart,
  duration: NotePreview['duration'],
): NotePreview {
  return Object.freeze({
    pitch: context.pitch,
    start: context.start,
    duration,
    sourcePoint: context.startPoint,
  });
}

function durationAt(
  context: GestureStart,
  point: Point,
): NotePreview['duration'] {
  const result = durationFromDrag(
    point.x - context.startPoint.x,
    context.pixelsPerTick,
    context.durationPolicy,
  );
  return result.ok ? result.value : null;
}

function commitFor(
  context: GestureStart,
  duration: NonNullable<NotePreview['duration']>,
): GestureCommit | null {
  const end = context.start + duration;
  if (!Number.isSafeInteger(end)) return null;

  const note: Note = Object.freeze({
    id: context.noteId,
    trackId: context.trackId,
    pitch: context.pitch,
    start: context.start,
    duration,
    velocity: context.velocity,
  });
  const command: EditCommand = Object.freeze({
    type: 'insert-notes',
    notes: Object.freeze([note]),
  });
  const after: EditSessionPatch =
    context.source !== 'roll' && context.headAfterInsert === 'advance'
      ? Object.freeze({ selection: 'affected', editHead: end as Tick })
      : Object.freeze({ selection: 'affected' });
  return Object.freeze({ command, after });
}

export function reduceGesture(
  state: GestureState,
  input: GestureInput,
): GestureTransition {
  if (input.type === 'begin') {
    if (state.status !== 'idle') return transition(state, state.preview);
    const context = snapshotContext(input.context);
    const preview = previewFor(context, context.durationPolicy.defaultDuration);
    const nextState: GestureState = Object.freeze({
      status: 'active',
      context,
      preview,
    });
    const audition: AuditionRequest = Object.freeze({
      type: 'start',
      pitch: context.pitch,
      midi: context.midi,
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
    const preview = previewFor(context, durationAt(context, input.point));
    const nextState: GestureState = Object.freeze({
      status: 'active',
      context,
      preview,
    });
    return transition(nextState, preview);
  }

  const duration = durationAt(context, input.point);
  return transition(
    IDLE_STATE,
    null,
    duration === null ? null : commitFor(context, duration),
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
  'seek-previous-grid',
  'seek-next-grid',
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
