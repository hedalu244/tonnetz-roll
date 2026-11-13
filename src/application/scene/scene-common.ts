import type {
  LatticePitch,
  MidiNote,
  Note,
  NoteId,
  Project,
  ScaleDefinition,
} from '../../core/model';
import type { TimelineDefaults } from '../../core/timeline';
import { scaleAt } from '../../core/timeline';
import { pitchToMidi, scalePitchClasses } from '../../core/pitch';
import { isTrackShown } from '../editor';
import type { EditorSession } from '../editor';
import { resolveTrackColor } from '../config';
import type { ResolvedAppearance } from '../config';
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

export function getEligibleNotes(
  notes: readonly Note[],
  tracks: Project['tracks'],
  trackViews: EditorSession['trackViews'],
  editTrackId: EditorSession['editTrackId'],
  hiddenIds: readonly NoteId[],
): readonly Note[] {
  const hiddenNoteIds = new Set(hiddenIds);
  const tracksById = new Map(tracks.map((track) => [track.id, track]));
  const eligible = notes.filter((note) => {
    const track = tracksById.get(note.trackId);
    return (
      !hiddenNoteIds.has(note.id) &&
      track !== undefined &&
      isTrackShown({ trackViews, editTrackId }, track)
    );
  });
  return Object.freeze([
    ...eligible.filter((note) => note.trackId !== editTrackId),
    ...eligible.filter((note) => note.trackId === editTrackId),
  ]);
}

export function noteColor(
  project: Project,
  trackId: Note['trackId'],
  appearance: ResolvedAppearance,
) {
  const track = project.tracks.find((candidate) => candidate.id === trackId);
  if (track === undefined) return null;
  const resolved = resolveTrackColor(track, appearance.theme);
  return resolved.ok ? resolved.value : null;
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

export function scaleAtOrDefault(
  project: Project,
  tick: number,
  defaults: TimelineDefaults,
): ScaleDefinition {
  const result = scaleAt(project, tick, defaults);
  return result.ok ? result.value : defaults.scale;
}
