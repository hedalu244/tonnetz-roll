import type {
  MeterPoint,
  Note,
  NoteId,
  Project,
  ScalePoint,
  TempoPoint,
  Track,
  TrackId,
} from '../model';

type AtomicEditCommand =
  | Readonly<{ type: 'insert-notes'; notes: readonly Note[] }>
  | Readonly<{ type: 'delete-notes'; ids: readonly NoteId[] }>
  | Readonly<{ type: 'replace-notes'; notes: readonly Note[] }>
  | Readonly<{
      type: 'set-tracks';
      tracks: readonly Track[];
      deletedIds: readonly TrackId[];
    }>
  | Readonly<{ type: 'set-tempo-map'; tempoMap: readonly TempoPoint[] }>
  | Readonly<{ type: 'set-meter-map'; meterMap: readonly MeterPoint[] }>
  | Readonly<{ type: 'set-scale-map'; scaleMap: readonly ScalePoint[] }>;

export type EditCommand =
  | AtomicEditCommand
  | Readonly<{
      type: 'compound';
      commands: readonly AtomicEditCommand[];
    }>;

export type EditResult = Readonly<{
  project: Project;
  changed: boolean;
  affectedIds: readonly NoteId[];
}>;

export type EditError =
  | Readonly<{
      code: 'UnknownNote' | 'DuplicateNoteId' | 'InvalidNote';
      noteId: string;
      message: string;
    }>
  | Readonly<{
      code: 'InvalidTrack';
      message: string;
    }>
  | Readonly<{ code: 'InvalidTimeMap'; message: string }>
  | Readonly<{ code: 'NestedCompound'; message: string }>;
