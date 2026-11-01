import { makeNote, ok, err } from '../model';
import type { Note, NoteId, NoteInput, Project, Result } from '../model';
import type { EditCommand, EditError, EditResult } from './types';

function error(
  code: EditError['code'],
  noteId: NoteId,
  message: string,
): EditError {
  return Object.freeze({ code, noteId, message });
}

function readNoteId(note: unknown): NoteId {
  if (typeof note === 'object' && note !== null && 'id' in note) {
    const id = note.id;
    if (typeof id === 'string') return id as NoteId;
  }
  return '' as NoteId;
}

function sameContent(left: Note, right: Note): boolean {
  return (
    left.trackId === right.trackId &&
    left.pitch.basisId === right.pitch.basisId &&
    left.pitch.coord.u === right.pitch.coord.u &&
    left.pitch.coord.v === right.pitch.coord.v &&
    left.start === right.start &&
    left.duration === right.duration &&
    left.velocity === right.velocity
  );
}

export function sameNote(left: Note, right: Note): boolean {
  return left.id === right.id && sameContent(left, right);
}

function unique(ids: readonly NoteId[]): readonly NoteId[] {
  return Object.freeze([...new Set(ids)]);
}

function validateNote(
  note: Note,
  project: Project,
):
  | Readonly<{ ok: true; note: Note }>
  | Readonly<{
      ok: false;
      error: EditError;
    }> {
  const result = makeNote(note as NoteInput, project);
  if (result.ok) return Object.freeze({ ok: true, note: result.value });
  return Object.freeze({
    ok: false,
    error: error('InvalidNote', readNoteId(note), result.error.message),
  });
}

function applyInsert(
  project: Project,
  notes: readonly Note[],
): Result<EditResult, EditError> {
  const seenIds = new Set<NoteId>();
  const existingIds = new Set(project.notes.map(({ id }) => id));
  const allNotes = [...project.notes];
  const affectedIds: NoteId[] = [];
  const inserted: Note[] = [];

  for (const note of notes) {
    const noteId = readNoteId(note);
    if (existingIds.has(noteId) || seenIds.has(noteId)) {
      return err(
        error(
          'DuplicateNoteId',
          noteId,
          'note ID は既存のノートと重複しています。',
        ),
      );
    }
    seenIds.add(noteId);

    const validated = validateNote(note, project);
    if (!validated.ok) return err(validated.error);

    const duplicate = allNotes.find((candidate) =>
      sameContent(candidate, validated.note),
    );
    if (duplicate !== undefined) {
      affectedIds.push(duplicate.id);
      continue;
    }

    inserted.push(validated.note);
    allNotes.push(validated.note);
    affectedIds.push(validated.note.id);
  }

  if (inserted.length === 0) {
    return ok({
      project,
      changed: false,
      affectedIds: unique(affectedIds),
    });
  }

  return ok({
    project: { ...project, notes: [...project.notes, ...inserted] },
    changed: true,
    affectedIds: unique(affectedIds),
  });
}

function applyDelete(
  project: Project,
  ids: readonly NoteId[],
): Result<EditResult, EditError> {
  const affectedIds = unique(ids);
  const existingIds = new Set(project.notes.map(({ id }) => id));
  const missingId = affectedIds.find((id) => !existingIds.has(id));
  if (missingId !== undefined) {
    return err(
      error('UnknownNote', missingId, '削除対象のノートがありません。'),
    );
  }
  if (affectedIds.length === 0) {
    return ok({ project, changed: false, affectedIds });
  }

  const deletedIds = new Set(affectedIds);
  return ok({
    project: {
      ...project,
      notes: project.notes.filter(({ id }) => !deletedIds.has(id)),
    },
    changed: true,
    affectedIds,
  });
}

function applyReplace(
  project: Project,
  notes: readonly Note[],
): Result<EditResult, EditError> {
  const existingById = new Map(project.notes.map((note) => [note.id, note]));
  const replacements = new Map<NoteId, Note>();
  const affectedIds: NoteId[] = [];

  for (const note of notes) {
    const noteId = readNoteId(note);
    if (replacements.has(noteId)) {
      return err(
        error(
          'DuplicateNoteId',
          noteId,
          '置換対象の note ID が重複しています。',
        ),
      );
    }
    if (!existingById.has(noteId)) {
      return err(
        error('UnknownNote', noteId, '置換対象のノートがありません。'),
      );
    }

    const validated = validateNote(note, project);
    if (!validated.ok) return err(validated.error);
    replacements.set(noteId, validated.note);
    affectedIds.push(noteId);
  }

  const changed = project.notes.some((current) => {
    const replacement = replacements.get(current.id);
    return replacement !== undefined && !sameNote(current, replacement);
  });
  if (!changed) {
    return ok({ project, changed: false, affectedIds: unique(affectedIds) });
  }

  return ok({
    project: {
      ...project,
      notes: project.notes.map(
        (current) => replacements.get(current.id) ?? current,
      ),
    },
    changed: true,
    affectedIds: unique(affectedIds),
  });
}

export function applyEdit(
  project: Project,
  command: EditCommand,
): Result<EditResult, EditError> {
  switch (command.type) {
    case 'insert-notes':
      return applyInsert(project, command.notes);
    case 'delete-notes':
      return applyDelete(project, command.ids);
    case 'replace-notes':
      return applyReplace(project, command.notes);
  }
}
