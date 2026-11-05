import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import {
  makeDuration,
  makeMidiNote,
  makeNote,
  makeNoteId,
  makeTick,
  makeVelocity,
} from '../../src/core/model';
import type { Note } from '../../src/core/model';
import { pitchFromMidi, pitchToMidi } from '../../src/core/pitch';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import {
  reduceGesture,
  type NoteEditStart,
} from '../../src/application/interaction';
import {
  createDefaultProject,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import { gestureOptions } from '../fixtures/gesture';

const project = deepFreeze(createDefaultProject());
const trackId = project.tracks[0]!.id;
const projection = deepFreeze({
  basisId: project.space.basis.id,
  horizontalForm: createDefaultViewConfig().tonnetzHorizontalForm,
});
const space = project.space;

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('note edit property fixture is invalid');
  return result.value;
}

function makeTestNote(
  id: string,
  midiNumber: number,
  start: number,
  duration: number,
): Note {
  const pitch = required(
    pitchFromMidi(
      space,
      required(makeMidiNote(midiNumber)),
      DEFAULT_MIDI_REFERENCE,
      projection,
    ),
  );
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
  test('keeps every note difference and valid MIDI and tick ranges during movement', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            midi: fc.integer({ min: 0, max: 127 }),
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
              value.midi,
              value.start,
              value.duration,
            ),
          );
          const targets = notes.map((note, index) => ({
            note,
            midi: required(makeMidiNote(values[index]!.midi)),
          }));
          const context: NoteEditStart = deepFreeze({
            kind: 'move',
            pointerId: 1,
            startPoint: { x: 0, y: 0 },
            grabbedId: notes[0]!.id,
            targets,
            copyIds: notes.map((_, index) =>
              required(makeNoteId(`copy-${index}`)),
            ),
            clickSelection: null,
            pixelsPerTick: 1,
            rowHeight: 1,
            grid: gridMap(project, {
              noteQuarters: 0.25,
              kind: 'straight',
              swing: 0,
            }),
            snapEnabled: snap,
            moveSnap,
            resizeSnap: 'absolute',
            resizeCrossing: 'stop',
            resizeMinimum: 'individual',
            minDuration: required(makeDuration(1)),
            dragThresholdPx: 0,
            headAfterInsert: 'drag-start',
            space,
            projection,
            velocity: notes[0]!.velocity,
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
          if (
            moved.state.status !== 'active' ||
            moved.state.kind !== 'note-edit'
          )
            throw new Error('note edit state was not active');

          const firstOriginal = notes[0]!;
          const firstResult = moved.state.results[0]!;
          const firstMidi = pitchToMidi(
            space,
            firstResult.pitch,
            DEFAULT_MIDI_REFERENCE,
          );
          expect(firstMidi.ok).toBe(true);
          for (let index = 0; index < notes.length; index += 1) {
            const original = notes[index]!;
            const result = moved.state.results[index]!;
            const midi = pitchToMidi(
              space,
              result.pitch,
              DEFAULT_MIDI_REFERENCE,
            );
            expect(midi.ok).toBe(true);
            expect(result.start).toBeGreaterThanOrEqual(0);
            expect(result.start + result.duration).toBeLessThanOrEqual(
              Number.MAX_SAFE_INTEGER,
            );
            expect(result.duration).toBeGreaterThanOrEqual(1);
            expect(result.start - firstResult.start).toBe(
              original.start - firstOriginal.start,
            );
            if (midi.ok && firstMidi.ok)
              expect(midi.value - firstMidi.value).toBe(
                values[index]!.midi - values[0]!.midi,
              );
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
            midi: fc.integer({ min: 0, max: 127 }),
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
              value.midi,
              value.start,
              value.duration,
            ),
          );
          const context: NoteEditStart = deepFreeze({
            kind,
            pointerId: 1,
            startPoint: { x: 0, y: 0 },
            grabbedId: notes[0]!.id,
            targets: notes.map((note, index) => ({
              note,
              midi: required(makeMidiNote(values[index]!.midi)),
            })),
            copyIds: [],
            clickSelection: null,
            pixelsPerTick: 1,
            rowHeight: 1,
            grid: gridMap(project, {
              noteQuarters: 0.25,
              kind: 'straight',
              swing: 0,
            }),
            snapEnabled: false,
            moveSnap: 'relative',
            resizeSnap: 'absolute',
            resizeCrossing: 'reverse',
            resizeMinimum: 'group',
            minDuration: required(makeDuration(1)),
            dragThresholdPx: 0,
            headAfterInsert: 'drag-start',
            space,
            projection,
            velocity: notes[0]!.velocity,
            options: gestureOptions({ snap: false }),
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
