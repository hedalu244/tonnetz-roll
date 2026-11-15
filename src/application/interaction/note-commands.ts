import { sameNote } from '../../core/edit';
import type {
  LatticeCoord,
  MidiNote,
  Note,
  NoteId,
  Tick,
  TickDuration,
  Track,
  TrackId,
} from '../../core/model';
import {
  isPercussionTrack,
  makeDuration,
  makeTick,
  makeVelocity,
  MIDI_NOTE_MAX,
  VELOCITY_MAX,
  VELOCITY_MIN,
} from '../../core/model';
import type { GridMap } from '../../core/timeline';
import { gridLineAt, gridShiftAtLeast, gridSteps } from '../../core/timeline';
import type { EditCommand } from '../../core/edit';
import type { PointerHeadAfterEdit } from '../config';
import type {
  EditSessionPatch,
  HeadAfterInsert,
  LoopRange,
  TimelineMaps,
  TimelinePointRef,
} from '../editor';
import {
  moveTimelinePoints,
  shiftTimelinePoints,
  timelineMapCommands,
} from '../editor';

export type NoteEditTarget = Readonly<{ note: Note; midi: MidiNote }>;

export type GestureCommit =
  | Readonly<{ kind: 'edit'; command: EditCommand; after: EditSessionPatch }>
  | Readonly<{ kind: 'selection'; after: EditSessionPatch }>
  | Readonly<{ kind: 'loop-range'; loopRange: LoopRange | null }>;

export type NoteCommandContext = Readonly<{
  grid: GridMap;
  minDuration: TickDuration;
  headAfterInsert: HeadAfterInsert;
  headAfterEdit: PointerHeadAfterEdit;
  snapEnabled: boolean;
}>;

export function withVelocity(note: Note, value: number): Note {
  const velocity = makeVelocity(
    Math.max(VELOCITY_MIN, Math.min(VELOCITY_MAX, Math.round(value))),
  );
  return velocity.ok
    ? Object.freeze({ ...note, velocity: velocity.value })
    : note;
}

export function addNoteOffset(
  note: Note,
  offset: LatticeCoord,
  tickDelta: number,
): Note | null {
  const u = note.pitch.coord.u + offset.u;
  const v = note.pitch.coord.v + offset.v;
  const start = makeTick(note.start + tickDelta);
  if (
    !Number.isSafeInteger(u) ||
    !Number.isSafeInteger(v) ||
    !Number.isFinite(tickDelta) ||
    !start.ok ||
    !Number.isSafeInteger(start.value + note.duration)
  ) {
    return null;
  }
  return Object.freeze({
    ...note,
    pitch: Object.freeze({
      ...note.pitch,
      coord: Object.freeze({ u, v }),
    }),
    start: start.value,
  });
}

function earliestStart(notes: readonly Note[]): Tick | null {
  const first = notes[0];
  if (first === undefined) return null;
  return notes.reduce(
    (earliest, note) => (note.start < earliest ? note.start : earliest),
    first.start,
  );
}

function latestEnd(notes: readonly Note[]): Tick | null {
  let latest: Tick | null = null;
  for (const note of notes) {
    const end = makeTick(note.start + note.duration);
    if (!end.ok) return null;
    if (latest === null || end.value > latest) latest = end.value;
  }
  return latest;
}

export function noteRangeHead(
  notes: readonly Note[],
  headAfterInsert: HeadAfterInsert,
  timelinePoints: readonly TimelinePointRef[] = [],
): Tick | null {
  const notePositions = notes.flatMap((note) => {
    if (headAfterInsert === 'drag-start') return [note.start];
    const end = makeTick(note.start + note.duration);
    return end.ok ? [end.value] : [];
  });
  const positions = [...notePositions, ...timelinePoints.map(({ at }) => at)];
  const first = positions[0];
  if (first === undefined) return null;
  if (headAfterInsert === 'drag-start')
    return positions.reduce(
      (earliest, position) => Math.min(earliest, position) as Tick,
      first,
    );
  return positions.reduce(
    (latest, position) => Math.max(latest, position) as Tick,
    first,
  );
}

export function headAfterEditTick(
  position: Tick | null,
  policy: PointerHeadAfterEdit,
  grid: GridMap,
  snap: boolean,
): Tick | null {
  if (position === null) return null;
  switch (policy) {
    case 'position':
      return position;
    case 'nearest-grid':
      return snap ? gridLineAt(grid, position, 'nearest') : position;
    case 'preserve':
      return null;
  }
}

function editHeadPatch(
  notes: readonly Note[],
  context: NoteCommandContext,
  timelinePoints: readonly TimelinePointRef[] = [],
  tickDelta = 0,
): Readonly<{ editHead?: Tick }> | null {
  const position = noteRangeHead(
    notes,
    context.headAfterInsert,
    shiftTimelinePoints(timelinePoints, tickDelta),
  );
  if (position === null) return null;
  const editHead = headAfterEditTick(
    position,
    context.headAfterEdit,
    context.grid,
    context.snapEnabled,
  );
  return editHead === null ? Object.freeze({}) : Object.freeze({ editHead });
}

export function notesCrossingHead(
  notes: readonly Note[],
  head: Tick,
): readonly Note[] {
  return Object.freeze(
    notes.filter(
      (note) => note.start < head && head < note.start + note.duration,
    ),
  );
}

export function resolvePasteDestinations(
  notes: readonly Note[],
  tracks: readonly Track[],
  editTrackId: TrackId,
  pasteToSourceTrack: boolean,
): Readonly<{ trackIds: readonly TrackId[]; missingSource: boolean }> {
  const tracksById = new Map(tracks.map((track) => [track.id, track]));
  let missingSource = false;
  const trackIds = notes.map((note) => {
    if (!pasteToSourceTrack) return editTrackId;
    const source = tracksById.get(note.trackId);
    if (source !== undefined && !isPercussionTrack(source)) return source.id;
    if (source === undefined) missingSource = true;
    return editTrackId;
  });
  return Object.freeze({ trackIds: Object.freeze(trackIds), missingSource });
}

function replaceCommit(
  notes: readonly Note[],
  context: NoteCommandContext,
): GestureCommit | null {
  const head = editHeadPatch(notes, context);
  if (head === null) return null;
  return Object.freeze({
    kind: 'edit',
    command: Object.freeze({
      type: 'replace-notes',
      notes: Object.freeze([...notes]),
    }),
    after: Object.freeze({
      selection: Object.freeze(notes.map(({ id }) => id)),
      ...head,
    }),
  });
}

function insertCommit(
  notes: readonly Note[],
  editHead: Tick,
): GestureCommit | null {
  if (notes.length === 0) return null;
  return Object.freeze({
    kind: 'edit',
    command: Object.freeze({
      type: 'insert-notes',
      notes: Object.freeze([...notes]),
    }),
    after: Object.freeze({ selection: 'affected', editHead }),
  });
}

function uniqueIds(ids: readonly NoteId[]): readonly NoteId[] {
  return Object.freeze([...new Set(ids)]);
}

export function transposeNotes(
  targets: readonly NoteEditTarget[],
  semitones: number,
  offset: LatticeCoord,
  context: NoteCommandContext,
): GestureCommit | null {
  if (
    targets.length === 0 ||
    !Number.isSafeInteger(semitones) ||
    targets.some(
      ({ midi }) => midi + semitones < 0 || midi + semitones > MIDI_NOTE_MAX,
    )
  ) {
    return null;
  }
  const notes = targets.map(({ note }) => addNoteOffset(note, offset, 0));
  const results = notes.filter((note): note is Note => note !== null);
  if (results.length !== notes.length) return null;
  if (results.every((note, index) => sameNote(note, targets[index]!.note)))
    return null;
  return replaceCommit(results, context);
}

export function changeNoteVelocity(
  notes: readonly Note[],
  delta: number,
): GestureCommit | null {
  if (notes.length === 0 || !Number.isSafeInteger(delta)) return null;
  const results = notes.map((note) =>
    withVelocity(note, note.velocity + delta),
  );
  if (results.every((note, index) => note.velocity === notes[index]?.velocity))
    return null;
  return Object.freeze({
    kind: 'edit',
    command: Object.freeze({
      type: 'replace-notes',
      notes: Object.freeze(results),
    }),
    after: Object.freeze({
      selection: Object.freeze(results.map(({ id }) => id)),
    }),
  });
}

export function moveSelectionCommit(
  input: Readonly<{
    notes: readonly Note[];
    results: readonly Note[];
    timelinePoints: readonly TimelinePointRef[];
    timelineMapsBefore: TimelineMaps;
    timelineMapsAfter: TimelineMaps;
    tickDelta: number;
    copy: boolean;
    copyIds: readonly NoteId[];
    editHead: Tick | null;
  }>,
): GestureCommit | null {
  if (
    input.tickDelta === 0 &&
    input.results.length === input.notes.length &&
    input.results.every((note, index) => sameNote(note, input.notes[index]!))
  )
    return null;

  const timelineSelection = shiftTimelinePoints(
    input.timelinePoints,
    input.tickDelta,
  );
  const movedNotes = input.copy
    ? input.results.map((note, index) => {
        const id = input.copyIds[index];
        return id === undefined ? note : Object.freeze({ ...note, id });
      })
    : input.results;
  const commands: Extract<
    EditCommand,
    { type: 'compound' }
  >['commands'][number][] = [];
  if (movedNotes.length > 0)
    commands.push(
      input.copy
        ? Object.freeze({
            type: 'insert-notes',
            notes: Object.freeze(movedNotes),
          })
        : Object.freeze({
            type: 'replace-notes',
            notes: Object.freeze(movedNotes),
          }),
    );
  commands.push(
    ...timelineMapCommands(input.timelineMapsBefore, input.timelineMapsAfter),
  );
  if (commands.length === 0) return null;
  const command =
    commands.length === 1
      ? commands[0]!
      : Object.freeze({
          type: 'compound' as const,
          commands: Object.freeze(commands),
        });
  const after = {
    selection: input.copy
      ? ('affected' as const)
      : Object.freeze(movedNotes.map(({ id }) => id)),
    ...(input.timelinePoints.length === 0 ? {} : { timelineSelection }),
    ...(input.editHead === null ? {} : { editHead: input.editHead }),
  };
  return Object.freeze({
    kind: 'edit',
    command,
    after: Object.freeze(after),
  });
}

export function shiftSelection(
  input: Readonly<{
    notes: readonly Note[];
    timelinePoints: readonly TimelinePointRef[];
    timelineMaps: TimelineMaps;
  }>,
  direction: -1 | 1,
  context: NoteCommandContext,
): GestureCommit | null {
  const earliest = noteRangeHead(
    input.notes,
    'drag-start',
    input.timelinePoints,
  );
  if (earliest === null) return null;
  const moved = gridSteps(context.grid, earliest, direction);
  if (moved === null) return null;
  const delta = moved - earliest;
  if (
    delta > 0 &&
    input.timelinePoints.some(({ at }) => Number.MAX_SAFE_INTEGER - at < delta)
  )
    return null;
  const results = input.notes.map((note) =>
    addNoteOffset(note, { u: 0, v: 0 }, delta),
  );
  const shifted = results.filter((note): note is Note => note !== null);
  if (shifted.length !== results.length) return null;
  const head = editHeadPatch(shifted, context, input.timelinePoints, delta);
  if (head === null) return null;
  return moveSelectionCommit({
    notes: input.notes,
    results: shifted,
    timelinePoints: input.timelinePoints,
    timelineMapsBefore: input.timelineMaps,
    timelineMapsAfter: moveTimelinePoints(
      input.timelineMaps,
      input.timelinePoints,
      delta,
      false,
    ),
    tickDelta: delta,
    copy: false,
    copyIds: Object.freeze([]),
    editHead: head.editHead ?? null,
  });
}

export function resizeNoteEnds(
  notes: readonly Note[],
  direction: -1 | 1,
  context: NoteCommandContext,
): GestureCommit | null {
  if (notes.length === 0) return null;
  const results = notes.map((note) => {
    const end = makeTick(note.start + note.duration);
    if (!end.ok) return note;
    const nextEnd = gridSteps(context.grid, end.value, direction);
    if (nextEnd === null || nextEnd <= note.start) return note;
    const duration = makeDuration(nextEnd - note.start);
    if (!duration.ok || duration.value < context.minDuration) return note;
    return Object.freeze({ ...note, duration: duration.value });
  });
  if (results.every((note, index) => sameNote(note, notes[index]!)))
    return null;
  return replaceCommit(results, context);
}

export function duplicateNotes(
  notes: readonly Note[],
  ids: readonly NoteId[],
  context: NoteCommandContext,
): GestureCommit | null {
  if (notes.length === 0 || ids.length !== notes.length) return null;
  const minStart = earliestStart(notes);
  const maxEnd = latestEnd(notes);
  if (minStart === null || maxEnd === null) return null;
  const delta = gridShiftAtLeast(context.grid, minStart, maxEnd - minStart);
  if (delta <= 0) return null;
  const copies = notes.map((note, index) => {
    const id = ids[index];
    const shifted = addNoteOffset(note, { u: 0, v: 0 }, delta);
    return id === undefined || shifted === null
      ? null
      : Object.freeze({ ...shifted, id });
  });
  const results = copies.filter((note): note is Note => note !== null);
  if (results.length !== copies.length) return null;
  const editHead = noteRangeHead(results, context.headAfterInsert);
  return editHead === null ? null : insertCommit(results, editHead);
}

export function pasteNotes(
  notes: readonly Note[],
  ids: readonly NoteId[],
  head: Tick,
  trackIdFor: (note: Note) => TrackId,
  context: NoteCommandContext,
): GestureCommit | null {
  if (notes.length === 0 || ids.length !== notes.length) return null;
  const minStart = earliestStart(notes);
  if (minStart === null) return null;
  const delta = head - minStart;
  const pasted = notes.map((note, index) => {
    const id = ids[index];
    const shifted = addNoteOffset(note, { u: 0, v: 0 }, delta);
    return id === undefined || shifted === null
      ? null
      : Object.freeze({ ...shifted, id, trackId: trackIdFor(note) });
  });
  const results = pasted.filter((note): note is Note => note !== null);
  if (results.length !== pasted.length) return null;
  const editHead =
    context.headAfterInsert === 'drag-start' ? head : latestEnd(results);
  return editHead === null ? null : insertCommit(results, editHead);
}

export function quantizeNotes(
  notes: readonly Note[],
  context: NoteCommandContext,
): GestureCommit | null {
  if (notes.length === 0) return null;
  const results = notes.map((note) =>
    Object.freeze({
      ...note,
      start: gridLineAt(context.grid, note.start, 'nearest'),
    }),
  );
  if (results.every((note, index) => sameNote(note, notes[index]!)))
    return null;
  const head = editHeadPatch(results, context);
  if (head === null) return null;
  return Object.freeze({
    kind: 'edit',
    command: Object.freeze({
      type: 'replace-notes',
      notes: Object.freeze(results),
    }),
    after: Object.freeze({
      selection: Object.freeze(results.map(({ id }) => id)),
      ...head,
    }),
  });
}

export function splitNotesAt(
  notes: readonly Note[],
  head: Tick,
  ids: readonly NoteId[],
): GestureCommit | null {
  const splitNotes = notesCrossingHead(notes, head);
  if (splitNotes.length === 0 || ids.length < splitNotes.length) return null;
  const before: Note[] = [];
  const after: Note[] = [];
  let idIndex = 0;
  for (const note of splitNotes) {
    const id = ids[idIndex];
    idIndex += 1;
    if (id === undefined) return null;
    const firstDuration = makeDuration(head - note.start);
    const secondDuration = makeDuration(note.start + note.duration - head);
    if (!firstDuration.ok || !secondDuration.ok) return null;
    before.push(Object.freeze({ ...note, duration: firstDuration.value }));
    after.push(
      Object.freeze({
        ...note,
        id,
        start: head,
        duration: secondDuration.value,
      }),
    );
  }
  return Object.freeze({
    kind: 'edit',
    command: Object.freeze({
      type: 'compound',
      commands: Object.freeze([
        Object.freeze({ type: 'replace-notes', notes: Object.freeze(before) }),
        Object.freeze({ type: 'insert-notes', notes: Object.freeze(after) }),
      ]),
    }),
    after: Object.freeze({
      selection: Object.freeze([
        ...before.map(({ id }) => id),
        ...after.map(({ id }) => id),
      ]),
    }),
  });
}

function joinGroup(targets: readonly NoteEditTarget[]): Readonly<{
  replacements: readonly Note[];
  deleted: readonly NoteId[];
}> | null {
  const replacements: Note[] = [];
  const deleted: NoteId[] = [];
  const ordered = [...targets].sort(
    (left, right) => left.note.start - right.note.start,
  );
  let run: Note[] = [];
  let end = 0;
  const finishRun = (): boolean => {
    const first = run[0];
    if (first === undefined) return true;
    if (run.length > 1) {
      const duration = makeDuration(end - first.start);
      if (!duration.ok) return false;
      replacements.push(Object.freeze({ ...first, duration: duration.value }));
      deleted.push(...run.slice(1).map(({ id }) => id));
    }
    run = [];
    return true;
  };
  for (const { note } of ordered) {
    if (run.length === 0) {
      run = [note];
      end = note.start + note.duration;
    } else if (end >= note.start) {
      run.push(note);
      end = Math.max(end, note.start + note.duration);
    } else {
      if (!finishRun()) return null;
      run = [note];
      end = note.start + note.duration;
    }
  }
  if (!finishRun()) return null;

  return Object.freeze({
    replacements: Object.freeze(replacements),
    deleted: Object.freeze(deleted),
  });
}

export function joinNotes(
  targets: readonly NoteEditTarget[],
  context: NoteCommandContext,
): GestureCommit | null {
  if (targets.length < 2) return null;
  const groups = new Map<TrackId, Map<MidiNote, NoteEditTarget[]>>();
  for (const target of targets) {
    let pitchGroups = groups.get(target.note.trackId);
    if (pitchGroups === undefined) {
      pitchGroups = new Map();
      groups.set(target.note.trackId, pitchGroups);
    }
    const group = pitchGroups.get(target.midi);
    if (group === undefined) pitchGroups.set(target.midi, [target]);
    else group.push(target);
  }

  const replacements: Note[] = [];
  const deleted: NoteId[] = [];
  const groupedTargets = [...groups.values()].flatMap((pitchGroups) => [
    ...pitchGroups.values(),
  ]);
  for (const group of groupedTargets) {
    const result = joinGroup(group);
    if (result === null) return null;
    replacements.push(...result.replacements);
    deleted.push(...result.deleted);
  }

  const uniqueDeleted = uniqueIds(deleted);
  if (uniqueDeleted.length === 0) return null;
  const replacementById = new Map(
    replacements.map((note) => [note.id, note] as const),
  );
  const joined = targets
    .map(({ note }) => note)
    .filter(({ id }) => !uniqueDeleted.includes(id))
    .map((note) => replacementById.get(note.id) ?? note);
  const head = editHeadPatch(joined, context);
  if (head === null) return null;
  return Object.freeze({
    kind: 'edit',
    command: Object.freeze({
      type: 'compound',
      commands: Object.freeze([
        Object.freeze({
          type: 'replace-notes',
          notes: Object.freeze(replacements),
        }),
        Object.freeze({ type: 'delete-notes', ids: uniqueDeleted }),
      ]),
    }),
    after: Object.freeze({
      selection: Object.freeze(joined.map(({ id }) => id)),
      ...head,
    }),
  });
}

export function moveNotesToTrack(
  notes: readonly Note[],
  trackId: TrackId,
): GestureCommit | null {
  if (notes.length === 0 || notes.every((note) => note.trackId === trackId))
    return null;
  const results = notes.map((note) => Object.freeze({ ...note, trackId }));
  return Object.freeze({
    kind: 'edit',
    command: Object.freeze({
      type: 'replace-notes',
      notes: Object.freeze(results),
    }),
    after: Object.freeze({
      selection: Object.freeze(results.map(({ id }) => id)),
    }),
  });
}
