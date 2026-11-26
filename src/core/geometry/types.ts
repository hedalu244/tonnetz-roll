import type {
  MonzoForm,
  PythagoreanMonzo,
  RepresentativeProjection,
  Tick,
  TickDuration,
} from '../model';
import type { GridMap } from '../timeline';

export type Point = Readonly<{ x: number; y: number }>;
export type Rect = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

export type PitchAxis = Readonly<{
  referenceHz: number;
  referenceY: number;
  pixelsPerOctave: number;
}>;

export type TimeAxis = Readonly<{
  originTick: Tick;
  originX: number;
  pixelsPerTick: number;
}>;

export type TonnetzDeformation = Readonly<{
  mirrored: boolean;
  stretch: number;
  shear: number;
}>;

export type TonnetzLayout = Readonly<{
  horizontalForm: MonzoForm;
  horizontalScale: number;
  originX: number;
  deformation: TonnetzDeformation;
}>;

export type TonnetzAxis = Readonly<{
  interval: PythagoreanMonzo;
  horizontalPosition: number;
  drawEdge: boolean;
}>;
export type TonnetzShape = Readonly<{
  axes: readonly [TonnetzAxis, TonnetzAxis];
  extraEdges: readonly PythagoreanMonzo[];
  nodeSize: number;
}>;
export type ResolvedTonnetzShape = Readonly<{
  horizontalForm: MonzoForm;
  deformation: TonnetzDeformation;
  edges: readonly PythagoreanMonzo[];
  nodeSize: number;
}>;
export type TonnetzShapeError = Readonly<{
  code:
    | 'InvalidShape'
    | 'ParallelAxes'
    | 'ZeroEdge'
    | 'DegenerateShape'
    | 'OutOfRange';
  message: string;
}>;

export type TonnetzTransform = Readonly<{
  origin: Point;
  twoVector: Point;
  threeVector: Point;
  projection: RepresentativeProjection;
  pitchAxis: PitchAxis;
  originLog2Hz: number;
  log2Sizes: MonzoForm;
}>;

export type SnapPolicy = Readonly<{
  enabled: boolean;
  grid: GridMap;
  rounding: 'nearest' | 'floor';
}>;

export type DurationPolicy = Readonly<{
  clickDuration: TickDuration;
  minDuration: TickDuration;
  dragThresholdPx: number;
  snap: SnapPolicy;
}>;

export type DragSpan = Readonly<{
  direction: 'forward' | 'backward';
  duration: TickDuration;
  dragged: boolean;
}>;

export type GeometryErrorCode =
  'InvalidAxis' | 'InvalidLayout' | 'DegenerateTransform';

export type GeometryError = Readonly<{
  code: GeometryErrorCode;
  message: string;
}>;

export type StepAtYErrorCode =
  | 'InvalidAxis'
  | 'InvalidCoordinate'
  | 'InvalidSystem'
  | 'NonDiscreteSystem'
  | 'OutOfRange';

export type StepAtYError = Readonly<{
  code: StepAtYErrorCode;
  message: string;
}>;
