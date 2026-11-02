import type { ScaleDefinition, Tick } from '../model';

export type TimelineDefaults = Readonly<{
  tempo: Readonly<{ microsecondsPerQuarter: number }>;
  meter: Readonly<{ numerator: number; denominator: number }>;
  scale: ScaleDefinition;
}>;

export type ScaleSegment = Readonly<{
  from: Tick;
  to: Tick;
  scale: ScaleDefinition;
}>;

export type BarBeat = Readonly<{
  bar: number;
  beat: number;
  tickInBeat: number;
}>;

export type TimeGridLine = Readonly<{
  tick: number;
  kind: 'bar' | 'beat';
  bar: number;
  beat: number;
}>;

export type GridKind = 'straight' | 'triplet' | 'dotted' | 'swing';

export type GridSpec = Readonly<{
  noteQuarters: number;
  kind: GridKind;
  swing: number;
}>;

export type GridSegment = Readonly<{
  start: number;
  end: number;
  barLength: number;
  firstLine: number;
  fullBars: number;
  fullLineCount: number;
  partialLineCount: number;
  lineCount: number;
}>;

export type GridMap = Readonly<{
  ppq: number;
  cell: number;
  kind: GridKind;
  swing: number;
  roundsToTicks: boolean;
  segments: readonly GridSegment[];
}>;
