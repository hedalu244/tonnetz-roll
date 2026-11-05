import type {
  Note,
  NoteId,
  Project,
  TickDuration,
  Velocity,
} from '../core/model';

export type InputMemory = {
  length: TickDuration | null;
  velocity: Velocity | null;
};

export function createInputMemory(): InputMemory {
  return { length: null, velocity: null };
}

export function resetInputMemory(memory: InputMemory): void {
  memory.length = null;
  memory.velocity = null;
}

export function notesAddedByCommit(
  before: Project,
  after: Project,
): readonly Note[] {
  const previousIds = new Set(before.notes.map(({ id }) => id));
  return after.notes.filter(({ id }) => !previousIds.has(id));
}

export function noteChangedByCommit(
  before: Project,
  after: Project,
  id: NoteId,
  field: 'duration' | 'velocity',
): Note | null {
  const previous = before.notes.find((note) => note.id === id);
  const updated = after.notes.find((note) => note.id === id);
  if (previous === undefined || updated === undefined) return null;
  return previous[field] === updated[field] ? null : updated;
}

export function rememberNote(memory: InputMemory, note: Note): void {
  memory.length = note.duration;
  memory.velocity = note.velocity;
}
