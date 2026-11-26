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
import type { Note, NoteId, Project } from '../../src/core/model';
import { pitchFromMidi } from '../../src/core/midi';
import {
  createDefaultProject,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import {
  planNoteOverlap,
  type NoteOverlapPlan,
} from '../../src/application/interaction';
import { deepFreeze } from '../fixtures/project';
import { SPELLED_ORTHOGONAL_HORIZONTAL_FORM } from '../fixtures/tonnetz-shapes';

const project = deepFreeze({ ...createDefaultProject(), notes: [] });
const projection = {
  horizontalForm: SPELLED_ORTHOGONAL_HORIZONTAL_FORM,
};
const basePitchResult = pitchFromMidi(
  project.space,
  required(makeMidiNote(60)),
  DEFAULT_MIDI_REFERENCE,
  projection,
);
if (!basePitchResult.ok) throw new Error('overlap property pitch is invalid');
const basePitch = basePitchResult.value;

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('note overlap property fixture is invalid');
  return result.value;
}

function note(
  id: string,
  start: number,
  duration: number,
  velocity = 96,
  pitch: Note['pitch'] = basePitch,
): Note {
  return required(
    makeNote(
      {
        id: required(makeNoteId(id)),
        trackId: project.tracks[0]!.id,
        pitch,
        start: required(makeTick(start)),
        duration: required(makeDuration(duration)),
        velocity: required(makeVelocity(velocity)),
      },
      project,
    ),
  );
}

function candidateProject(notes: readonly Note[]): Project {
  return deepFreeze({ ...project, notes: [...notes] });
}

function plan(
  before: Project,
  candidate: Project,
  changedIds: readonly NoteId[],
  primaryIds: readonly NoteId[],
) {
  const result = planNoteOverlap(
    deepFreeze({
      before,
      candidate,
      changedIds,
      primaryIds,
      policy: 'truncate-earlier' as const,
    }),
  );
  if (!result.ok)
    throw new Error(`overlap property plan failed: ${result.error.code}`);
  return result.value;
}

function noteSnapshot(noteValue: Note) {
  return {
    id: noteValue.id,
    start: noteValue.start,
    pitch: noteValue.pitch,
    velocity: noteValue.velocity,
    trackId: noteValue.trackId,
  };
}

function truncatedNotes(result: NoteOverlapPlan): readonly Note[] {
  if (result.kind === 'replace')
    throw new Error('truncate policy returned a replacement plan');
  return result.kind === 'truncate' ? result.truncated : [];
}

describe('C05 planNoteOverlap properties', () => {
  test('短縮はノート数・ID・開始・座標・ベロシティを保つ', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            start: fc.integer({ min: 0, max: 5000 }),
            duration: fc.integer({ min: 1, max: 500 }),
            velocity: fc.integer({ min: 1, max: 127 }),
          }),
          { minLength: 1, maxLength: 12 },
        ),
        (intervals) => {
          const notes = intervals.map(({ start, duration, velocity }, index) =>
            note(`preserve-${index}`, start, duration, velocity),
          );
          const before = candidateProject([]);
          const candidate = candidateProject(notes);
          const ids = notes.map(({ id }) => id);
          const result = plan(before, candidate, ids, ids);
          const truncatedById = new Map(
            truncatedNotes(result).map((item) => [item.id, item]),
          );
          const shortenedProjectNotes = notes.map(
            (original) => truncatedById.get(original.id) ?? original,
          );

          expect(result.kind).not.toBe('replace');
          expect(shortenedProjectNotes).toHaveLength(notes.length);
          expect(shortenedProjectNotes.map(({ id }) => id)).toEqual(
            notes.map(({ id }) => id),
          );
          for (const original of notes) {
            const planned = truncatedById.get(original.id);
            if (planned === undefined) continue;
            expect(noteSnapshot(planned)).toEqual(noteSnapshot(original));
            expect(planned.duration).toBeLessThan(original.duration);
            expect(planned.duration).toBeGreaterThanOrEqual(1);
          }
          expect(truncatedById.size).toBe(truncatedNotes(result).length);
        },
      ),
    );
  });

  test('変更ノートを含む同音高・同トラックの異なる開始は短縮後に重ならない', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            start: fc.integer({ min: 0, max: 2000 }),
            duration: fc.integer({ min: 1, max: 400 }),
          }),
          { minLength: 2, maxLength: 10 },
        ),
        (intervals) => {
          const notes = intervals.map(({ start, duration }, index) =>
            note(`overlap-${index}`, start, duration),
          );
          const ids = notes.map(({ id }) => id);
          const result = plan(
            candidateProject([]),
            candidateProject(notes),
            ids,
            ids,
          );
          const after = notes.map((original) => {
            const shortened = truncatedNotes(result).find(
              ({ id }) => id === original.id,
            );
            return shortened ?? original;
          });

          for (let left = 0; left < after.length; left += 1) {
            const first = after[left];
            if (first === undefined) return false;
            for (let right = left + 1; right < after.length; right += 1) {
              const second = after[right];
              if (second === undefined) return false;
              if (first.start === second.start) continue;
              expect(
                first.start < second.start + second.duration &&
                  second.start < first.start + first.duration,
              ).toBe(false);
            }
          }
        },
      ),
    );
  });

  test('既存と編集対象のラベルを入れ替えても時間区間の結果は同じ', () => {
    fc.assert(
      fc.property(
        fc.record({
          firstStart: fc.integer({ min: 0, max: 1000 }),
          overlap: fc.integer({ min: 1, max: 200 }),
          tail: fc.integer({ min: 1, max: 200 }),
        }),
        ({ firstStart, overlap, tail }) => {
          const first = note('label-first', firstStart, overlap + tail);
          const second = note('label-second', firstStart + overlap, tail);
          const candidate = candidateProject([first, second]);
          const firstBefore = candidateProject([
            note('label-first', firstStart, overlap + tail + 1),
            second,
          ]);
          const secondBefore = candidateProject([
            first,
            note('label-second', firstStart + overlap, tail + 1),
          ]);
          const changedFirst = plan(
            firstBefore,
            candidate,
            [first.id],
            [first.id],
          );
          const changedSecond = plan(
            secondBefore,
            candidate,
            [second.id],
            [second.id],
          );

          expect(truncatedNotes(changedFirst)).toEqual(
            truncatedNotes(changedSecond),
          );
        },
      ),
    );
  });

  test('candidateとchangedIdsの順を変えても計画集合は同じ', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            start: fc.integer({ min: 0, max: 1000 }),
            duration: fc.integer({ min: 1, max: 300 }),
          }),
          { minLength: 1, maxLength: 12 },
        ),
        (intervals) => {
          const notes = intervals.map(({ start, duration }, index) =>
            note(`order-${index}`, start, duration),
          );
          const ids = notes.map(({ id }) => id);
          const normal = plan(
            candidateProject([]),
            candidateProject(notes),
            ids,
            ids,
          );
          const reversed = plan(
            candidateProject([]),
            candidateProject([...notes].reverse()),
            [...ids].reverse(),
            [...ids].reverse(),
          );
          const normalSet = truncatedNotes(normal)
            .map(({ id, start, duration }) => `${id}:${start}:${duration}`)
            .sort();
          const reversedSet = truncatedNotes(reversed)
            .map(({ id, start, duration }) => `${id}:${start}:${duration}`)
            .sort();

          expect(reversedSet).toEqual(normalSet);
        },
      ),
    );
  });

  test('変更ノートと重ならない既存ノートは変わらない', () => {
    fc.assert(
      fc.property(
        fc.record({
          changedStart: fc.integer({ min: 0, max: 1000 }),
          changedDuration: fc.integer({ min: 1, max: 300 }),
          gap: fc.integer({ min: 0, max: 300 }),
          existingDuration: fc.integer({ min: 1, max: 300 }),
        }),
        ({ changedStart, changedDuration, gap, existingDuration }) => {
          const changed = note(
            'disjoint-changed',
            changedStart,
            changedDuration,
          );
          const existing = note(
            'disjoint-existing',
            changedStart + changedDuration + gap,
            existingDuration,
            73,
          );
          const result = plan(
            candidateProject([existing]),
            candidateProject([changed, existing]),
            [changed.id],
            [changed.id],
          );

          expect(result).toEqual({ kind: 'none' });
        },
      ),
    );
  });
});
