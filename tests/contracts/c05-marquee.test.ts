import { describe, expect, test } from 'vitest';
import { makeNoteId, makeTick } from '../../src/core/model';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import type { NoteId, Tick } from '../../src/core/model';
import type { Rect } from '../../src/core/geometry';
import {
  gestureHead,
  gestureLoopRange,
  gestureMarquee,
  gestureSelection,
  gestureTimelineSelection,
  applyEditorSelectionOperation,
  reduceGesture,
  type GestureStart,
  type GestureState,
  type MarqueeStart,
  type TimeRangeStart,
  type LoopRangeStart,
  type EditorSelection,
} from '../../src/application/interaction';
import type { TimelinePointRef } from '../../src/application/editor';
import { createProject, deepFreeze } from '../fixtures/project';
import {
  expectLoopRangeGestureCommit,
  expectSelectionGestureCommit,
  gestureOptions,
} from '../fixtures/gesture';
import type { GestureOptions } from '../../src/application/config';

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('marquee fixture value is invalid');
  return result.value;
}

function tick(value: number): Tick {
  return required(makeTick(value));
}

function editorSelection(
  notes: readonly NoteId[] = [],
  timelinePoints: readonly TimelinePointRef[] = [],
): EditorSelection {
  return Object.freeze({ notes, timelinePoints });
}

function timelinePoint(at: number): TimelinePointRef {
  return Object.freeze({ lane: 'tempo', at: tick(at) });
}

const ids = Object.freeze({
  first: required(makeNoteId('marquee-first')),
  second: required(makeNoteId('marquee-second')),
  edge: required(makeNoteId('marquee-edge')),
  outside: required(makeNoteId('marquee-outside')),
});

const rects: Readonly<Record<keyof typeof ids, Rect>> = Object.freeze({
  first: Object.freeze({ x: 20, y: 20, width: 10, height: 10 }),
  second: Object.freeze({ x: 50, y: 50, width: 10, height: 10 }),
  edge: Object.freeze({ x: 30, y: 20, width: 10, height: 10 }),
  outside: Object.freeze({ x: 80, y: 80, width: 10, height: 10 }),
});

function context(overrides: Partial<MarqueeStart> = {}): MarqueeStart {
  return {
    kind: 'marquee',
    pointerId: 9,
    startPoint: { x: 10, y: 10 },
    button: 'right',
    selectionHit: 'intersect',
    baseSelection: editorSelection([ids.first]),
    candidates: [
      { id: ids.first, rect: rects.first },
      { id: ids.second, rect: rects.second },
      { id: ids.edge, rect: rects.edge },
      { id: ids.outside, rect: rects.outside },
    ],
    bounds: { x: 0, y: 0, width: 100, height: 100 },
    dragThresholdPx: 4,
    options: gestureOptions(),
    ...overrides,
  };
}

const idle: GestureState = Object.freeze({ status: 'idle' });

function begin(start: GestureStart = context()) {
  return reduceGesture(idle, deepFreeze({ type: 'begin', context: start }));
}

function move(
  state: GestureState,
  point: Readonly<{ x: number; y: number }>,
  options: GestureOptions = gestureOptions(),
  pointerId = 9,
) {
  return reduceGesture(
    state,
    deepFreeze({ type: 'move', pointerId, point, options }),
  );
}

function end(
  state: GestureState,
  point: Readonly<{ x: number; y: number }>,
  options: GestureOptions = gestureOptions(),
  pointerId = 9,
) {
  return reduceGesture(
    state,
    deepFreeze({ type: 'end', pointerId, point, options }),
  );
}

describe('C05 marquee gesture', () => {
  test('applies selection operations to both sets with replacement clearing the unmatched side', () => {
    const base = editorSelection([ids.first], [timelinePoint(0)]);
    const noteMatches = editorSelection([ids.second], []);
    const pointMatches = editorSelection([], [timelinePoint(120)]);

    expect(applyEditorSelectionOperation(base, noteMatches, 'replace')).toEqual(
      editorSelection([ids.second], []),
    );
    expect(
      applyEditorSelectionOperation(base, pointMatches, 'replace'),
    ).toEqual(editorSelection([], [timelinePoint(120)]));
    expect(applyEditorSelectionOperation(base, noteMatches, 'add')).toEqual(
      editorSelection([ids.first, ids.second], [timelinePoint(0)]),
    );
    expect(applyEditorSelectionOperation(base, noteMatches, 'remove')).toEqual(
      editorSelection([ids.first], [timelinePoint(0)]),
    );
    expect(applyEditorSelectionOperation(base, noteMatches, 'toggle')).toEqual(
      editorSelection([ids.first, ids.second], [timelinePoint(0)]),
    );
  });

  test('copies and freezes options for marquee and time-range starts', () => {
    const marqueeStart = deepFreeze(context());
    const marquee = begin(marqueeStart);
    if (marquee.state.status !== 'active' || marquee.state.kind !== 'marquee')
      throw new Error('marquee gesture was not active');
    expect(marquee.state.context.options).toEqual(marqueeStart.options);
    expect(marquee.state.context.options).not.toBe(marqueeStart.options);
    expect(Object.isFrozen(marquee.state.context.options)).toBe(true);
    expect(marquee.state.context.selectionHit).toBe(marqueeStart.selectionHit);

    const timeRangeStart: TimeRangeStart = deepFreeze({
      kind: 'time-range',
      pointerId: 9,
      startPoint: { x: 20, y: 20 },
      selectionHit: 'intersect',
      baseSelection: editorSelection(),
      candidates: [],
      timelineCandidates: [],
      bounds: { x: 0, y: 10, width: 100, height: 20 },
      originTick: 0,
      pixelsPerTick: 1,
      dragThresholdPx: 4,
      options: gestureOptions({ selectionOperation: 'add' }),
    });
    const timeRange = begin(timeRangeStart);
    if (
      timeRange.state.status !== 'active' ||
      timeRange.state.kind !== 'time-range'
    )
      throw new Error('time-range gesture was not active');
    expect(timeRange.state.context.options).toEqual(timeRangeStart.options);
    expect(timeRange.state.context.options).not.toBe(timeRangeStart.options);
    expect(Object.isFrozen(timeRange.state.context.options)).toBe(true);
    expect(timeRange.state.context.selectionHit).toBe(
      timeRangeStart.selectionHit,
    );
  });

  test('time-range selects overlapping time intervals, previews selection, and leaves the head alone', () => {
    const timeRange: TimeRangeStart = {
      kind: 'time-range',
      pointerId: 9,
      startPoint: { x: 20, y: 20 },
      selectionHit: 'intersect',
      baseSelection: editorSelection([ids.outside]),
      candidates: [
        { id: ids.first, start: tick(100), end: tick(200) },
        { id: ids.second, start: tick(200), end: tick(300) },
        { id: ids.edge, start: tick(300), end: tick(400) },
      ],
      timelineCandidates: [
        timelinePoint(110),
        timelinePoint(180),
        timelinePoint(250),
      ],
      bounds: { x: 10, y: 100, width: 100, height: 40 },
      originTick: 90,
      pixelsPerTick: 0.5,
      dragThresholdPx: 4,
      options: gestureOptions(),
    };
    const begun = begin(timeRange);
    const moved = move(begun.state, { x: 90, y: 80 });

    expect(moved.state.status === 'active' && moved.state.kind).toBe(
      'time-range',
    );
    expect(gestureMarquee(moved.state)).toEqual({
      x: 20,
      y: 100,
      width: 70,
      height: 40,
    });
    expect(gestureSelection(moved.state)).toEqual([ids.first, ids.second]);
    expect(gestureTimelineSelection(moved.state)).toEqual([
      timelinePoint(110),
      timelinePoint(180),
    ]);
    expect(gestureHead(moved.state)).toBeNull();

    const committed = end(begun.state, { x: 90, y: 80 });
    expect(committed.commit?.kind).toBe('selection');
    expect(
      expectSelectionGestureCommit(committed.commit).after.selection,
    ).toEqual([ids.first, ids.second]);
    expect(gestureHead(committed.state)).toBeNull();

    const canceled = reduceGesture(moved.state, {
      type: 'cancel',
      reason: 'escape',
    });
    expect(canceled.commit).toBeNull();
    expect(gestureSelection(canceled.state)).toBeNull();
  });

  test('waits for the drag threshold and a click does not commit selection', () => {
    const begun = begin();
    const atThreshold = move(begun.state, { x: 14, y: 10 });

    expect(gestureMarquee(atThreshold.state)).toBeNull();
    expect(gestureSelection(atThreshold.state)).toBeNull();
    expect(gestureHead(atThreshold.state)).toBeNull();

    const ended = end(atThreshold.state, { x: 13, y: 10 });
    expect(ended.commit).toBeNull();
    expect(gestureMarquee(ended.state)).toBeNull();
    expect(gestureSelection(ended.state)).toBeNull();
  });

  test('tracks a snapped loop range, ignores a click, and cancels on Escape', () => {
    const project = createProject();
    const loopRange: LoopRangeStart = {
      kind: 'loop-range',
      pointerId: 9,
      startPoint: { x: 20, y: 10 },
      timeAxis: { originTick: tick(0), originX: 0, pixelsPerTick: 0.1 },
      snap: {
        enabled: true,
        grid: gridMap(project, {
          noteQuarters: 0.25,
          kind: 'straight',
          swing: 0,
        }),
        rounding: 'nearest',
      },
      bounds: { x: 0, y: 0, width: 100, height: 28 },
      dragThresholdPx: 4,
      fixedTick: null,
    };
    const begun = begin(loopRange);
    const moved = move(begun.state, { x: 73, y: 10 });

    expect(gestureLoopRange(moved.state)).toEqual({
      start: tick(240),
      end: tick(720),
    });
    expect(gestureHead(moved.state)).toBeNull();

    const committed = end(begun.state, { x: 73, y: 10 });
    expect(expectLoopRangeGestureCommit(committed.commit).loopRange).toEqual({
      start: tick(240),
      end: tick(720),
    });
    expect(end(begun.state, { x: 20, y: 10 }).commit).toBeNull();

    const canceled = reduceGesture(moved.state, {
      type: 'cancel',
      reason: 'escape',
    });
    expect(canceled.commit).toBeNull();
    expect(gestureLoopRange(canceled.state)).toBeNull();
  });

  test('selects overlapping candidates and excludes candidates touching an edge', () => {
    const moved = move(begin().state, { x: 30, y: 30 });

    expect(gestureMarquee(moved.state)).toEqual({
      x: 10,
      y: 10,
      width: 20,
      height: 20,
    });
    expect(gestureSelection(moved.state)).toEqual([ids.first]);
  });

  test('applies intersect, contain, and onset to note rectangles and time intervals', () => {
    const candidates = [
      { id: ids.first, rect: { x: 5, y: 20, width: 50, height: 10 } },
      { id: ids.second, rect: { x: 20, y: 20, width: 10, height: 10 } },
      { id: ids.edge, rect: { x: 0, y: 30, width: 20, height: 10 } },
      { id: ids.outside, rect: { x: 50, y: 20, width: 10, height: 10 } },
    ] as const;
    const rectangleResults = (
      selectionHit: MarqueeStart['selectionHit'],
    ): readonly NoteId[] => {
      const started = begin(
        deepFreeze(
          context({
            startPoint: { x: 10, y: 10 },
            selectionHit,
            baseSelection: editorSelection(),
            candidates,
          }),
        ),
      );
      return (
        gestureSelection(move(started.state, { x: 50, y: 50 }).state) ?? []
      );
    };

    expect(rectangleResults('intersect')).toEqual([
      ids.first,
      ids.second,
      ids.edge,
    ]);
    expect(rectangleResults('contain')).toEqual([ids.second]);
    expect(rectangleResults('onset')).toEqual([ids.second]);
    expect(rectangleResults('onset')).not.toContain(ids.outside);

    const timeCandidates = [
      { id: ids.first, start: tick(50), end: tick(350) },
      { id: ids.second, start: tick(150), end: tick(200) },
      { id: ids.edge, start: tick(90), end: tick(150) },
      { id: ids.outside, start: tick(250), end: tick(350) },
    ] as const;
    const timeResults = (
      selectionHit: TimeRangeStart['selectionHit'],
    ): readonly NoteId[] => {
      const started = begin(
        deepFreeze({
          kind: 'time-range' as const,
          pointerId: 9,
          startPoint: { x: 20, y: 20 },
          selectionHit,
          baseSelection: editorSelection(),
          candidates: timeCandidates,
          timelineCandidates: [timelinePoint(110), timelinePoint(250)],
          bounds: { x: 10, y: 100, width: 100, height: 40 },
          originTick: 90,
          pixelsPerTick: 0.5,
          dragThresholdPx: 4,
          options: gestureOptions(),
        }),
      );
      return (
        gestureSelection(move(started.state, { x: 90, y: 80 }).state) ?? []
      );
    };
    const timelineResults = (
      selectionHit: TimeRangeStart['selectionHit'],
    ): readonly TimelinePointRef[] => {
      const started = begin(
        deepFreeze({
          kind: 'time-range' as const,
          pointerId: 9,
          startPoint: { x: 20, y: 20 },
          selectionHit,
          baseSelection: editorSelection(),
          candidates: timeCandidates,
          timelineCandidates: [timelinePoint(110), timelinePoint(250)],
          bounds: { x: 10, y: 100, width: 100, height: 40 },
          originTick: 90,
          pixelsPerTick: 0.5,
          dragThresholdPx: 4,
          options: gestureOptions(),
        }),
      );
      return (
        gestureTimelineSelection(move(started.state, { x: 90, y: 80 }).state) ??
        []
      );
    };

    expect(timeResults('intersect')).toEqual([ids.first, ids.second, ids.edge]);
    expect(timeResults('contain')).toEqual([ids.second]);
    expect(timeResults('onset')).toEqual([ids.second]);
    expect(timeResults('onset')).not.toContain(ids.outside);
    expect(timelineResults('intersect')).toEqual([timelinePoint(110)]);
    expect(timelineResults('contain')).toEqual([timelinePoint(110)]);
    expect(timelineResults('onset')).toEqual([timelinePoint(110)]);
  });

  test('time-range add and toggle operate on the existing timeline-point selection', () => {
    const start: TimeRangeStart = {
      kind: 'time-range',
      pointerId: 9,
      startPoint: { x: 20, y: 20 },
      selectionHit: 'intersect',
      baseSelection: editorSelection([ids.outside], [timelinePoint(180)]),
      candidates: [{ id: ids.first, start: tick(100), end: tick(200) }],
      timelineCandidates: [timelinePoint(110), timelinePoint(180)],
      bounds: { x: 10, y: 100, width: 100, height: 40 },
      originTick: 90,
      pixelsPerTick: 0.5,
      dragThresholdPx: 4,
      options: gestureOptions(),
    };
    const begun = begin(start);
    const added = move(
      begun.state,
      { x: 90, y: 20 },
      gestureOptions({ selectionOperation: 'add' }),
    );
    expect(gestureTimelineSelection(added.state)).toEqual([
      timelinePoint(180),
      timelinePoint(110),
    ]);
    expect(gestureSelection(added.state)).toEqual([ids.outside, ids.first]);

    const toggled = move(
      begun.state,
      { x: 90, y: 20 },
      gestureOptions({ selectionOperation: 'toggle' }),
    );
    expect(gestureTimelineSelection(toggled.state)).toEqual([
      timelinePoint(110),
    ]);
  });

  test('zero-area marquee and zero-width time-range keep the start selection through end', () => {
    const baseSelection = editorSelection(
      [ids.outside, ids.edge],
      [timelinePoint(180)],
    );
    const marqueeStart = deepFreeze(
      context({
        baseSelection,
        candidates: [{ id: ids.first, rect: rects.first }],
      }),
    );
    const marquee = begin(marqueeStart);
    const marqueeMoved = move(marquee.state, { x: 40, y: 40 });
    const marqueeCollapsed = move(marqueeMoved.state, { x: 40, y: 10 });
    expect(gestureSelection(marqueeCollapsed.state)).toEqual(
      baseSelection.notes,
    );
    expect(gestureTimelineSelection(marqueeCollapsed.state)).toEqual(
      baseSelection.timelinePoints,
    );
    const marqueeEnd = end(marqueeCollapsed.state, { x: 40, y: 10 });
    expect(marqueeEnd.commit).toBeNull();

    const timeRangeStart: TimeRangeStart = deepFreeze({
      kind: 'time-range',
      pointerId: 9,
      startPoint: { x: 20, y: 20 },
      selectionHit: 'intersect',
      baseSelection,
      candidates: [{ id: ids.first, start: tick(100), end: tick(200) }],
      timelineCandidates: [],
      bounds: { x: 10, y: 100, width: 100, height: 40 },
      originTick: 90,
      pixelsPerTick: 0.5,
      dragThresholdPx: 4,
      options: gestureOptions(),
    });
    const timeRange = begin(timeRangeStart);
    const timeMoved = move(timeRange.state, { x: 90, y: 20 });
    const timeCollapsed = move(timeMoved.state, { x: 20, y: 20 });
    expect(gestureSelection(timeCollapsed.state)).toEqual(baseSelection.notes);
    expect(gestureTimelineSelection(timeCollapsed.state)).toEqual(
      baseSelection.timelinePoints,
    );
    const timeEnd = end(timeCollapsed.state, { x: 20, y: 20 });
    expect(timeEnd.commit).toBeNull();
  });

  test('replaces, adds, and toggles selection using button and current modifiers', () => {
    const start = context({
      baseSelection: editorSelection(
        [ids.first, ids.second],
        [timelinePoint(180)],
      ),
      candidates: [
        { id: ids.first, rect: rects.first },
        { id: ids.second, rect: rects.second },
      ],
    });
    const replace = move(begin(start).state, { x: 30, y: 30 });
    expect(gestureSelection(replace.state)).toEqual([ids.first]);
    expect(gestureTimelineSelection(replace.state)).toEqual([]);

    const add = move(
      begin(start).state,
      { x: 30, y: 30 },
      gestureOptions({ selectionOperation: 'add' }),
    );
    expect(gestureSelection(add.state)).toEqual([ids.first, ids.second]);
    expect(gestureTimelineSelection(add.state)).toEqual([timelinePoint(180)]);

    const toggleRight = move(
      begin(start).state,
      { x: 30, y: 30 },
      gestureOptions({ selectionOperation: 'toggle' }),
    );
    expect(gestureSelection(toggleRight.state)).toEqual([ids.second]);

    const toggleLeft = move(
      begin({ ...start, button: 'left' }).state,
      { x: 30, y: 30 },
      gestureOptions({ selectionOperation: 'replace' }),
    );
    expect(gestureSelection(toggleLeft.state)).toEqual([ids.first]);
  });

  test('applies add, remove, and toggle in order across notes and timeline points', () => {
    const base = deepFreeze(
      editorSelection(
        [ids.first, ids.second],
        [timelinePoint(180), { lane: 'meter', at: tick(180) }],
      ),
    );
    const matches = deepFreeze(
      editorSelection(
        [ids.second, ids.edge],
        [
          { lane: 'meter', at: tick(180) },
          { lane: 'scale', at: tick(250) },
        ],
      ),
    );

    expect(applyEditorSelectionOperation(base, matches, 'add')).toEqual(
      editorSelection(
        [ids.first, ids.second, ids.edge],
        [
          timelinePoint(180),
          { lane: 'meter', at: tick(180) },
          { lane: 'scale', at: tick(250) },
        ],
      ),
    );
    expect(applyEditorSelectionOperation(base, matches, 'remove')).toEqual(
      editorSelection([ids.first], [timelinePoint(180)]),
    );
    expect(applyEditorSelectionOperation(base, matches, 'toggle')).toEqual(
      editorSelection(
        [ids.first, ids.edge],
        [timelinePoint(180), { lane: 'scale', at: tick(250) }],
      ),
    );
  });

  test('uses the latest modifiers during movement and at end', () => {
    const start = context({
      startPoint: { x: 40, y: 40 },
      candidates: [
        { id: ids.first, rect: rects.first },
        { id: ids.second, rect: rects.second },
      ],
    });
    const begun = begin(start);
    const shifted = move(
      begun.state,
      { x: 60, y: 60 },
      gestureOptions({ selectionOperation: 'add' }),
    );
    expect(gestureSelection(shifted.state)).toEqual([ids.first, ids.second]);

    const replaced = move(shifted.state, { x: 60, y: 60 });
    expect(gestureSelection(replaced.state)).toEqual([ids.second]);

    const backInsideThreshold = move(replaced.state, { x: 41, y: 40 });
    expect(gestureMarquee(backInsideThreshold.state)).toEqual({
      x: 40,
      y: 40,
      width: 1,
      height: 0,
    });
    expect(gestureSelection(backInsideThreshold.state)).toEqual([ids.first]);

    const ended = end(
      backInsideThreshold.state,
      { x: 60, y: 60 },
      gestureOptions({ selectionOperation: 'add' }),
    );
    expect(ended.commit?.kind).toBe('selection');
    expect(expectSelectionGestureCommit(ended.commit).after.selection).toEqual([
      ids.first,
      ids.second,
    ]);
  });

  test('applies remove and toggle against the start selection on every update', () => {
    const start = context({
      baseSelection: editorSelection([ids.first, ids.second]),
    });
    const begun = begin(start);
    const removed = move(
      begun.state,
      { x: 30, y: 30 },
      gestureOptions({ selectionOperation: 'remove' }),
    );
    expect(gestureSelection(removed.state)).toEqual([ids.second]);
    const toggled = move(
      removed.state,
      { x: 30, y: 30 },
      gestureOptions({ selectionOperation: 'toggle' }),
    );
    expect(gestureSelection(toggled.state)).toEqual([ids.second]);
    const toggledAgain = move(
      toggled.state,
      { x: 30, y: 30 },
      gestureOptions({ selectionOperation: 'toggle' }),
    );
    expect(gestureSelection(toggledAgain.state)).toEqual([ids.second]);
  });

  test('bounds rectangles when the pointer leaves the roll and uses end coordinates', () => {
    const started = begin();
    const moved = move(started.state, { x: 150, y: 150 });
    expect(gestureMarquee(moved.state)).toEqual({
      x: 10,
      y: 10,
      width: 90,
      height: 90,
    });
    const ended = end(started.state, { x: 150, y: 150 });

    expect(ended.commit?.kind).toBe('selection');
    expect(expectSelectionGestureCommit(ended.commit).after.selection).toEqual([
      ids.first,
      ids.second,
      ids.edge,
      ids.outside,
    ]);
  });

  test('ignores other pointers, commits only once, and cancellation restores idle', () => {
    const begun = begin();
    const moved = move(begun.state, { x: 35, y: 35 });
    const ignored = end(moved.state, { x: 90, y: 90 }, gestureOptions(), 10);
    expect(ignored.state).toBe(moved.state);
    expect(ignored.commit).toBeNull();

    const ended = end(moved.state, { x: 35, y: 35 });
    const repeated = end(ended.state, { x: 90, y: 90 });
    expect(ended.commit?.kind).toBe('selection');
    expect(repeated.commit).toBeNull();

    const cancelled = reduceGesture(moved.state, {
      type: 'cancel',
      reason: 'escape',
    });
    expect(cancelled.state.status).toBe('idle');
    expect(cancelled.commit).toBeNull();
    expect(gestureSelection(cancelled.state)).toBeNull();
    expect(gestureHead(cancelled.state)).toBeNull();
  });

  test('keeps the base selection in frozen input without changing it', () => {
    const baseSelection = editorSelection([ids.first], [timelinePoint(120)]);
    const start = { ...context(), baseSelection };
    const begun = reduceGesture(
      idle,
      deepFreeze({ type: 'begin', context: start }),
    );

    expect(baseSelection).toEqual(
      editorSelection([ids.first], [timelinePoint(120)]),
    );
    if (begun.state.status !== 'active' || begun.state.kind !== 'marquee')
      throw new Error('marquee should be active');
    expect(Object.isFrozen(begun.state.context.baseSelection)).toBe(true);
  });
});
