import { VELOCITY_MAX } from '../../core/model';
import type { Note, Project, ScaleDefinition } from '../../core/model';
import { tickToX } from '../../core/geometry';
import type { Rect } from '../../core/geometry';
import type { EditorSession } from '../editor';
import type { AreaDisplay } from '../editor';
import { isTrackEditable } from '../editor';
import type { TimelineDefaults } from '../../core/timeline';
import type { ResolvedAppearance } from '../config';
import type {
  SceneInput,
  VelocityStem,
  VelocityValueLine,
  ViewGeometry,
} from './types';
import type { SceneStyleResolver } from './style-resolver';
import {
  pitchClass,
  midiForPitch,
  noteColor,
  scaleAtOrDefault,
} from './scene-common';

function velocityY(valueArea: Rect, velocity: number): number {
  return valueArea.y + valueArea.height * (1 - velocity / VELOCITY_MAX);
}

export function buildVelocityValueLines(
  valueArea: Rect,
  values: readonly number[],
): readonly VelocityValueLine[] {
  return Object.freeze(
    values.map((value) =>
      Object.freeze({ value, y: velocityY(valueArea, value) }),
    ),
  );
}

export function buildVelocityStems(
  project: Project,
  velocityLane: AreaDisplay,
  selection: EditorSession['selection'],
  velocityPreview: SceneInput['velocityPreview'],
  trackViews: EditorSession['trackViews'],
  editTrackId: EditorSession['editTrackId'],
  geometry: ViewGeometry,
  eligibleNotes: readonly Note[],
  midiReference: SceneInput['midiReference'],
  defaults: TimelineDefaults,
  appearance: ResolvedAppearance,
  pitchClassesForScale: (scale: ScaleDefinition) => ReadonlySet<number>,
  styles: SceneStyleResolver,
): Readonly<{
  stems: readonly VelocityStem[];
  area: Rect;
}> | null {
  if (velocityLane !== 'shown') return null;
  const area = geometry.layout.velocity;
  const valueArea = geometry.velocityValueArea;
  const selected = new Set(selection);
  const tracksById = new Map(project.tracks.map((track) => [track.id, track]));
  const stems = eligibleNotes.flatMap((note) => {
    const track = tracksById.get(note.trackId);
    if (track === undefined) return [];
    const x = tickToX(geometry.timeAxis, note.start);
    if (x < area.x || x > area.x + area.width) return [];
    const midi = midiForPitch(project.space, note.pitch, midiReference);
    if (midi === null) return [];
    const velocity = velocityPreview.get(note.id) ?? note.velocity;
    const midiPitchClass = pitchClass(midi);
    const scale = scaleAtOrDefault(project, note.start, defaults);
    const inScale = pitchClassesForScale(scale).has(midiPitchClass);
    const y = velocityY(valueArea, velocity);
    return [
      Object.freeze({
        id: note.id,
        x,
        y,
        style: styles.note({
          pitchClass: midiPitchClass,
          inScale,
          trackColor: noteColor(project, note.trackId, appearance),
          velocity,
          selected: false,
          preview: false,
        }),
        selected: selected.has(note.id),
        editable: isTrackEditable({ trackViews, editTrackId }, track),
        velocity,
        previewLabelPosition: velocityPreview.has(note.id)
          ? Object.freeze({ x: x + 4, y: Math.max(area.y + 11, y - 4) })
          : null,
      }),
    ];
  });
  return Object.freeze({ stems: Object.freeze(stems), area });
}
