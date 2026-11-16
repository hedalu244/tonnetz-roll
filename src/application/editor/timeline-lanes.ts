import type { ScaleDefinition } from '../../core/model';

export const TIMELINE_LANES = ['tempo', 'meter', 'scale'] as const;
export const RULER_ROWS = [...TIMELINE_LANES, 'bars'] as const;
export type RulerRow = (typeof RULER_ROWS)[number];
export type TimelineLane = (typeof TIMELINE_LANES)[number];
export type TimelinePointValue =
  | Readonly<{ lane: 'tempo'; bpm: number }>
  | Readonly<{ lane: 'meter'; numerator: number; denominator: number }>
  | Readonly<{ lane: 'scale'; scale: ScaleDefinition }>;
