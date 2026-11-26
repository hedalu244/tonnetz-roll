import { describe, expect, test } from 'vitest';
import {
  makeDuration,
  makeMidiNote,
  makeNote,
  makeNoteId,
  makeTick,
  makeVelocity,
} from '../../src/core/model';
import type { Note, Tick } from '../../src/core/model';
import { representGridStep, resolvePitch } from '../../src/core/pitch';
import { pitchFromMidi } from '../../src/core/midi';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import {
  gestureHead,
  gestureHiddenNoteIds,
  gesturePreviews,
  gestureTimelineMaps,
  gestureTimelineSelection,
  isNoteMoveGesture,
  reduceGesture,
  type GestureState,
  type NoteEditStart,
} from '../../src/application/interaction';
import type { GestureOptions } from '../../src/application/config';
import {
  createDefaultProject,
  DEFAULT_MIDI_REFERENCE,
  createDefaultPitchSystem,
} from '../../src/composition/defaults';
import { SPELLED_ORTHOGONAL_HORIZONTAL_FORM } from '../fixtures/tonnetz-shapes';
import { deepFreeze } from '../fixtures/project';
import { expectEditGestureCommit, gestureOptions } from '../fixtures/gesture';
import { createPitchSystemFixture } from '../fixtures/pitch';

const project = deepFreeze(createDefaultProject());
const trackId = project.tracks[0]!.id;
const projection = deepFreeze({
  horizontalForm: SPELLED_ORTHOGONAL_HORIZONTAL_FORM,
});
const pitchSystem = createDefaultPitchSystem(project.space);
const grid = gridMap(
  project,
  deepFreeze({ noteQuarters: 10 / project.ppq, kind: 'straight', swing: 0 }),
);
const grid120 = gridMap(
  project,
  deepFreeze({
    noteQuarters: 120 / project.ppq,
    kind: 'straight',
    swing: 0,
  }),
);

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('note edit fixture is invalid');
  return result.value;
}

function note(id: string, midiNumber = 60, start = 120, duration = 120): Note {
  const midi = required(makeMidiNote(midiNumber));
  const pitch = required(
    pitchFromMidi(project.space, midi, DEFAULT_MIDI_REFERENCE, projection),
  );
  return required(
    makeNote(
      {
        id: required(makeNoteId(id)),
        trackId,
        pitch,
        start: required(makeTick(start)),
        duration: required(makeDuration(duration)),
        velocity: required(makeVelocity(96)),
      },
      project,
    ),
  );
}

function noteAtStep(
  id: string,
  step: number,
  start = 120,
  duration = 120,
): Note {
  const pitch = required(representGridStep(project.space, step, projection));
  return required(
    makeNote(
      {
        id: required(makeNoteId(id)),
        trackId,
        pitch,
        start: required(makeTick(start)),
        duration: required(makeDuration(duration)),
        velocity: required(makeVelocity(96)),
      },
      project,
    ),
  );
}

function editTarget(note: Note) {
  const resolved = required(resolvePitch(project.space, note.pitch));
  return { note, step: resolved.stepFromOrigin };
}

type MoveNoteEditStart = Extract<NoteEditStart, { kind: 'move' }>;
type ResizeNoteEditStart = Extract<
  NoteEditStart,
  { kind: 'resize-start' | 'resize-end' }
>;
type SharedNoteEditStart = Pick<
  MoveNoteEditStart,
  | 'pointerId'
  | 'startPoint'
  | 'targets'
  | 'clickSelection'
  | 'pixelsPerTick'
  | 'grid'
  | 'dragThresholdPx'
  | 'headAfterInsert'
  | 'headAfterEdit'
  | 'timelineMaps'
>;

function sharedStart(target: Note): SharedNoteEditStart {
  return {
    pointerId: 7,
    startPoint: { x: 10, y: 20 },
    targets: [editTarget(target)],
    clickSelection: null,
    pixelsPerTick: 1,
    grid,
    dragThresholdPx: 4,
    headAfterInsert: 'drag-start',
    headAfterEdit: 'position',
    timelineMaps: {
      tempoMap: project.tempoMap,
      meterMap: project.meterMap,
      scaleMap: project.scaleMap,
    },
  };
}

function moveStart(
  overrides: Partial<MoveNoteEditStart> = {},
): MoveNoteEditStart {
  const target = note('source');
  return deepFreeze({
    ...sharedStart(target),
    kind: 'move',
    grab: { kind: 'note', id: target.id },
    timelinePoints: [],
    pitch: { rowHeight: 10, space: project.space, projection, pitchSystem },
    copyIds: [required(makeNoteId('copy'))],
    moveSnap: 'relative',
    options: gestureOptions({ snap: true }),
    ...overrides,
  });
}

function resizeNoteStart(
  overrides: Partial<ResizeNoteEditStart> = {},
): ResizeNoteEditStart {
  const target = note('source');
  return deepFreeze({
    ...sharedStart(target),
    kind: 'resize-end',
    grabbedId: target.id,
    resizeSnap: 'absolute',
    resizeCrossing: 'stop',
    resizeMinimum: 'individual',
    minDuration: required(makeDuration(1)),
    ...overrides,
  });
}

function begin(context: NoteEditStart = moveStart()) {
  return reduceGesture(
    Object.freeze({ status: 'idle' }),
    deepFreeze({ type: 'begin', context }),
  );
}

function move(
  state: GestureState,
  x: number,
  y: number,
  options: GestureOptions = gestureOptions({ snap: true }),
) {
  return reduceGesture(
    state,
    deepFreeze({
      type: 'move',
      pointerId: 7,
      point: { x, y },
      options,
    }),
  );
}

function end(
  state: GestureState,
  x: number,
  y: number,
  options: GestureOptions = gestureOptions({ snap: true }),
) {
  return reduceGesture(
    state,
    deepFreeze({
      type: 'end',
      pointerId: 7,
      point: { x, y },
      options,
    }),
  );
}

type ActiveNoteEditState = Extract<GestureState, { kind: 'note-edit' }>;
type ResizeNoteEditState = Extract<
  ActiveNoteEditState,
  { context: { kind: 'resize-start' | 'resize-end' } }
>;

function active(state: GestureState): ActiveNoteEditState {
  if (state.status !== 'active' || state.kind !== 'note-edit')
    throw new Error('note edit gesture is not active');
  return state;
}

function activeMove(state: GestureState) {
  if (!isNoteMoveGesture(state)) throw new Error('move gesture is not active');
  return state;
}

function activeResize(state: GestureState): ResizeNoteEditState {
  const value = active(state);
  if (isNoteMoveGesture(value)) throw new Error('resize gesture is not active');
  return value;
}

describe('C05 note edit', () => {
  test('copies and freezes settings and options from a note-edit start context', () => {
    const source = deepFreeze(moveStart());
    const begun = begin(source);
    if (begun.state.status !== 'active' || begun.state.kind !== 'note-edit')
      throw new Error('note edit gesture was not active');
    const moveContext = activeMove(begun.state).context;
    expect(moveContext).not.toBe(source);
    expect(Object.isFrozen(moveContext)).toBe(true);
    expect(moveContext.moveSnap).toBe(source.moveSnap);
    expect(moveContext.options).toEqual(source.options);
    expect(moveContext.options).not.toBe(source.options);
    expect(Object.isFrozen(moveContext.options)).toBe(true);

    const resizeSource = deepFreeze(resizeNoteStart());
    const resizeBegun = begin(resizeSource);
    if (
      resizeBegun.state.status !== 'active' ||
      resizeBegun.state.kind !== 'note-edit'
    )
      throw new Error('resize gesture was not active');
    expect(resizeBegun.state.context).not.toBe(resizeSource);
    expect(Object.isFrozen(resizeBegun.state.context)).toBe(true);
    const resizeContext = activeResize(resizeBegun.state).context;
    expect(resizeContext.resizeSnap).toBe(resizeSource.resizeSnap);
    expect(resizeContext.resizeCrossing).toBe(resizeSource.resizeCrossing);
    expect(resizeContext.resizeMinimum).toBe(resizeSource.resizeMinimum);
  });

  test('uses semantic duplicate and axis options dynamically while retaining the initial axis', () => {
    const begun = begin();
    const copied = reduceGesture(
      begun.state,
      deepFreeze({
        type: 'move',
        pointerId: 7,
        point: { x: 20, y: 20 },
        options: gestureOptions({ duplicate: true }),
      }),
    );
    expect(activeMove(copied.state).copy).toBe(true);
    const originals = reduceGesture(
      copied.state,
      deepFreeze({
        type: 'move',
        pointerId: 7,
        point: { x: 20, y: 20 },
        options: gestureOptions(),
      }),
    );
    expect(activeMove(originals.state).copy).toBe(false);
    const copiedAgain = reduceGesture(
      originals.state,
      deepFreeze({
        type: 'move',
        pointerId: 7,
        point: { x: 20, y: 20 },
        options: gestureOptions({ duplicate: true }),
      }),
    );
    expect(
      expectEditGestureCommit(
        reduceGesture(
          copiedAgain.state,
          deepFreeze({
            type: 'end',
            pointerId: 7,
            point: { x: 20, y: 20 },
            options: gestureOptions({ duplicate: true }),
          }),
        ).commit,
      ).command,
    ).toMatchObject({
      type: 'insert-notes',
      notes: [{ id: 'copy', start: 130 }],
    });

    const axisBegin = begin(moveStart({ startPoint: { x: 0, y: 0 } }));
    const firstThreshold = reduceGesture(
      axisBegin.state,
      deepFreeze({
        type: 'move',
        pointerId: 7,
        point: { x: 10, y: 20 },
        options: gestureOptions({ axis: 'free', snap: true }),
      }),
    );
    if (
      firstThreshold.state.status !== 'active' ||
      firstThreshold.state.kind !== 'note-edit'
    )
      throw new Error('note edit state was not active');
    expect(activeMove(firstThreshold.state).initialAxis).toBe('pitch');
    const initialAxis = reduceGesture(
      firstThreshold.state,
      deepFreeze({
        type: 'move',
        pointerId: 7,
        point: { x: 30, y: 25 },
        options: gestureOptions({ axis: 'initial', snap: true }),
      }),
    );
    expect(active(initialAxis.state).results[0]?.start).toBe(120);
  });

  test('keeps clicks free of edits and applies only an explicit click selection', () => {
    const first = begin();
    const plainClick = end(first.state, 10, 20);
    expect(plainClick.commit).toBeNull();
    expect(plainClick.audition).toEqual({ type: 'stop', mode: 'finish' });

    const selecting = begin(
      moveStart({
        clickSelection: {
          notes: [required(makeNoteId('source'))],
          timelinePoints: [],
        },
      }),
    );
    expect(end(selecting.state, 10, 20).commit).toEqual({
      kind: 'selection',
      after: { selection: ['source'], timelineSelection: [] },
    });
  });

  test('waits past the threshold, keeps the drag active, and locks the larger axis', () => {
    const begun = begin();
    expect(active(move(begun.state, 14, 20).state).dragged).toBe(false);
    const crossed = move(
      begun.state,
      15,
      40,
      gestureOptions({ axis: 'dominant', snap: true }),
    );
    expect(active(crossed.state).dragged).toBe(true);
    expect(activeMove(crossed.state).steps).toBe(-2);
    expect(active(move(crossed.state, 10, 20).state).dragged).toBe(true);
  });

  test('moves by grid cells, preserves pitch coordinates on the reverse path, and previews hidden sources', () => {
    const begun = begin();
    const moved = move(begun.state, 30, 10);
    const state = active(moved.state);
    expect(state.results[0]).toMatchObject({ start: 140, duration: 120 });
    expect(activeMove(state).steps).toBe(1);
    expect(gesturePreviews(state)).toHaveLength(1);
    expect(gestureHiddenNoteIds(state)).toEqual(['source']);

    const returned = move(state, 10, 20);
    expect(active(returned.state).results[0]).toEqual(note('source'));
  });

  test('uses Alt to bypass the grid and Ctrl only copies while it is held', () => {
    const begun = begin();
    expect(active(move(begun.state, 25, 20).state).results[0]?.start).toBe(140);
    const unsnapped = active(
      move(begun.state, 25, 20, gestureOptions({ snap: false })).state,
    );
    expect(unsnapped.results[0]?.start).toBe(135);

    const copied = end(
      move(begun.state, 30, 20, gestureOptions({ duplicate: true })).state,
      30,
      20,
      gestureOptions({ duplicate: true }),
    );
    expect(expectEditGestureCommit(copied.commit).command).toMatchObject({
      type: 'insert-notes',
      notes: [{ id: 'copy', start: 140 }],
    });
    expect(
      gestureHiddenNoteIds(
        move(begun.state, 30, 20, gestureOptions({ duplicate: true })).state,
      ),
    ).toEqual([]);

    const movedAgain = end(
      move(begun.state, 30, 20, gestureOptions({ duplicate: true })).state,
      30,
      20,
      gestureOptions(),
    );
    expect(expectEditGestureCommit(movedAgain.commit).command).toMatchObject({
      type: 'replace-notes',
    });
  });

  test('does not commit a threshold-crossing drag that snaps back to the original values', () => {
    const context = moveStart({
      pixelsPerTick: 0.125,
      grid: gridMap(project, {
        noteQuarters: 0.25,
        kind: 'straight',
        swing: 0,
      }),
    });
    const begun = begin(context);
    const moved = move(begun.state, 15, 20);
    expect(active(moved.state).dragged).toBe(true);
    expect(active(moved.state).results).toEqual([context.targets[0]!.note]);
    expect(end(moved.state, 15, 20).commit).toBeNull();
  });

  test('resizes either end without changing the fixed end or crossing the other end', () => {
    const target = note('source', 60, 120, 120);
    const resizeEnd = begin(
      resizeNoteStart({
        kind: 'resize-end',
        targets: [editTarget(target)],
      }),
    );
    const endState = active(move(resizeEnd.state, 30, 20).state);
    expect(endState.results[0]).toMatchObject({ start: 120, duration: 140 });

    const resizeStart = begin(
      resizeNoteStart({
        kind: 'resize-start',
        targets: [editTarget(target)],
      }),
    );
    const startState = active(move(resizeStart.state, 30, 20).state);
    expect(startState.results[0]).toMatchObject({ start: 140, duration: 100 });
    expect(startState.results[0]!.start + startState.results[0]!.duration).toBe(
      240,
    );
    expect(gestureHiddenNoteIds(startState)).toEqual(['source']);
  });

  test('uses relative or absolute snapping for a common move delta', () => {
    const grabbed = note('grabbed', 60, 30, 40);
    const other = note('other', 64, 170, 70);
    const targets = [editTarget(other), editTarget(grabbed)];
    const run = (moveSnap: MoveNoteEditStart['moveSnap']) =>
      active(
        move(
          begin(
            moveStart({
              kind: 'move',
              targets,
              grab: { kind: 'note', id: grabbed.id },
              startPoint: { x: 0, y: 0 },
              grid: grid120,
              moveSnap,
            }),
          ).state,
          120,
          0,
        ).state,
      );

    expect(run('relative').results.map(({ start }) => start)).toEqual([
      290, 150,
    ]);
    expect(run('absolute').results.map(({ start }) => start)).toEqual([
      260, 120,
    ]);

    const boundaryGrabbed = note('boundary-grabbed', 60, 170, 30);
    const boundaryOther = note('boundary-other', 64, 30, 40);
    const boundary = active(
      move(
        begin(
          moveStart({
            kind: 'move',
            targets: [editTarget(boundaryOther), editTarget(boundaryGrabbed)],
            grab: { kind: 'note', id: boundaryGrabbed.id },
            startPoint: { x: 0, y: 0 },
            grid: grid120,
            moveSnap: 'absolute',
          }),
        ).state,
        -200,
        0,
      ).state,
    );
    expect(boundary.results.map(({ start }) => start)).toEqual([0, 140]);
    expect(boundary.results[1]!.start - boundary.results[0]!.start).toBe(140);
    expect(boundary.results.map(({ duration }) => duration)).toEqual([40, 30]);
  });

  test('moves timeline points from the grabbed point anchor without pitch movement', () => {
    const maps = deepFreeze({
      tempoMap: [
        { at: 33 as Tick, microsecondsPerQuarter: 400_000 },
        { at: 120 as Tick, microsecondsPerQuarter: 500_000 },
      ],
      meterMap: [],
      scaleMap: [],
    });
    const point = Object.freeze({ lane: 'tempo' as const, at: 33 as Tick });
    const run = (moveSnap: MoveNoteEditStart['moveSnap']) =>
      activeMove(
        move(
          begin(
            moveStart({
              targets: [],
              grab: { kind: 'timeline-point', point },
              timelinePoints: [point],
              timelineMaps: maps,
              pitch: null,
              moveSnap,
              grid: grid120,
              pixelsPerTick: 1,
              startPoint: { x: 0, y: 0 },
            }),
          ).state,
          120,
          -500,
          gestureOptions({ snap: true, axis: 'pitch' }),
        ).state,
      );

    const relative = run('relative');
    const absolute = run('absolute');
    expect(relative.tickDelta).toBe(120);
    expect(absolute.tickDelta).toBe(87);
    expect(relative.steps).toBe(0);
    expect(relative.results).toEqual([]);
    expect(relative.timelineMaps.tempoMap).toEqual([
      { at: 120, microsecondsPerQuarter: 500_000 },
      { at: 153, microsecondsPerQuarter: 400_000 },
    ]);
    expect(absolute.timelineMaps.tempoMap[0]?.at).toBe(120);
    expect(gesturePreviews(relative)).toEqual([]);
    expect(gestureTimelineSelection(relative)).toEqual([
      { lane: 'tempo', at: 153 },
    ]);
    expect(gestureTimelineMaps(relative)).toBe(relative.timelineMaps);
  });

  test('reuses note results while consecutive moves stay on the same grid point', () => {
    const begun = begin(moveStart({ grid: grid120 }));
    const first = activeMove(move(begun.state, 130, 20).state);
    const sameGrid = activeMove(move(first, 131, 20).state);
    expect(first.tickDelta).toBe(120);
    expect(sameGrid).toBe(first);
    expect(sameGrid.results).toBe(first.results);

    const nextGrid = activeMove(move(sameGrid, 250, 20).state);
    expect(nextGrid.tickDelta).toBe(240);
    expect(nextGrid.results).not.toBe(first.results);
    expect(nextGrid.results[0]?.start).toBe(360);
  });

  test('moves notes and selected timeline lanes together, replacing destinations in changed lanes', () => {
    const target = note('mixed-source', 60, 120, 30);
    const tempoPoint = { lane: 'tempo', at: 120 as Tick } as const;
    const meterPoint = { lane: 'meter', at: 0 as Tick } as const;
    const maps = deepFreeze({
      tempoMap: [
        { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
        { at: 120 as Tick, microsecondsPerQuarter: 400_000 },
        { at: 180 as Tick, microsecondsPerQuarter: 300_000 },
      ],
      meterMap: [
        { at: 0 as Tick, numerator: 4, denominator: 4 },
        { at: 60 as Tick, numerator: 3, denominator: 4 },
      ],
      scaleMap: [
        { at: 0 as Tick, scale: { fifths: 0, mode: 'major' as const } },
      ],
    });
    const begun = begin(
      moveStart({
        targets: [editTarget(target)],
        grab: { kind: 'note', id: target.id },
        timelinePoints: [tempoPoint, meterPoint],
        timelineMaps: maps,
        grid: grid120,
        pixelsPerTick: 1,
        startPoint: { x: 0, y: 0 },
      }),
    );
    expect(gestureTimelineMaps(begun.state)).toBeNull();
    const moved = activeMove(
      move(begun.state, 60, 0, gestureOptions({ snap: false })).state,
    );
    expect(moved.results[0]?.pitch).toEqual(target.pitch);
    expect(moved.results[0]?.start).toBe(180);
    expect(moved.tickDelta).toBe(60);
    expect(moved.timelineMaps.tempoMap).toEqual([
      { at: 0, microsecondsPerQuarter: 500_000 },
      { at: 180, microsecondsPerQuarter: 400_000 },
    ]);
    expect(moved.timelineMaps.meterMap).toEqual([
      { at: 60, numerator: 4, denominator: 4 },
    ]);
    expect(moved.timelineMaps.scaleMap).toBe(maps.scaleMap);
    expect(gestureTimelineSelection(moved)).toEqual([
      { lane: 'tempo', at: 180 },
      { lane: 'meter', at: 60 },
    ]);

    const commit = expectEditGestureCommit(
      end(moved, 60, 0, gestureOptions({ snap: false })).commit,
    );
    expect(commit.command).toEqual({
      type: 'compound',
      commands: [
        { type: 'replace-notes', notes: [{ ...target, start: 180 }] },
        {
          type: 'set-tempo-map',
          tempoMap: [
            { at: 0, microsecondsPerQuarter: 500_000 },
            { at: 180, microsecondsPerQuarter: 400_000 },
          ],
        },
        {
          type: 'set-meter-map',
          meterMap: [{ at: 60, numerator: 4, denominator: 4 }],
        },
      ],
    });
    expect(commit.after.timelineSelection).toEqual([
      { lane: 'tempo', at: 180 },
      { lane: 'meter', at: 60 },
    ]);
  });

  test('copies points and clamps point-only and mixed moves at tick zero', () => {
    const point = { lane: 'tempo' as const, at: 0 as Tick };
    const maps = deepFreeze({
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 500_000 }],
      meterMap: [],
      scaleMap: [],
    });
    const pointOnly = moveStart({
      targets: [],
      grab: { kind: 'timeline-point', point },
      timelinePoints: [point],
      timelineMaps: maps,
      pitch: null,
      startPoint: { x: 0, y: 0 },
    });
    const pointAtZero = activeMove(
      move(begin(pointOnly).state, -20, 300, gestureOptions({ snap: false }))
        .state,
    );
    expect(pointAtZero.tickDelta).toBe(0);
    expect(pointAtZero.results).toEqual([]);
    expect(
      end(pointAtZero, -20, 300, gestureOptions({ snap: false })).commit,
    ).toBeNull();

    const mixedTarget = note('zero-mixed', 60, 120, 20);
    const mixed = activeMove(
      move(
        begin(
          moveStart({
            targets: [editTarget(mixedTarget)],
            timelinePoints: [point],
            timelineMaps: maps,
            grid: grid120,
            pixelsPerTick: 1,
            startPoint: { x: 0, y: 0 },
          }),
        ).state,
        -20,
        400,
        gestureOptions({ snap: false }),
      ).state,
    );
    expect(mixed.tickDelta).toBe(0);
    expect(mixed.results[0]).toEqual(mixedTarget);

    const copied = activeMove(
      move(
        begin(pointOnly).state,
        60,
        0,
        gestureOptions({ snap: false, duplicate: true }),
      ).state,
    );
    expect(copied.timelineMaps.tempoMap).toEqual([
      { at: 0, microsecondsPerQuarter: 500_000 },
      { at: 60, microsecondsPerQuarter: 500_000 },
    ]);
    const copiedCommit = expectEditGestureCommit(
      end(copied, 60, 0, gestureOptions({ snap: false, duplicate: true }))
        .commit,
    );
    expect(copiedCommit.command).toEqual({
      type: 'set-tempo-map',
      tempoMap: [
        { at: 0, microsecondsPerQuarter: 500_000 },
        { at: 60, microsecondsPerQuarter: 500_000 },
      ],
    });
    expect(copiedCommit.after.timelineSelection).toEqual([
      { lane: 'tempo', at: 60 },
    ]);
  });

  test('retains timeline map references before the threshold and on zero movement', () => {
    const point = { lane: 'tempo' as const, at: 0 as Tick };
    const maps = deepFreeze({
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 500_000 }],
      meterMap: [],
      scaleMap: [],
    });
    const begun = begin(
      moveStart({
        targets: [],
        grab: { kind: 'timeline-point', point },
        timelinePoints: [point],
        timelineMaps: maps,
        pitch: null,
        grid: grid120,
        startPoint: { x: 0, y: 0 },
      }),
    );
    const beforeThreshold = activeMove(move(begun.state, 2, 2).state);
    expect(beforeThreshold.timelineMaps).toBe(maps);
    expect(gestureTimelineMaps(beforeThreshold)).toBeNull();
    const unchangedMove = activeMove(move(begun.state, 5, 0).state);
    expect(unchangedMove.dragged).toBe(true);
    expect(unchangedMove.tickDelta).toBe(0);
    expect(unchangedMove.timelineMaps).toBe(maps);
    expect(gestureTimelineMaps(unchangedMove)).toBe(maps);
    expect(gestureTimelineSelection(unchangedMove)).toEqual([point]);
  });

  test('uses the configured snap mode for right-edge resizing across targets', () => {
    const grabbed = note('resize-grabbed', 60, 30, 120);
    const other = note('resize-other', 64, 200, 300);
    const targets = [editTarget(other), editTarget(grabbed)];
    const run = (resizeSnap: ResizeNoteEditStart['resizeSnap']) =>
      active(
        move(
          begin(
            resizeNoteStart({
              kind: 'resize-end',
              targets,
              grabbedId: grabbed.id,
              startPoint: { x: 0, y: 0 },
              grid: grid120,
              resizeSnap,
            }),
          ).state,
          100,
          0,
        ).state,
      );

    expect(
      run('absolute').results.map(({ start, duration }) => [start, duration]),
    ).toEqual([
      [200, 390],
      [30, 210],
    ]);
    expect(
      run('relative').results.map(({ start, duration }) => [start, duration]),
    ).toEqual([
      [200, 420],
      [30, 240],
    ]);
  });

  test('reverses one-note resizing and keeps its moving edge and side state', () => {
    const target = note('reverse', 60, 240, 240);
    const context = (headAfterInsert: NoteEditStart['headAfterInsert']) =>
      resizeNoteStart({
        kind: 'resize-end',
        targets: [editTarget(target)],
        grabbedId: target.id,
        startPoint: { x: 0, y: 0 },
        grid: grid120,
        resizeCrossing: 'reverse',
        headAfterInsert,
      });
    const dragStart = active(
      move(begin(context('drag-start')).state, -360, 0).state,
    );
    expect(dragStart.results[0]).toMatchObject({ start: 120, duration: 120 });
    expect(activeResize(dragStart).resizeSide).toBe('left');
    expect(gesturePreviews(dragStart)[0]?.direction).toBe('backward');
    expect(gestureHead(dragStart)).toBe(240);

    const dragEndInitial = active(
      move(begin(context('drag-end')).state, -360, 0).state,
    );
    expect(gestureHead(dragEndInitial)).toBe(120);
    const atPivot = active(move(dragEndInitial, -240, 0).state);
    expect(atPivot.results[0]).toMatchObject({ start: 120, duration: 120 });
    expect(gestureHead(atPivot)).toBe(240);
    const toRight = active(move(atPivot, -120, 0).state);
    expect(toRight.results[0]).toMatchObject({ start: 240, duration: 120 });
    expect(gestureHead(toRight)).toBe(360);
    expect(
      expectEditGestureCommit(end(toRight, -120, 0).commit).after.editHead,
    ).toBe(360);

    const atZero = note('reverse-zero', 60, 60, 120);
    const zeroResult = active(
      move(
        begin(
          resizeNoteStart({
            kind: 'resize-end',
            targets: [editTarget(atZero)],
            grabbedId: atZero.id,
            startPoint: { x: 0, y: 0 },
            grid: grid120,
            resizeCrossing: 'reverse',
          }),
        ).state,
        -300,
        0,
      ).state,
    );
    expect(zeroResult.results[0]).toMatchObject({ start: 0, duration: 60 });

    const unsnapped = active(
      move(
        begin(
          resizeNoteStart({
            kind: 'resize-end',
            targets: [editTarget(target)],
            grabbedId: target.id,
            startPoint: { x: 0, y: 0 },
            grid: grid120,
            resizeCrossing: 'reverse',
          }),
        ).state,
        -240,
        0,
        gestureOptions({ snap: false }),
      ).state,
    );
    expect(unsnapped.results[0]).toMatchObject({ start: 240, duration: 1 });
  });

  test('reverses the left edge and keeps stop and multi-note resizing non-reversing', () => {
    const target = note('reverse-left', 60, 240, 240);
    const left = active(
      move(
        begin(
          resizeNoteStart({
            kind: 'resize-start',
            targets: [editTarget(target)],
            grabbedId: target.id,
            startPoint: { x: 0, y: 0 },
            grid: grid120,
            resizeCrossing: 'reverse',
          }),
        ).state,
        360,
        0,
      ).state,
    );
    expect(left.results[0]).toMatchObject({ start: 480, duration: 120 });

    const stopped = active(
      move(
        begin(
          resizeNoteStart({
            kind: 'resize-end',
            targets: [editTarget(target)],
            grabbedId: target.id,
            startPoint: { x: 0, y: 0 },
            grid: grid120,
            resizeCrossing: 'stop',
          }),
        ).state,
        -360,
        0,
      ).state,
    );
    expect(stopped.results[0]).toMatchObject({ start: 240, duration: 120 });

    const other = note('other-reverse', 64, 600, 240);
    const multiple = active(
      move(
        begin(
          resizeNoteStart({
            kind: 'resize-end',
            targets: [editTarget(target), editTarget(other)],
            grabbedId: target.id,
            startPoint: { x: 0, y: 0 },
            grid: grid120,
            resizeCrossing: 'reverse',
          }),
        ).state,
        -360,
        0,
      ).state,
    );
    expect(multiple.results[0]).toMatchObject({ start: 240, duration: 120 });
    expect(multiple.results[1]).toMatchObject({ start: 600, duration: 120 });
  });

  test('uses individual and shared minimum durations when resizing multiple notes', () => {
    const first = note('minimum-first', 60, 0, 100);
    const second = note('minimum-second', 64, 200, 300);
    const targets = [editTarget(first), editTarget(second)];
    const resizeEnd = (
      grabbedId: ResizeNoteEditStart['grabbedId'],
      resizeMinimum: ResizeNoteEditStart['resizeMinimum'],
      moveX: number,
    ) =>
      active(
        move(
          begin(
            resizeNoteStart({
              kind: 'resize-end',
              targets,
              grabbedId,
              startPoint: { x: 0, y: 0 },
              grid: grid120,
              resizeMinimum,
            }),
          ).state,
          moveX,
          0,
          gestureOptions({ snap: false }),
        ).state,
      );
    expect(
      resizeEnd(second.id, 'individual', -250).results.map(
        ({ start, duration }) => [start, duration],
      ),
    ).toEqual([
      [0, 1],
      [200, 50],
    ]);
    expect(
      resizeEnd(second.id, 'group', -250).results.map(({ start, duration }) => [
        start,
        duration,
      ]),
    ).toEqual([
      [0, 1],
      [200, 201],
    ]);
    expect(
      resizeEnd(first.id, 'individual', -250).results.map(
        ({ start, duration }) => [start, duration],
      ),
    ).toEqual([
      [0, 1],
      [200, 201],
    ]);

    const leftFirst = note('left-first', 60, 50, 50);
    const leftSecond = note('left-second', 64, 200, 100);
    const leftResult = active(
      move(
        begin(
          resizeNoteStart({
            kind: 'resize-start',
            targets: [editTarget(leftFirst), editTarget(leftSecond)],
            grabbedId: leftFirst.id,
            startPoint: { x: 0, y: 0 },
            grid: grid120,
            resizeMinimum: 'group',
          }),
        ).state,
        -100,
        0,
        gestureOptions({ snap: false }),
      ).state,
    );
    expect(
      leftResult.results.map(({ start, duration }) => [start, duration]),
    ).toEqual([
      [0, 100],
      [150, 150],
    ]);
  });

  test('uses the configured head endpoint for moves and both resize directions', () => {
    const cases = [
      ['move', 'drag-start', 140],
      ['move', 'drag-end', 260],
      ['resize-end', 'drag-start', 120],
      ['resize-end', 'drag-end', 260],
      ['resize-start', 'drag-start', 240],
      ['resize-start', 'drag-end', 140],
    ] as const;
    for (const [kind, headAfterInsert, expected] of cases) {
      const context =
        kind === 'move'
          ? moveStart({ headAfterInsert })
          : resizeNoteStart({ kind, headAfterInsert });
      const begun = begin(context);
      expect(gestureHead(begun.state)).toBeNull();
      const moved = move(begun.state, 30, 20);
      expect(gestureHead(moved.state)).toBe(expected);
      const commit = expectEditGestureCommit(end(moved.state, 30, 20).commit);
      expect(commit.after.editHead).toBe(expected);
    }
  });

  test.each(['position', 'nearest-grid', 'preserve'] as const)(
    'uses %s for off-grid move and resize heads at both endpoints',
    (headAfterEdit) => {
      const source = note('off-grid', 60, 100, 100);
      const target = editTarget(source);
      for (const headAfterInsert of ['drag-start', 'drag-end'] as const) {
        const context = moveStart({
          targets: [target],
          grab: { kind: 'note', id: source.id },
          startPoint: { x: 0, y: 0 },
          grid: grid120,
          headAfterInsert,
          headAfterEdit,
        });
        const begun = begin(context);
        expect(gestureHead(begun.state)).toBeNull();
        const moved = move(begun.state, 37, 0, gestureOptions({ snap: false }));
        const movedState = active(moved.state);
        const movePosition = headAfterInsert === 'drag-start' ? 137 : 237;
        const moveHead = headAfterEdit === 'preserve' ? null : movePosition;
        expect(gestureHead(movedState)).toBe(moveHead);
        const moveCommit = expectEditGestureCommit(
          end(movedState, 37, 0, gestureOptions({ snap: false })).commit,
        );
        if (headAfterEdit === 'preserve')
          expect(moveCommit.after).not.toHaveProperty('editHead');
        else expect(moveCommit.after.editHead).toBe(movePosition);

        const resizeContext = resizeNoteStart({
          targets: [target],
          grabbedId: source.id,
          startPoint: { x: 0, y: 0 },
          grid: grid120,
          headAfterInsert,
          headAfterEdit,
        });
        const resizeBegun = begin(resizeContext);
        expect(gestureHead(resizeBegun.state)).toBeNull();
        const resized = move(
          resizeBegun.state,
          37,
          0,
          gestureOptions({ snap: false }),
        );
        const resizedState = active(resized.state);
        const resizePosition = headAfterInsert === 'drag-start' ? 100 : 237;
        const resizeHead = headAfterEdit === 'preserve' ? null : resizePosition;
        expect(gestureHead(resizedState)).toBe(resizeHead);
        const resizeCommit = expectEditGestureCommit(
          end(resizedState, 37, 0, gestureOptions({ snap: false })).commit,
        );
        if (headAfterEdit === 'preserve')
          expect(resizeCommit.after).not.toHaveProperty('editHead');
        else expect(resizeCommit.after.editHead).toBe(resizePosition);
      }
    },
  );

  test('snaps nearest-grid gesture heads only when the gesture snap option is on', () => {
    const source = note('off-grid-snap', 60, 100, 100);
    const target = editTarget(source);
    const moveContext = moveStart({
      targets: [target],
      grab: { kind: 'note', id: source.id },
      startPoint: { x: 0, y: 0 },
      grid: grid120,
      headAfterInsert: 'drag-start',
      headAfterEdit: 'nearest-grid',
    });
    const moved = move(begin(moveContext).state, 120, 0);
    expect(active(moved.state).results[0]?.start).toBe(220);
    expect(gestureHead(moved.state)).toBe(240);
    expect(
      expectEditGestureCommit(end(moved.state, 120, 0).commit).after.editHead,
    ).toBe(240);

    const resizeContext = resizeNoteStart({
      targets: [target],
      grabbedId: source.id,
      startPoint: { x: 0, y: 0 },
      grid: grid120,
      headAfterInsert: 'drag-end',
      headAfterEdit: 'nearest-grid',
    });
    const resized = move(begin(resizeContext).state, 50, 0);
    expect(active(resized.state).results[0]).toMatchObject({
      start: 100,
      duration: 140,
    });
    expect(gestureHead(resized.state)).toBe(240);
    expect(
      expectEditGestureCommit(end(resized.state, 50, 0).commit).after.editHead,
    ).toBe(240);
  });

  test('clamps moves to editable step and tick bounds and reports head endpoints', () => {
    const range = pitchSystem.editableStepRange;
    if (range === null) throw new Error('fixture pitch range is unavailable');
    const low = noteAtStep('low', range.min + 2, 10, 20);
    const high = noteAtStep('high', range.max - 1, 20, 30);
    const pair = [editTarget(low), editTarget(high)];
    const context = moveStart({
      targets: pair,
      grab: { kind: 'note', id: low.id },
      startPoint: { x: 0, y: 0 },
    });
    const moved = active(move(begin(context).state, -1000, -1000).state);
    expect(moved.results.map(({ start }) => start)).toEqual([0, 10]);
    expect(activeMove(moved).steps).toBe(1);
    expect(gestureHead(moved)).toBe(0 as Tick);

    const same = end(move(begin(moveStart()).state, 30, 20).state, 30, 20);
    expect(expectEditGestureCommit(same.commit).after.editHead).toBe(140);
  });

  test('keeps horizontal movement available when pitch steps are unsupported', () => {
    const source = note('continuous-pitch');
    const unsupportedPitchSystem = {
      ...pitchSystem,
      log2HzPerStep: null,
      stepsPerPeriod: null,
      editableStepRange: null,
    };
    const context = moveStart({
      targets: [{ ...editTarget(source), step: null }],
      grab: { kind: 'note', id: source.id },
      pitch: {
        rowHeight: 10,
        space: project.space,
        projection,
        pitchSystem: unsupportedPitchSystem,
      },
    });
    const moved = active(move(begin(context).state, 30, 40).state);
    expect(moved.results[0]?.start).toBe(140);
    expect(moved.results[0]?.pitch).toEqual(source.pitch);
    expect(activeMove(moved).steps).toBe(0);
  });

  test('does not treat invalid discrete pitch geometry as a time-only move', () => {
    const source = note('invalid-pitch-geometry');
    const context = moveStart({
      targets: [editTarget(source)],
      grab: { kind: 'note', id: source.id },
      pitch: {
        rowHeight: 0,
        space: project.space,
        projection,
        pitchSystem,
      },
      options: gestureOptions({ axis: 'free', snap: false }),
    });
    const moved = active(move(begin(context).state, 30, 0).state);
    expect(moved.results[0]).toEqual(source);
    expect(activeMove(moved).tickDelta).toBe(0);
  });

  test('moves a note by one step in a 19 equal-step pitch system', () => {
    const {
      space,
      projection: projection19,
      system,
    } = createPitchSystemFixture({ stepsPerPeriod: 19 });
    if (system.log2HzPerStep === null)
      throw new Error('19 equal-step fixture must have a row size');
    const pitch = required(representGridStep(space, 0, projection19));
    const source = required(
      makeNote(
        {
          id: required(makeNoteId('nineteen-step-drag')),
          trackId,
          pitch,
          start: required(makeTick(120)),
          duration: required(makeDuration(120)),
          velocity: required(makeVelocity(96)),
        },
        { ...project, space },
      ),
    );
    const rowHeight = 120 * system.log2HzPerStep;
    const context = moveStart({
      targets: [{ note: source, step: 0 }],
      grab: { kind: 'note', id: source.id },
      pitch: {
        rowHeight,
        space,
        projection: projection19,
        pitchSystem: system,
      },
      startPoint: { x: 0, y: 0 },
    });
    const moved = active(move(begin(context).state, 0, -rowHeight).state);
    expect(activeMove(moved).steps).toBe(1);
    expect(resolvePitch(space, moved.results[0]!.pitch)).toMatchObject({
      ok: true,
      value: { stepFromOrigin: 1 },
    });
  });

  test('starts audition at the grabbed pitch, switches on step changes, then finishes or cuts', () => {
    const begun = begin();
    expect(begun.audition).toMatchObject({
      type: 'start',
      pitch: moveStart().targets[0]!.note.pitch,
    });
    const moved = move(begun.state, 10, 10);
    expect(moved.audition).toMatchObject({ type: 'start' });
    expect(activeMove(moved.state).steps).toBe(1);
    expect(end(moved.state, 10, 10).audition).toEqual({
      type: 'stop',
      mode: 'finish',
    });
    expect(
      reduceGesture(moved.state, { type: 'cancel', reason: 'escape' }).audition,
    ).toEqual({ type: 'stop', mode: 'cut' });
  });
});
