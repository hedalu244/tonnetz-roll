import type {
  NoteId,
  OklchColor,
  Project,
  Track,
  TrackId,
  TrackView,
} from '../../core/model';
import { DEFAULT_TRACK_VIEW, isPercussionTrack } from '../../core/model';
import type { ResolvedAppearance } from '../config';
import { resolveTrackColor } from '../config';
import type { EditorSession } from './session';

export type { TrackView } from './session';
export { DEFAULT_TRACK_VIEW } from '../../core/model';

export function trackViewOf(
  session: Pick<EditorSession, 'trackViews'>,
  id: TrackId,
): TrackView {
  return session.trackViews[id] ?? DEFAULT_TRACK_VIEW;
}

export function isTrackShown(
  session: Pick<EditorSession, 'trackViews' | 'editTrackId'>,
  track: Track,
): boolean {
  return (
    !isPercussionTrack(track) &&
    (trackViewOf(session, track.id).visible || track.id === session.editTrackId)
  );
}

export function isTrackEditable(
  session: Pick<EditorSession, 'trackViews' | 'editTrackId'>,
  track: Track,
): boolean {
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
  midiChannel: number;
  colorIndex: number;
  color: OklchColor | null;
  resolvedColor: OklchColor;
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
  theme: ResolvedAppearance['theme'],
): readonly TrackRow[] {
  return Object.freeze(
    project.tracks.map((track) => {
      const view = trackViewOf(session, track.id);
      const resolved = resolveTrackColor(track, theme);
      return Object.freeze({
        id: track.id,
        name: track.name,
        midiChannel: track.midiChannel,
        colorIndex: track.colorIndex,
        color: track.color,
        resolvedColor: resolved.ok
          ? resolved.value
          : (track.color ?? theme.trackPalette[0]!),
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

export function validEditTrackId(project: Project, current: TrackId): TrackId {
  const currentTrack = project.tracks.find((track) => track.id === current);
  if (currentTrack !== undefined && !isPercussionTrack(currentTrack))
    return currentTrack.id;
  return (
    project.tracks.find((track) => !isPercussionTrack(track))?.id ??
    project.tracks[0]?.id ??
    current
  );
}
