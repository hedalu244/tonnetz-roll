import type { Point, Rect } from '../../core/geometry';
import type { NoteId } from '../../core/model';
import type { GestureOptions, MousePreferences } from '../config';
import type {
  GestureInput,
  GestureState,
  GestureTransition,
  MarqueeStart,
  TimeRangeStart,
} from './gesture-types';
import { IDLE_STATE, transition } from './gesture-transition';
import { boundedX } from './gesture-geometry';

function snapshotMarqueeContext(context: MarqueeStart): MarqueeStart {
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

function snapshotTimeRangeContext(context: TimeRangeStart): TimeRangeStart {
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

function boundedPoint(point: Point, bounds: Rect): Point {
  return Object.freeze({
    x: boundedX(point.x, bounds),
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

export function applySelectionOperation<T>(
  base: readonly T[],
  matches: readonly T[],
  operation: GestureOptions['selectionOperation'],
  equals: (left: T, right: T) => boolean = Object.is,
): readonly T[] {
  if (operation === 'replace') return Object.freeze([...matches]);
  if (operation === 'add') {
    const selected = [...base];
    for (const item of matches) {
      if (!selected.some((current) => equals(current, item)))
        selected.push(item);
    }
    return Object.freeze(selected);
  }
  if (operation === 'remove') {
    return Object.freeze(
      base.filter((item) => !matches.some((match) => equals(item, match))),
    );
  }

  const selected = [...base];
  for (const item of matches) {
    const index = selected.findIndex((current) => equals(current, item));
    if (index < 0) selected.push(item);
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
  const startX = boundedX(context.startPoint.x, context.bounds);
  const endX = boundedX(point.x, context.bounds);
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

export function beginMarquee(context: MarqueeStart): GestureTransition {
  context = snapshotMarqueeContext(context);
  const state: GestureState = Object.freeze({
    status: 'active',
    kind: 'marquee',
    context,
    rect: null,
    selection: context.baseSelection,
  });
  return transition(state);
}

export function reduceMarquee(
  state: Extract<GestureState, { kind: 'marquee' }>,
  input: Extract<GestureInput, { type: 'move' | 'end' }>,
): GestureTransition {
  const next = moveMarquee(
    state.context,
    state.rect,
    input.point,
    input.options,
  );
  if (input.type === 'move')
    return transition(
      Object.freeze({
        status: 'active',
        kind: 'marquee',
        context: state.context,
        ...next,
      }),
    );
  return transition(
    IDLE_STATE,
    next.rect === null
      ? null
      : Object.freeze({
          kind: 'selection',
          after: Object.freeze({ selection: next.selection }),
        }),
  );
}

export function beginTimeRange(context: TimeRangeStart): GestureTransition {
  context = snapshotTimeRangeContext(context);
  const state: GestureState = Object.freeze({
    status: 'active',
    kind: 'time-range',
    context,
    rect: null,
    selection: context.baseSelection,
  });
  return transition(state);
}

export function reduceTimeRange(
  state: Extract<GestureState, { kind: 'time-range' }>,
  input: Extract<GestureInput, { type: 'move' | 'end' }>,
): GestureTransition {
  const next = moveTimeRange(
    state.context,
    state.rect,
    input.point,
    input.options,
  );
  if (input.type === 'move')
    return transition(
      Object.freeze({
        status: 'active',
        kind: 'time-range',
        context: state.context,
        ...next,
      }),
    );
  return transition(
    IDLE_STATE,
    next.rect === null
      ? null
      : Object.freeze({
          kind: 'selection',
          after: Object.freeze({ selection: next.selection }),
        }),
  );
}
