import type {
  LatticePitch,
  MidiNote,
  Note,
  NoteId,
  Project,
  ScaleDefinition,
} from '../../core/model';
import { describeStep, pitchToMidi } from '../../core/pitch';
import type { PitchSystem, StepInfo } from '../../core/pitch';
import { isTrackShown } from '../editor';
import type { EditorSession } from '../editor';
import type { SceneInput } from './types';

export function midiForPitch(
  space: Project['space'],
  pitch: LatticePitch,
  reference: SceneInput['midiReference'],
): MidiNote | null {
  const result = pitchToMidi(space, pitch, reference);
  return result.ok ? result.value : null;
}

export function stepInfo(
  system: PitchSystem,
  step: number,
  scale: ScaleDefinition | null = null,
): StepInfo | null {
  const result = describeStep(system, step, scale);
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
