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
import { pitchFromMidi } from '../../src/core/pitch';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import {
  gestureHead,
  gestureHiddenNoteIds,
  gesturePreviews,
  reduceGesture,
  type GestureState,
  type NoteEditStart,
} from '../../src/application/interaction';
import type { GestureOptions } from '../../src/application/config';
import {
  createDefaultProject,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_TONNETZ_HORIZONTAL,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import { gestureOptions } from '../fixtures/gesture';

const project = deepFreeze(createDefaultProject());
const trackId = project.tracks[0]!.id;
const projection = deepFreeze({
  basisId: project.space.basis.id,
  horizontalForm: DEFAULT_TONNETZ_HORIZONTAL,
});
const grid = gridMap(
  project,
  deepFreeze({ noteQuarters: 10 / project.ppq, kind: 'straight', swing: 0 }),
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

function start(overrides: Partial<NoteEditStart> = {}): NoteEditStart {
  const target = note('source');
  return deepFreeze({
    kind: 'move',
    pointerId: 7,
    startPoint: { x: 10, y: 20 },
    grabbedId: target.id,
    targets: [{ note: target, midi: required(makeMidiNote(60)) }],
    copyIds: [required(makeNoteId('copy'))],
    clickSelection: null,
    pixelsPerTick: 1,
    rowHeight: 10,
    grid,
    snapEnabled: true,
    minDuration: required(makeDuration(1)),
    dragThresholdPx: 4,
    headAfterInsert: 'drag-start',
    space: project.space,
    projection,
    velocity: target.velocity,
    options: gestureOptions({ snap: true }),
    ...overrides,
  });
}

function begin(context = start()) {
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

function active(state: GestureState) {
  if (state.status !== 'active' || state.kind !== 'note-edit')
    throw new Error('note edit gesture is not active');
  return state;
}

describe('C05 note edit', () => {
  test('copies and freezes options from a frozen note-edit start context', () => {
    const source = deepFreeze(start());
    const begun = begin(source);
    if (begun.state.status !== 'active' || begun.state.kind !== 'note-edit')
      throw new Error('note edit gesture was not active');
    expect(begun.state.context.options).toEqual(source.options);
    expect(begun.state.context.options).not.toBe(source.options);
    expect(Object.isFrozen(begun.state.context.options)).toBe(true);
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
    expect(active(copied.state).copy).toBe(true);
    const originals = reduceGesture(
      copied.state,
      deepFreeze({
        type: 'move',
        pointerId: 7,
        point: { x: 20, y: 20 },
        options: gestureOptions(),
      }),
    );
    expect(active(originals.state).copy).toBe(false);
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
      reduceGesture(
        copiedAgain.state,
        deepFreeze({
          type: 'end',
          pointerId: 7,
          point: { x: 20, y: 20 },
          options: gestureOptions({ duplicate: true }),
        }),
      ).commit?.command,
    ).toMatchObject({
      type: 'insert-notes',
      notes: [{ id: 'copy', start: 130 }],
    });

    const axisBegin = begin(start({ startPoint: { x: 0, y: 0 } }));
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
    expect(firstThreshold.state.initialAxis).toBe('pitch');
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
      start({ clickSelection: [required(makeNoteId('source'))] }),
    );
    expect(end(selecting.state, 10, 20).commit).toEqual({
      command: null,
      after: { selection: ['source'] },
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
    expect(active(crossed.state).semitones).toBe(-2);
    expect(active(move(crossed.state, 10, 20).state).dragged).toBe(true);
  });

  test('moves by grid cells, preserves pitch coordinates on the reverse path, and previews hidden sources', () => {
    const begun = begin();
    const moved = move(begun.state, 30, 10);
    const state = active(moved.state);
    expect(state.results[0]).toMatchObject({ start: 140, duration: 120 });
    expect(state.semitones).toBe(1);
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
    expect(copied.commit?.command).toMatchObject({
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
    expect(movedAgain.commit?.command).toMatchObject({ type: 'replace-notes' });
  });

  test('does not commit a threshold-crossing drag that snaps back to the original values', () => {
    const context = start({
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
      start({
        kind: 'resize-end',
        targets: [{ note: target, midi: required(makeMidiNote(60)) }],
        velocity: target.velocity,
      }),
    );
    const endState = active(move(resizeEnd.state, 30, 20).state);
    expect(endState.results[0]).toMatchObject({ start: 120, duration: 140 });

    const resizeStart = begin(
      start({
        kind: 'resize-start',
        targets: [{ note: target, midi: required(makeMidiNote(60)) }],
        velocity: target.velocity,
      }),
    );
    const startState = active(move(resizeStart.state, 30, 20).state);
    expect(startState.results[0]).toMatchObject({ start: 140, duration: 100 });
    expect(startState.results[0]!.start + startState.results[0]!.duration).toBe(
      240,
    );
    expect(gestureHiddenNoteIds(startState)).toEqual(['source']);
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
      const context = start({ kind, headAfterInsert });
      const begun = begin(context);
      expect(gestureHead(begun.state)).toBeNull();
      const moved = move(begun.state, 30, 20);
      expect(gestureHead(moved.state)).toBe(expected);
      expect(end(moved.state, 30, 20).commit?.after.editHead).toBe(expected);
    }
  });

  test('clamps moves to MIDI and tick bounds and reports head endpoints', () => {
    const low = note('low', 2, 10, 20);
    const high = note('high', 126, 20, 30);
    const pair = [
      { note: low, midi: required(makeMidiNote(2)) },
      { note: high, midi: required(makeMidiNote(126)) },
    ];
    const context = start({
      targets: pair,
      grabbedId: low.id,
      startPoint: { x: 0, y: 0 },
    });
    const moved = active(move(begin(context).state, -1000, -1000).state);
    expect(moved.results.map(({ start }) => start)).toEqual([0, 10]);
    expect(moved.semitones).toBe(1);
    expect(gestureHead(moved)).toBe(0 as Tick);

    const same = end(move(begin(start()).state, 30, 20).state, 30, 20);
    expect(same.commit?.after.editHead).toBe(140);
  });

  test('starts audition at the grabbed pitch, switches on semitone changes, then finishes or cuts', () => {
    const begun = begin();
    expect(begun.audition).toMatchObject({
      type: 'start',
      pitch: { coord: start().targets[0]!.note.pitch.coord },
    });
    const moved = move(begun.state, 10, 10);
    expect(moved.audition).toMatchObject({ type: 'start' });
    expect(active(moved.state).semitones).toBe(1);
    expect(end(moved.state, 10, 10).audition).toEqual({
      type: 'stop',
      mode: 'finish',
    });
    expect(
      reduceGesture(moved.state, { type: 'cancel', reason: 'escape' }).audition,
    ).toEqual({ type: 'stop', mode: 'cut' });
  });
});
