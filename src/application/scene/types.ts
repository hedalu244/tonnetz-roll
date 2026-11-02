import type {
  LatticeCoord,
  LatticePitch,
  MidiNote,
  NoteId,
  Project,
  Tick,
  TickDuration,
  Velocity,
} from '../../core/model';
import type { DragSpan } from '../../core/geometry';
import type {
  Point,
  PitchAxis,
  Rect,
  TimeAxis,
  TonnetzTransform,
} from '../../core/geometry';
import type { EditorSession, SceneSize, ScrollExtent } from '../editor';
import type { MidiPitchReference } from '../../core/pitch';
import type { ViewConfig } from '../config';
import type { TimelineDefaults } from '../../core/timeline';

export type EditorArea = 'tonnetz' | 'keyboard' | 'roll' | 'velocity' | 'ruler';
export type { SceneSize } from '../editor';

export type NotePreview = Readonly<{
  trackId: Project['tracks'][number]['id'];
  pitch: LatticePitch;
  direction: DragSpan['direction'];
  start: Tick;
  duration: TickDuration | null;
  sourcePoint: Point | null;
}>;

export type SceneInput = Readonly<{
  project: Project;
  timelineDefaults: TimelineDefaults;
  session: EditorSession;
  previews: readonly NotePreview[];
  hiddenNoteIds: readonly NoteId[];
  velocityPreview: ReadonlyMap<NoteId, Velocity>;
  marquee: Rect | null;
  displayHead: number;
  playHead: number | null;
  view: ViewConfig;
  midiReference: MidiPitchReference;
  size: SceneSize;
}>;

export type ViewGeometry = Readonly<{
  layout: Readonly<Record<EditorArea, Rect>>;
  pitchAxis: PitchAxis;
  timeAxis: TimeAxis;
  tonnetz: TonnetzTransform | null;
  noteEdgeHandlePx: number;
  velocityTipHandlePx: number;
}>;

export type GlowLevel = 'active' | 'selected';

export type SceneGlow = Readonly<{ level: GlowLevel; colorIndex: number }>;

export type SceneTint = Readonly<{ colorIndex: number }>;

export type PitchBand = Readonly<{
  midi: MidiNote;
  y: number;
  height: number;
  glow: SceneGlow | null;
  previewGlow: SceneTint | null;
}>;

export type TonnetzNode = Readonly<{
  coord: LatticeCoord;
  midi: MidiNote;
  center: Point;
  radius: number;
  emphasisRadii: Readonly<{ ringRadius: number }>;
  label: string | null;
  diatonic: boolean;
  glow: SceneGlow | null;
  previewGlow: SceneTint | null;
  subGlow: SceneTint | null;
  previewSubGlow: SceneTint | null;
}>;

export type TonnetzEdgeKind = 'minor-third' | 'major-third' | 'fifth';

export type TonnetzMetrics = Readonly<{
  edgeWidth: number;
  nodeBorderWidth: number;
  ringWidth: number;
  labelFontSize: number;
}>;

export type TonnetzEdge = Readonly<{
  kind: TonnetzEdgeKind;
  fromCoord: LatticeCoord;
  toCoord: LatticeCoord;
  from: Point;
  to: Point;
  fromMidi: MidiNote | null;
  toMidi: MidiNote | null;
}>;

export type KeyboardKey = Readonly<{
  midi: MidiNote;
  centerY: number;
  rect: Rect;
  centerRect: Rect;
  black: boolean;
  label: string | null;
}>;

export type PitchRow = Readonly<{
  midi: MidiNote;
  y: number;
  height: number;
  black: boolean;
  rect: Rect;
}>;

export type SceneGridLine = Readonly<{
  tick: number;
  x: number;
  kind: 'bar' | 'beat' | 'grid';
  bar: number | null;
  beat: number | null;
}>;

export type SceneNoteRect = Readonly<{
  id: NoteId;
  colorIndex: number;
  midi: MidiNote;
  rect: Rect;
  selected: boolean;
  active: boolean;
  editable: boolean;
  label: string;
}>;

export type VelocityStem = Readonly<{
  id: NoteId;
  x: number;
  y: number;
  colorIndex: number;
  selected: boolean;
  editable: boolean;
  velocity: Velocity;
}>;

export type ScenePreview = Readonly<{
  trackId: Project['tracks'][number]['id'];
  pitch: LatticePitch;
  midi: MidiNote | null;
  colorIndex: number;
  rect: Rect;
  valid: boolean;
}>;

export type ScenePreviewLabel = Readonly<{
  position: Point;
  lengthLabel: string;
  endLabel: string;
  valid: boolean;
}>;

export type RulerBar = Readonly<{
  tick: number;
  x: number;
  bar: number;
  label: string | null;
}>;

export type RulerMark = Readonly<{
  tick: number;
  x: number;
  kind: 'tempo' | 'meter';
  label: string;
}>;

export type SceneHead = Readonly<{ x: number; label: string }>;

export type EditorScene = Readonly<{
  geometry: ViewGeometry;
  tonnetz: Readonly<{
    nodes: readonly TonnetzNode[];
    edges: readonly TonnetzEdge[];
    metrics: TonnetzMetrics;
  }>;
  keyboard: Readonly<{ keys: readonly KeyboardKey[] }>;
  pitchRows: readonly PitchRow[];
  pitchBands: readonly PitchBand[];
  roll: Readonly<{
    gridLines: readonly SceneGridLine[];
    notes: readonly SceneNoteRect[];
    previews: readonly ScenePreview[];
    previewLabel: ScenePreviewLabel | null;
    marquee: Rect | null;
  }>;
  velocity: Readonly<{ stems: readonly VelocityStem[]; area: Rect }> | null;
  velocityPreview: ReadonlyMap<NoteId, Velocity>;
  ruler: Readonly<{
    bars: readonly RulerBar[];
    marks: readonly RulerMark[];
    loop: Readonly<{ x: number; width: number; enabled: boolean }> | null;
  }>;
  scroll: Readonly<{
    time: ScrollExtent;
    pitch: ScrollExtent;
    timeBar: Rect;
    pitchBar: Rect;
  }> | null;
  editHead: SceneHead;
  playHeadX: number | null;
}>;

export type Hit =
  | Readonly<{ kind: 'tonnetz-node'; coord: LatticeCoord; midi: MidiNote }>
  | Readonly<{ kind: 'key'; midi: MidiNote }>
  | Readonly<{
      kind: 'note';
      id: NoteId;
      candidates: readonly NoteId[];
      zone: 'body' | 'start' | 'end';
    }>
  | Readonly<{ kind: 'roll-background'; midi: MidiNote; x: number }>
  | Readonly<{ kind: 'timeline'; x: number }>
  | Readonly<{ kind: 'timeline-mark'; tick: Tick }>
  | Readonly<{ kind: 'velocity-stem'; id: NoteId }>;

export type { Project, Tick, TickDuration, NoteId };
