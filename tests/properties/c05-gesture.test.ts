import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import {
  makeDuration,
  makeNoteId,
  makeTick,
  makeVelocity,
} from '../../src/core/model';
import type { DurationPolicy } from '../../src/core/geometry';
import {
  reduceGesture,
  type GestureInput,
  type GestureStart,
  type GestureState,
} from '../../src/application/interaction';
import { createProject, deepFreeze } from '../fixtures/project';

const value = <T>(result: { ok: true; value: T } | { ok: false }): T => {
  if (!result.ok) throw new Error('property fixture value is invalid');
  return result.value;
};

const durationPolicy: DurationPolicy = {
  defaultDuration: value(makeDuration(64)),
  minDuration: value(makeDuration(1)),
  dragThresholdPx: 3,
  snap: { enabled: false, gridTicks: 1, rounding: 'nearest' },
};

const project = createProject();
const context: GestureStart = {
  pointerId: 1,
  startPoint: { x: 0, y: 0 },
  pitch: {
    basisId: project.space.basis.id,
    coord: { u: 3, v: -2 },
  },
  forwardAnchor: value(makeTick(20)),
  backwardAnchor: value(makeTick(30)),
  trackId: project.tracks[0]!.id,
  velocity: value(makeVelocity(100)),
  noteId: value(makeNoteId('property-gesture')),
  pixelsPerTick: 1,
  durationPolicy,
  headAfterInsert: 'drag-start',
};

const pointerEvent = fc.oneof(
  fc
    .record({ x: fc.integer({ min: -100, max: 100 }), y: fc.integer() })
    .map((point): GestureInput => ({ type: 'move', pointerId: 1, point })),
  fc
    .record({ x: fc.integer({ min: -100, max: 100 }), y: fc.integer() })
    .map((point): GestureInput => ({ type: 'end', pointerId: 1, point })),
  fc.constant<GestureInput>({ type: 'cancel', reason: 'escape' }),
  fc.constant<GestureInput>({ type: 'cancel', reason: 'playback-start' }),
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
        const command = ended.commit?.command;
        if (command?.type !== 'insert-notes')
          throw new Error('the gesture should produce one note');
        const note = command.notes[0];
        if (note === undefined) throw new Error('the note is missing');

        expect(note.start).toBeGreaterThanOrEqual(0);
        if (dx < -durationPolicy.dragThresholdPx) {
          expect(note.start + note.duration).toBe(context.backwardAnchor);
        } else {
          expect(note.start).toBe(context.forwardAnchor);
        }
      }),
    );
  });

  test('a committed edit head always matches a note endpoint', () => {
    fc.assert(
      fc.property(
        fc.record({
          forwardAnchor: fc.integer({ min: 0, max: 500 }),
          backwardAnchor: fc.integer({ min: 0, max: 500 }),
          deltaX: fc.integer({ min: -100, max: 100 }),
          headAfterInsert: fc.constantFrom('drag-start', 'drag-end'),
        }),
        ({ forwardAnchor, backwardAnchor, deltaX, headAfterInsert }) => {
          const begun = reduceGesture(
            { status: 'idle' },
            deepFreeze({
              type: 'begin',
              context: {
                ...context,
                forwardAnchor: value(makeTick(forwardAnchor)),
                backwardAnchor: value(makeTick(backwardAnchor)),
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
          const commit = ended.commit;
          if (commit?.command.type !== 'insert-notes') return;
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
});
