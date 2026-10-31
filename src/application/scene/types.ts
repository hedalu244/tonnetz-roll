import type {
  LatticeCoord,
  LatticePitch,
  MidiNote,
  NoteId,
  Project,
  Tick,
  TickDuration,
} from '../../core/model';
import type {
  Point,
  PitchAxis,
  Rect,
  TimeAxis,
  TonnetzTransform,
} from '../../core/geometry';
import type { EditorSession } from '../editor';
import type { MidiPitchReference } from '../../core/pitch';
import type { ViewConfig } from '../config';

export type EditorArea = 'tonnetz' | 'keyboard' | 'roll' | 'ruler';
export type SceneSize = Readonly<{ width: number; height: number }>;

export type NotePreview = Readonly<{
  pitch: LatticePitch;
  start: Tick;
  duration: TickDuration | null;
  sourcePoint: Point;
}>;

export type SceneInput = Readonly<{
  project: Project;
  session: EditorSession;
  preview: NotePreview | null;
  auditionMidi: readonly MidiNote[];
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
}>;

export type SceneEmphasis = Readonly<{
  main: boolean;
  storedCoord: boolean;
  selected: boolean;
  preview: boolean;
  audition: boolean;
}>;

export type GlowLevel = 'preview' | 'active' | 'selected';

export type SceneGlow = Readonly<{ level: GlowLevel; colorIndex: number }>;

export type PitchBand = Readonly<{
  midi: MidiNote;
  y: number;
  height: number;
  glow: SceneGlow;
}>;

export type TonnetzNode = Readonly<{
  coord: LatticeCoord;
  midi: MidiNote;
  center: Point;
  radius: number;
  emphasisRadii: Readonly<{
    storedCoord: number;
    selected: number;
    preview: number;
    audition: number;
  }>;
  label: string;
  diatonic: boolean;
  emphasis: SceneEmphasis;
  glow: SceneGlow | null;
}>;

export type TonnetzEdgeKind = 'minor-third' | 'major-third' | 'fifth';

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
  emphasis: SceneEmphasis;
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
  kind: 'bar' | 'beat' | 'snap';
  bar: number | null;
  beat: number | null;
}>;

export type SceneNoteRect = Readonly<{
  id: NoteId;
  trackOrder: number;
  colorIndex: number;
  midi: MidiNote;
  rect: Rect;
  selected: boolean;
  active: boolean;
  label: string;
}>;

export type ScenePreview = Readonly<{
  pitch: LatticePitch;
  midi: MidiNote | null;
  colorIndex: number;
  rect: Rect;
  valid: boolean;
  sourcePoint: Point;
  labelPosition: Point;
  lengthLabel: string;
  endLabel: string;
}>;

export type RulerBar = Readonly<{
  tick: number;
  x: number;
  bar: number;
  label: string | null;
}>;

export type SceneHead = Readonly<{ x: number; label: string }>;

export type EditorScene = Readonly<{
  geometry: ViewGeometry;
  tonnetz: Readonly<{
    nodes: readonly TonnetzNode[];
    edges: readonly TonnetzEdge[];
  }>;
  keyboard: Readonly<{ keys: readonly KeyboardKey[] }>;
  pitchRows: readonly PitchRow[];
  pitchBands: readonly PitchBand[];
  roll: Readonly<{
    gridLines: readonly SceneGridLine[];
    notes: readonly SceneNoteRect[];
    preview: ScenePreview | null;
  }>;
  ruler: Readonly<{ bars: readonly RulerBar[] }>;
  editHead: SceneHead;
  playHeadX: number | null;
}>;

export type Hit =
  | Readonly<{ kind: 'tonnetz-node'; coord: LatticeCoord; midi: MidiNote }>
  | Readonly<{ kind: 'key'; midi: MidiNote }>
  | Readonly<{ kind: 'note'; id: NoteId; candidates: readonly NoteId[] }>
  | Readonly<{ kind: 'roll-background'; midi: MidiNote; x: number }>
  | Readonly<{ kind: 'timeline'; x: number }>;

export type { Project, Tick, TickDuration, NoteId };
