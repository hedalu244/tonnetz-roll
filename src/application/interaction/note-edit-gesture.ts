import { sameNote } from '../../core/edit';
import { makeDuration, makeTick } from '../../core/model';
import type { LatticeCoord, Note, NoteId, Tick } from '../../core/model';
import {
  gridLineAfter,
  gridLineAt,
  gridLineBefore,
  gridShiftNear,
} from '../../core/timeline';
import { stepOffset } from '../../core/pitch';
import type { GestureOptions } from '../config';
import { moveTimelinePoints, shiftTimelinePoints } from '../editor';
import type { NotePreview } from '../scene';
import type {
  GestureInput,
  GestureState,
  GestureTransition,
  NoteEditGestureState,
  NoteEditMoveStart,
  NoteEditResizeStart,
  NoteEditStart,
  NoteMoveGestureState,
  NoteResizeGestureState,
} from './gesture-types';
import { FINISH_AUDITION, IDLE_STATE, transition } from './gesture-transition';
import type { GestureCommit } from './note-commands';
import { addNoteOffset, moveSelectionCommit } from './note-commands';
import { headAfterEditTick, selectionRangeHead } from './edit-head';
import { snapshotEditorSelection } from './selection-gesture';

export const EMPTY_HIDDEN_NOTE_IDS: readonly NoteId[] = Object.freeze([]);

type NoteMoveGestureStateWithoutHead = Omit<NoteMoveGestureState, 'head'>;
type NoteResizeGestureStateWithoutHead = Omit<NoteResizeGestureState, 'head'>;
type NoteEditGestureStateWithoutHead =
  NoteMoveGestureStateWithoutHead | NoteResizeGestureStateWithoutHead;

function snapshotNoteEditContext(context: NoteEditStart): NoteEditStart {
  const snapshot = {
    ...context,
    startPoint: Object.freeze({ ...context.startPoint }),
    targets: Object.freeze([...context.targets]),
    clickSelection:
      context.clickSelection === null
        ? null
        : snapshotEditorSelection(context.clickSelection),
  };
  return context.kind === 'move'
    ? Object.freeze({
        ...snapshot,
        timelinePoints: Object.freeze([...context.timelinePoints]),
        copyIds: Object.freeze([...context.copyIds]),
        options: Object.freeze({ ...context.options }),
      })
    : Object.freeze(snapshot);
}

function unchangedNoteEdit(state: NoteEditGestureState): boolean {
  return state.results.every((note, index) => {
    const original = state.context.targets[index]?.note;
    return original !== undefined && sameNote(note, original);
  });
}

function unchangedNoteResults(context: NoteEditStart): readonly Note[] {
  return Object.freeze(context.targets.map(({ note }) => note));
}

type MoveTransform = Readonly<{
  steps: number;
  tickDelta: number;
  offset: LatticeCoord;
}>;

const ZERO_LATTICE_COORD: LatticeCoord = Object.freeze({ u: 0, v: 0 });
const NO_MOVE: MoveTransform = Object.freeze({
  steps: 0,
  tickDelta: 0,
  offset: ZERO_LATTICE_COORD,
});

function moveTransform(
  context: NoteEditMoveStart,
  dx: number,
  dy: number,
  options: GestureOptions,
  initialAxis: 'time' | 'pitch' | null,
): MoveTransform | null {
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;

  const pitch = context.pitch;
  const range = pitch?.pitchSystem.editableStepRange ?? null;
  const canMovePitch =
    pitch !== null &&
    pitch.pitchSystem.log2HzPerStep !== null &&
    range !== null &&
    context.targets.length > 0 &&
    context.targets.every(
      ({ step }) => step !== null && Number.isSafeInteger(step),
    );
  if (
    pitch !== null &&
    (!Number.isFinite(pitch.rowHeight) || pitch.rowHeight <= 0)
  )
    return null;

  let moveX = dx;
  let moveY = 0;
  if (canMovePitch && pitch !== null) {
    moveY = dy;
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
  }
  let lowestStep = Number.POSITIVE_INFINITY;
  let highestStep = Number.NEGATIVE_INFINITY;
  let minimumStart = Number.POSITIVE_INFINITY;
  let maxDelta = Number.POSITIVE_INFINITY;
  for (const { step, note } of context.targets) {
    if (step !== null) {
      lowestStep = Math.min(lowestStep, step);
      highestStep = Math.max(highestStep, step);
    }
    minimumStart = Math.min(minimumStart, note.start);
    maxDelta = Math.min(
      maxDelta,
      Number.MAX_SAFE_INTEGER - note.start - note.duration,
    );
  }
  for (const { at } of context.timelinePoints) {
    minimumStart = Math.min(minimumStart, at);
    maxDelta = Math.min(maxDelta, Number.MAX_SAFE_INTEGER - at);
  }
  const steps =
    !canMovePitch || pitch === null || range === null
      ? 0
      : Math.max(
          range.min - lowestStep,
          Math.min(
            range.max - highestStep,
            -Math.round(moveY / pitch.rowHeight),
          ),
        );
  let offset = ZERO_LATTICE_COORD;
  if (steps !== 0 && canMovePitch && pitch !== null) {
    const result = stepOffset(pitch.space, steps, pitch.projection);
    if (result.ok) offset = result.value;
    else return null;
  }

  const minDelta = Number.isFinite(minimumStart) ? -minimumStart : 0;
  const snap = options.snap;
  const requestedDelta = moveX / context.pixelsPerTick;
  let grabbedTick: Tick | undefined;
  if (context.grab.kind === 'note') {
    const grabbedId = context.grab.id;
    grabbedTick = context.targets.find(({ note }) => note.id === grabbedId)
      ?.note.start;
  } else grabbedTick = context.grab.point.at;
  if (grabbedTick === undefined) return null;
  const rawDelta = snap
    ? context.moveSnap === 'relative'
      ? gridShiftNear(context.grid, grabbedTick, requestedDelta, minDelta)
      : gridLineAt(context.grid, grabbedTick + requestedDelta, 'nearest') -
        grabbedTick
    : Math.floor(requestedDelta + 0.5);
  const boundedDelta = Math.max(minDelta, Math.min(maxDelta, rawDelta));
  const delta = boundedDelta === 0 ? 0 : boundedDelta;
  return Object.freeze({ steps, tickDelta: delta, offset });
}

function movedNotes(
  context: NoteEditMoveStart,
  transform: MoveTransform,
): readonly Note[] {
  const results = context.targets.map(
    ({ note }) =>
      addNoteOffset(note, transform.offset, transform.tickDelta) ?? note,
  );
  return Object.freeze(results);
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

export function isNoteMoveGesture(
  state: GestureState,
): state is NoteMoveGestureState {
  return (
    state.status === 'active' &&
    state.kind === 'note-edit' &&
    state.context.kind === 'move'
  );
}

function editPosition(state: NoteEditGestureStateWithoutHead): Tick | null {
  if (!state.dragged) return null;
  if ('copy' in state)
    return selectionRangeHead(
      state.results,
      state.context.headAfterInsert,
      shiftTimelinePoints(state.context.timelinePoints, state.tickDelta),
    );

  const grabbedIndex = state.context.targets.findIndex(
    ({ note }) => note.id === state.context.grabbedId,
  );
  const grabbed = state.results[grabbedIndex];
  if (grabbed === undefined) return null;

  const original = state.context.targets[grabbedIndex]?.note;
  if (state.context.kind === 'resize-end') {
    if (
      state.context.resizeCrossing === 'reverse' &&
      state.context.targets.length === 1
    ) {
      if (state.context.headAfterInsert === 'drag-start')
        return original?.start ?? null;
      return state.resizeNext;
    }
    return (
      state.context.headAfterInsert === 'drag-start'
        ? grabbed.start
        : grabbed.start + grabbed.duration
    ) as Tick;
  }

  if (
    state.context.resizeCrossing === 'reverse' &&
    state.context.targets.length === 1
  ) {
    if (state.context.headAfterInsert === 'drag-start') {
      if (original === undefined) return null;
      return (original.start + original.duration) as Tick;
    }
    return state.resizeNext;
  }
  return (
    state.context.headAfterInsert === 'drag-start'
      ? grabbed.start + grabbed.duration
      : grabbed.start
  ) as Tick;
}

function withEditHead(
  state: NoteMoveGestureStateWithoutHead,
  snap: boolean,
): NoteMoveGestureState;
function withEditHead(
  state: NoteResizeGestureStateWithoutHead,
  snap: boolean,
): NoteResizeGestureState;
function withEditHead(
  state: NoteEditGestureStateWithoutHead,
  snap: boolean,
): NoteEditGestureState {
  const head = headAfterEditTick(
    editPosition(state),
    state.context.headAfterEdit,
    state.context.grid,
    snap,
  );
  return Object.freeze({ ...state, head });
}

function commitNoteEdit(state: NoteEditGestureState): GestureCommit | null {
  if (!state.dragged) {
    return state.context.clickSelection === null
      ? null
      : Object.freeze({
          kind: 'selection',
          after: Object.freeze({
            selection: state.context.clickSelection.notes,
            timelineSelection: state.context.clickSelection.timelinePoints,
          }),
        });
  }
  if (!isNoteMoveGesture(state) && unchangedNoteEdit(state)) return null;
  const position = editPosition(state);
  if (position === null) return null;
  const head = state.head;
  if (isNoteMoveGesture(state))
    return moveSelectionCommit({
      notes: state.context.targets.map(({ note }) => note),
      results: state.results,
      timelinePoints: state.context.timelinePoints,
      timelineMapsBefore: state.context.timelineMaps,
      timelineMapsAfter: state.timelineMaps,
      tickDelta: state.tickDelta,
      copy: state.copy,
      copyIds: state.context.copyIds,
      editHead: head,
    });
  return Object.freeze({
    kind: 'edit',
    command: Object.freeze({ type: 'replace-notes', notes: state.results }),
    after: Object.freeze({
      selection: Object.freeze(
        state.context.targets.map(({ note }) => note.id),
      ),
      ...(head === null ? {} : { editHead: head }),
    }),
  });
}

export function beginNoteEdit(context: NoteEditStart): GestureTransition {
  context = snapshotNoteEditContext(context);
  const nextState: NoteEditGestureState =
    context.kind === 'move'
      ? Object.freeze({
          status: 'active',
          kind: 'note-edit',
          context,
          dragged: false,
          copy: context.options.duplicate,
          initialAxis: null,
          steps: 0,
          tickDelta: 0,
          timelineMaps: context.timelineMaps,
          results: unchangedNoteResults(context),
          head: null,
        })
      : Object.freeze({
          status: 'active',
          kind: 'note-edit',
          context,
          dragged: false,
          resizeSide: context.kind === 'resize-end' ? 'right' : 'left',
          resizeNext: null,
          results: unchangedNoteResults(context),
          head: null,
        });
  const grabbedId =
    context.kind === 'move'
      ? context.grab.kind === 'note'
        ? context.grab.id
        : null
      : context.grabbedId;
  const grabbed =
    grabbedId === null
      ? undefined
      : context.targets.find(({ note }) => note.id === grabbedId);
  const audition =
    grabbed === undefined
      ? null
      : Object.freeze({
          type: 'start' as const,
          pitch: grabbed.note.pitch,
          velocity: grabbed.note.velocity,
        });
  return transition(nextState, null, audition);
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
  let initialAxis = state.initialAxis;
  if (initialAxis === null && crossedThreshold)
    initialAxis = Math.abs(dx) >= Math.abs(dy) ? 'time' : 'pitch';
  const transform = dragged
    ? (moveTransform(context, dx, dy, input.options, initialAxis) ?? NO_MOVE)
    : null;
  const copy = input.options.duplicate;
  const steps = transform?.steps ?? state.steps;
  const tickDelta = transform?.tickDelta ?? state.tickDelta;
  const moved =
    dragged !== state.dragged ||
    steps !== state.steps ||
    tickDelta !== state.tickDelta;
  const results =
    moved && transform !== null
      ? movedNotes(context, transform)
      : state.results;
  const timelineMaps =
    dragged && (tickDelta !== state.tickDelta || copy !== state.copy)
      ? moveTimelinePoints(
          context.timelineMaps,
          context.timelinePoints,
          tickDelta,
          copy,
        )
      : state.timelineMaps;
  const nextState = withEditHead(
    {
      status: 'active',
      kind: 'note-edit',
      context,
      dragged,
      copy,
      initialAxis,
      steps,
      tickDelta,
      timelineMaps,
      results,
    },
    input.options.snap,
  );
  if (input.type === 'move' && sameMoveState(state, nextState))
    return transition(state);
  if (input.type === 'move') {
    let audition = null;
    if (
      nextState.steps !== state.steps &&
      context.grab.kind === 'note' &&
      context.pitch !== null
    ) {
      const grabbedId = context.grab.id;
      const grabbed = context.targets.find(({ note }) => note.id === grabbedId);
      const offset = stepOffset(
        context.pitch.space,
        nextState.steps,
        context.pitch.projection,
      );
      if (grabbed !== undefined && offset.ok) {
        audition = Object.freeze({
          type: 'start' as const,
          pitch: Object.freeze({
            ...grabbed.note.pitch,
            coord: Object.freeze({
              u: grabbed.note.pitch.coord.u + offset.value.u,
              v: grabbed.note.pitch.coord.v + offset.value.v,
            }),
          }),
          velocity: grabbed.note.velocity,
        });
      }
    }
    return transition(nextState, null, audition);
  }
  return transition(IDLE_STATE, noteEditEndCommit(nextState), FINISH_AUDITION);
}

function sameMoveState(
  left: NoteMoveGestureState,
  right: NoteMoveGestureState,
): boolean {
  return (
    left.dragged === right.dragged &&
    left.copy === right.copy &&
    left.initialAxis === right.initialAxis &&
    left.steps === right.steps &&
    left.tickDelta === right.tickDelta &&
    left.timelineMaps === right.timelineMaps &&
    left.results === right.results &&
    left.head === right.head
  );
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
  const nextState = withEditHead(
    {
      status: 'active',
      kind: 'note-edit',
      context,
      dragged,
      resizeSide: updated.resizeSide,
      resizeNext: updated.resizeNext,
      results: updated.results,
    },
    input.options.snap,
  );
  if (input.type === 'move') return transition(nextState);
  return transition(IDLE_STATE, noteEditEndCommit(nextState), FINISH_AUDITION);
}

export function reduceNoteEdit(
  state: NoteEditGestureState,
  input: Extract<GestureInput, { type: 'move' | 'end' }>,
): GestureTransition {
  if (isNoteMoveGesture(state)) return reduceNoteMove(state, input);
  return reduceNoteResize(state, input);
}

export function noteEditGestureCommit(
  state: NoteEditGestureState,
): GestureCommit | null {
  if (!state.dragged) return null;
  const commit = commitNoteEdit(state);
  return commit?.kind === 'selection' ? null : commit;
}

export function noteEditEndCommit(
  state: NoteEditGestureState,
): GestureCommit | null {
  const commit = noteEditGestureCommit(state);
  if (commit !== null) return commit;
  return !state.dragged ? commitNoteEdit(state) : null;
}

export function noteEditGestureHead(state: NoteEditGestureState): Tick | null {
  return state.head;
}

export function noteEditGesturePreviews(
  state: NoteEditGestureState,
  replacements: ReadonlyMap<NoteId, Note>,
): readonly NotePreview[] {
  if (!state.dragged) return Object.freeze([]);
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
        sourcePoint:
          isNoteMoveGesture(state) &&
          state.context.grab.kind === 'timeline-point'
            ? null
            : state.context.startPoint,
      });
    }),
  );
}

export function noteEditHiddenNoteIds(
  state: NoteEditGestureState,
): readonly NoteId[] {
  if (!state.dragged || (isNoteMoveGesture(state) && state.copy))
    return EMPTY_HIDDEN_NOTE_IDS;
  return Object.freeze(state.context.targets.map(({ note }) => note.id));
}
