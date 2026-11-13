import { VELOCITY_MAX } from '../../core/model';
import type { Project, ScaleDefinition } from '../../core/model';
import type { Rect } from '../../core/geometry';
import type { EditorSession } from '../editor';
import type { TimelineDefaults } from '../../core/timeline';
import type { ResolvedAppearance } from '../config';
import type {
  SceneInput,
  SceneNoteRect,
  VelocityStem,
  ViewGeometry,
} from './types';
import type { SceneStyleResolver } from './style-resolver';
import { pitchClass, noteColor, scaleAtOrDefault } from './scene-common';

export function buildVelocityStems(
  project: Project,
  velocityLaneVisible: boolean,
  selection: EditorSession['selection'],
  velocityPreview: SceneInput['velocityPreview'],
  geometry: ViewGeometry,
  notes: readonly SceneNoteRect[],
  defaults: TimelineDefaults,
  appearance: ResolvedAppearance,
  pitchClassesForScale: (scale: ScaleDefinition) => ReadonlySet<number>,
  styles: SceneStyleResolver,
): Readonly<{ stems: readonly VelocityStem[]; area: Rect }> | null {
  if (!velocityLaneVisible) return null;
  const area = geometry.layout.velocity;
  const selected = new Set(selection);
  const byId = new Map(project.notes.map((note) => [note.id, note]));
  const tracksById = new Map(project.tracks.map((track) => [track.id, track]));
  const stems = notes.flatMap((note) => {
    if (note.rect.x < area.x || note.rect.x > area.x + area.width) return [];
    const source = byId.get(note.id);
    if (source === undefined) return [];
    const track = tracksById.get(source.trackId);
    if (track === undefined) return [];
    const velocity = velocityPreview.get(note.id) ?? source.velocity;
    const midiPitchClass = pitchClass(note.midi);
    const scale = scaleAtOrDefault(project, source.start, defaults);
    const inScale = pitchClassesForScale(scale).has(midiPitchClass);
    const x = note.rect.x;
    const y = area.y + area.height * (1 - velocity / VELOCITY_MAX);
    return [
      Object.freeze({
        id: note.id,
        x,
        y,
        style: styles.note({
          pitchClass: midiPitchClass,
          inScale,
          trackColor: noteColor(project, source.trackId, appearance),
          velocity,
          selected: false,
          preview: false,
        }),
        selected: selected.has(note.id),
        editable: note.editable,
        velocity,
        previewLabelPosition: velocityPreview.has(note.id)
          ? Object.freeze({ x: x + 4, y: Math.max(area.y + 11, y - 4) })
          : null,
      }),
    ];
  });
  return Object.freeze({ stems: Object.freeze(stems), area });
}
