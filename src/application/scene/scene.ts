import {
  GM_PERCUSSION_CHANNEL,
  MIDI_NOTE_MAX,
  type LatticeCoord,
  type LatticePitch,
  type MidiNote,
  type Note,
  type NoteId,
  type Project,
  type Tick,
} from '../../core/model';
import {
  activeNotesAt,
  barBeatAt,
  createActiveNoteIndex,
  effectiveMeterMap,
  gridLinesIn,
  gridMap,
  timeGridLines,
} from '../../core/timeline';
import {
  buildTonnetzTransform,
  coordToPoint,
  log2HzToY,
  pointToLattice,
  tickToX,
  type Point,
  type Rect,
  type TonnetzTransform,
} from '../../core/geometry';
import { pitchToMidi, resolvePitch } from '../../core/pitch';
import type { EditorSession } from '../editor';
import type { TimelineDefaults } from '../../core/timeline';
import type { ViewConfig } from '../config';
import {
  editorAreaLayout,
  isTrackEditable,
  isTrackShown,
  scrollExtents,
} from '../editor';
import type {
  EditorArea,
  EditorScene,
  PitchBand,
  PitchRow,
  Hit,
  KeyboardKey,
  RulerBar,
  RulerMark,
  SceneGlow,
  SceneTint,
  SceneGridLine,
  SceneInput,
  SceneNoteRect,
  ScenePreview,
  ScenePreviewLabel,
  TonnetzEdge,
  TonnetzEdgeKind,
  TonnetzMetrics,
  TonnetzNode,
  VelocityStem,
  ViewGeometry,
} from './types';

export { GM_PERCUSSION_CHANNEL };

const NOTE_NAMES = Object.freeze([
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
]);
const BLACK_PITCH_CLASSES = new Set([1, 3, 6, 8, 10]);
const DIATONIC_PITCH_CLASSES = new Set([0, 2, 4, 5, 7, 9, 11]);
const LATTICE_EDGES: readonly Readonly<{
  du: number;
  dv: number;
  kind: TonnetzEdgeKind;
}>[] = Object.freeze([
  Object.freeze({ du: 1, dv: 0, kind: 'minor-third' }),
  Object.freeze({ du: 0, dv: 1, kind: 'major-third' }),
  Object.freeze({ du: 1, dv: 1, kind: 'fifth' }),
]);

function finitePositive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function finiteNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function noteName(midi: number): string {
  const name = NOTE_NAMES[midi % 12] ?? 'C';
  return `${name}${Math.floor(midi / 12) - 1}`;
}

function pitchClass(midi: number): number {
  return ((midi % 12) + 12) % 12;
}

function isBlackKey(midi: number): boolean {
  return BLACK_PITCH_CLASSES.has(pitchClass(midi));
}

function pointKey(coord: LatticeCoord): string {
  return `${coord.u},${coord.v}`;
}

function intersecting(rect: Rect, bounds: Rect): boolean {
  return (
    rect.x < bounds.x + bounds.width &&
    rect.x + rect.width > bounds.x &&
    rect.y < bounds.y + bounds.height &&
    rect.y + rect.height > bounds.y
  );
}

function intersectRect(rect: Rect, bounds: Rect): Rect | null {
  if (!intersecting(rect, bounds)) return null;
  const x = Math.max(rect.x, bounds.x);
  const y = Math.max(rect.y, bounds.y);
  return Object.freeze({
    x,
    y,
    width: Math.min(rect.x + rect.width, bounds.x + bounds.width) - x,
    height: Math.min(rect.y + rect.height, bounds.y + bounds.height) - y,
  });
}

function contains(rect: Rect, point: Point): boolean {
  return (
    point.x >= rect.x &&
    point.x < rect.x + rect.width &&
    point.y >= rect.y &&
    point.y < rect.y + rect.height
  );
}

function makeViewGeometry(
  space: Project['space'],
  viewport: EditorSession['viewport'],
  velocityLaneVisible: boolean,
  view: ViewConfig,
  size: Readonly<{ width: number; height: number }>,
  midiReference: Readonly<{ note: number; hz: number }>,
): ViewGeometry {
  const areas = editorAreaLayout(view, size, velocityLaneVisible);
  const layout = Object.freeze({
    tonnetz: areas.tonnetz,
    keyboard: areas.keyboard,
    roll: areas.roll,
    velocity: areas.velocity,
    ruler: areas.ruler,
  });
  const rulerHeight = layout.roll.y;
  const rollX = layout.roll.x;

  const rowHeight = finitePositive(viewport.pitchRowHeight, 1);
  const referenceHz = finitePositive(midiReference.hz, space.tuning.originHz);
  const referenceNote = midiReference.note;
  const scrollY = Number.isFinite(viewport.scrollY) ? viewport.scrollY : 0;
  const pitchAxis = Object.freeze({
    referenceHz,
    referenceY:
      rulerHeight + (MIDI_NOTE_MAX - referenceNote) * rowHeight - scrollY,
    pixelsPerOctave: rowHeight * 12,
  });
  const pixelsPerTick = finitePositive(viewport.pixelsPerTick, 1);
  const timeAxis = Object.freeze({
    originTick: viewport.scrollTick,
    originX: rollX,
    pixelsPerTick,
  });

  const tonnetzScale = rowHeight * view.tonnetzHorizontalRatio;
  const transformResult = buildTonnetzTransform(
    space,
    {
      horizontalForm: view.tonnetzHorizontalForm,
      horizontalScale: tonnetzScale,
      originX:
        layout.tonnetz.x +
        layout.tonnetz.width / 2 +
        (Number.isFinite(viewport.tonnetzPanX) ? viewport.tonnetzPanX : 0),
    },
    pitchAxis,
  );

  return Object.freeze({
    layout,
    pitchAxis,
    timeAxis,
    tonnetz: transformResult.ok ? transformResult.value : null,
    noteEdgeHandlePx: finiteNonNegative(view.noteEdgeHandlePx),
    velocityTipHandlePx: finiteNonNegative(view.velocityTipHandlePx),
  });
}

export function buildViewGeometry(
  project: Project,
  session: EditorSession,
  view: ViewConfig,
  size: Readonly<{ width: number; height: number }>,
  midiReference: SceneInput['midiReference'],
): ViewGeometry {
  return makeViewGeometry(
    project.space,
    session.viewport,
    session.velocityLaneVisible,
    view,
    size,
    midiReference,
  );
}

function midiForPitch(
  space: Project['space'],
  pitch: LatticePitch,
  reference: SceneInput['midiReference'],
): MidiNote | null {
  const result = pitchToMidi(space, pitch, reference);
  return result.ok ? result.value : null;
}

function getEligibleNotes(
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

function noteColorIndex(project: Project, trackId: Note['trackId']): number {
  return project.tracks.find((track) => track.id === trackId)?.colorIndex ?? 0;
}

function makeActiveSceneState(
  input: SceneInput,
  activeNotes: readonly Note[],
): Readonly<{
  glowByMidi: Map<MidiNote, SceneGlow>;
  glowByPitchClass: Map<number, SceneGlow>;
}> {
  const glowByMidi = new Map<MidiNote, SceneGlow>();
  const glowByPitchClass = new Map<number, SceneGlow>();
  const selectedIds = new Set(input.session.selection);
  for (const note of activeNotes) {
    const value = midiForPitch(
      input.project.space,
      note.pitch,
      input.midiReference,
    );
    if (value !== null) {
      const glow = Object.freeze({
        level: selectedIds.has(note.id) ? 'selected' : 'active',
        colorIndex: noteColorIndex(input.project, note.trackId),
      }) satisfies SceneGlow;
      keepStrongerGlow(glowByMidi, value, glow);
      keepStrongerGlow(glowByPitchClass, pitchClass(value), glow);
    }
  }
  return Object.freeze({ glowByMidi, glowByPitchClass });
}

function keepStrongerGlow<Key>(
  glows: Map<Key, SceneGlow>,
  key: Key,
  glow: SceneGlow,
): void {
  const previous = glows.get(key);
  if (
    previous === undefined ||
    glowPriority(glow.level) >= glowPriority(previous.level)
  ) {
    glows.set(key, glow);
  }
}

function glowPriority(level: SceneGlow['level']): number {
  switch (level) {
    case 'active':
      return 1;
    case 'selected':
      return 2;
  }
}

function makePreviewGlow(input: SceneInput): Readonly<{
  byMidi: ReadonlyMap<MidiNote, SceneTint>;
  byPitchClass: ReadonlyMap<number, SceneTint>;
}> {
  const byMidi = new Map<MidiNote, SceneTint>();
  const byPitchClass = new Map<number, SceneTint>();
  for (const preview of input.previews) {
    const midi = midiForPitch(
      input.project.space,
      preview.pitch,
      input.midiReference,
    );
    if (midi === null) continue;
    const tint = Object.freeze({
      colorIndex: noteColorIndex(input.project, preview.trackId),
    });
    if (!byMidi.has(midi)) byMidi.set(midi, tint);
    const pc = pitchClass(midi);
    if (!byPitchClass.has(pc)) byPitchClass.set(pc, tint);
  }
  return Object.freeze({ byMidi, byPitchClass });
}

function latticeRange(
  transform: TonnetzTransform,
  rect: Rect,
  margin: number,
): Readonly<{ minU: number; maxU: number; minV: number; maxV: number }> | null {
  const left = rect.x - margin;
  const right = rect.x + rect.width + margin;
  const top = rect.y - margin;
  const bottom = rect.y + rect.height + margin;
  const corners = [
    { x: left, y: top },
    { x: right, y: top },
    { x: left, y: bottom },
    { x: right, y: bottom },
  ].map((point) => pointToLattice(transform, point));
  const uValues = corners.map(({ u }) => u);
  const vValues = corners.map(({ v }) => v);
  if (![...uValues, ...vValues].every(Number.isFinite)) return null;
  const minU = Math.ceil(Math.min(...uValues));
  const maxU = Math.floor(Math.max(...uValues));
  const minV = Math.ceil(Math.min(...vValues));
  const maxV = Math.floor(Math.max(...vValues));
  if (![minU, maxU, minV, maxV].every(Number.isSafeInteger)) return null;
  return { minU, maxU, minV, maxV };
}

function tonnetzMetrics(
  pitchRowHeight: number,
  view: ViewConfig,
): TonnetzMetrics {
  const rowHeight = finiteNonNegative(pitchRowHeight);
  return Object.freeze({
    edgeWidth: rowHeight * finiteNonNegative(view.tonnetzEdgeWidthRatio),
    nodeBorderWidth:
      rowHeight * finiteNonNegative(view.tonnetzNodeBorderWidthRatio),
    ringWidth: rowHeight * finiteNonNegative(view.tonnetzRingWidthRatio),
    labelFontSize: rowHeight * finiteNonNegative(view.tonnetzLabelFontRatio),
  });
}

function buildTonnetzNodes(
  space: Project['space'],
  geometry: ViewGeometry,
  pitchRowHeight: number,
  view: ViewConfig,
  midiReference: SceneInput['midiReference'],
  glowByMidi: ReadonlyMap<MidiNote, SceneGlow>,
  glowByPitchClass: ReadonlyMap<number, SceneGlow>,
  previewGlow: ReturnType<typeof makePreviewGlow>,
): readonly TonnetzNode[] {
  const transform = geometry.tonnetz;
  const area = geometry.layout.tonnetz;
  if (transform === null || area.width <= 0 || area.height <= 0) return [];
  const rowHeight = finiteNonNegative(pitchRowHeight);
  const radius = rowHeight * finiteNonNegative(view.tonnetzNodeRadiusRatio);
  const ringRadius =
    radius + rowHeight * finiteNonNegative(view.tonnetzRingGapRatio);
  const metrics = tonnetzMetrics(pitchRowHeight, view);
  const drawnRadius = ringRadius + metrics.ringWidth / 2;
  const showLabel = metrics.labelFontSize >= view.tonnetzLabelMinFontPx;
  const range = latticeRange(transform, area, drawnRadius);
  if (range === null) return [];
  const nodes: TonnetzNode[] = [];

  for (let u = range.minU; u <= range.maxU; u += 1) {
    for (let v = range.minV; v <= range.maxV; v += 1) {
      const coord = Object.freeze({ u, v });
      const center = coordToPoint(transform, coord);
      const nearestX = Math.max(
        area.x,
        Math.min(center.x, area.x + area.width),
      );
      const nearestY = Math.max(
        area.y,
        Math.min(center.y, area.y + area.height),
      );
      const distanceX = center.x - nearestX;
      const distanceY = center.y - nearestY;
      // 円だけで判定すると、領域の端のリングがスクロールの途中で現れたり消えたりする。
      if (
        distanceX * distanceX + distanceY * distanceY >
        drawnRadius * drawnRadius
      ) {
        continue;
      }
      const midi = midiForPitch(
        space,
        { basisId: space.basis.id, coord },
        midiReference,
      );
      if (midi === null) continue;
      const pc = pitchClass(midi);
      const glow = glowByMidi.get(midi) ?? null;
      const subGlow = glowByPitchClass.get(pc) ?? null;
      nodes.push(
        Object.freeze({
          coord,
          midi,
          center,
          radius,
          emphasisRadii: Object.freeze({
            ringRadius,
          }),
          label: showLabel ? (NOTE_NAMES[pc] ?? 'C') : null,
          diatonic: DIATONIC_PITCH_CLASSES.has(pc),
          glow,
          previewGlow: previewGlow.byMidi.get(midi) ?? null,
          subGlow:
            subGlow === null
              ? null
              : Object.freeze({ colorIndex: subGlow.colorIndex }),
          previewSubGlow: previewGlow.byPitchClass.get(pc) ?? null,
        }),
      );
    }
  }
  return Object.freeze(nodes);
}

function edgeEndpoint(
  space: Project['space'],
  transform: TonnetzTransform,
  coord: LatticeCoord,
  reference: SceneInput['midiReference'],
): Readonly<{ midi: MidiNote | null; point: Point }> {
  const midi = midiForPitch(
    space,
    { basisId: transform.basisId, coord },
    reference,
  );
  return Object.freeze({ midi, point: coordToPoint(transform, coord) });
}

function buildTonnetzEdges(
  space: Project['space'],
  transform: TonnetzTransform | null,
  nodes: readonly TonnetzNode[],
  midiReference: SceneInput['midiReference'],
): readonly TonnetzEdge[] {
  if (transform === null || nodes.length === 0) return [];
  const edges = new Map<string, TonnetzEdge>();
  for (const node of nodes) {
    for (const direction of LATTICE_EDGES) {
      for (const offset of [0, -1]) {
        const fromCoord = Object.freeze({
          u: node.coord.u + offset * direction.du,
          v: node.coord.v + offset * direction.dv,
        });
        const toCoord = Object.freeze({
          u: fromCoord.u + direction.du,
          v: fromCoord.v + direction.dv,
        });
        if (
          !Number.isSafeInteger(fromCoord.u) ||
          !Number.isSafeInteger(fromCoord.v) ||
          !Number.isSafeInteger(toCoord.u) ||
          !Number.isSafeInteger(toCoord.v)
        ) {
          continue;
        }
        const key = `${pointKey(fromCoord)}>${pointKey(toCoord)}`;
        if (edges.has(key)) continue;
        const from = edgeEndpoint(space, transform, fromCoord, midiReference);
        const to = edgeEndpoint(space, transform, toCoord, midiReference);
        edges.set(
          key,
          Object.freeze({
            kind: direction.kind,
            fromCoord,
            toCoord,
            from: from.point,
            to: to.point,
            fromMidi: from.midi,
            toMidi: to.midi,
          }),
        );
      }
    }
  }
  return Object.freeze([...edges.values()]);
}

function midiLog2(
  reference: SceneInput['midiReference'],
  midi: number,
): number {
  return Math.log2(reference.hz) + (midi - reference.note) / 12;
}

function buildPitchRowsAndKeys(
  geometry: ViewGeometry,
  pitchRowHeight: number,
  midiReference: SceneInput['midiReference'],
): Readonly<{ pitchRows: readonly PitchRow[]; keys: readonly KeyboardKey[] }> {
  const area = geometry.layout.roll;
  const keyboardArea = geometry.layout.keyboard;
  const height = finitePositive(pitchRowHeight, 1);
  const whiteKeys: KeyboardKey[] = [];
  const blackKeys: KeyboardKey[] = [];
  const pitchRows: PitchRow[] = [];

  for (let midiNumber = MIDI_NOTE_MAX; midiNumber >= 0; midiNumber -= 1) {
    const midi = midiNumber as MidiNote;
    const centerY = log2HzToY(
      geometry.pitchAxis,
      midiLog2(midiReference, midiNumber),
    );
    const black = isBlackKey(midiNumber);
    const rowRect = Object.freeze({
      x: area.x,
      y: centerY - height / 2,
      width: area.width,
      height,
    });
    const row = Object.freeze({
      midi,
      y: centerY,
      height,
      black,
      rect: rowRect,
    });
    if (intersecting(rowRect, area)) pitchRows.push(row);

    const top =
      midiNumber < MIDI_NOTE_MAX && isBlackKey(midiNumber + 1)
        ? centerY - height
        : centerY - height / 2;
    const bottom =
      midiNumber > 0 && isBlackKey(midiNumber - 1)
        ? centerY + height
        : centerY + height / 2;
    const rect = Object.freeze({
      x: keyboardArea.x,
      y: black ? centerY - height / 2 : top,
      width: black ? keyboardArea.width * 0.62 : keyboardArea.width,
      height: black ? height : Math.max(0, bottom - top),
    });
    const centerRect = Object.freeze({
      x: rect.x,
      y: centerY - height / 2,
      width: rect.width,
      height,
    });
    if (keyboardArea.width <= 0 || !intersecting(rect, keyboardArea)) continue;
    const key: KeyboardKey = Object.freeze({
      midi,
      centerY,
      rect,
      centerRect,
      black,
      label: pitchClass(midiNumber) === 0 ? noteName(midiNumber) : null,
    });
    if (black) blackKeys.push(key);
    else whiteKeys.push(key);
  }

  return Object.freeze({
    pitchRows: Object.freeze(pitchRows),
    keys: Object.freeze([...whiteKeys, ...blackKeys]),
  });
}

function buildPitchBands(
  pitchRows: readonly PitchRow[],
  glowByMidi: ReadonlyMap<MidiNote, SceneGlow>,
  previewGlow: ReturnType<typeof makePreviewGlow>,
): readonly PitchBand[] {
  const bands: PitchBand[] = [];
  for (const row of pitchRows) {
    const glow = glowByMidi.get(row.midi) ?? null;
    const rowPreviewGlow = previewGlow.byMidi.get(row.midi) ?? null;
    if (glow === null && rowPreviewGlow === null) continue;
    bands.push(
      Object.freeze({
        midi: row.midi,
        y: row.rect.y,
        height: row.height,
        glow,
        previewGlow: rowPreviewGlow,
      }),
    );
  }
  return Object.freeze(bands);
}

function minimumVisibleSpacing(
  project: Project,
  fromTick: number,
  toTick: number,
  type: 'bar' | 'beat',
  defaults: TimelineDefaults,
): number {
  let minimum = Number.POSITIVE_INFINITY;
  const meterMap = effectiveMeterMap(project, defaults);
  for (let index = 0; index < meterMap.length; index += 1) {
    const meter = meterMap[index];
    if (meter === undefined) continue;
    const next = meterMap[index + 1];
    const segmentEnd = next?.at ?? Number.POSITIVE_INFINITY;
    if (segmentEnd <= fromTick || meter.at >= toTick) continue;
    const beatTicks = (project.ppq * 4) / meter.denominator;
    const spacing = type === 'beat' ? beatTicks : beatTicks * meter.numerator;
    minimum = Math.min(minimum, spacing);
  }
  return minimum;
}

function buildGridLines(
  project: Project,
  gridSpec: EditorSession['grid'],
  view: ViewConfig,
  geometry: ViewGeometry,
  defaults: TimelineDefaults,
): readonly SceneGridLine[] {
  const area = geometry.layout.roll;
  if (area.width <= 0) return [];
  const { timeAxis } = geometry;
  const fromTick = Math.max(0, timeAxis.originTick);
  const toTick = fromTick + area.width / timeAxis.pixelsPerTick;
  const minSpacing = finiteNonNegative(view.minGridLineSpacingPx);
  const barSpacing =
    minimumVisibleSpacing(project, fromTick, toTick, 'bar', defaults) *
    timeAxis.pixelsPerTick;
  const beatSpacing =
    minimumVisibleSpacing(project, fromTick, toTick, 'beat', defaults) *
    timeAxis.pixelsPerTick;
  const meterLength = effectiveMeterMap(project, defaults).reduce(
    (largest, meter) =>
      Math.max(
        largest,
        (project.ppq * 4 * meter.numerator) / meter.denominator,
      ),
    0,
  );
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

function readableLength(duration: number, ppq: number): string {
  const beats = duration / ppq;
  return `${Number(beats.toFixed(3))}拍`;
}

function timeLabel(
  project: Project,
  tick: number,
  defaults: TimelineDefaults,
): string {
  const position = barBeatAt(project, tick, defaults);
  return `${position.bar}.${position.beat}.${Math.floor(position.tickInBeat)}`;
}

function buildSceneNotes(
  project: Project,
  selection: EditorSession['selection'],
  trackViews: EditorSession['trackViews'],
  editTrackId: EditorSession['editTrackId'],
  geometry: ViewGeometry,
  pitchRowHeight: number,
  eligibleNotes: readonly Note[],
  midiReference: SceneInput['midiReference'],
  defaults: TimelineDefaults,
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
    const endTick = note.start + note.duration;
    if (note.start >= visibleEnd || endTick <= visibleStart) continue;
    const midi = midiForPitch(project.space, note.pitch, midiReference);
    const rect = noteRect(project.space, geometry, note, pitchRowHeight);
    if (midi === null || rect === null) continue;
    if (!intersecting(rect, area)) continue;
    const position = barBeatAt(project, note.start, defaults);
    const label = `${noteName(midi)}、${position.bar}.${position.beat}、${readableLength(note.duration, project.ppq)}`;
    notes.push(
      Object.freeze({
        id: note.id,
        colorIndex: track.colorIndex,
        midi,
        rect,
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
    'project' | 'session' | 'view' | 'midiReference' | 'size'
  >,
): readonly Readonly<{ id: NoteId; rect: Rect }>[] {
  const geometry = buildViewGeometry(
    input.project,
    input.session,
    input.view,
    input.size,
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

function buildVelocityStems(
  projectNotes: Project['notes'],
  velocityLaneVisible: boolean,
  selection: EditorSession['selection'],
  velocityPreview: SceneInput['velocityPreview'],
  geometry: ViewGeometry,
  notes: readonly SceneNoteRect[],
): Readonly<{ stems: readonly VelocityStem[]; area: Rect }> | null {
  if (!velocityLaneVisible) return null;
  const area = geometry.layout.velocity;
  const selected = new Set(selection);
  const byId = new Map(projectNotes.map((note) => [note.id, note]));
  const stems = notes.flatMap((note) => {
    if (note.rect.x < area.x || note.rect.x > area.x + area.width) return [];
    const source = byId.get(note.id);
    if (source === undefined) return [];
    const velocity = velocityPreview.get(note.id) ?? source.velocity;
    return [
      Object.freeze({
        id: note.id,
        x: note.rect.x,
        y: area.y + area.height * (1 - velocity / 127),
        colorIndex: note.colorIndex,
        selected: selected.has(note.id),
        editable: note.editable,
        velocity,
      }),
    ];
  });
  return Object.freeze({ stems: Object.freeze(stems), area });
}

function buildPreview(
  input: SceneInput,
  geometry: ViewGeometry,
  preview: SceneInput['previews'][number],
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
  const label =
    sourcePoint === null
      ? null
      : (() => {
          const sceneWidth =
            geometry.layout.roll.x + geometry.layout.roll.width;
          const sceneHeight =
            geometry.layout.roll.y + geometry.layout.roll.height;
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
        })();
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
  return Object.freeze({
    preview: Object.freeze({
      trackId: preview.trackId,
      pitch: preview.pitch,
      midi,
      colorIndex: noteColorIndex(input.project, preview.trackId),
      rect,
      valid,
    }),
    label,
  });
}

function buildRulerBars(
  project: Project,
  view: ViewConfig,
  geometry: ViewGeometry,
  defaults: TimelineDefaults,
): readonly RulerBar[] {
  const area = geometry.layout.ruler;
  if (area.width <= 0) return [];
  const fromTick = Math.max(0, geometry.timeAxis.originTick);
  const toTick = fromTick + area.width / geometry.timeAxis.pixelsPerTick;
  const largestBar = effectiveMeterMap(project, defaults).reduce(
    (largest, meter) =>
      Math.max(
        largest,
        (project.ppq * 4 * meter.numerator) / meter.denominator,
      ),
    0,
  );
  const lines = timeGridLines(
    project,
    Math.max(0, fromTick - largestBar),
    toTick,
    defaults,
  ).filter(({ kind, tick }) => {
    const x = tickToX(geometry.timeAxis, tick as Tick);
    return kind === 'bar' && x >= area.x && x < area.x + area.width;
  });
  const minimumSpacing = finiteNonNegative(view.minBarLabelSpacingPx);
  let lastLabelX = Number.NEGATIVE_INFINITY;
  return Object.freeze(
    lines.map(({ tick, bar }) => {
      const x = tickToX(geometry.timeAxis, tick as Tick);
      const label = x - lastLabelX >= minimumSpacing ? String(bar) : null;
      if (label !== null) lastLabelX = x;
      return Object.freeze({ tick, x, bar, label });
    }),
  );
}

export function formatBpm(bpm: number): string {
  return Number(bpm.toFixed(2)).toString();
}

function buildRulerMarks(
  project: Project,
  geometry: ViewGeometry,
): readonly RulerMark[] {
  const area = geometry.layout.ruler;
  if (area.width <= 0) return Object.freeze([]);
  const fromTick = Math.max(0, geometry.timeAxis.originTick);
  const toTick = fromTick + area.width / geometry.timeAxis.pixelsPerTick;
  const marks: RulerMark[] = [];
  for (const point of project.tempoMap) {
    const x = tickToX(geometry.timeAxis, point.at);
    if (
      point.at < fromTick ||
      point.at >= toTick ||
      x < area.x ||
      x >= area.x + area.width
    )
      continue;
    const bpm = formatBpm(60_000_000 / point.microsecondsPerQuarter);
    marks.push(
      Object.freeze({ tick: point.at, x, kind: 'tempo', label: `♩${bpm}` }),
    );
  }
  for (const point of project.meterMap) {
    const x = tickToX(geometry.timeAxis, point.at);
    if (
      point.at < fromTick ||
      point.at >= toTick ||
      x < area.x ||
      x >= area.x + area.width
    )
      continue;
    marks.push(
      Object.freeze({
        tick: point.at,
        x,
        kind: 'meter',
        label: `${point.numerator}/${point.denominator}`,
      }),
    );
  }
  marks.sort(
    (left, right) => left.tick - right.tick || (left.kind === 'tempo' ? -1 : 1),
  );
  return Object.freeze(marks);
}

function memoizeLast<Args extends readonly unknown[], Value>(
  compute: (...args: Args) => Value,
): (...args: Args) => Value {
  let previousArgs: Args | null = null;
  let previousValue: Value;
  return (...args) => {
    if (
      previousArgs !== null &&
      args.length === previousArgs.length &&
      args.every((argument, index) => Object.is(argument, previousArgs![index]))
    ) {
      return previousValue;
    }
    const value = compute(...args);
    previousArgs = args;
    previousValue = value;
    return previousValue;
  };
}

const EMPTY_SCENE_PREVIEWS: readonly ScenePreview[] = Object.freeze([]);
const EMPTY_SCENE_GLOWS: ReadonlyMap<MidiNote, SceneGlow> = new Map();
const EMPTY_PITCH_CLASS_GLOWS: ReadonlyMap<number, SceneGlow> = new Map();
const EMPTY_PREVIEW_GLOW = Object.freeze({
  byMidi: new Map<MidiNote, SceneTint>(),
  byPitchClass: new Map<number, SceneTint>(),
});

function sameGlow(left: SceneGlow | null, right: SceneGlow | null): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      left.level === right.level &&
      left.colorIndex === right.colorIndex)
  );
}

function sameTint(left: SceneTint | null, right: SceneTint | null): boolean {
  return (
    left === right ||
    (left !== null && right !== null && left.colorIndex === right.colorIndex)
  );
}

function samePitchBands(
  left: readonly PitchBand[],
  right: readonly PitchBand[],
): boolean {
  return (
    left.length === right.length &&
    left.every((band, index) => {
      const candidate = right[index];
      return (
        candidate !== undefined &&
        band.midi === candidate.midi &&
        band.y === candidate.y &&
        band.height === candidate.height &&
        sameGlow(band.glow, candidate.glow) &&
        sameTint(band.previewGlow, candidate.previewGlow)
      );
    })
  );
}

function buildLoop(
  loop: EditorSession['loop'],
  enabled: boolean,
  geometry: ViewGeometry,
): Readonly<{ x: number; width: number; enabled: boolean }> | null {
  return loop === null
    ? null
    : Object.freeze({
        x: tickToX(geometry.timeAxis, loop.start),
        width:
          tickToX(geometry.timeAxis, loop.end) -
          tickToX(geometry.timeAxis, loop.start),
        enabled,
      });
}

export function createSceneBuilder(): (input: SceneInput) => EditorScene {
  const geometryFor = memoizeLast(
    (
      space: Project['space'],
      viewport: EditorSession['viewport'],
      velocityLaneVisible: boolean,
      view: ViewConfig,
      size: SceneInput['size'],
      midiReference: SceneInput['midiReference'],
    ) =>
      makeViewGeometry(
        space,
        viewport,
        velocityLaneVisible,
        view,
        size,
        midiReference,
      ),
  );
  const eligibleNotesFor = memoizeLast(
    (
      notes: Project['notes'],
      tracks: Project['tracks'],
      trackViews: EditorSession['trackViews'],
      editTrackId: EditorSession['editTrackId'],
      hiddenNoteIds: readonly NoteId[],
    ) =>
      getEligibleNotes(notes, tracks, trackViews, editTrackId, hiddenNoteIds),
  );
  const activeIndexFor = memoizeLast((notes: readonly Note[]) =>
    createActiveNoteIndex(notes),
  );
  const staticNodesFor = memoizeLast(
    (
      space: Project['space'],
      geometry: ViewGeometry,
      pitchRowHeight: number,
      view: ViewConfig,
      midiReference: SceneInput['midiReference'],
    ) =>
      buildTonnetzNodes(
        space,
        geometry,
        pitchRowHeight,
        view,
        midiReference,
        EMPTY_SCENE_GLOWS,
        EMPTY_PITCH_CLASS_GLOWS,
        EMPTY_PREVIEW_GLOW,
      ),
  );
  const metricsFor = memoizeLast(tonnetzMetrics);
  const edgesFor = memoizeLast(
    (
      space: Project['space'],
      transform: ViewGeometry['tonnetz'],
      nodes: readonly TonnetzNode[],
      midiReference: SceneInput['midiReference'],
    ) => buildTonnetzEdges(space, transform, nodes, midiReference),
  );
  const pitchFor = memoizeLast(
    (
      geometry: ViewGeometry,
      pitchRowHeight: number,
      midiReference: SceneInput['midiReference'],
    ) => buildPitchRowsAndKeys(geometry, pitchRowHeight, midiReference),
  );
  const keyboardFor = memoizeLast((keys: readonly KeyboardKey[]) =>
    Object.freeze({ keys }),
  );
  const inactiveNotesFor = memoizeLast(
    (
      project: Project,
      selection: EditorSession['selection'],
      trackViews: EditorSession['trackViews'],
      editTrackId: EditorSession['editTrackId'],
      geometry: ViewGeometry,
      pitchRowHeight: number,
      eligibleNotes: readonly Note[],
      midiReference: SceneInput['midiReference'],
      timelineDefaults: TimelineDefaults,
    ) =>
      buildSceneNotes(
        project,
        selection,
        trackViews,
        editTrackId,
        geometry,
        pitchRowHeight,
        eligibleNotes,
        midiReference,
        timelineDefaults,
      ),
  );
  const velocityFor = memoizeLast(
    (
      notes: Project['notes'],
      velocityLaneVisible: boolean,
      selection: EditorSession['selection'],
      velocityPreview: SceneInput['velocityPreview'],
      geometry: ViewGeometry,
      sceneNotes: readonly SceneNoteRect[],
    ) =>
      buildVelocityStems(
        notes,
        velocityLaneVisible,
        selection,
        velocityPreview,
        geometry,
        sceneNotes,
      ),
  );
  const gridLinesFor = memoizeLast(
    (
      project: Project,
      grid: EditorSession['grid'],
      view: ViewConfig,
      geometry: ViewGeometry,
      timelineDefaults: TimelineDefaults,
    ) => buildGridLines(project, grid, view, geometry, timelineDefaults),
  );
  const rulerBarsFor = memoizeLast(
    (
      project: Project,
      view: ViewConfig,
      geometry: ViewGeometry,
      timelineDefaults: TimelineDefaults,
    ) => buildRulerBars(project, view, geometry, timelineDefaults),
  );
  const rulerMarksFor = memoizeLast(
    (project: Project, geometry: ViewGeometry) =>
      buildRulerMarks(project, geometry),
  );
  const loopFor = memoizeLast(buildLoop);
  const tonnetzFor = memoizeLast(
    (
      nodes: readonly TonnetzNode[],
      edges: readonly TonnetzEdge[],
      metrics: TonnetzMetrics,
    ) => Object.freeze({ nodes, edges, metrics }),
  );
  const rulerFor = memoizeLast(
    (
      bars: readonly RulerBar[],
      marks: readonly RulerMark[],
      loop: ReturnType<typeof buildLoop>,
    ) => Object.freeze({ bars, marks, loop }),
  );
  const rollFor = memoizeLast(
    (
      gridLines: readonly SceneGridLine[],
      notes: readonly SceneNoteRect[],
      previews: readonly ScenePreview[],
      previewLabel: ScenePreviewLabel | null,
      marquee: Rect | null,
    ) => Object.freeze({ gridLines, notes, previews, previewLabel, marquee }),
  );

  let markedNotesFrom: readonly SceneNoteRect[] | null = null;
  let markedNotes: readonly SceneNoteRect[] = Object.freeze([]);
  let markedNodesFrom: readonly TonnetzNode[] | null = null;
  let markedNodes: readonly TonnetzNode[] = Object.freeze([]);
  let previousPitchBands: readonly PitchBand[] = Object.freeze([]);

  return (input) => {
    const { project, session } = input;
    const geometry = geometryFor(
      project.space,
      session.viewport,
      session.velocityLaneVisible,
      input.view,
      input.size,
      input.midiReference,
    );
    const eligibleNotes = eligibleNotesFor(
      project.notes,
      project.tracks,
      session.trackViews,
      session.editTrackId,
      input.hiddenNoteIds,
    );
    const activeNotes =
      input.playHead === null
        ? activeNotesAt({ ...project, notes: eligibleNotes }, input.displayHead)
        : activeIndexFor(eligibleNotes)(input.displayHead);
    const activeIds = new Set(activeNotes.map(({ id }) => id));
    const active = makeActiveSceneState(input, activeNotes);
    const previewGlow = makePreviewGlow(input);

    const baseNodes = staticNodesFor(
      project.space,
      geometry,
      session.viewport.pitchRowHeight,
      input.view,
      input.midiReference,
    );
    const nodesCandidate = baseNodes.map((node, index) => {
      const previous =
        markedNodesFrom === baseNodes ? (markedNodes[index] ?? node) : node;
      const glow = active.glowByMidi.get(node.midi) ?? null;
      const previewTint = previewGlow.byMidi.get(node.midi) ?? null;
      const pitchClassGlow = active.glowByPitchClass.get(pitchClass(node.midi));
      const subGlow =
        pitchClassGlow === undefined
          ? null
          : Object.freeze({ colorIndex: pitchClassGlow.colorIndex });
      const previewSubGlow =
        previewGlow.byPitchClass.get(pitchClass(node.midi)) ?? null;
      if (
        sameGlow(previous.glow, glow) &&
        sameTint(previous.previewGlow, previewTint) &&
        sameTint(previous.subGlow, subGlow) &&
        sameTint(previous.previewSubGlow, previewSubGlow)
      ) {
        return previous;
      }
      return Object.freeze({
        ...previous,
        glow,
        previewGlow: previewTint,
        subGlow,
        previewSubGlow,
      });
    });
    const nodesChanged =
      markedNodesFrom !== baseNodes ||
      nodesCandidate.some((node, index) => node !== markedNodes[index]);
    const nodes = nodesChanged ? Object.freeze(nodesCandidate) : markedNodes;
    markedNodesFrom = baseNodes;
    markedNodes = nodes;

    const edges = edgesFor(
      project.space,
      geometry.tonnetz,
      baseNodes,
      input.midiReference,
    );
    const tonnetz = tonnetzFor(
      nodes,
      edges,
      metricsFor(session.viewport.pitchRowHeight, input.view),
    );
    const pitch = pitchFor(
      geometry,
      session.viewport.pitchRowHeight,
      input.midiReference,
    );
    const keyboard = keyboardFor(pitch.keys);
    const pitchBandsCandidate = buildPitchBands(
      pitch.pitchRows,
      active.glowByMidi,
      previewGlow,
    );
    const pitchBands = samePitchBands(previousPitchBands, pitchBandsCandidate)
      ? previousPitchBands
      : pitchBandsCandidate;
    previousPitchBands = pitchBands;

    const builtPreviews = input.previews
      .map((preview) => buildPreview(input, geometry, preview))
      .filter((preview) => preview !== null);
    const previews =
      builtPreviews.length === 0
        ? EMPTY_SCENE_PREVIEWS
        : Object.freeze(builtPreviews.map(({ preview }) => preview));
    const previewLabel =
      builtPreviews.find(({ label }) => label !== null)?.label ?? null;

    const baseNotes = inactiveNotesFor(
      project,
      session.selection,
      session.trackViews,
      session.editTrackId,
      geometry,
      session.viewport.pitchRowHeight,
      eligibleNotes,
      input.midiReference,
      input.timelineDefaults,
    );
    const notesCandidate = baseNotes.map((note, index) => {
      const previous =
        markedNotesFrom === baseNotes ? (markedNotes[index] ?? note) : note;
      const activeNote = activeIds.has(note.id);
      return previous.active === activeNote
        ? previous
        : Object.freeze({ ...previous, active: activeNote });
    });
    const notesChanged =
      markedNotesFrom !== baseNotes ||
      notesCandidate.some((note, index) => note !== markedNotes[index]);
    const notes = notesChanged ? Object.freeze(notesCandidate) : markedNotes;
    markedNotesFrom = baseNotes;
    markedNotes = notes;

    const marquee =
      input.marquee === null
        ? null
        : intersectRect(input.marquee, geometry.layout.roll);
    const roll = rollFor(
      gridLinesFor(
        project,
        session.grid,
        input.view,
        geometry,
        input.timelineDefaults,
      ),
      notes,
      previews,
      previewLabel,
      marquee,
    );
    const velocity = velocityFor(
      project.notes,
      session.velocityLaneVisible,
      session.selection,
      input.velocityPreview,
      geometry,
      baseNotes,
    );
    const bars = rulerBarsFor(
      project,
      input.view,
      geometry,
      input.timelineDefaults,
    );
    const marks = rulerMarksFor(project, geometry);
    const loop = loopFor(session.loop, session.loopEnabled, geometry);
    const ruler = rulerFor(bars, marks, loop);
    const editPosition = barBeatAt(
      project,
      session.editHead,
      input.timelineDefaults,
    );
    const areaLayout = editorAreaLayout(
      input.view,
      input.size,
      session.velocityLaneVisible,
    );
    const viewportContext = {
      project,
      timelineDefaults: input.timelineDefaults,
      editHead: session.editHead,
      view: input.view,
      size: input.size,
      velocityLaneVisible: session.velocityLaneVisible,
    } as const;
    const extents = scrollExtents(session.viewport, viewportContext);
    return Object.freeze({
      geometry,
      tonnetz,
      keyboard,
      pitchRows: pitch.pitchRows,
      pitchBands,
      roll,
      velocity,
      velocityPreview: input.velocityPreview,
      ruler,
      scroll: extents.ok
        ? Object.freeze({
            ...extents.value,
            timeBar: areaLayout.timeScrollbar,
            pitchBar: areaLayout.pitchScrollbar,
          })
        : null,
      editHead: Object.freeze({
        x: tickToX(geometry.timeAxis, session.editHead),
        label: `${editPosition.bar}.${editPosition.beat}.${Math.floor(editPosition.tickInBeat)}`,
      }),
      playHeadX:
        input.playHead === null
          ? null
          : tickToX(geometry.timeAxis, input.playHead as Tick),
    });
  };
}

export function buildScene(input: SceneInput): EditorScene {
  return createSceneBuilder()(input);
}

function areaRect(geometry: ViewGeometry, area: EditorArea): Rect {
  return geometry.layout[area];
}

export function rulerMarkLabelRect(
  marks: readonly RulerMark[],
  area: Rect,
  mark: RulerMark,
): Rect {
  const sameTick = marks.filter((candidate) => candidate.tick === mark.tick);
  const widths = sameTick.map((candidate) => candidate.label.length * 7 + 8);
  const gap = 4;
  const totalWidth =
    widths.reduce((sum, width) => sum + width, 0) +
    gap * Math.max(0, widths.length - 1);
  const fitsRight = mark.x + gap + totalWidth <= area.x + area.width;
  const groupStart = fitsRight ? mark.x + gap : mark.x - gap - totalWidth;
  const index = sameTick.indexOf(mark);
  const previousWidth = widths
    .slice(0, index)
    .reduce((sum, width) => sum + width + gap, 0);
  const width = widths[index] ?? mark.label.length * 7 + 8;
  return Object.freeze({
    x: groupStart + previousWidth,
    y: area.y + 1,
    width,
    height: 11,
  });
}

export function hitTest(
  scene: EditorScene,
  area: EditorArea,
  point: Point,
): Hit | null {
  const bounds = areaRect(scene.geometry, area);
  if (!contains(bounds, point)) return null;

  if (area === 'tonnetz') {
    let nearest: TonnetzNode | null = null;
    let nearestDistance = Number.POSITIVE_INFINITY;
    for (const node of scene.tonnetz.nodes) {
      const dx = point.x - node.center.x;
      const dy = point.y - node.center.y;
      const distance = dx * dx + dy * dy;
      if (distance > node.radius * node.radius || distance >= nearestDistance)
        continue;
      nearest = node;
      nearestDistance = distance;
    }
    return nearest === null
      ? null
      : Object.freeze({
          kind: 'tonnetz-node',
          coord: nearest.coord,
          midi: nearest.midi,
        });
  }

  if (area === 'keyboard') {
    const blackKey = scene.keyboard.keys.find(
      (key) => key.black && contains(key.rect, point),
    );
    if (blackKey !== undefined)
      return Object.freeze({ kind: 'key', midi: blackKey.midi });
    const whiteKey = scene.keyboard.keys.find(
      (key) => !key.black && contains(key.rect, point),
    );
    return whiteKey === undefined
      ? null
      : Object.freeze({ kind: 'key', midi: whiteKey.midi });
  }

  if (area === 'ruler') {
    const mark = scene.ruler.marks
      .map((candidate) => ({
        candidate,
        label: rulerMarkLabelRect(scene.ruler.marks, bounds, candidate),
      }))
      .filter(({ label }) => contains(label, point))
      .sort(
        (left, right) =>
          Math.abs(point.x - left.candidate.x) -
          Math.abs(point.x - right.candidate.x),
      )[0]?.candidate;
    return mark === undefined
      ? Object.freeze({ kind: 'timeline', x: point.x })
      : Object.freeze({ kind: 'timeline-mark', tick: mark.tick as Tick });
  }

  if (area === 'velocity') {
    if (scene.velocity === null) return null;
    const nearest = scene.velocity.stems
      .map((stem, index) => ({
        stem,
        index,
        distance: Math.hypot(point.x - stem.x, point.y - stem.y),
      }))
      .filter(
        ({ stem, distance }) =>
          stem.editable && distance <= scene.geometry.velocityTipHandlePx,
      )
      .sort(
        (left, right) =>
          left.distance - right.distance ||
          Number(right.stem.selected) - Number(left.stem.selected) ||
          right.index - left.index,
      )[0]?.stem;
    return nearest === undefined
      ? null
      : Object.freeze({ kind: 'velocity-stem', id: nearest.id });
  }

  const candidates = scene.roll.notes
    .filter(({ rect, editable }) => editable && contains(rect, point))
    .reverse();
  const front = candidates[0];
  if (front !== undefined)
    return Object.freeze({
      kind: 'note',
      id: front.id,
      candidates: Object.freeze(candidates.map(({ id }) => id)),
      zone:
        point.x <
        front.rect.x +
          Math.min(scene.geometry.noteEdgeHandlePx, front.rect.width / 3)
          ? 'start'
          : point.x >=
              front.rect.x +
                front.rect.width -
                Math.min(scene.geometry.noteEdgeHandlePx, front.rect.width / 3)
            ? 'end'
            : 'body',
    });

  const row = scene.pitchRows.find(
    ({ y, height }) => point.y >= y - height / 2 && point.y < y + height / 2,
  );
  return row === undefined
    ? null
    : Object.freeze({ kind: 'roll-background', midi: row.midi, x: point.x });
}
