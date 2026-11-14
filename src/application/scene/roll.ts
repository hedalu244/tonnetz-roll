import type {
  MidiNote,
  Note,
  NoteId,
  Project,
  ScaleDefinition,
  Tick,
} from '../../core/model';
import type { ScaleSegment, TimelineDefaults } from '../../core/timeline';
import {
  barBeatAt,
  gridLinesIn,
  gridMap,
  longestBarTicks,
  meterLengths,
  scaleSegments,
  timeGridLines,
} from '../../core/timeline';
import type { EditorSession } from '../editor';
import { log2HzToY, tickToX } from '../../core/geometry';
import type { Rect } from '../../core/geometry';
import { resolvePitch } from '../../core/pitch';
import { isTrackEditable } from '../editor';
import type { NoteStyleInput, ResolvedAppearance, ViewConfig } from '../config';
import type {
  SceneGridLine,
  SceneInput,
  SceneColorSegment,
  SceneNoteRect,
  ScenePreview,
  ScenePreviewLabel,
  ViewGeometry,
} from './types';
import type { SceneStyleResolver } from './style-resolver';
import { pitchClass, midiForPitch, noteColor } from './scene-common';
import {
  finitePositive,
  finiteNonNegative,
  intersecting,
  buildViewGeometry,
} from './geometry';
import { noteName, readableLength, timeLabel } from './labels';

function minimumVisibleSpacing(
  ppq: Project['ppq'],
  meterMap: Project['meterMap'],
  fromTick: number,
  toTick: number,
  type: 'bar' | 'beat',
): number {
  let minimum = Number.POSITIVE_INFINITY;
  for (let index = 0; index < meterMap.length; index += 1) {
    const meter = meterMap[index];
    if (meter === undefined) continue;
    const next = meterMap[index + 1];
    const segmentEnd = next?.at ?? Number.POSITIVE_INFINITY;
    if (segmentEnd <= fromTick || meter.at >= toTick) continue;
    const lengths = meterLengths(ppq, meter);
    const spacing = type === 'beat' ? lengths.beatTicks : lengths.barTicks;
    minimum = Math.min(minimum, spacing);
  }
  return minimum;
}

export function buildGridLines(
  project: Project,
  gridSpec: EditorSession['grid'],
  view: ViewConfig,
  geometry: ViewGeometry,
  defaults: TimelineDefaults,
  meterMap: Project['meterMap'],
): readonly SceneGridLine[] {
  const area = geometry.layout.roll;
  if (area.width <= 0) return [];
  const { timeAxis } = geometry;
  const fromTick = Math.max(0, timeAxis.originTick);
  const toTick = fromTick + area.width / timeAxis.pixelsPerTick;
  const minSpacing = finiteNonNegative(view.minGridLineSpacingPx);
  const barSpacing =
    minimumVisibleSpacing(project.ppq, meterMap, fromTick, toTick, 'bar') *
    timeAxis.pixelsPerTick;
  const beatSpacing =
    minimumVisibleSpacing(project.ppq, meterMap, fromTick, toTick, 'beat') *
    timeAxis.pixelsPerTick;
  const meterLength = longestBarTicks(project.ppq, meterMap);
  const gridStart = Math.max(0, fromTick - meterLength);
  const candidates = timeGridLines(project, gridStart, toTick, defaults).filter(
    ({ tick }) => {
      const x = tickToX(timeAxis, tick as Tick);
      return x >= area.x && x < area.x + area.width;
    },
  );
  const lines: SceneGridLine[] = [];
  for (const line of candidates) {
    const spacing = line.kind === 'bar' ? barSpacing : beatSpacing;
    if (spacing < minSpacing) continue;
    lines.push(
      Object.freeze({
        tick: line.tick,
        x: tickToX(timeAxis, line.tick as Tick),
        kind: line.kind,
        bar: line.bar,
        beat: line.beat,
      }),
    );
  }

  const grid = gridMap(project, gridSpec, defaults);
  if (grid.cell * timeAxis.pixelsPerTick >= minSpacing) {
    for (const tick of gridLinesIn(grid, fromTick, toTick)) {
      const x = tickToX(timeAxis, tick);
      if (x < area.x || x >= area.x + area.width) continue;
      lines.push(
        Object.freeze({
          tick,
          x,
          kind: 'grid',
          bar: null,
          beat: null,
        }),
      );
    }
  }
  return Object.freeze(
    lines.sort(
      (left, right) =>
        left.tick - right.tick || left.kind.localeCompare(right.kind),
    ),
  );
}

function buildColorSegments(
  project: Project,
  from: Tick,
  to: Tick,
  rect: Rect,
  timeAxis: ViewGeometry['timeAxis'],
  midi: MidiNote,
  trackColor: NoteStyleInput['trackColor'],
  velocity: Note['velocity'],
  selected: boolean,
  preview: boolean,
  visibleStart: number,
  visibleEnd: number,
  defaults: TimelineDefaults,
  pitchClassesForScale: (scale: ScaleDefinition) => ReadonlySet<number>,
  styles: SceneStyleResolver,
): readonly SceneColorSegment[] {
  const result = scaleSegments(project, from, to, defaults);
  const segments: readonly ScaleSegment[] = result.ok
    ? result.value
    : Object.freeze([Object.freeze({ from, to, scale: defaults.scale })]);
  const pc = pitchClass(midi);
  const output = segments.flatMap((segment) => {
    if (segment.from >= visibleEnd || segment.to <= visibleStart) return [];
    const inScale = pitchClassesForScale(segment.scale).has(pc);
    const style = styles.note({
      pitchClass: pc,
      inScale,
      trackColor,
      velocity,
      selected,
      preview,
    });
    return [
      Object.freeze({
        from: segment.from,
        to: segment.to,
        rect: Object.freeze({
          x: tickToX(timeAxis, segment.from),
          y: rect.y,
          width: Number(segment.to - segment.from) * timeAxis.pixelsPerTick,
          height: rect.height,
        }),
        style,
      }),
    ];
  });
  return Object.freeze(output);
}

export function buildBaseSceneNotes(
  project: Project,
  selection: EditorSession['selection'],
  trackViews: EditorSession['trackViews'],
  editTrackId: EditorSession['editTrackId'],
  geometry: ViewGeometry,
  pitchRowHeight: number,
  eligibleNotes: readonly Note[],
  midiReference: SceneInput['midiReference'],
  defaults: TimelineDefaults,
  appearance: ResolvedAppearance,
  pitchClassesForScale: (scale: ScaleDefinition) => ReadonlySet<number>,
  styles: SceneStyleResolver,
): readonly SceneNoteRect[] {
  const area = geometry.layout.roll;
  if (area.width <= 0 || area.height <= 0) return [];
  const { timeAxis } = geometry;
  const visibleStart = Math.max(0, timeAxis.originTick);
  const visibleEnd = visibleStart + area.width / timeAxis.pixelsPerTick;
  const selected = new Set(selection);
  const tracksById = new Map(project.tracks.map((track) => [track.id, track]));
  const notes: SceneNoteRect[] = [];

  for (const note of eligibleNotes) {
    const track = tracksById.get(note.trackId);
    if (track === undefined) continue;
    const endTick = (note.start + note.duration) as Tick;
    if (note.start >= visibleEnd || endTick <= visibleStart) continue;
    const midi = midiForPitch(project.space, note.pitch, midiReference);
    const rect = noteRect(project.space, geometry, note, pitchRowHeight);
    if (midi === null || rect === null) continue;
    if (!intersecting(rect, area)) continue;
    const position = barBeatAt(project, note.start, defaults);
    const label = `${noteName(midi)}、${position.bar}.${position.beat}、${readableLength(note.duration, project.ppq)}`;
    const colorSegments = buildColorSegments(
      project,
      note.start,
      endTick,
      rect,
      geometry.timeAxis,
      midi,
      noteColor(project, note.trackId, appearance),
      note.velocity,
      selected.has(note.id),
      false,
      visibleStart,
      visibleEnd,
      defaults,
      pitchClassesForScale,
      styles,
    );
    const outline =
      colorSegments[0]?.style.outline ?? appearance.theme.colors.text;
    notes.push(
      Object.freeze({
        id: note.id,
        midi,
        rect,
        colorSegments,
        outline,
        selected: selected.has(note.id),
        active: false,
        editable: isTrackEditable({ trackViews, editTrackId }, track),
        label,
      }),
    );
  }
  return Object.freeze(notes);
}

function noteRect(
  space: Project['space'],
  geometry: ViewGeometry,
  note: Note,
  pitchRowHeight: number,
): Rect | null {
  const resolved = resolvePitch(space, note.pitch);
  if (!resolved.ok) return null;
  const centerY = log2HzToY(geometry.pitchAxis, resolved.value.log2Hz);
  const noteHeight = finitePositive(pitchRowHeight, 1);
  return Object.freeze({
    x: tickToX(geometry.timeAxis, note.start),
    y: centerY - noteHeight / 2,
    width: note.duration * geometry.timeAxis.pixelsPerTick,
    height: noteHeight,
  });
}

export function editableNoteRects(
  input: Pick<
    SceneInput,
    | 'project'
    | 'session'
    | 'view'
    | 'noteEditing'
    | 'midiReference'
    | 'size'
    | 'layoutPreferences'
  >,
): readonly Readonly<{ id: NoteId; rect: Rect }>[] {
  const geometry = buildViewGeometry(
    input.project,
    input.session,
    input.view,
    input.noteEditing,
    input.size,
    input.layoutPreferences,
    input.midiReference,
  );
  return Object.freeze(
    input.project.notes.flatMap((note) => {
      const track = input.project.tracks.find(({ id }) => id === note.trackId);
      if (track === undefined || !isTrackEditable(input.session, track))
        return [];
      const rect = noteRect(
        input.project.space,
        geometry,
        note,
        input.session.viewport.pitchRowHeight,
      );
      return rect === null ? [] : [Object.freeze({ id: note.id, rect })];
    }),
  );
}

function buildPreviewLabel(
  sourcePoint: SceneInput['previews'][number]['sourcePoint'],
  lengthLabel: string,
  endLabel: string,
  valid: boolean,
  geometry: ViewGeometry,
): ScenePreviewLabel | null {
  if (sourcePoint === null) return null;
  const sceneWidth = geometry.layout.roll.x + geometry.layout.roll.width;
  const sceneHeight = geometry.layout.roll.y + geometry.layout.roll.height;
  const labelWidth = (lengthLabel.length + endLabel.length + 3) * 8;
  const tonnetzArea = geometry.layout.tonnetz;
  const leftOfSourceX = sourcePoint.x - labelWidth - 8;
  const sourceIsInTonnetz =
    sourcePoint.x >= tonnetzArea.x &&
    sourcePoint.x <= tonnetzArea.x + tonnetzArea.width;
  const preferredX =
    sourceIsInTonnetz && leftOfSourceX >= tonnetzArea.x + 4
      ? leftOfSourceX
      : sourcePoint.x + 8;
  const candidateX =
    preferredX + labelWidth <= sceneWidth - 4
      ? preferredX
      : sourcePoint.x - labelWidth - 8;
  const labelX = Math.min(
    Math.max(4, candidateX),
    Math.max(4, sceneWidth - labelWidth - 4),
  );
  const labelY = Math.min(
    Math.max(12, sourcePoint.y - 34),
    Math.max(12, sceneHeight - 4),
  );
  return Object.freeze({
    position: Object.freeze({ x: labelX, y: labelY }),
    lengthLabel,
    endLabel,
    valid,
  });
}

export function buildPreview(
  input: SceneInput,
  geometry: ViewGeometry,
  preview: SceneInput['previews'][number],
  pitchClassesForScale: (scale: ScaleDefinition) => ReadonlySet<number>,
  styles: SceneStyleResolver,
): Readonly<{ preview: ScenePreview; label: ScenePreviewLabel | null }> | null {
  const midi = midiForPitch(
    input.project.space,
    preview.pitch,
    input.midiReference,
  );
  const resolved = resolvePitch(input.project.space, preview.pitch);
  const centerY = resolved.ok
    ? log2HzToY(geometry.pitchAxis, resolved.value.log2Hz)
    : geometry.layout.roll.y;
  const valid = midi !== null && preview.duration !== null;
  const duration = preview.duration;
  const endpointTick =
    duration === null
      ? preview.start
      : preview.direction === 'forward'
        ? preview.start + duration
        : preview.start;
  const lengthLabel =
    valid && duration !== null
      ? readableLength(duration, input.project.ppq)
      : '作成できません';
  const endLabel = valid
    ? `${preview.direction === 'forward' ? '終端' : '開始'} ${timeLabel(input.project, endpointTick, input.timelineDefaults)}`
    : '作成できません';
  const sourcePoint = preview.sourcePoint;
  const label = buildPreviewLabel(
    sourcePoint,
    lengthLabel,
    endLabel,
    valid,
    geometry,
  );
  const rect = Object.freeze({
    x: tickToX(geometry.timeAxis, preview.start),
    y: centerY - finitePositive(input.session.viewport.pitchRowHeight, 1) / 2,
    width:
      valid && duration !== null
        ? duration * geometry.timeAxis.pixelsPerTick
        : 0,
    height: finitePositive(input.session.viewport.pitchRowHeight, 1),
  });
  const roll = geometry.layout.roll;
  const visible =
    rect.y < roll.y + roll.height &&
    rect.y + rect.height > roll.y &&
    (rect.width === 0
      ? rect.x >= roll.x && rect.x <= roll.x + roll.width
      : intersecting(rect, roll));
  if (!visible) return null;
  const visibleStart = Math.max(0, geometry.timeAxis.originTick);
  const visibleEnd =
    visibleStart + roll.width / geometry.timeAxis.pixelsPerTick;
  const colorSegments =
    valid && duration !== null && midi !== null
      ? buildColorSegments(
          input.project,
          preview.start,
          (preview.start + duration) as Tick,
          rect,
          geometry.timeAxis,
          midi,
          noteColor(input.project, preview.trackId, input.appearance),
          preview.velocity,
          false,
          true,
          visibleStart,
          visibleEnd,
          input.timelineDefaults,
          pitchClassesForScale,
          styles,
        )
      : Object.freeze([]);
  return Object.freeze({
    preview: Object.freeze({
      trackId: preview.trackId,
      pitch: preview.pitch,
      midi,
      rect,
      colorSegments,
      valid,
    }),
    label,
  });
}
