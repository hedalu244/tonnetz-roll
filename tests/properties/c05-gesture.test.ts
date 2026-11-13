import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import {
  makeDuration,
  makeNoteId,
  makeTick,
  makeVelocity,
} from '../../src/core/model';
import type { DurationPolicy } from '../../src/core/geometry';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import {
  gestureHead,
  gesturePreviews,
  reduceGesture as reduceGestureCore,
  type GestureInput,
  type NoteInputStart,
  type GestureState,
} from '../../src/application/interaction';
import { createProject, deepFreeze } from '../fixtures/project';
import { expectEditGestureCommit, gestureOptions } from '../fixtures/gesture';

function gesturePreview(state: GestureState) {
  return gesturePreviews(state)[0] ?? null;
}

const value = <T>(result: { ok: true; value: T } | { ok: false }): T => {
  if (!result.ok) throw new Error('property fixture value is invalid');
  return result.value;
};

const project = createProject();
const frozenProject = deepFreeze(project);

function gridTicks(ticks: number) {
  return gridMap(frozenProject, {
    noteQuarters: ticks / frozenProject.ppq,
    kind: 'straight',
    swing: 0,
  });
}

const durationPolicy: DurationPolicy = {
  clickDuration: value(makeDuration(64)),
  minDuration: value(makeDuration(1)),
  dragThresholdPx: 3,
  snap: { enabled: false, grid: gridTicks(1), rounding: 'nearest' },
};

const context: NoteInputStart = {
  kind: 'input',
  pointerId: 1,
  startPoint: { x: 0, y: 0 },
  pitch: {
    basisId: project.space.basis.id,
    coord: { u: 3, v: -2 },
  },
  anchor: value(makeTick(30)),
  anchorOffsetPx: 0,
  trackId: project.tracks[0]!.id,
  velocity: value(makeVelocity(100)),
  noteId: value(makeNoteId('property-gesture')),
  pixelsPerTick: 1,
  durationPolicy,
  headAfterInsert: 'drag-start',
  afterInputSelection: 'replace',
  direction: 'both',
  pitchTracking: null,
  options: gestureOptions({ snap: durationPolicy.snap.enabled }),
};

type TestGestureInput =
  | Extract<GestureInput, { type: 'begin' | 'cancel' }>
  | (Omit<Extract<GestureInput, { type: 'move' }>, 'options'> & {
      options?: Extract<GestureInput, { type: 'move' }>['options'];
    })
  | (Omit<Extract<GestureInput, { type: 'end' }>, 'options'> & {
      options?: Extract<GestureInput, { type: 'end' }>['options'];
    });

function activeOptions(state: GestureState) {
  if (state.status !== 'active') return gestureOptions();
  if (state.kind === 'input')
    return gestureOptions({
      ...state.context.options,
      snap: state.context.durationPolicy.snap.enabled,
    });
  if (state.kind === 'note-edit')
    return state.context.kind === 'move'
      ? state.context.options
      : gestureOptions();
  if (state.kind === 'marquee' || state.kind === 'time-range')
    return state.context.options;
  return gestureOptions();
}

function reduceGesture(
  state: GestureState,
  input: TestGestureInput,
): ReturnType<typeof reduceGestureCore> {
  const normalized =
    input.type === 'move' || input.type === 'end'
      ? {
          ...input,
          options: input.options ?? activeOptions(state),
        }
      : input;
  return reduceGestureCore(state, deepFreeze(normalized));
}

const pointerEvent = fc.oneof(
  fc
    .record({ x: fc.integer({ min: -100, max: 100 }), y: fc.integer() })
    .map((point): GestureInput => ({
      type: 'move',
      pointerId: 1,
      point,
      options: gestureOptions({ snap: durationPolicy.snap.enabled }),
    })),
  fc
    .record({ x: fc.integer({ min: -100, max: 100 }), y: fc.integer() })
    .map((point): GestureInput => ({
      type: 'end',
      pointerId: 1,
      point,
      options: gestureOptions({ snap: durationPolicy.snap.enabled }),
    })),
  fc.constant<GestureInput>({ type: 'cancel', reason: 'escape' }),
);

describe('C05 gesture properties', () => {
  test('commits at most once, cancellation before end prevents commits, and audition is paired', () => {
    fc.assert(
      fc.property(fc.array(pointerEvent, { maxLength: 40 }), (events) => {
        let state: GestureState = { status: 'idle' };
        let commits = 0;
        let starts = 0;
        let firstTerminal: GestureInput['type'] | null = null;

        const begun = reduceGesture(
          state,
          deepFreeze({ type: 'begin', context }),
        );
        state = begun.state;
        if (begun.audition?.type === 'start') starts += 1;
        let finishes = 0;
        let cuts = 0;

        for (const event of [
          ...events,
          { type: 'cancel', reason: 'escape' } as const,
        ]) {
          const result = reduceGesture(state, deepFreeze(event));
          state = result.state;
          if (result.commit !== null) commits += 1;
          if (result.audition?.type === 'start') starts += 1;
          if (result.audition?.type === 'stop') {
            if (result.audition.mode === 'finish') finishes += 1;
            else cuts += 1;
          }
          if (
            firstTerminal === null &&
            (event.type === 'end' || event.type === 'cancel')
          )
            firstTerminal = event.type;
        }

        expect(commits).toBeLessThanOrEqual(1);
        if (firstTerminal === 'cancel') expect(commits).toBe(0);
        expect(starts).toBe(finishes + cuts);
        if (firstTerminal === 'end') {
          expect(finishes).toBe(1);
          expect(cuts).toBe(0);
        }
        if (firstTerminal === 'cancel') {
          expect(finishes).toBe(0);
          expect(cuts).toBe(1);
        }
      }),
    );
  });

  test('a committed note keeps its dragged endpoint at its source anchor and never starts before zero', () => {
    fc.assert(
      fc.property(fc.integer({ min: -200, max: 200 }), (dx) => {
        const begun = reduceGesture(
          { status: 'idle' },
          deepFreeze({ type: 'begin', context }),
        );
        const ended = reduceGesture(
          begun.state,
          deepFreeze({
            type: 'end',
            pointerId: 1,
            point: { x: dx, y: 0 },
          }),
        );
        const commit = expectEditGestureCommit(ended.commit);
        const command = commit.command;
        if (command.type !== 'insert-notes')
          throw new Error('the gesture should produce one note');
        const note = command.notes[0];
        if (note === undefined) throw new Error('the note is missing');

        expect(note.start).toBeGreaterThanOrEqual(0);
        if (dx < -durationPolicy.dragThresholdPx) {
          expect(note.start + note.duration).toBe(context.anchor);
        } else {
          expect(note.start).toBe(context.anchor);
        }
      }),
    );
  });

  test('a committed edit head always matches a note endpoint', () => {
    fc.assert(
      fc.property(
        fc.record({
          anchor: fc.integer({ min: 0, max: 500 }),
          deltaX: fc.integer({ min: -100, max: 100 }),
          headAfterInsert: fc.constantFrom('drag-start', 'drag-end'),
        }),
        ({ anchor, deltaX, headAfterInsert }) => {
          const begun = reduceGesture(
            { status: 'idle' },
            deepFreeze({
              type: 'begin',
              context: {
                ...context,
                anchor: value(makeTick(anchor)),
                headAfterInsert,
              },
            }),
          );
          const ended = reduceGesture(
            begun.state,
            deepFreeze({
              type: 'end',
              pointerId: 1,
              point: { x: deltaX, y: 0 },
            }),
          );
          if (ended.commit?.kind !== 'edit') return;
          const commit = ended.commit;
          if (commit.command.type !== 'insert-notes') return;
          const note = commit.command.notes[0];
          if (note === undefined) throw new Error('the note is missing');

          expect(commit.after.editHead).toBeDefined();
          expect([note.start, note.start + note.duration]).toContain(
            commit.after.editHead,
          );
        },
      ),
    );
  });

  test('drag-end follows the final moved endpoint after crossing the threshold', () => {
    fc.assert(
      fc.property(
        fc.record({
          direction: fc.constantFrom(-1, 1),
          distance: fc.integer({ min: 4, max: 100 }),
        }),
        ({ direction, distance }) => {
          const dragContext = {
            ...context,
            headAfterInsert: 'drag-end' as const,
          };
          const begun = reduceGesture(
            { status: 'idle' },
            deepFreeze({ type: 'begin', context: dragContext }),
          );
          const point = { x: direction * distance, y: 900 };
          const moved = reduceGesture(
            begun.state,
            deepFreeze({ type: 'move', pointerId: 1, point }),
          );
          const ended = reduceGesture(
            moved.state,
            deepFreeze({ type: 'end', pointerId: 1, point }),
          );
          if (
            ended.commit?.kind !== 'edit' ||
            ended.commit.command.type !== 'insert-notes'
          )
            throw new Error('the drag should create one note');
          const command = ended.commit.command;
          const note = command.notes[0];
          if (note === undefined) throw new Error('the note is missing');

          expect(gestureHead(moved.state)).toBe(ended.commit.after.editHead);
          expect(ended.commit.after.editHead).toBe(
            direction > 0 ? note.start + note.duration : note.start,
          );
        },
      ),
    );
  });

  test('a drag that returns inside the threshold remains a grid-sized drag', () => {
    const snappedPolicy: DurationPolicy = {
      ...durationPolicy,
      snap: { enabled: true, grid: gridTicks(12), rounding: 'nearest' },
    };
    fc.assert(
      fc.property(
        fc.record({
          direction: fc.constantFrom(-1, 1),
          distance: fc.integer({ min: 4, max: 100 }),
          returnDistance: fc.integer({ min: 1, max: 3 }),
        }),
        ({ direction, distance, returnDistance }) => {
          const dragContext = { ...context, durationPolicy: snappedPolicy };
          const begun = reduceGesture(
            { status: 'idle' },
            deepFreeze({ type: 'begin', context: dragContext }),
          );
          const crossed = reduceGesture(
            begun.state,
            deepFreeze({
              type: 'move',
              pointerId: 1,
              point: { x: direction * distance, y: 0 },
            }),
          );
          const returned = reduceGesture(
            crossed.state,
            deepFreeze({
              type: 'move',
              pointerId: 1,
              point: { x: direction * returnDistance, y: 0 },
            }),
          );
          const ended = reduceGesture(
            returned.state,
            deepFreeze({
              type: 'end',
              pointerId: 1,
              point: { x: direction * returnDistance, y: 0 },
            }),
          );

          expect(returned.state.status).toBe('active');
          if (
            returned.state.status !== 'active' ||
            returned.state.kind !== 'input'
          )
            return;
          expect(returned.state.dragged).toBe(true);
          expect(gesturePreview(returned.state)).toMatchObject({
            direction: direction > 0 ? 'forward' : 'backward',
            duration: 12,
          });
          expect(expectEditGestureCommit(ended.commit).command).toMatchObject({
            type: 'insert-notes',
            notes: [{ duration: 12 }],
          });
        },
      ),
    );
  });

  test('drag-start always keeps the gesture head at its anchor', () => {
    fc.assert(
      fc.property(fc.integer({ min: -100, max: 100 }), (deltaX) => {
        const begun = reduceGesture(
          { status: 'idle' },
          deepFreeze({ type: 'begin', context }),
        );
        const moved = reduceGesture(
          begun.state,
          deepFreeze({
            type: 'move',
            pointerId: 1,
            point: { x: deltaX, y: -500 },
          }),
        );
        expect(gestureHead(moved.state)).toBe(context.anchor);
      }),
    );
  });
});
