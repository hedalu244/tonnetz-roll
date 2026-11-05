import type {
  BasisId,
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

export type TonnetzLayout = Readonly<{
  horizontalForm: readonly [number, number];
  horizontalScale: number;
  originX: number;
}>;

export type TonnetzTransform = Readonly<{
  basisId: BasisId;
  origin: Point;
  uVector: Point;
  vVector: Point;
  inverseMatrix: readonly [number, number, number, number];
  projection: RepresentativeProjection;
  pitchAxis: PitchAxis;
  originLog2Hz: number;
  generatorLog2s: readonly [number, number];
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

export type MidiNoteAtYErrorCode =
  'InvalidAxis' | 'InvalidReference' | 'OutOfMidiRange';

export type MidiNoteAtYError = Readonly<{
  code: MidiNoteAtYErrorCode;
  message: string;
}>;
