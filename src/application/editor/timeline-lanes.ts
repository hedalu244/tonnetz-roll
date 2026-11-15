export const TIMELINE_LANES = ['tempo', 'meter', 'scale'] as const;
export const RULER_ROWS = [...TIMELINE_LANES, 'bars'] as const;
export type RulerRow = (typeof RULER_ROWS)[number];
export type TimelineLane = (typeof TIMELINE_LANES)[number];
