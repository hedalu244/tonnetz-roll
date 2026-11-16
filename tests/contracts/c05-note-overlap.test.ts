import { describe, expect, test } from 'vitest';
import {
  makeDuration,
  makeMidiNote,
  makeNote,
  makeNoteId,
  makeTick,
  makeVelocity,
} from '../../src/core/model';
import type { Note, NoteId, Project, TrackId } from '../../src/core/model';
import { pitchFromMidi } from '../../src/core/pitch';
import {
  createDefaultProject,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_TONNETZ_HORIZONTAL,
} from '../../src/composition/defaults';
import {
  planNoteOverlap,
  type NoteOverlapInput,
  type NoteOverlapPolicy,
} from '../../src/application/interaction';
import { deepFreeze } from '../fixtures/project';

const baseProject = createDefaultProject();
const secondTrack = Object.freeze({
  id: 'track-overlap-2' as TrackId,
  name: 'Track 2',
  midiChannel: 1,
  color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
  passthrough: [],
});
const project: Project = deepFreeze({
  ...baseProject,
  tracks: [...baseProject.tracks, secondTrack],
  notes: [],
});
const projection = deepFreeze({
  basisId: project.space.basis.id,
  horizontalForm: DEFAULT_TONNETZ_HORIZONTAL,
});

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('note overlap fixture is invalid');
  return result.value;
}

function note(
  id: string,
  midiNumber: number,
  start: number,
  duration: number,
  trackId: TrackId = project.tracks[0]!.id,
  velocity = 96,
  pitchOverride?: Note['pitch'],
): Note {
  const pitch =
    pitchOverride ??
    required(
      pitchFromMidi(
        project.space,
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
        velocity: required(makeVelocity(velocity)),
      },
      project,
    ),
  );
}

function withNotes(notes: readonly Note[], source: Project = project): Project {
  return deepFreeze({ ...source, notes: [...notes] });
}

function input(
  before: Project,
  candidate: Project,
  changedIds: readonly NoteId[],
  primaryIds: readonly NoteId[],
  policy: NoteOverlapPolicy = 'truncate-earlier',
): NoteOverlapInput {
  return deepFreeze({ before, candidate, changedIds, primaryIds, policy });
}

function plan(value: NoteOverlapInput) {
  const result = planNoteOverlap(value);
  if (!result.ok) throw new Error(`overlap plan failed: ${result.error.code}`);
  return result.value;
}

function alternateCoordinate(pitch: Note['pitch']): Note['pitch'] {
  const tuning = project.space.tuning;
  if (tuning.kind !== 'equal-step')
    throw new Error('overlap fixture needs equal-step tuning');
  const [a, b] = tuning.generatorSteps;
  return deepFreeze({
    ...pitch,
    coord: {
      u: pitch.coord.u + b,
      v: pitch.coord.v - a,
    },
  });
}

describe('C05 planNoteOverlap', () => {
  test.each([
    {
      name: '既存ノートの後ろから重ねる',
      existing: [0, 300],
      edited: [100, 100],
      expected: 'existing',
      expectedStart: 0,
      expectedDuration: 100,
    },
    {
      name: '既存ノートより前から重ねる',
      existing: [100, 200],
      edited: [0, 200],
      expected: 'edited',
      expectedStart: 0,
      expectedDuration: 100,
    },
    {
      name: '編集ノートが既存ノートを包含する',
      existing: [100, 100],
      edited: [0, 300],
      expected: 'edited',
      expectedStart: 0,
      expectedDuration: 100,
    },
    {
      name: '同時開始は変更しない',
      existing: [100, 200],
      edited: [100, 100],
      expected: null,
      expectedStart: 0,
      expectedDuration: 0,
    },
    {
      name: '隣接は変更しない',
      existing: [0, 100],
      edited: [100, 100],
      expected: null,
      expectedStart: 0,
      expectedDuration: 0,
    },
  ])(
    '$name',
    ({ existing, edited, expected, expectedStart, expectedDuration }) => {
      const oldNote = note('interval-existing', 60, existing[0]!, existing[1]!);
      const added = note('interval-edited', 60, edited[0]!, edited[1]!);
      const result = plan(
        input(
          withNotes([oldNote]),
          withNotes([oldNote, added]),
          [added.id],
          [added.id],
        ),
      );

      if (expected === null) {
        expect(result).toEqual({ kind: 'none' });
      } else {
        const target = expected === 'existing' ? oldNote : added;
        expect(result).toEqual({
          kind: 'truncate',
          truncated: [
            {
              ...target,
              start: expectedStart,
              duration: required(makeDuration(expectedDuration)),
            },
          ],
        });
      }
    },
  );

  test('複数の後続NoteOnがあれば最も早い開始で短縮する', () => {
    const earlier = note('multi-existing', 60, 0, 400);
    const first = note('multi-first', 60, 100, 50);
    const second = note('multi-second', 60, 220, 50);
    const result = plan(
      input(
        withNotes([earlier]),
        withNotes([earlier, first, second]),
        [first.id, second.id],
        [first.id, second.id],
      ),
    );

    expect(result).toEqual({
      kind: 'truncate',
      truncated: [{ ...earlier, duration: required(makeDuration(100)) }],
    });
  });

  test('truncatedの並びはcandidateの並びに従う', () => {
    const firstExisting = note('ordered-existing-1', 60, 0, 300);
    const firstChanged = note('ordered-changed-1', 60, 100, 100);
    const secondExisting = note('ordered-existing-2', 61, 0, 300);
    const secondChanged = note('ordered-changed-2', 61, 100, 100);
    const result = plan(
      input(
        withNotes([firstExisting, secondExisting]),
        withNotes([secondChanged, firstExisting, firstChanged, secondExisting]),
        [firstChanged.id, secondChanged.id],
        [firstChanged.id, secondChanged.id],
      ),
    );

    expect(result).toMatchObject({
      kind: 'truncate',
      truncated: [{ id: firstExisting.id }, { id: secondExisting.id }],
    });
  });

  test('変更された主対象同士も開始順で短縮する', () => {
    const earlier = note('primary-earlier', 60, 0, 300);
    const later = note('primary-later', 60, 100, 100);
    const result = plan(
      input(
        withNotes([]),
        withNotes([earlier, later]),
        [earlier.id, later.id],
        [earlier.id, later.id],
      ),
    );

    expect(result).toEqual({
      kind: 'truncate',
      truncated: [{ ...earlier, duration: required(makeDuration(100)) }],
    });
  });

  test('変更されていない主対象と既存ノートの重なりは整理しない', () => {
    const protectedNote = note('unchanged-primary', 60, 0, 100);
    const unrelatedExisting = note('unchanged-existing', 60, 25, 25);
    const changed = note('isolated-change', 60, 300, 100);
    const before = withNotes([protectedNote, unrelatedExisting]);
    const candidate = withNotes([protectedNote, unrelatedExisting, changed]);

    const truncated = plan(
      input(before, candidate, [changed.id], [protectedNote.id, changed.id]),
    );
    const replaced = plan(
      input(
        before,
        candidate,
        [changed.id],
        [protectedNote.id, changed.id],
        'replace-existing',
      ),
    );

    expect(truncated).toEqual({ kind: 'none' });
    expect(replaced).toEqual({ kind: 'none' });
  });

  test('変更ノートに触れない既存ノート同士は連鎖して整理しない', () => {
    const firstExisting = note('chain-first-existing', 60, 0, 200);
    const secondExisting = note('chain-second-existing', 60, 100, 40);
    const changed = note('chain-changed', 60, 150, 150);
    const result = plan(
      input(
        withNotes([firstExisting, secondExisting]),
        withNotes([firstExisting, secondExisting, changed]),
        [changed.id],
        [changed.id],
      ),
    );

    expect(result).toEqual({
      kind: 'truncate',
      truncated: [{ ...firstExisting, duration: required(makeDuration(150)) }],
    });
  });

  test('別トラックと別音高を除き、同じ絶対ステップの別座標を扱う', () => {
    const basePitch = note('same-step-source', 60, 0, 1).pitch;
    const sameStepDifferentCoord = note(
      'same-step-existing',
      60,
      0,
      300,
      project.tracks[0]!.id,
      96,
      alternateCoordinate(basePitch),
    );
    const otherTrack = note(
      'same-step-other-track',
      60,
      0,
      300,
      secondTrack.id,
    );
    const otherPitch = note('different-pitch', 61, 0, 300);
    const changed = note('same-step-changed', 60, 100, 100);
    const result = plan(
      input(
        withNotes([sameStepDifferentCoord, otherTrack, otherPitch]),
        withNotes([sameStepDifferentCoord, otherTrack, otherPitch, changed]),
        [changed.id],
        [changed.id],
      ),
    );

    expect(
      result.kind === 'truncate'
        ? result.truncated.map(({ id, start, duration }) => ({
            id,
            start,
            duration,
          }))
        : [],
    ).toEqual([
      {
        id: sameStepDifferentCoord.id,
        start: 0,
        duration: required(makeDuration(100)),
      },
    ]);
  });

  test('補正対象と別トラックの不正な音高は解決せず、同じトラックは拒否する', () => {
    const existing = note('invalid-pitch-existing', 60, 0, 300);
    const changed = note('invalid-pitch-changed', 60, 100, 100);
    const otherTrackNote = note(
      'invalid-pitch-other-track',
      60,
      0,
      100,
      secondTrack.id,
    );
    const invalidOtherTrack = deepFreeze({
      ...otherTrackNote,
      pitch: {
        ...otherTrackNote.pitch,
        coord: { u: Number.MAX_SAFE_INTEGER, v: 0 },
      },
    });
    const before = withNotes([existing, invalidOtherTrack]);
    const candidate = withNotes([existing, changed, invalidOtherTrack]);
    const unrelatedResult = planNoteOverlap(
      input(before, candidate, [changed.id], [changed.id]),
    );

    expect(unrelatedResult).toMatchObject({
      ok: true,
      value: {
        kind: 'truncate',
        truncated: [{ id: existing.id, start: 0, duration: 100 }],
      },
    });

    const invalidSameTrack = deepFreeze({
      ...invalidOtherTrack,
      trackId: project.tracks[0]!.id,
    });
    const relatedResult = planNoteOverlap(
      input(
        withNotes([existing, invalidSameTrack]),
        withNotes([existing, changed, invalidSameTrack]),
        [changed.id],
        [changed.id],
      ),
    );
    expect(relatedResult).toMatchObject({
      ok: false,
      error: { code: 'InvalidOverlapInput' },
    });
  });

  test('ベロシティだけの変更・無変更・candidateにないchanged IDは補正しない', () => {
    const original = note('velocity-original', 60, 0, 300, undefined, 80);
    const velocityChanged = note(
      'velocity-original',
      60,
      0,
      300,
      undefined,
      100,
    );
    const overlapping = note('velocity-overlap', 60, 100, 100);
    const before = withNotes([original, overlapping]);
    const candidate = withNotes([velocityChanged, overlapping]);
    const velocityOnly = plan(
      input(before, candidate, [velocityChanged.id], [velocityChanged.id]),
    );
    const unchanged = plan(input(before, before, [original.id], [original.id]));
    const missingChangedId = required(makeNoteId('not-in-candidate'));
    const absent = plan(
      input(before, candidate, [missingChangedId], [velocityChanged.id]),
    );

    expect(velocityOnly).toEqual({ kind: 'none' });
    expect(unchanged).toEqual({ kind: 'none' });
    expect(absent).toEqual({ kind: 'none' });
  });

  test('replace-existingは主対象を保護し、同時開始を含む既存ノートを削除する', () => {
    const changed = note('replace-changed', 60, 100, 100);
    const protectedOverlap = note('replace-protected', 60, 0, 200);
    const deletable = note('replace-existing', 60, 150, 80);
    const sameStart = note('replace-same-start', 60, 100, 80);
    const unrelated = note('replace-unrelated', 61, 100, 80);
    const before = withNotes([
      protectedOverlap,
      deletable,
      sameStart,
      unrelated,
    ]);
    const candidate = withNotes([
      protectedOverlap,
      deletable,
      changed,
      sameStart,
      unrelated,
    ]);
    const result = plan(
      input(
        before,
        candidate,
        [changed.id],
        [changed.id, protectedOverlap.id],
        'replace-existing',
      ),
    );

    expect(result).toEqual({
      kind: 'replace',
      deletedIds: [deletable.id, sameStart.id],
    });
  });

  test('preserveは音律にかかわらず空計画を返す', () => {
    const ratioTuningProject: Project = deepFreeze({
      ...project,
      space: {
        ...project.space,
        tuning: {
          kind: 'generator-ratios',
          originHz: 261.625565,
          generators: [
            { numerator: 3, denominator: 2 },
            { numerator: 5, denominator: 4 },
          ],
        },
      },
    });
    const result = plan(
      input(
        withNotes([], ratioTuningProject),
        withNotes([], ratioTuningProject),
        [],
        [],
        'preserve',
      ),
    );

    expect(result).toEqual({ kind: 'none' });
  });

  test('不正な入力条件と非離散音律を機械判定できるコードで拒否する', () => {
    const validNote = note('validation-note', 60, 0, 100);
    const before = withNotes([]);
    const candidate = withNotes([validNote]);
    const otherBasis: Project = deepFreeze({
      ...candidate,
      space: {
        ...candidate.space,
        basis: {
          ...candidate.space.basis,
          id: 'different-basis' as typeof candidate.space.basis.id,
        },
      },
    });
    const otherTuning: Project = deepFreeze({
      ...candidate,
      space: {
        ...candidate.space,
        tuning: {
          ...candidate.space.tuning,
          originHz: candidate.space.tuning.originHz * 2,
        },
      },
    });
    const ratioTuning: Project = deepFreeze({
      ...project,
      space: {
        ...project.space,
        tuning: {
          kind: 'generator-ratios',
          originHz: 261.625565,
          generators: [
            { numerator: 3, denominator: 2 },
            { numerator: 5, denominator: 4 },
          ],
        },
      },
    });
    const policy: NoteOverlapPolicy = 'invalid-policy' as NoteOverlapPolicy;

    expect(
      planNoteOverlap(input(before, otherBasis, [], [], 'truncate-earlier')),
    ).toMatchObject({ ok: false, error: { code: 'InvalidOverlapInput' } });
    expect(
      planNoteOverlap(input(before, otherTuning, [], [], 'truncate-earlier')),
    ).toMatchObject({ ok: false, error: { code: 'InvalidOverlapInput' } });
    expect(
      planNoteOverlap(
        input(before, candidate, [], [required(makeNoteId('missing'))]),
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidOverlapInput' } });
    expect(
      planNoteOverlap(input(before, candidate, [validNote.id], [])),
    ).toMatchObject({ ok: false, error: { code: 'InvalidOverlapInput' } });
    expect(
      planNoteOverlap(input(before, candidate, [], [], policy)),
    ).toMatchObject({ ok: false, error: { code: 'InvalidOverlapInput' } });
    expect(
      planNoteOverlap(
        input(
          withNotes([], ratioTuning),
          withNotes([], ratioTuning),
          [],
          [],
          'truncate-earlier',
        ),
      ),
    ).toMatchObject({ ok: false, error: { code: 'UnsupportedPitchSpace' } });
  });

  test('deep freezeした入力を変更しない', () => {
    const existing = note('immutable-existing', 60, 0, 300);
    const added = note('immutable-added', 60, 100, 100);
    const value = input(
      withNotes([existing]),
      withNotes([existing, added]),
      [added.id],
      [added.id],
    );
    const snapshot = JSON.stringify(value);

    const result = planNoteOverlap(value);

    expect(result.ok).toBe(true);
    expect(JSON.stringify(value)).toBe(snapshot);
    expect(Object.isFrozen(value)).toBe(true);
  });
});
