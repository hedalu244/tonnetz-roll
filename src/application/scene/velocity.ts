import { VELOCITY_MAX } from '../../core/model';
import type { Note, Project } from '../../core/model';
import { tickToX } from '../../core/geometry';
import type { Rect, TimeAxis } from '../../core/geometry';
import { resolvePitch } from '../../core/pitch';
import type { PitchSystem } from '../../core/pitch';
import type { EditorSession } from '../editor';
import type { AreaDisplay } from '../editor';
import { isTrackEditable, scaleAtOrDefault } from '../editor';
import type { TimelineDefaults } from '../../core/timeline';
import type { SceneInput, VelocityStem, VelocityValueLine } from './types';
import type { SceneStyleResolver } from './style-resolver';
import { noteColor, stepInfo } from './scene-common';

function velocityY(valueArea: Rect, velocity: number): number {
  return valueArea.y + valueArea.height * (1 - velocity / VELOCITY_MAX);
}

export type VelocityValueLinesInput = Readonly<{
  valueArea: Rect;
  values: readonly number[];
}>;

export function buildVelocityValueLines(
  input: VelocityValueLinesInput,
): readonly VelocityValueLine[] {
  return Object.freeze(
    input.values.map((value) =>
      Object.freeze({ value, y: velocityY(input.valueArea, value) }),
    ),
  );
}

export type VelocityStemsInput = Readonly<{
  tracks: Project['tracks'];
  space: Project['space'];
  scaleMap: Project['scaleMap'];
  velocityLane: AreaDisplay;
  selection: EditorSession['selection'];
  velocityPreview: SceneInput['velocityPreview'];
  trackViews: EditorSession['trackViews'];
  editTrackId: EditorSession['editTrackId'];
  velocityArea: Rect;
  valueArea: Rect;
  timeAxis: TimeAxis;
  eligibleNotes: readonly Note[];
  pitchSystem: PitchSystem;
  defaults: TimelineDefaults;
  styles: SceneStyleResolver;
}>;

export function buildVelocityStems(input: VelocityStemsInput): Readonly<{
  stems: readonly VelocityStem[];
  area: Rect;
}> | null {
  if (input.velocityLane !== 'shown') return null;
  const area = input.velocityArea;
  const selected = new Set(input.selection);
  const tracksById = new Map(input.tracks.map((track) => [track.id, track]));
  const stems = input.eligibleNotes.flatMap((note) => {
    const track = tracksById.get(note.trackId);
    if (track === undefined) return [];
    const x = tickToX(input.timeAxis, note.start);
    if (x < area.x || x > area.x + area.width) return [];
    const resolved = resolvePitch(input.space, note.pitch);
    const step = resolved.ok ? resolved.value.stepFromOrigin : null;
    if (step === null) return [];
    const velocity = input.velocityPreview.get(note.id) ?? note.velocity;
    const scale = scaleAtOrDefault(input, note.start, input.defaults);
    const info = stepInfo(input.pitchSystem, step, scale);
    if (info === null) return [];
    const y = velocityY(input.valueArea, velocity);
    return [
      Object.freeze({
        id: note.id,
        x,
        y,
        style: input.styles.note({
          colorIndex: info.colorIndex,
          inScale: info.inScale,
          trackColor: noteColor({ tracks: input.tracks }, note.trackId),
          velocity,
          selected: false,
          preview: false,
        }),
        selected: selected.has(note.id),
        editable: isTrackEditable(
          { trackViews: input.trackViews, editTrackId: input.editTrackId },
          track,
        ),
        velocity,
        previewLabelPosition: input.velocityPreview.has(note.id)
          ? Object.freeze({ x: x + 4, y: Math.max(area.y + 11, y - 4) })
          : null,
      }),
    ];
  });
  return Object.freeze({ stems: Object.freeze(stems), area });
}
