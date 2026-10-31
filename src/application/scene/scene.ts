import {
  GM_PERCUSSION_CHANNEL,
  MIDI_NOTE_MAX,
  isPercussionTrack,
  type LatticeCoord,
  type LatticePitch,
  type MidiNote,
  type Note,
  type Project,
  type Tick,
} from '../../core/model';
import { activeNotesAt, barBeatAt, timeGridLines } from '../../core/timeline';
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
import type { ViewConfig } from '../config';
import type {
  EditorArea,
  EditorScene,
  PitchBand,
  PitchRow,
  Hit,
  KeyboardKey,
  RulerBar,
  SceneEmphasis,
  SceneGlow,
  SceneGridLine,
  SceneInput,
  SceneNoteRect,
  ScenePreview,
  TonnetzEdge,
  TonnetzEdgeKind,
  TonnetzNode,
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

function storedKey(midi: MidiNote, coord: LatticeCoord): string {
  return `${midi}:${pointKey(coord)}`;
}

function intersecting(rect: Rect, bounds: Rect): boolean {
  return (
    rect.x < bounds.x + bounds.width &&
    rect.x + rect.width > bounds.x &&
    rect.y < bounds.y + bounds.height &&
    rect.y + rect.height > bounds.y
  );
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
  project: Project,
  session: EditorSession,
  view: ViewConfig,
  size: Readonly<{ width: number; height: number }>,
  midiReference: Readonly<{ note: number; hz: number }>,
): ViewGeometry {
  const width = finiteNonNegative(size.width);
  const height = finiteNonNegative(size.height);
  const rulerHeight = Math.min(finiteNonNegative(view.rulerHeightPx), height);
  const tonnetzWidth = Math.min(
    finiteNonNegative(view.tonnetzAreaWidthPx),
    width,
  );
  const keyboardX = tonnetzWidth;
  const keyboardWidth = Math.min(
    finiteNonNegative(view.keyboardAreaWidthPx),
    Math.max(0, width - keyboardX),
  );
  const rollX = keyboardX + keyboardWidth;
  const rollWidth = Math.max(0, width - rollX);
  const pitchHeight = Math.max(0, height - rulerHeight);
  const layout = Object.freeze({
    tonnetz: Object.freeze({
      x: 0,
      y: rulerHeight,
      width: tonnetzWidth,
      height: pitchHeight,
    }),
    keyboard: Object.freeze({
      x: keyboardX,
      y: rulerHeight,
      width: keyboardWidth,
      height: pitchHeight,
    }),
    roll: Object.freeze({
      x: rollX,
      y: rulerHeight,
      width: rollWidth,
      height: pitchHeight,
    }),
    ruler: Object.freeze({
      x: rollX,
      y: 0,
      width: rollWidth,
      height: rulerHeight,
    }),
  });

  const rowHeight = finitePositive(session.viewport.pitchRowHeight, 1);
  const referenceHz = finitePositive(
    midiReference.hz,
    project.space.tuning.originHz,
  );
  const referenceNote = midiReference.note;
  const scrollY = Number.isFinite(session.viewport.scrollY)
    ? session.viewport.scrollY
    : 0;
  const pitchAxis = Object.freeze({
    referenceHz,
    referenceY:
      rulerHeight + (MIDI_NOTE_MAX - referenceNote) * rowHeight - scrollY,
    pixelsPerOctave: rowHeight * 12,
  });
  const pixelsPerTick = finitePositive(session.viewport.pixelsPerTick, 1);
  const timeAxis = Object.freeze({
    originTick: session.viewport.scrollTick,
    originX: rollX,
    pixelsPerTick,
  });

  const tonnetzScale = rowHeight * view.tonnetzHorizontalRatio;
  const transformResult = buildTonnetzTransform(
    project.space,
    {
      horizontalForm: view.tonnetzHorizontalForm,
      horizontalScale: tonnetzScale,
      originX:
        layout.tonnetz.x +
        layout.tonnetz.width / 2 +
        (Number.isFinite(session.viewport.tonnetzPanX)
          ? session.viewport.tonnetzPanX
          : 0),
    },
    pitchAxis,
  );

  return Object.freeze({
    layout,
    pitchAxis,
    timeAxis,
    tonnetz: transformResult.ok ? transformResult.value : null,
  });
}

export function buildViewGeometry(
  project: Project,
  session: EditorSession,
  view: ViewConfig,
  size: Readonly<{ width: number; height: number }>,
  midiReference: SceneInput['midiReference'],
): ViewGeometry {
  return makeViewGeometry(project, session, view, size, midiReference);
}

function midiForPitch(
  project: Project,
  pitch: LatticePitch,
  reference: SceneInput['midiReference'],
): MidiNote | null {
  const result = pitchToMidi(project.space, pitch, reference);
  return result.ok ? result.value : null;
}

function getEligibleNotes(input: SceneInput): readonly Note[] {
  return input.project.notes.filter((note) => {
    const track = input.project.tracks.find(({ id }) => id === note.trackId);
    return (
      track !== undefined &&
      !isPercussionTrack(track) &&
      (input.session.analysisTrack === 'all' ||
        note.trackId === input.session.analysisTrack)
    );
  });
}

function noteColorIndex(project: Project, trackId: Note['trackId']): number {
  return project.tracks.findIndex((track) => track.id === trackId);
}

function makeActiveSceneState(
  input: SceneInput,
  activeNotes: readonly Note[],
): Readonly<{
  midi: Set<MidiNote>;
  stored: Set<string>;
  glowByMidi: Map<MidiNote, SceneGlow>;
}> {
  const midi = new Set<MidiNote>();
  const stored = new Set<string>();
  const glowByMidi = new Map<MidiNote, SceneGlow>();
  const selectedIds = new Set(input.session.selection);
  for (const note of activeNotes) {
    const value = midiForPitch(input.project, note.pitch, input.midiReference);
    if (value !== null) {
      midi.add(value);
      stored.add(storedKey(value, note.pitch.coord));
      const glow = Object.freeze({
        level: selectedIds.has(note.id) ? 'selected' : 'active',
        colorIndex: noteColorIndex(input.project, note.trackId),
      }) satisfies SceneGlow;
      const previous = glowByMidi.get(value);
      if (
        previous === undefined ||
        glowPriority(glow.level) >= glowPriority(previous.level)
      ) {
        glowByMidi.set(value, glow);
      }
    }
  }
  return Object.freeze({ midi, stored, glowByMidi });
}

function glowPriority(level: SceneGlow['level']): number {
  switch (level) {
    case 'preview':
      return 0;
    case 'active':
      return 1;
    case 'selected':
      return 2;
  }
}

function previewIsAtDisplayHead(input: SceneInput): boolean {
  const preview = input.preview;
  return (
    preview !== null &&
    preview.duration !== null &&
    preview.start <= input.displayHead &&
    input.displayHead <= preview.start + preview.duration
  );
}

function addPreviewGlow(
  input: SceneInput,
  glowByMidi: Map<MidiNote, SceneGlow>,
  stored: Set<string>,
): void {
  const preview = input.preview;
  if (preview === null || !previewIsAtDisplayHead(input)) return;
  const midi = midiForPitch(input.project, preview.pitch, input.midiReference);
  if (midi === null) return;
  stored.add(storedKey(midi, preview.pitch.coord));
  if (!glowByMidi.has(midi)) {
    glowByMidi.set(
      midi,
      Object.freeze({
        level: 'preview',
        colorIndex: noteColorIndex(input.project, input.session.editTrackId),
      }),
    );
  }
}

function makeEmphasis(
  midi: MidiNote,
  mainMidi: ReadonlySet<MidiNote>,
  selectedMidi: ReadonlySet<MidiNote>,
  previewMidi: MidiNote | null,
  auditionMidi: ReadonlySet<MidiNote>,
  storedCoord: boolean,
): SceneEmphasis {
  return Object.freeze({
    main: mainMidi.has(midi),
    storedCoord,
    selected: selectedMidi.has(midi),
    preview: previewMidi === midi,
    audition: auditionMidi.has(midi),
  });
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

function buildTonnetzNodes(
  input: SceneInput,
  geometry: ViewGeometry,
  glowByMidi: ReadonlyMap<MidiNote, SceneGlow>,
  mainMidi: ReadonlySet<MidiNote>,
  selectedMidi: ReadonlySet<MidiNote>,
  previewMidi: MidiNote | null,
  auditionMidi: ReadonlySet<MidiNote>,
  stored: ReadonlySet<string>,
): readonly TonnetzNode[] {
  const transform = geometry.tonnetz;
  const area = geometry.layout.tonnetz;
  if (transform === null || area.width <= 0 || area.height <= 0) return [];
  const radius = finiteNonNegative(input.view.tonnetzNodeRadiusPx);
  const ringGap = finiteNonNegative(input.view.emphasisRingGapPx);
  const range = latticeRange(transform, area, radius);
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
      if (distanceX * distanceX + distanceY * distanceY > radius * radius) {
        continue;
      }
      const midi = midiForPitch(
        input.project,
        { basisId: input.project.space.basis.id, coord },
        input.midiReference,
      );
      if (midi === null) continue;
      const pc = pitchClass(midi);
      nodes.push(
        Object.freeze({
          coord,
          midi,
          center,
          radius,
          emphasisRadii: Object.freeze({
            storedCoord: radius + ringGap,
            selected: radius + ringGap * 2,
            preview: radius + ringGap * 3,
            audition: radius + ringGap * 4,
          }),
          label: NOTE_NAMES[pc] ?? 'C',
          diatonic: DIATONIC_PITCH_CLASSES.has(pc),
          glow: glowByMidi.get(midi) ?? null,
          emphasis: makeEmphasis(
            midi,
            mainMidi,
            selectedMidi,
            previewMidi,
            auditionMidi,
            stored.has(storedKey(midi, coord)),
          ),
        }),
      );
    }
  }
  return Object.freeze(nodes);
}

function edgeEndpoint(
  project: Project,
  transform: TonnetzTransform,
  coord: LatticeCoord,
  reference: SceneInput['midiReference'],
): Readonly<{ midi: MidiNote | null; point: Point }> {
  const midi = midiForPitch(
    project,
    { basisId: transform.basisId, coord },
    reference,
  );
  return Object.freeze({ midi, point: coordToPoint(transform, coord) });
}

function buildTonnetzEdges(
  input: SceneInput,
  transform: TonnetzTransform | null,
  nodes: readonly TonnetzNode[],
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
        const from = edgeEndpoint(
          input.project,
          transform,
          fromCoord,
          input.midiReference,
        );
        const to = edgeEndpoint(
          input.project,
          transform,
          toCoord,
          input.midiReference,
        );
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
  input: SceneInput,
  geometry: ViewGeometry,
  mainMidi: ReadonlySet<MidiNote>,
  selectedMidi: ReadonlySet<MidiNote>,
  previewMidi: MidiNote | null,
  auditionMidi: ReadonlySet<MidiNote>,
): Readonly<{ pitchRows: readonly PitchRow[]; keys: readonly KeyboardKey[] }> {
  const area = geometry.layout.roll;
  const keyboardArea = geometry.layout.keyboard;
  const height = finitePositive(input.session.viewport.pitchRowHeight, 1);
  const whiteKeys: KeyboardKey[] = [];
  const blackKeys: KeyboardKey[] = [];
  const pitchRows: PitchRow[] = [];

  for (let midiNumber = MIDI_NOTE_MAX; midiNumber >= 0; midiNumber -= 1) {
    const midi = midiNumber as MidiNote;
    const centerY = log2HzToY(
      geometry.pitchAxis,
      midiLog2(input.midiReference, midiNumber),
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
      emphasis: makeEmphasis(
        midi,
        mainMidi,
        selectedMidi,
        previewMidi,
        auditionMidi,
        false,
      ),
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
): readonly PitchBand[] {
  const bands: PitchBand[] = [];
  for (const row of pitchRows) {
    const glow = glowByMidi.get(row.midi);
    if (glow === undefined) continue;
    bands.push(
      Object.freeze({
        midi: row.midi,
        y: row.y,
        height: row.height,
        glow,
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
): number {
  let minimum = Number.POSITIVE_INFINITY;
  for (let index = 0; index < project.meterMap.length; index += 1) {
    const meter = project.meterMap[index];
    if (meter === undefined) continue;
    const next = project.meterMap[index + 1];
    const segmentEnd = next?.at ?? Number.POSITIVE_INFINITY;
    if (segmentEnd <= fromTick || meter.at >= toTick) continue;
    const beatTicks = (project.ppq * 4) / meter.denominator;
    const spacing = type === 'beat' ? beatTicks : beatTicks * meter.numerator;
    minimum = Math.min(minimum, spacing);
  }
  return minimum;
}

function buildGridLines(
  input: SceneInput,
  geometry: ViewGeometry,
): readonly SceneGridLine[] {
  const area = geometry.layout.roll;
  if (area.width <= 0) return [];
  const { timeAxis } = geometry;
  const fromTick = Math.max(0, timeAxis.originTick);
  const toTick = fromTick + area.width / timeAxis.pixelsPerTick;
  const minSpacing = finiteNonNegative(input.view.minGridLineSpacingPx);
  const barSpacing =
    minimumVisibleSpacing(input.project, fromTick, toTick, 'bar') *
    timeAxis.pixelsPerTick;
  const beatSpacing =
    minimumVisibleSpacing(input.project, fromTick, toTick, 'beat') *
    timeAxis.pixelsPerTick;
  const meterLength = input.project.meterMap.reduce(
    (largest, meter) =>
      Math.max(
        largest,
        (input.project.ppq * 4 * meter.numerator) / meter.denominator,
      ),
    0,
  );
  const gridStart = Math.max(0, fromTick - meterLength);
  const candidates = timeGridLines(input.project, gridStart, toTick).filter(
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

  if (input.session.snapEnabled) {
    const snapTicks = input.project.ppq * input.session.snapQuarters;
    if (
      Number.isFinite(snapTicks) &&
      snapTicks > 0 &&
      snapTicks * timeAxis.pixelsPerTick >= minSpacing
    ) {
      const first = Math.ceil(fromTick / snapTicks) * snapTicks;
      for (let tick = first; tick < toTick; tick += snapTicks) {
        const roundedTick = Math.round(tick);
        const x = tickToX(timeAxis, roundedTick as Tick);
        if (x < area.x || x >= area.x + area.width) continue;
        lines.push(
          Object.freeze({
            tick: roundedTick,
            x,
            kind: 'snap',
            bar: null,
            beat: null,
          }),
        );
      }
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

function timeLabel(project: Project, tick: number): string {
  const position = barBeatAt(project, tick);
  return `${position.bar}.${position.beat}.${Math.floor(position.tickInBeat)}`;
}

function buildSceneNotes(
  input: SceneInput,
  geometry: ViewGeometry,
  eligibleNotes: readonly Note[],
  activeNotes: readonly Note[],
): readonly SceneNoteRect[] {
  const area = geometry.layout.roll;
  if (area.width <= 0 || area.height <= 0) return [];
  const { timeAxis } = geometry;
  const visibleStart = Math.max(0, timeAxis.originTick);
  const visibleEnd = visibleStart + area.width / timeAxis.pixelsPerTick;
  const selected = new Set(input.session.selection);
  const trackOrder = new Map(
    input.project.tracks.map((track, index) => [track.id, index]),
  );
  const activeIds = new Set(activeNotes.map(({ id }) => id));
  const notes: SceneNoteRect[] = [];

  for (const note of eligibleNotes) {
    const endTick = note.start + note.duration;
    if (note.start >= visibleEnd || endTick <= visibleStart) continue;
    const midi = midiForPitch(input.project, note.pitch, input.midiReference);
    if (midi === null) continue;
    const resolved = resolvePitch(input.project.space, note.pitch);
    if (!resolved.ok) continue;
    const centerY = log2HzToY(geometry.pitchAxis, resolved.value.log2Hz);
    const x = tickToX(timeAxis, note.start);
    const noteHeight = finitePositive(input.session.viewport.pitchRowHeight, 1);
    const rect = Object.freeze({
      x,
      y: centerY - noteHeight / 2,
      width: note.duration * timeAxis.pixelsPerTick,
      height: noteHeight,
    });
    if (!intersecting(rect, area)) continue;
    const trackPosition = trackOrder.get(note.trackId);
    if (trackPosition === undefined) continue;
    const position = barBeatAt(input.project, note.start);
    const label = `${noteName(midi)}、${position.bar}.${position.beat}、${readableLength(note.duration, input.project.ppq)}`;
    notes.push(
      Object.freeze({
        id: note.id,
        trackOrder: trackPosition,
        colorIndex: noteColorIndex(input.project, note.trackId),
        midi,
        rect,
        selected: selected.has(note.id),
        active: activeIds.has(note.id),
        label,
      }),
    );
  }
  return Object.freeze(notes);
}

function buildPreview(
  input: SceneInput,
  geometry: ViewGeometry,
): ScenePreview | null {
  const preview = input.preview;
  if (preview === null) return null;
  const midi = midiForPitch(input.project, preview.pitch, input.midiReference);
  const resolved = resolvePitch(input.project.space, preview.pitch);
  const centerY = resolved.ok
    ? log2HzToY(geometry.pitchAxis, resolved.value.log2Hz)
    : geometry.layout.roll.y;
  const valid = midi !== null && preview.duration !== null;
  const duration = preview.duration;
  const endTick = duration === null ? preview.start : preview.start + duration;
  const lengthLabel =
    valid && duration !== null
      ? readableLength(duration, input.project.ppq)
      : '作成できません';
  const endLabel = valid ? timeLabel(input.project, endTick) : '作成できません';
  const sceneWidth = geometry.layout.roll.x + geometry.layout.roll.width;
  const sceneHeight = geometry.layout.roll.y + geometry.layout.roll.height;
  const labelWidth = (lengthLabel.length + endLabel.length + 3) * 11;
  const preferredX = preview.sourcePoint.x + 8;
  const candidateX =
    preferredX + labelWidth <= sceneWidth - 4
      ? preferredX
      : preview.sourcePoint.x - labelWidth - 8;
  const labelX = Math.min(
    Math.max(4, candidateX),
    Math.max(4, sceneWidth - labelWidth - 4),
  );
  const labelY = Math.min(
    Math.max(12, preview.sourcePoint.y - 34),
    Math.max(12, sceneHeight - 4),
  );
  return Object.freeze({
    pitch: preview.pitch,
    midi,
    colorIndex: noteColorIndex(input.project, input.session.editTrackId),
    rect: Object.freeze({
      x: tickToX(geometry.timeAxis, preview.start),
      y: centerY - finitePositive(input.session.viewport.pitchRowHeight, 1) / 2,
      width:
        valid && duration !== null
          ? duration * geometry.timeAxis.pixelsPerTick
          : 0,
      height: finitePositive(input.session.viewport.pitchRowHeight, 1),
    }),
    valid,
    sourcePoint: preview.sourcePoint,
    labelPosition: Object.freeze({
      x: labelX,
      y: labelY,
    }),
    lengthLabel,
    endLabel,
  });
}

function buildRulerBars(
  input: SceneInput,
  geometry: ViewGeometry,
): readonly RulerBar[] {
  const area = geometry.layout.ruler;
  if (area.width <= 0) return [];
  const fromTick = Math.max(0, geometry.timeAxis.originTick);
  const toTick = fromTick + area.width / geometry.timeAxis.pixelsPerTick;
  const largestBar = input.project.meterMap.reduce(
    (largest, meter) =>
      Math.max(
        largest,
        (input.project.ppq * 4 * meter.numerator) / meter.denominator,
      ),
    0,
  );
  const lines = timeGridLines(
    input.project,
    Math.max(0, fromTick - largestBar),
    toTick,
  ).filter(({ kind, tick }) => {
    const x = tickToX(geometry.timeAxis, tick as Tick);
    return kind === 'bar' && x >= area.x && x < area.x + area.width;
  });
  const minimumSpacing = finiteNonNegative(input.view.minBarLabelSpacingPx);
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

export function buildScene(input: SceneInput): EditorScene {
  const geometry = buildViewGeometry(
    input.project,
    input.session,
    input.view,
    input.size,
    input.midiReference,
  );
  const eligibleNotes = getEligibleNotes(input);
  const activeNotes = activeNotesAt(
    { ...input.project, notes: eligibleNotes },
    input.displayHead,
  );
  const active = makeActiveSceneState(input, activeNotes);
  const mainMidi = active.midi;
  const stored = active.stored;
  const glowByMidi = new Map(active.glowByMidi);
  addPreviewGlow(input, glowByMidi, stored);
  const selectedNotes = eligibleNotes.filter(({ id }) =>
    input.session.selection.includes(id),
  );
  const selectedMidi = new Set<MidiNote>();
  for (const note of selectedNotes) {
    const midi = midiForPitch(input.project, note.pitch, input.midiReference);
    if (midi !== null) selectedMidi.add(midi);
  }
  const previewMidi =
    input.preview === null
      ? null
      : midiForPitch(input.project, input.preview.pitch, input.midiReference);
  const auditionMidi = new Set(input.auditionMidi);
  const nodes = buildTonnetzNodes(
    input,
    geometry,
    glowByMidi,
    mainMidi,
    selectedMidi,
    previewMidi,
    auditionMidi,
    stored,
  );
  const edges = buildTonnetzEdges(input, geometry.tonnetz, nodes);
  const pitch = buildPitchRowsAndKeys(
    input,
    geometry,
    mainMidi,
    selectedMidi,
    previewMidi,
    auditionMidi,
  );
  const pitchBands = buildPitchBands(pitch.pitchRows, glowByMidi);
  const editPosition = barBeatAt(input.project, input.session.editHead);
  return Object.freeze({
    geometry,
    tonnetz: Object.freeze({ nodes, edges }),
    keyboard: Object.freeze({ keys: pitch.keys }),
    pitchRows: pitch.pitchRows,
    pitchBands,
    roll: Object.freeze({
      gridLines: buildGridLines(input, geometry),
      notes: buildSceneNotes(input, geometry, eligibleNotes, activeNotes),
      preview: buildPreview(input, geometry),
    }),
    ruler: Object.freeze({ bars: buildRulerBars(input, geometry) }),
    editHead: Object.freeze({
      x: tickToX(geometry.timeAxis, input.session.editHead),
      label: `${editPosition.bar}.${editPosition.beat}.${Math.floor(editPosition.tickInBeat)}`,
    }),
    playHeadX:
      input.playHead === null
        ? null
        : tickToX(geometry.timeAxis, input.playHead as Tick),
  });
}

function areaRect(geometry: ViewGeometry, area: EditorArea): Rect {
  return geometry.layout[area];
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

  if (area === 'ruler') return Object.freeze({ kind: 'timeline', x: point.x });

  const candidates = scene.roll.notes
    .filter(({ rect }) => contains(rect, point))
    .map(({ id }) => id)
    .reverse();
  const front = candidates[0];
  if (front !== undefined)
    return Object.freeze({
      kind: 'note',
      id: front,
      candidates: Object.freeze(candidates),
    });

  const row = scene.pitchRows.find(
    ({ y, height }) => point.y >= y - height / 2 && point.y < y + height / 2,
  );
  return row === undefined
    ? null
    : Object.freeze({ kind: 'roll-background', midi: row.midi, x: point.x });
}
