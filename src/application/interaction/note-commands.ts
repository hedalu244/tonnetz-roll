import { sameNote } from '../../core/edit';
import type {
  LatticeCoord,
  MidiNote,
  Note,
  NoteId,
  Tick,
  TickDuration,
  TrackId,
} from '../../core/model';
import {
  makeDuration,
  makeTick,
  makeVelocity,
  VELOCITY_MAX,
  VELOCITY_MIN,
} from '../../core/model';
import type { GridMap } from '../../core/timeline';
import { gridShiftAtLeast, gridSteps } from '../../core/timeline';
import type { EditCommand } from '../../core/edit';
import type { EditSessionPatch, HeadAfterInsert } from '../editor';

export type NoteEditTarget = Readonly<{ note: Note; midi: MidiNote }>;

export type GestureCommit = Readonly<{
  command: EditCommand | null;
  after: EditSessionPatch;
}>;

export type NoteCommandContext = Readonly<{
  grid: GridMap;
  minDuration: TickDuration;
  headAfterInsert: HeadAfterInsert;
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

export function noteRangeHead(
  notes: readonly Note[],
  headAfterInsert: HeadAfterInsert,
): Tick | null {
  if (notes.length === 0) return null;
  return (
    headAfterInsert === 'drag-start'
      ? notes.reduce(
          (earliest, note) => Math.min(earliest, note.start),
          Infinity,
        )
      : notes.reduce(
          (latest, note) => Math.max(latest, note.start + note.duration),
          -Infinity,
        )
  ) as Tick;
}

function replaceCommit(
  notes: readonly Note[],
  context: NoteCommandContext,
): GestureCommit | null {
  const editHead = noteRangeHead(notes, context.headAfterInsert);
  if (editHead === null) return null;
  return Object.freeze({
    command: Object.freeze({
      type: 'replace-notes',
      notes: Object.freeze([...notes]),
    }),
    after: Object.freeze({
      selection: Object.freeze(notes.map(({ id }) => id)),
      editHead,
    }),
  });
}

function insertCommit(
  notes: readonly Note[],
  editHead: Tick,
): GestureCommit | null {
  if (notes.length === 0) return null;
  return Object.freeze({
    command: Object.freeze({
      type: 'insert-notes',
      notes: Object.freeze([...notes]),
    }),
    after: Object.freeze({ selection: 'affected', editHead }),
  });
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
    targets.some(({ midi }) => midi + semitones < 0 || midi + semitones > 127)
  ) {
    return null;
  }
  const notes = targets.map(({ note }) => addNoteOffset(note, offset, 0));
  if (notes.some((note) => note === null)) return null;
  const results = notes as Note[];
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
    command: Object.freeze({
      type: 'replace-notes',
      notes: Object.freeze(results),
    }),
    after: Object.freeze({
      selection: Object.freeze(results.map(({ id }) => id)),
    }),
  });
}

export function shiftNotes(
  notes: readonly Note[],
  direction: -1 | 1,
  context: NoteCommandContext,
): GestureCommit | null {
  if (notes.length === 0) return null;
  const earliest = notes.reduce(
    (start, note) => Math.min(start, note.start),
    Infinity,
  ) as Tick;
  const moved = gridSteps(context.grid, earliest, direction);
  if (moved === null) return null;
  const delta = moved - earliest;
  const results = notes.map((note) =>
    addNoteOffset(note, { u: 0, v: 0 }, delta),
  );
  if (results.some((note) => note === null)) return null;
  const shifted = results as Note[];
  if (shifted.every((note, index) => sameNote(note, notes[index]!)))
    return null;
  return replaceCommit(shifted, context);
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
  const minStart = notes.reduce(
    (start, note) => Math.min(start, note.start),
    Infinity,
  ) as Tick;
  const maxEnd = notes.reduce(
    (end, note) => Math.max(end, note.start + note.duration),
    -Infinity,
  );
  const delta = gridShiftAtLeast(context.grid, minStart, maxEnd - minStart);
  if (delta <= 0) return null;
  const copies = notes.map((note, index) => {
    const id = ids[index];
    const shifted = addNoteOffset(note, { u: 0, v: 0 }, delta);
    return id === undefined || shifted === null
      ? null
      : Object.freeze({ ...shifted, id });
  });
  if (copies.some((note) => note === null)) return null;
  const results = copies as Note[];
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
  const minStart = notes.reduce(
    (start, note) => Math.min(start, note.start),
    Infinity,
  );
  const delta = head - minStart;
  const pasted = notes.map((note, index) => {
    const id = ids[index];
    const shifted = addNoteOffset(note, { u: 0, v: 0 }, delta);
    return id === undefined || shifted === null
      ? null
      : Object.freeze({ ...shifted, id, trackId: trackIdFor(note) });
  });
  if (pasted.some((note) => note === null)) return null;
  const results = pasted as Note[];
  const editHead =
    context.headAfterInsert === 'drag-start'
      ? head
      : noteRangeHead(results, 'drag-end');
  return editHead === null ? null : insertCommit(results, editHead);
}
