import type {
  LatticePitch,
  MidiNote,
  Note,
  NoteId,
  Project,
  ScaleDefinition,
} from '../../core/model';
import { pitchToMidi, scalePitchClasses } from '../../core/pitch';
import { isTrackShown } from '../editor';
import type { EditorSession } from '../editor';
import type { SceneInput } from './types';

const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);
export function pitchClass(midi: number): number {
  return ((midi % 12) + 12) % 12;
}

export function isBlackKey(midi: number): boolean {
  return BLACK_PITCH_CLASSES.has(pitchClass(midi));
}

export function midiForPitch(
  space: Project['space'],
  pitch: LatticePitch,
  reference: SceneInput['midiReference'],
): MidiNote | null {
  const result = pitchToMidi(space, pitch, reference);
  return result.ok ? result.value : null;
}

export type EligibleNotesInput = Readonly<{
  notes: readonly Note[];
  tracks: Project['tracks'];
  trackViews: EditorSession['trackViews'];
  editTrackId: EditorSession['editTrackId'];
  hiddenNoteIds: readonly NoteId[];
}>;

export function getEligibleNotes(input: EligibleNotesInput): readonly Note[] {
  const hiddenNoteIds = new Set(input.hiddenNoteIds);
  const tracksById = new Map(input.tracks.map((track) => [track.id, track]));
  const eligible = input.notes.filter((note) => {
    const track = tracksById.get(note.trackId);
    return (
      !hiddenNoteIds.has(note.id) &&
      track !== undefined &&
      isTrackShown(
        { trackViews: input.trackViews, editTrackId: input.editTrackId },
        track,
      )
    );
  });
  return Object.freeze([
    ...eligible.filter((note) => note.trackId !== input.editTrackId),
    ...eligible.filter((note) => note.trackId === input.editTrackId),
  ]);
}

export function noteColor(
  project: Pick<Project, 'tracks'>,
  trackId: Note['trackId'],
) {
  const track = project.tracks.find((candidate) => candidate.id === trackId);
  return track?.color ?? null;
}

export function scaleClassLookup(): (
  scale: ScaleDefinition,
) => ReadonlySet<number> {
  const byFifths = new Map<number, ReadonlySet<number>>();
  return (scale) => {
    const cached = byFifths.get(scale.fifths);
    if (cached !== undefined) return cached;
    const result = scalePitchClasses(scale);
    const pitchClasses = new Set<number>(result.ok ? result.value : []);
    byFifths.set(scale.fifths, pitchClasses);
    return pitchClasses;
  };
}
