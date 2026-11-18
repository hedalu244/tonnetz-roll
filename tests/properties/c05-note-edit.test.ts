import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import {
  makeDuration,
  makeNote,
  makeNoteId,
  makeTick,
  makeVelocity,
} from '../../src/core/model';
import type { Note } from '../../src/core/model';
import { representGridStep, resolvePitch } from '../../src/core/pitch';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import {
  isNoteMoveGesture,
  reduceGesture,
  type NoteEditStart,
} from '../../src/application/interaction';
import { createDefaultProject } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import { gestureOptions } from '../fixtures/gesture';
import { createPitchSystemFixture } from '../fixtures/pitch';

const pitchFixture = createPitchSystemFixture({ stepsPerPeriod: 19 });
const project = deepFreeze({
  ...createDefaultProject(),
  space: pitchFixture.space,
});
const trackId = project.tracks[0]!.id;
const projection = deepFreeze(pitchFixture.projection);
const space = pitchFixture.space;
const pitchSystem = pitchFixture.system;
const editableStepRange = pitchSystem.editableStepRange;
const log2HzPerStep = pitchSystem.log2HzPerStep;
if (editableStepRange === null || log2HzPerStep === null)
  throw new Error('19 equal-step property fixture must have editable steps');

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('note edit property fixture is invalid');
  return result.value;
}

function makeTestNote(
  id: string,
  step: number,
  start: number,
  duration: number,
): Note {
  const pitch = required(representGridStep(space, step, projection));
  return required(
    makeNote(
      {
        id: required(makeNoteId(id)),
        trackId,
        pitch,
        start: required(makeTick(start)),
        duration: required(makeDuration(duration)),
        velocity: required(makeVelocity(80)),
      },
      project,
    ),
  );
}

describe('C05 note edit properties', () => {
  test('keeps every note difference and editable step and tick ranges during movement', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            step: fc.integer({
              min: editableStepRange.min,
              max: editableStepRange.max,
            }),
            start: fc.integer({ min: 0, max: 20_000 }),
            duration: fc.integer({ min: 1, max: 960 }),
          }),
          { minLength: 1, maxLength: 5 },
        ),
        fc.constantFrom('relative' as const, 'absolute' as const),
        fc.boolean(),
        fc.integer({ min: -20_000, max: 20_000 }),
        fc.integer({ min: -2_000, max: 2_000 }),
        (values, moveSnap, snap, dx, dy) => {
          const notes = values.map((value, index) =>
            makeTestNote(
              `property-${index}`,
              value.step,
              value.start,
              value.duration,
            ),
          );
          const targets = notes.map((note, index) => ({
            note,
            step: values[index]!.step,
          }));
          const context: NoteEditStart = deepFreeze({
            kind: 'move',
            pointerId: 1,
            startPoint: { x: 0, y: 0 },
            grab: { kind: 'note', id: notes[0]!.id },
            timelinePoints: [],
            timelineMaps: {
              tempoMap: project.tempoMap,
              meterMap: project.meterMap,
              scaleMap: project.scaleMap,
            },
            pitch: {
              rowHeight: 120 * log2HzPerStep,
              space,
              projection,
              pitchSystem,
            },
            targets,
            copyIds: notes.map((_, index) =>
              required(makeNoteId(`copy-${index}`)),
            ),
            clickSelection: null,
            pixelsPerTick: 1,
            grid: gridMap(project, {
              noteQuarters: 0.25,
              kind: 'straight',
              swing: 0,
            }),
            moveSnap,
            dragThresholdPx: 0,
            headAfterInsert: 'drag-start',
            headAfterEdit: 'position',
            options: gestureOptions({ snap }),
          });
          const transition = reduceGesture(
            Object.freeze({ status: 'idle' }),
            deepFreeze({ type: 'begin', context }),
          );
          const moved = reduceGesture(
            transition.state,
            deepFreeze({
              type: 'move',
              pointerId: 1,
              point: { x: dx, y: dy },
              options: gestureOptions({ snap }),
            }),
          );
          if (!isNoteMoveGesture(moved.state))
            throw new Error('note edit state was not active');

          const firstOriginal = notes[0]!;
          const firstResult = moved.state.results[0]!;
          const firstPitch = resolvePitch(space, firstResult.pitch);
          expect(firstPitch).toMatchObject({ ok: true });
          if (!firstPitch.ok || firstPitch.value.stepFromOrigin === null)
            throw new Error('first moved pitch has no discrete step');
          for (let index = 0; index < notes.length; index += 1) {
            const original = notes[index]!;
            const result = moved.state.results[index]!;
            const pitch = resolvePitch(space, result.pitch);
            expect(pitch).toMatchObject({ ok: true });
            if (!pitch.ok || pitch.value.stepFromOrigin === null)
              throw new Error('moved pitch has no discrete step');
            expect(result.start).toBeGreaterThanOrEqual(0);
            expect(result.start + result.duration).toBeLessThanOrEqual(
              Number.MAX_SAFE_INTEGER,
            );
            expect(result.duration).toBeGreaterThanOrEqual(1);
            expect(result.start - firstResult.start).toBe(
              original.start - firstOriginal.start,
            );
            expect(
              pitch.value.stepFromOrigin - firstPitch.value.stepFromOrigin,
            ).toBe(values[index]!.step - values[0]!.step);
          }
        },
      ),
    );
  });

  test('keeps group resize differences and valid tick ranges', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            step: fc.integer({
              min: editableStepRange.min,
              max: editableStepRange.max,
            }),
            start: fc.integer({ min: 0, max: 20_000 }),
            duration: fc.integer({ min: 1, max: 960 }),
          }),
          { minLength: 2, maxLength: 5 },
        ),
        fc.constantFrom('resize-start' as const, 'resize-end' as const),
        fc.integer({ min: -20_000, max: 20_000 }),
        (values, kind, dx) => {
          const notes = values.map((value, index) =>
            makeTestNote(
              `group-resize-${index}`,
              value.step,
              value.start,
              value.duration,
            ),
          );
          const context: NoteEditStart = deepFreeze({
            kind,
            timelineMaps: {
              tempoMap: project.tempoMap,
              meterMap: project.meterMap,
              scaleMap: project.scaleMap,
            },
            pointerId: 1,
            startPoint: { x: 0, y: 0 },
            grabbedId: notes[0]!.id,
            targets: notes.map((note, index) => ({
              note,
              step: values[index]!.step,
            })),
            clickSelection: null,
            pixelsPerTick: 1,
            grid: gridMap(project, {
              noteQuarters: 0.25,
              kind: 'straight',
              swing: 0,
            }),
            resizeSnap: 'absolute',
            resizeCrossing: 'reverse',
            resizeMinimum: 'group',
            minDuration: required(makeDuration(1)),
            dragThresholdPx: 0,
            headAfterInsert: 'drag-start',
            headAfterEdit: 'position',
          });
          const begun = reduceGesture(
            Object.freeze({ status: 'idle' }),
            deepFreeze({ type: 'begin', context }),
          );
          const resized = reduceGesture(
            begun.state,
            deepFreeze({
              type: 'move',
              pointerId: 1,
              point: { x: dx, y: 0 },
              options: gestureOptions({ snap: false }),
            }),
          );
          if (
            resized.state.status !== 'active' ||
            resized.state.kind !== 'note-edit'
          )
            throw new Error('group resize gesture was not active');
          const results = resized.state.results;
          for (let index = 0; index < notes.length; index += 1) {
            expect(results[index]!.start).toBeGreaterThanOrEqual(0);
            expect(results[index]!.duration).toBeGreaterThanOrEqual(1);
            expect(
              results[index]!.start + results[index]!.duration,
            ).toBeLessThanOrEqual(Number.MAX_SAFE_INTEGER);
            expect(results[index]!.duration - results[0]!.duration).toBe(
              notes[index]!.duration - notes[0]!.duration,
            );
          }
        },
      ),
    );
  });
});
