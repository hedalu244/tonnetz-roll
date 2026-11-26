import { describe, expect, test } from 'vitest';
import {
  duplicateNotes,
  changeNoteVelocity,
  headAfterEditTick,
  joinNotes,
  moveNotesToTrack,
  notesCrossingHead,
  pasteNotes,
  quantizeNotes,
  resolvePasteDestinations,
  resizeNoteEnds,
  splitNotesAt,
  shiftSelection,
  transposeNotes,
  type NoteCommandContext,
} from '../../src/application/interaction';
import {
  makeDuration,
  makeMidiNote,
  makeNote,
  makeNoteId,
  makeTick,
  makeVelocity,
} from '../../src/core/model';
import type { Note, Project, Tick, Track, TrackId } from '../../src/core/model';
import type {
  TimelinePointRef,
  TimelineMaps,
} from '../../src/application/editor';
import { representGridStep, resolvePitch } from '../../src/core/pitch';
import { pitchFromMidi } from '../../src/core/midi';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import {
  createDefaultProject,
  DEFAULT_MIDI_REFERENCE,
  createDefaultPitchSystem,
} from '../../src/composition/defaults';
import { SPELLED_ORTHOGONAL_HORIZONTAL_FORM } from '../fixtures/tonnetz-shapes';
import { deepFreeze } from '../fixtures/project';
import { expectEditGestureCommit } from '../fixtures/gesture';

const baseProject = createDefaultProject();
const secondTrack = Object.freeze({
  id: 'track-2' as TrackId,
  name: 'Track 2',
  midiChannel: 1,
  color: { l: 0.72, c: 0.16, h: 195, alpha: 1 },
  passthrough: [],
});
const percussionTrack: Track = Object.freeze({
  ...secondTrack,
  id: 'percussion-track' as TrackId,
  midiChannel: 9,
});
const project: Project = deepFreeze({
  ...baseProject,
  tracks: [...baseProject.tracks, secondTrack, percussionTrack],
  notes: [],
});
const projection = deepFreeze({
  horizontalForm: SPELLED_ORTHOGONAL_HORIZONTAL_FORM,
});
const pitchSystem = createDefaultPitchSystem(project.space);

function required<T>(result: { ok: true; value: T } | { ok: false }): T {
  if (!result.ok) throw new Error('note command fixture is invalid');
  return result.value;
}

function note(
  id: string,
  midiNumber: number,
  start: number,
  duration: number,
  trackId: TrackId = project.tracks[0]!.id,
): Note {
  const pitch = required(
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
        velocity: required(makeVelocity(96)),
      },
      project,
    ),
  );
}

function noteAtStep(
  id: string,
  step: number,
  start: number,
  duration: number,
): Note {
  const pitch = required(representGridStep(project.space, step, projection));
  return required(
    makeNote(
      {
        id: required(makeNoteId(id)),
        trackId: project.tracks[0]!.id,
        pitch,
        start: required(makeTick(start)),
        duration: required(makeDuration(duration)),
        velocity: required(makeVelocity(96)),
      },
      project,
    ),
  );
}

function context(
  headAfterInsert: NoteCommandContext['headAfterInsert'] = 'drag-start',
  minDuration = 1,
  kind: 'straight' | 'triplet' | 'swing' = 'straight',
  swing = 0,
  headAfterEdit: NoteCommandContext['headAfterEdit'] = 'position',
  snapEnabled = true,
): NoteCommandContext {
  return deepFreeze({
    pitchSystem,
    grid: gridMap(project, { noteQuarters: 0.25, kind, swing }),
    minDuration: required(makeDuration(minDuration)),
    headAfterInsert,
    headAfterEdit,
    snapEnabled,
  });
}

function target(note: Note) {
  const resolved = required(resolvePitch(project.space, note.pitch));
  if (resolved.stepFromOrigin === null)
    throw new Error('note command fixture has no discrete step');
  return deepFreeze({ note, step: resolved.stepFromOrigin });
}

function shiftInput(
  notes: readonly Note[],
  timelinePoints: readonly TimelinePointRef[] = [],
): Readonly<{
  notes: readonly Note[];
  timelinePoints: readonly TimelinePointRef[];
  timelineMaps: TimelineMaps;
}> {
  return deepFreeze({
    notes,
    timelinePoints,
    timelineMaps: {
      tempoMap: timelinePoints.flatMap((point) =>
        point.lane === 'tempo'
          ? [{ at: point.at, microsecondsPerQuarter: 500_000 }]
          : [],
      ),
      meterMap: project.meterMap,
      scaleMap: project.scaleMap,
    },
  });
}

describe('C05 note commands', () => {
  test('computes the head after edit for each policy and snap state', () => {
    const grid = context().grid;
    const position = 500 as Tick;

    expect(headAfterEditTick(position, 'position', grid, true)).toBe(500);
    expect(headAfterEditTick(position, 'nearest-grid', grid, true)).toBe(480);
    expect(headAfterEditTick(position, 'nearest-grid', grid, false)).toBe(500);
    expect(headAfterEditTick(position, 'preserve', grid, true)).toBeNull();
    for (const policy of ['position', 'nearest-grid', 'preserve'] as const)
      expect(headAfterEditTick(null, policy, grid, true)).toBeNull();
  });

  test.each(['position', 'nearest-grid', 'preserve'] as const)(
    'uses %s for keyboard edits while keeping insertion head behavior',
    (policy) => {
      const first = note('head-first', 60, 500, 80);
      const second = note('head-second', 60, 580, 80);
      const firstTarget = target(first);
      const contextFor = (headAfterInsert: 'drag-start' | 'drag-end') =>
        context(headAfterInsert, 1, 'straight', 0, policy, true);
      const results = [
        [
          transposeNotes(
            [firstTarget],
            1,
            { two: 5 * 1 - 6 * 0, three: -3 * 1 + 4 * 0 },
            contextFor('drag-start'),
          ),
          500,
          480,
        ],
        [
          shiftSelection(shiftInput([first]), 1, contextFor('drag-start')),
          740,
          720,
        ],
        [resizeNoteEnds([first], 1, contextFor('drag-end')), 820, 720],
        [quantizeNotes([first], contextFor('drag-start')), 480, 480],
        [
          joinNotes([firstTarget, target(second)], contextFor('drag-end')),
          660,
          720,
        ],
      ] as const;

      for (const [result, position, nearestGrid] of results) {
        const after = expectEditGestureCommit(result).after;
        if (policy === 'preserve') expect(after).not.toHaveProperty('editHead');
        else
          expect(after.editHead).toBe(
            policy === 'position' ? position : nearestGrid,
          );
      }

      const preservedInsertContext = contextFor('drag-end');
      const duplicate = duplicateNotes(
        [first],
        [required(makeNoteId('preserved-copy'))],
        preservedInsertContext,
      );
      expect(expectEditGestureCommit(duplicate).after.editHead).toBe(820);
      const pasted = pasteNotes(
        [first],
        [required(makeNoteId('preserved-paste'))],
        800 as Tick,
        () => project.tracks[0]!.id,
        preservedInsertContext,
      );
      expect(expectEditGestureCommit(pasted).after.editHead).toBe(880);
    },
  );

  test('quantizes starts to the current swing grid and preserves duration', () => {
    const source = deepFreeze([note('swing-note', 60, 300, 240)]);
    const result = quantizeNotes(source, context('drag-end', 1, 'swing', 0.75));

    expect(expectEditGestureCommit(result).command).toMatchObject({
      type: 'replace-notes',
      notes: [{ start: 360, duration: 240 }],
    });
    expect(expectEditGestureCommit(result).after).toEqual({
      selection: ['swing-note'],
      editHead: 600,
    });
    expect(
      quantizeNotes([note('on-grid', 60, 240, 120)], context()),
    ).toBeNull();
    expect(source[0]?.start).toBe(300);
  });

  test('splits only notes crossing the head and drops unused IDs', () => {
    const before = note('before-head', 60, 360, 120);
    const crossing = note('crossing-head', 60, 240, 480);
    const after = note('after-head', 60, 480, 120);
    const result = splitNotesAt(
      deepFreeze([before, crossing, after]),
      480 as Tick,
      deepFreeze([
        required(makeNoteId('split-right')),
        required(makeNoteId('unused-id')),
      ]),
    );

    expect(expectEditGestureCommit(result).command).toMatchObject({
      type: 'compound',
      commands: [
        { type: 'replace-notes', notes: [{ id: crossing.id, duration: 240 }] },
        {
          type: 'insert-notes',
          notes: [{ id: 'split-right', start: 480, duration: 240 }],
        },
      ],
    });
    expect(expectEditGestureCommit(result).after).toEqual({
      selection: ['crossing-head', 'split-right'],
    });
    expect(splitNotesAt([before, after], 480 as Tick, [])).toBeNull();
  });

  test('selects only notes strictly crossing the head', () => {
    const startsAtHead = note('starts-at-head', 60, 480, 120);
    const endsAtHead = note('ends-at-head', 60, 240, 240);
    const crossing = note('crosses-head', 60, 360, 240);

    expect(
      notesCrossingHead(
        deepFreeze([startsAtHead, endsAtHead, crossing]),
        480 as Tick,
      ),
    ).toEqual([crossing]);
  });

  test('routes paste destinations for source, missing, and percussion tracks', () => {
    const melodic = note('route-melodic', 60, 0, 120);
    const deleted = deepFreeze({
      ...note('route-deleted', 64, 0, 120),
      trackId: 'deleted-track' as TrackId,
    });
    const percussion = note('route-percussion', 36, 0, 120, percussionTrack.id);
    const notes = deepFreeze([melodic, deleted, percussion]);

    expect(
      resolvePasteDestinations(notes, project.tracks, secondTrack.id, false),
    ).toEqual({
      trackIds: [secondTrack.id, secondTrack.id, secondTrack.id],
      missingSource: false,
    });
    expect(
      resolvePasteDestinations(notes, project.tracks, secondTrack.id, true),
    ).toEqual({
      trackIds: [melodic.trackId, secondTrack.id, secondTrack.id],
      missingSource: true,
    });
  });

  test('places the drag-end head at the joined note end', () => {
    const first = note('join-head-first', 60, 0, 240);
    const second = note('join-head-second', 60, 240, 240);
    const result = joinNotes(
      deepFreeze([target(first), target(second)]),
      context('drag-end'),
    );

    expect(expectEditGestureCommit(result).after.editHead).toBe(480);
  });

  test('joins adjacent and overlapping same-pitch notes while preserving first-note data', () => {
    const first = deepFreeze({
      ...note('join-first', 60, 0, 120),
      velocity: required(makeVelocity(72)),
    });
    const adjacent = note('join-adjacent', 60, 120, 120);
    const overlapping = note('join-overlap', 60, 220, 100);
    const gap = note('join-gap', 60, 450, 80);
    const otherTrack = note('join-other-track', 60, 0, 120, secondTrack.id);
    const otherPitch = note('join-other-pitch', 61, 0, 120);
    const alternateCoordinate = deepFreeze({
      ...note('join-alt-coordinate', 60, 320, 80),
      pitch: {
        two: first.pitch.two + 19,
        three: first.pitch.three - 12,
      },
    });
    const result = joinNotes(
      deepFreeze(
        [
          first,
          adjacent,
          overlapping,
          gap,
          otherTrack,
          otherPitch,
          alternateCoordinate,
        ].map((item) => target(item)),
      ),
      context('drag-end'),
    );

    expect(expectEditGestureCommit(result).command).toMatchObject({
      type: 'compound',
      commands: [
        {
          type: 'replace-notes',
          notes: [
            {
              id: first.id,
              start: 0,
              duration: 400,
              velocity: 72,
              pitch: first.pitch,
            },
          ],
        },
        {
          type: 'delete-notes',
          ids: [adjacent.id, overlapping.id, alternateCoordinate.id],
        },
      ],
    });
    expect(expectEditGestureCommit(result).after.selection).toEqual([
      first.id,
      gap.id,
      otherTrack.id,
      otherPitch.id,
    ]);
    expect(expectEditGestureCommit(result).after.editHead).toBe(530);
    expect(joinNotes([target(first)], context())).toBeNull();
  });

  test('moves selected notes to the edit track without changing other fields', () => {
    const source = deepFreeze([note('move-track', 64, 240, 360)]);
    const result = moveNotesToTrack(source, secondTrack.id);

    expect(expectEditGestureCommit(result).command).toMatchObject({
      type: 'replace-notes',
      notes: [{ ...source[0], trackId: secondTrack.id }],
    });
    expect(expectEditGestureCommit(result).after).toEqual({
      selection: ['move-track'],
    });
    expect(
      moveNotesToTrack(
        [note('already-there', 64, 0, 120, secondTrack.id)],
        secondTrack.id,
      ),
    ).toBeNull();
    expect(source[0]?.trackId).toBe(project.tracks[0]?.id);
  });

  test('transposes selected notes and places the head at either range edge', () => {
    const first = note('first', 60, 240, 240);
    const second = note('second', 64, 480, 120);
    const targets = deepFreeze([target(first), target(second)]);
    const original = structuredClone(targets);

    const startResult = transposeNotes(
      targets,
      1,
      { two: 5 * 1 - 6 * 0, three: -3 * 1 + 4 * 0 },
      context('drag-start'),
    );
    const endResult = transposeNotes(
      targets,
      1,
      { two: 5 * 1 - 6 * 0, three: -3 * 1 + 4 * 0 },
      context('drag-end'),
    );

    const startCommit = expectEditGestureCommit(startResult);
    const endCommit = expectEditGestureCommit(endResult);
    expect(startCommit.command).toMatchObject({ type: 'replace-notes' });
    expect(startCommit.after).toEqual({
      selection: ['first', 'second'],
      editHead: 240,
    });
    expect(endCommit.after.editHead).toBe(600);
    const changed = startCommit.command;
    if (changed?.type !== 'replace-notes') throw new Error('expected replace');
    const reversed = transposeNotes(
      deepFreeze([target(changed.notes[0]!), target(changed.notes[1]!)]),
      -1,
      { two: 5 * -1 - 6 * 0, three: -3 * -1 + 4 * 0 },
      context(),
    );
    if (reversed?.kind !== 'edit' || reversed.command.type !== 'replace-notes')
      throw new Error('expected reverse replace');
    expect(reversed.command.notes).toEqual([first, second]);
    expect(targets).toEqual(original);
  });

  test('rejects transposition outside the editable step range', () => {
    const range = pitchSystem.editableStepRange;
    if (range === null) throw new Error('fixture pitch range is unavailable');
    expect(
      transposeNotes(
        [target(noteAtStep('top', range.max, 0, 240))],
        1,
        { two: 5 * 1 - 6 * 0, three: -3 * 1 + 4 * 0 },
        context(),
      ),
    ).toBeNull();
  });

  test('rejects joining invalid or unsupported pitch steps', () => {
    const first = note('invalid-step-first', 60, 0, 120);
    const second = note('invalid-step-second', 60, 120, 120);
    for (const step of [Number.NaN, 0.5])
      expect(
        joinNotes(
          deepFreeze([
            { note: first, step },
            { note: second, step },
          ]),
          context(),
        ),
      ).toBeNull();

    const unsupportedContext = deepFreeze({
      ...context(),
      pitchSystem: {
        ...pitchSystem,
        editableStepRange: null,
        log2HzPerStep: null,
        stepsPerPeriod: null,
      },
    });
    expect(
      joinNotes(
        deepFreeze([target(first), target(second)]),
        unsupportedContext,
      ),
    ).toBeNull();
  });

  test('moves by one grid cell, preserves offsets, and stops at time zero', () => {
    const first = note('first', 60, 500, 120);
    const second = note('second', 64, 740, 120);
    const moved = shiftSelection(
      shiftInput(deepFreeze([first, second])),
      -1,
      context(),
    );
    const movedEnd = shiftSelection(
      shiftInput(deepFreeze([first, second])),
      1,
      context('drag-end'),
    );
    if (moved?.kind !== 'edit' || moved.command.type !== 'replace-notes')
      throw new Error('expected shifted notes');
    if (movedEnd?.kind !== 'edit' || movedEnd.command.type !== 'replace-notes')
      throw new Error('expected forward shifted notes');
    expect(moved.command.notes.map(({ start }) => start)).toEqual([260, 500]);
    expect(moved.after.editHead).toBe(260);
    expect(movedEnd.command.notes.map(({ start }) => start)).toEqual([
      740, 980,
    ]);
    expect(movedEnd.after.editHead).toBe(1100);
    expect(
      shiftSelection(shiftInput([note('at-zero', 60, 0, 120)]), -1, context()),
    ).toBeNull();
    expect(
      shiftSelection(
        shiftInput([note('near-zero', 60, 120, 120)]),
        -1,
        context(),
      ),
    ).toBeNull();
  });

  test('moves selected notes and timeline points by one shared grid step', () => {
    const first = note('with-point', 60, 500, 120);
    const point = { lane: 'tempo', at: 260 as Tick } as const;
    const moved = shiftSelection(shiftInput([first], [point]), 1, context());
    if (moved?.kind !== 'edit' || moved.command.type !== 'compound')
      throw new Error('expected a combined move');
    expect(moved.command.commands).toEqual([
      { type: 'replace-notes', notes: [{ ...first, start: 740 }] },
      {
        type: 'set-tempo-map',
        tempoMap: [{ at: 500, microsecondsPerQuarter: 500_000 }],
      },
    ]);
    expect(moved.after.timelineSelection).toEqual([{ lane: 'tempo', at: 500 }]);

    const earlier = shiftSelection(
      shiftInput([first], [{ lane: 'tempo', at: 20 as Tick }]),
      -1,
      context(),
    );
    expect(earlier).toBeNull();

    const pointOnly = shiftSelection(
      shiftInput([], [{ lane: 'tempo', at: 260 as Tick }]),
      1,
      context(),
    );
    if (
      pointOnly?.kind !== 'edit' ||
      pointOnly.command.type !== 'set-tempo-map'
    )
      throw new Error('expected a timeline-only move');
    expect(pointOnly.command).toEqual({
      type: 'set-tempo-map',
      tempoMap: [{ at: 500, microsecondsPerQuarter: 500_000 }],
    });
  });

  test('resizes each end independently, honors minimum length, and steps triplets', () => {
    const eligible = note('eligible', 60, 120, 480);
    const unchanged = note('unchanged', 62, 0, 240);
    const tooShort = note('too-short', 64, 120, 360);
    const resized = resizeNoteEnds(
      deepFreeze([eligible, unchanged, tooShort]),
      -1,
      context('drag-end', 240),
    );
    if (resized?.kind !== 'edit' || resized.command.type !== 'replace-notes')
      throw new Error('expected resized notes');
    expect(resized.command.notes.map(({ duration }) => duration)).toEqual([
      240, 240, 360,
    ]);
    const triplet = resizeNoteEnds(
      [note('triplet', 60, 80, 320)],
      1,
      context('drag-start', 1, 'triplet'),
    );
    if (triplet?.kind !== 'edit' || triplet.command.type !== 'replace-notes')
      throw new Error('expected triplet resize');
    expect(triplet.command.notes[0]?.duration).toBe(480);
    expect(triplet.after.editHead).toBe(80);
  });

  test('duplicates the range rounded up to whole cells and retains tracks', () => {
    const first = note('first', 60, 0, 250);
    const second = note('second', 64, 100, 150, secondTrack.id);
    const duplicated = duplicateNotes(
      deepFreeze([first, second]),
      deepFreeze([
        required(makeNoteId('copy-first')),
        required(makeNoteId('copy-second')),
      ]),
      context('drag-end'),
    );
    const duplicatedStart = duplicateNotes(
      deepFreeze([first, second]),
      deepFreeze([
        required(makeNoteId('copy-start-first')),
        required(makeNoteId('copy-start-second')),
      ]),
      context('drag-start'),
    );
    if (
      duplicated?.kind !== 'edit' ||
      duplicated.command.type !== 'insert-notes'
    )
      throw new Error('expected inserted notes');
    if (
      duplicatedStart?.kind !== 'edit' ||
      duplicatedStart.command.type !== 'insert-notes'
    )
      throw new Error('expected duplicate with start head');
    expect(duplicated.command.notes.map(({ start }) => start)).toEqual([
      480, 580,
    ]);
    expect(duplicated.command.notes.map(({ trackId }) => trackId)).toEqual([
      first.trackId,
      second.trackId,
    ]);
    expect(duplicated.after).toEqual({ selection: 'affected', editHead: 730 });
    expect(duplicatedStart.after).toEqual({
      selection: 'affected',
      editHead: 480,
    });
    expect(duplicateNotes([first], [], context())).toBeNull();
  });

  test('pastes at the head, remaps tracks, and keeps note coordinates', () => {
    const first = note('source-a', 60, 480, 120);
    const second = note('source-b', 64, 600, 240, secondTrack.id);
    const pasted = pasteNotes(
      deepFreeze([first, second]),
      deepFreeze([
        required(makeNoteId('paste-a')),
        required(makeNoteId('paste-b')),
      ]),
      1000 as Tick,
      () => secondTrack.id,
      context('drag-end'),
    );
    const pastedStart = pasteNotes(
      deepFreeze([first, second]),
      deepFreeze([
        required(makeNoteId('paste-start-a')),
        required(makeNoteId('paste-start-b')),
      ]),
      1000 as Tick,
      () => secondTrack.id,
      context('drag-start'),
    );
    if (pasted?.kind !== 'edit' || pasted.command.type !== 'insert-notes')
      throw new Error('expected pasted notes');
    if (
      pastedStart?.kind !== 'edit' ||
      pastedStart.command.type !== 'insert-notes'
    )
      throw new Error('expected paste with start head');
    expect(pasted.command.notes.map(({ start }) => start)).toEqual([
      1000, 1120,
    ]);
    expect(pasted.command.notes.map(({ trackId }) => trackId)).toEqual([
      secondTrack.id,
      secondTrack.id,
    ]);
    expect(pasted.command.notes.map(({ pitch }) => pitch)).toEqual([
      first.pitch,
      second.pitch,
    ]);
    expect(pasted.after).toEqual({ selection: 'affected', editHead: 1360 });
    expect(pastedStart.after).toEqual({
      selection: 'affected',
      editHead: 1000,
    });
  });

  test('changes velocity within MIDI bounds without moving the edit head', () => {
    const first = deepFreeze({
      ...note('first', 60, 0, 240),
      velocity: required(makeVelocity(48)),
    });
    const second = deepFreeze({
      ...note('second', 64, 240, 240),
      velocity: required(makeVelocity(63)),
    });
    const source = deepFreeze([first, second]);
    const before = structuredClone(source);
    const raised = changeNoteVelocity(source, 10);

    if (raised?.kind !== 'edit' || raised.command.type !== 'replace-notes')
      throw new Error('expected velocity replacement');
    expect(raised.command.notes.map(({ velocity }) => velocity)).toEqual([
      58, 73,
    ]);
    expect(raised.after).toEqual({ selection: ['first', 'second'] });
    expect(
      expectEditGestureCommit(changeNoteVelocity([first], -100)).command,
    ).toMatchObject({
      type: 'replace-notes',
      notes: [{ velocity: 1 }],
    });
    expect(
      expectEditGestureCommit(changeNoteVelocity([second], 100)).command,
    ).toMatchObject({
      type: 'replace-notes',
      notes: [{ velocity: 127 }],
    });
    expect(
      changeNoteVelocity(
        [deepFreeze({ ...second, velocity: required(makeVelocity(127)) })],
        10,
      ),
    ).toBeNull();
    expect(changeNoteVelocity(source, 0)).toBeNull();
    expect(source).toEqual(before);
  });

  test('does not mutate deeply frozen note inputs', () => {
    const source = deepFreeze([note('immutable', 60, 480, 240)]);
    const before = structuredClone(source);
    duplicateNotes(source, [required(makeNoteId('copy'))], context());
    pasteNotes(
      source,
      [required(makeNoteId('paste'))],
      960 as Tick,
      (item) => item.trackId,
      context(),
    );
    expect(source).toEqual(before);
    expect(Object.isFrozen(source[0])).toBe(true);
  });
});
