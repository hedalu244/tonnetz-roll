import type {
  Note,
  NoteId,
  Project,
  TickDuration,
  Velocity,
} from '../core/model';
import type { GestureState } from '../application/interaction';
import type { MousePreferences } from '../application/config';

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

export function rememberGestureCommit(
  memory: InputMemory,
  previous: GestureState,
  before: Project,
  after: Project,
  startedWithMouse: MousePreferences | null,
): void {
  if (previous.status !== 'active') return;
  if (previous.kind === 'input') {
    const added = notesAddedByCommit(before, after);
    const note = added.find(({ id }) => id === previous.context.noteId);
    if (note !== undefined) rememberNote(memory, note);
    return;
  }
  if (previous.kind === 'note-edit') {
    if (
      (previous.context.kind === 'resize-start' ||
        previous.context.kind === 'resize-end') &&
      startedWithMouse !== null &&
      startedWithMouse.editing.clickLength.kind === 'remember' &&
      startedWithMouse.editing.clickLength.from !== 'input'
    ) {
      const note = noteChangedByCommit(
        before,
        after,
        previous.context.grabbedId,
        'duration',
      );
      if (note !== null) memory.length = note.duration;
    }
    return;
  }
  if (previous.kind === 'velocity-edit') {
    const note = noteChangedByCommit(
      before,
      after,
      previous.context.grabbedId,
      'velocity',
    );
    if (note !== null) memory.velocity = note.velocity;
  }
}
