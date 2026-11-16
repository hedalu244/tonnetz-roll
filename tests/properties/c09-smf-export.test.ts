import fc from 'fast-check';
import { expect, test } from 'vitest';
import { exportMidi, importMidi } from '../../src/adapters/smf';
import { makeMidiNote } from '../../src/core/model';
import { pitchFromMidi, pitchToMidi } from '../../src/core/pitch';
import type { MidiPitchReference } from '../../src/core/pitch';
import { createProject, deepFreeze } from '../fixtures/project';

const base = createProject();
const midiReference: MidiPitchReference = {
  note: 60,
  hz: 261.625565,
  toleranceSemitones: 1e-9,
};
const projection = {
  basisId: base.space.basis.id,
  horizontalForm: [4, -3] as const,
};
const trackPalette = deepFreeze([base.tracks[0]!.color] as const);

test('round trips pitch, time, duration, and velocity for non-overlapping notes', () => {
  fc.assert(
    fc.property(
      fc.array(
        fc.record({
          midi: fc.integer({ min: 48, max: 84 }),
          duration: fc.integer({ min: 1, max: 100 }),
          velocity: fc.integer({ min: 1, max: 127 }),
        }),
        { minLength: 1, maxLength: 12 },
      ),
      (values) => {
        const notes = values.map((value, index) => {
          const midi = makeMidiNote(value.midi);
          if (!midi.ok) throw new Error(midi.error.message);
          const pitch = pitchFromMidi(
            base.space,
            midi.value,
            midiReference,
            projection,
          );
          if (!pitch.ok) throw new Error(pitch.error.message);
          return {
            ...base.notes[0]!,
            id: `property-note-${index}` as (typeof base.notes)[number]['id'],
            pitch: pitch.value,
            start: (index * 120) as (typeof base.notes)[number]['start'],
            duration: value.duration as (typeof base.notes)[number]['duration'],
            velocity: value.velocity as (typeof base.notes)[number]['velocity'],
          };
        });
        const project = deepFreeze(createProject({ notes }));
        const encoded = exportMidi(project, {
          midiReference,
          overlap: 'reject',
        });
        expect(encoded.ok).toBe(true);
        if (!encoded.ok) return;
        const imported = importMidi(encoded.value.bytes, {
          space: project.space,
          projection,
          midiReference,
          idPrefix: 'property-import',
          title: 'Property import',
          trackPalette,
        });
        expect(imported.ok).toBe(true);
        if (!imported.ok) return;
        expect(
          imported.value.project.notes.map(
            ({ pitch, start, duration, velocity }) => {
              const midi = pitchToMidi(project.space, pitch, midiReference);
              if (!midi.ok) throw new Error(midi.error.message);
              return { midi: midi.value, start, duration, velocity };
            },
          ),
        ).toEqual(
          values.map((value, index) => ({
            midi: value.midi,
            start: index * 120,
            duration: value.duration,
            velocity: value.velocity,
          })),
        );
      },
    ),
    { numRuns: 60 },
  );
});
