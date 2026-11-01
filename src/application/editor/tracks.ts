import type { NoteId, Project, Track, TrackId } from '../../core/model';
import { isPercussionTrack } from '../../core/model';
import type { EditorSession, TrackView } from './session';

export type { TrackView } from './session';

export const DEFAULT_TRACK_VIEW: TrackView = Object.freeze({
  visible: true,
  locked: true,
  muted: false,
  soloed: false,
});

export function trackViewOf(session: EditorSession, id: TrackId): TrackView {
  return session.trackViews[id] ?? DEFAULT_TRACK_VIEW;
}

export function isTrackShown(session: EditorSession, track: Track): boolean {
  return (
    !isPercussionTrack(track) &&
    (trackViewOf(session, track.id).visible || track.id === session.editTrackId)
  );
}

export function isTrackEditable(session: EditorSession, track: Track): boolean {
  return (
    isTrackShown(session, track) &&
    (!trackViewOf(session, track.id).locked || track.id === session.editTrackId)
  );
}

export function audibleTrackIds(
  project: Project,
  session: EditorSession,
): ReadonlySet<TrackId> {
  const tracks = project.tracks.filter((track) => !isPercussionTrack(track));
  const hasSolo = tracks.some((track) => trackViewOf(session, track.id).soloed);
  return new Set(
    tracks
      .filter((track) => {
        const view = trackViewOf(session, track.id);
        return !view.muted && (!hasSolo || view.soloed);
      })
      .map(({ id }) => id),
  );
}

export function editableSelection(
  project: Project,
  session: EditorSession,
  ids: readonly NoteId[],
): readonly NoteId[] {
  if (ids.length === 0) return Object.freeze([]);
  const notes = new Map(project.notes.map((note) => [note.id, note]));
  const tracks = new Map(project.tracks.map((track) => [track.id, track]));
  return Object.freeze(
    ids.filter((id) => {
      const note = notes.get(id);
      const track = note === undefined ? undefined : tracks.get(note.trackId);
      return track !== undefined && isTrackEditable(session, track);
    }),
  );
}

export type TrackRow = Readonly<{
  id: TrackId;
  name: string;
  colorIndex: number;
  percussion: boolean;
  editTarget: boolean;
  visible: boolean;
  locked: boolean;
  muted: boolean;
  soloed: boolean;
}>;

export function trackRows(
  project: Project,
  session: EditorSession,
): readonly TrackRow[] {
  return Object.freeze(
    project.tracks.map((track, colorIndex) => {
      const view = trackViewOf(session, track.id);
      return Object.freeze({
        id: track.id,
        name: track.name,
        colorIndex,
        percussion: isPercussionTrack(track),
        editTarget: track.id === session.editTrackId,
        visible: view.visible,
        locked: view.locked,
        muted: view.muted,
        soloed: view.soloed,
      });
    }),
  );
}
