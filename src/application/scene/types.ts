import type {
  PythagoreanMonzo,
  NoteId,
  Project,
  Tick,
  TickDuration,
  Velocity,
} from '../../core/model';
import type { DragSpan, ResolvedTonnetzShape } from '../../core/geometry';
import type {
  Point,
  PitchAxis,
  Rect,
  TimeAxis,
  TonnetzTransform,
} from '../../core/geometry';
import type {
  EditorAreaLayout,
  EditorSession,
  RulerRow,
  SceneSize,
  ScrollExtent,
  TimelineLane,
  TimelineMaps,
} from '../editor';
import type { PitchSystem } from '../../core/pitch';
import type {
  NoteStyle,
  GlowStyle,
  OklchValue,
  SurfaceStyle,
  RowStyle,
  LayoutPreferences,
  TonnetzDisplayPreferences,
  ResolvedAppearance,
  ViewConfig,
  PointerEditingPreferences,
} from '../config';
import type { TimelineDefaults } from '../../core/timeline';

export type EditorArea = 'tonnetz' | 'keyboard' | 'roll' | 'velocity' | 'ruler';
export type { SceneSize } from '../editor';
export type SceneNoteEditing = Pick<
  PointerEditingPreferences,
  'noteEdgeHandlePx' | 'resizeLeftEnabled'
>;

export type ContentOffsets = Readonly<{
  tonnetz: Point;
  keyboard: Point;
  roll: Point;
  ruler: Point;
  velocity: Point;
}>;

export type LayoutAnchor = Readonly<{
  layoutPreferences: LayoutPreferences;
  size: SceneSize;
}>;

export type NotePreview = Readonly<{
  trackId: Project['tracks'][number]['id'];
  pitch: PythagoreanMonzo;
  direction: DragSpan['direction'];
  start: Tick;
  duration: TickDuration | null;
  velocity: Velocity;
  sourcePoint: Point | null;
}>;

export type SceneInput = Readonly<{
  project: Project;
  timelineMaps: TimelineMaps | null;
  timelineDefaults: TimelineDefaults;
  timelineEditor: Readonly<{ lane: TimelineLane; at: Tick }> | null;
  appearance: ResolvedAppearance;
  session: EditorSession;
  previews: readonly NotePreview[];
  hiddenNoteIds: readonly NoteId[];
  velocityPreview: ReadonlyMap<NoteId, Velocity>;
  marquee: Rect | null;
  displayHead: number;
  playHead: number | null;
  view: ViewConfig;
  tonnetzShape: ResolvedTonnetzShape | null;
  tonnetzDisplay: TonnetzDisplayPreferences;
  noteEditing: SceneNoteEditing;
  pitchSystem: PitchSystem;
  size: SceneSize;
  layoutPreferences: LayoutPreferences;
  layoutAnchor: LayoutAnchor | null;
}>;

export type ViewGeometry = Readonly<{
  layout: EditorAreaLayout;
  contentLayout: EditorAreaLayout;
  contentOffsets: ContentOffsets;
  pitchAxis: PitchAxis;
  timeAxis: TimeAxis;
  tonnetz: TonnetzTransform | null;
  noteEdgeHandlePx: number;
  resizeLeftEnabled: boolean;
  velocityTipHandlePx: number;
  loopEdgeHitPx: number;
  velocityValueArea: Rect;
}>;

export type GlowLevel = 'active' | 'selected';

export type SceneGlow = Readonly<{ level: GlowLevel; style: GlowStyle }>;

export type SceneTint = Readonly<{ style: GlowStyle }>;

export type PitchBand = Readonly<{
  step: number;
  y: number;
  height: number;
  glow: SceneGlow | null;
  previewGlow: SceneTint | null;
}>;

export type TonnetzNode = Readonly<{
  pitch: PythagoreanMonzo;
  step: number;
  stepInPeriod: number;
  colorIndex: number | null;
  keyShape: 'white' | 'black' | null;
  noteName: string | null;
  center: Point;
  radius: number;
  emphasisRadii: Readonly<{ ringRadius: number }>;
  label: string | null;
  inScale: boolean | null;
  style: SurfaceStyle;
  glow: SceneGlow | null;
  previewGlow: SceneTint | null;
  subGlow: SceneTint | null;
  previewSubGlow: SceneTint | null;
}>;

export type TonnetzEdgeKind = number;

export type TonnetzMetrics = Readonly<{
  edgeWidth: number;
  nodeBorderWidth: number;
  ringWidth: number;
  labelFontSize: number;
}>;

export type TonnetzEdge = Readonly<{
  kind: TonnetzEdgeKind;
  fromPitch: PythagoreanMonzo;
  toPitch: PythagoreanMonzo;
  from: Point;
  to: Point;
  fromStep: number | null;
  toStep: number | null;
}>;

export type KeyboardKey = Readonly<{
  step: number;
  stepInPeriod: number;
  colorIndex: number | null;
  keyShape: 'white' | 'black' | null;
  noteName: string | null;
  centerY: number;
  rect: Rect;
  centerRect: Rect;
  black: boolean;
  inScale: boolean | null;
  style: SurfaceStyle;
  label: string | null;
}>;

export type PitchRow = Readonly<{
  step: number;
  y: number;
  height: number;
  black: boolean;
  rect: Rect;
  inScale: boolean | null;
  style: RowStyle;
  colorSegments: readonly SceneRowSegment[];
}>;

export type SceneGridLine = Readonly<{
  tick: number;
  x: number;
  kind: 'bar' | 'beat' | 'grid';
  bar: number | null;
  beat: number | null;
}>;

export type SceneColorSegment = Readonly<{
  from: Tick;
  to: Tick;
  rect: Rect;
  style: NoteStyle;
}>;

export type SceneRowSegment = Readonly<{
  from: Tick;
  to: Tick;
  rect: Rect;
  inScale: boolean | null;
  style: RowStyle;
}>;

export type SceneNoteRect = Readonly<{
  id: NoteId;
  step: number;
  rect: Rect;
  colorSegments: readonly SceneColorSegment[];
  outline: OklchValue;
  selected: boolean;
  active: boolean;
  editable: boolean;
  label: string;
}>;

export type VelocityStem = Readonly<{
  id: NoteId;
  x: number;
  y: number;
  style: NoteStyle;
  selected: boolean;
  editable: boolean;
  velocity: Velocity;
  previewLabelPosition: Point | null;
}>;

export type VelocityValueLine = Readonly<{ value: number; y: number }>;

export type ScenePreview = Readonly<{
  trackId: Project['tracks'][number]['id'];
  pitch: PythagoreanMonzo;
  step: number | null;
  rect: Rect;
  colorSegments: readonly SceneColorSegment[];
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
  tick: Tick;
  x: number;
  label: string;
  labelRect: Rect;
  selected: boolean;
}>;

export type RulerCarried = Readonly<{
  tick: Tick | null;
  label: string;
  labelRect: Rect;
  selected: boolean;
}>;

export type RulerEditorTarget = Readonly<{
  lane: TimelineLane;
  tick: Tick;
  x: number;
  label: string;
}>;

export type RulerLaneScene = Readonly<{
  marks: readonly RulerMark[];
  carried: RulerCarried | null;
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
  velocity: Readonly<{
    stems: readonly VelocityStem[];
    area: Rect;
    valueLines: readonly VelocityValueLine[];
  }> | null;
  ruler: Readonly<{
    bars: readonly RulerBar[];
    lanes: Readonly<Record<TimelineLane, RulerLaneScene>>;
    editorTarget: RulerEditorTarget | null;
    loop: Readonly<{
      x: number;
      width: number;
      startTick: Tick;
      endTick: Tick;
      enabled: boolean;
    }> | null;
    labelFontPx: number;
    labelPaddingPx: number;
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
  | Readonly<{
      kind: 'tonnetz-node';
      pitch: PythagoreanMonzo;
      step: number;
    }>
  | Readonly<{ kind: 'key'; step: number }>
  | Readonly<{
      kind: 'note';
      id: NoteId;
      step: number;
      candidates: readonly NoteId[];
      zone: 'body' | 'start' | 'end';
    }>
  | Readonly<{
      kind: 'roll-background';
      step: number;
      x: number;
    }>
  | Readonly<{ kind: 'timeline'; x: number; row: RulerRow }>
  | Readonly<{ kind: 'timeline-mark'; tick: Tick; lane: TimelineLane }>
  | Readonly<{ kind: 'loop-edge'; edge: 'start' | 'end'; tick: Tick }>
  | Readonly<{ kind: 'velocity-stem'; id: NoteId }>;

export type { Project, Tick, TickDuration, NoteId };
