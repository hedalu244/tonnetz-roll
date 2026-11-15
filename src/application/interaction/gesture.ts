import type { Rect } from '../../core/geometry';
import type { Note, NoteId, Tick, Velocity } from '../../core/model';
import type { NotePreview } from '../scene';
import type { LoopRange, TimelineMaps, TimelinePointRef } from '../editor';
import { shiftTimelinePoints } from '../editor';
import type {
  GestureInput,
  GestureStart,
  GestureState,
  GestureTransition,
} from './gesture-types';
import type { GestureCommit } from './note-commands';
import { CUT_AUDITION, IDLE_STATE, transition } from './gesture-transition';
import { beginLoopRange, reduceLoopRange } from './loop-range-gesture';
import {
  EMPTY_HIDDEN_NOTE_IDS,
  beginNoteEdit,
  noteEditGestureCommit,
  noteEditGestureHead,
  noteEditGesturePreviews,
  noteEditHiddenNoteIds,
  reduceNoteEdit,
  isNoteMoveGesture,
} from './note-edit-gesture';
import {
  beginNoteInput,
  noteInputCommit,
  noteInputHead,
  noteInputPreviews,
  reduceNoteInput,
} from './note-input-gesture';
import {
  beginMarquee,
  beginTimeRange,
  reduceMarquee,
  reduceTimeRange,
} from './selection-gesture';
import {
  beginVelocityCurve,
  beginVelocityEdit,
  gestureVelocitiesFor,
  reduceVelocityCurve,
  reduceVelocityEdit,
} from './velocity-gesture';

function assertNever(value: never): never {
  throw new Error(`Unhandled gesture variant: ${String(value)}`);
}

function moveTimelinePreview(state: GestureState): Readonly<{
  selection: readonly TimelinePointRef[];
  maps: TimelineMaps;
}> | null {
  if (
    state.status !== 'active' ||
    !isNoteMoveGesture(state) ||
    !state.dragged ||
    state.context.timelinePoints.length === 0
  )
    return null;
  return Object.freeze({
    selection: shiftTimelinePoints(
      state.context.timelinePoints,
      state.tickDelta,
    ),
    maps: state.timelineMaps,
  });
}

function beginGesture(context: GestureStart): GestureTransition {
  switch (context.kind) {
    case 'input':
      return beginNoteInput(context);
    case 'marquee':
      return beginMarquee(context);
    case 'time-range':
      return beginTimeRange(context);
    case 'loop-range':
      return beginLoopRange(context);
    case 'velocity':
      return beginVelocityEdit(context);
    case 'velocity-curve':
      return beginVelocityCurve(context);
    case 'move':
    case 'resize-start':
    case 'resize-end':
      return beginNoteEdit(context);
    default:
      return assertNever(context);
  }
}

export function reduceGesture(
  state: GestureState,
  input: GestureInput,
): GestureTransition {
  if (input.type === 'begin')
    return state.status === 'idle'
      ? beginGesture(input.context)
      : transition(state);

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

  switch (state.kind) {
    case 'marquee':
      return reduceMarquee(state, input);
    case 'time-range':
      return reduceTimeRange(state, input);
    case 'loop-range':
      return reduceLoopRange(state, input);
    case 'note-edit':
      return reduceNoteEdit(state, input);
    case 'velocity-edit':
      return reduceVelocityEdit(state, input);
    case 'velocity-curve':
      return reduceVelocityCurve(state, input);
    case 'input':
      return reduceNoteInput(state, input);
    default:
      return assertNever(state);
  }
}

export function gestureNoteCommit(state: GestureState): GestureCommit | null {
  if (state.status !== 'active') return null;
  switch (state.kind) {
    case 'input':
      return noteInputCommit(state);
    case 'note-edit':
      return noteEditGestureCommit(state);
    case 'marquee':
    case 'time-range':
    case 'loop-range':
    case 'velocity-edit':
    case 'velocity-curve':
      return null;
    default:
      return assertNever(state);
  }
}

export function gestureHead(state: GestureState): Tick | null {
  if (state.status === 'idle') return null;
  switch (state.kind) {
    case 'input':
      return noteInputHead(state);
    case 'note-edit':
      return noteEditGestureHead(state);
    case 'marquee':
    case 'time-range':
    case 'loop-range':
    case 'velocity-edit':
    case 'velocity-curve':
      return null;
    default:
      return assertNever(state);
  }
}

export function gestureVelocities(
  state: GestureState,
): ReadonlyMap<NoteId, Velocity> {
  return gestureVelocitiesFor(state);
}

export function gesturePreviews(
  state: GestureState,
  replacements: ReadonlyMap<NoteId, Note> = new Map(),
): readonly NotePreview[] {
  if (state.status === 'idle') return Object.freeze([]);
  switch (state.kind) {
    case 'input':
      return noteInputPreviews(state, replacements);
    case 'note-edit':
      return noteEditGesturePreviews(state, replacements);
    case 'marquee':
    case 'time-range':
    case 'loop-range':
    case 'velocity-edit':
    case 'velocity-curve':
      return Object.freeze([]);
    default:
      return assertNever(state);
  }
}

export function gestureHiddenNoteIds(state: GestureState): readonly NoteId[] {
  if (state.status === 'active' && state.kind === 'note-edit')
    return noteEditHiddenNoteIds(state);
  return EMPTY_HIDDEN_NOTE_IDS;
}

export function gestureMarquee(state: GestureState): Rect | null {
  if (state.status !== 'active') return null;
  switch (state.kind) {
    case 'marquee':
    case 'time-range':
      return state.rect;
    case 'input':
    case 'note-edit':
    case 'loop-range':
    case 'velocity-edit':
    case 'velocity-curve':
      return null;
    default:
      return assertNever(state);
  }
}

export function gestureLoopRange(state: GestureState): LoopRange | null {
  return state.status === 'active' && state.kind === 'loop-range'
    ? state.loopRange
    : null;
}

export function gestureSelection(
  state: GestureState,
): readonly NoteId[] | null {
  if (state.status !== 'active') return null;
  switch (state.kind) {
    case 'marquee':
    case 'time-range':
      return state.rect === null ? null : state.selection.notes;
    case 'input':
    case 'note-edit':
    case 'loop-range':
    case 'velocity-edit':
    case 'velocity-curve':
      return null;
    default:
      return assertNever(state);
  }
}

export function gestureTimelineSelection(
  state: GestureState,
): readonly TimelinePointRef[] | null {
  if (state.status !== 'active') return null;
  switch (state.kind) {
    case 'marquee':
    case 'time-range':
      return state.rect === null ? null : state.selection.timelinePoints;
    case 'note-edit':
      return moveTimelinePreview(state)?.selection ?? null;
    case 'input':
    case 'loop-range':
    case 'velocity-edit':
    case 'velocity-curve':
      return null;
    default:
      return assertNever(state);
  }
}

export function gestureTimelineMaps(state: GestureState): TimelineMaps | null {
  return moveTimelinePreview(state)?.maps ?? null;
}
