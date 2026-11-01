import type { Note, NoteId, Project, Track, TrackId } from '../model';

export type EditCommand =
  | Readonly<{ type: 'insert-notes'; notes: readonly Note[] }>
  | Readonly<{ type: 'delete-notes'; ids: readonly NoteId[] }>
  | Readonly<{ type: 'replace-notes'; notes: readonly Note[] }>
  | Readonly<{
      type: 'set-tracks';
      tracks: readonly Track[];
      deletedIds: readonly TrackId[];
    }>;

export type EditResult = Readonly<{
  project: Project;
  changed: boolean;
  affectedIds: readonly NoteId[];
}>;

export type EditError =
  | Readonly<{
      code: 'UnknownNote' | 'DuplicateNoteId' | 'InvalidNote';
      noteId: NoteId;
      message: string;
    }>
  | Readonly<{
      code: 'InvalidTrack';
      message: string;
    }>;
