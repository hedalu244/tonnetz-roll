import type { ScaleDefinition } from '../../src/core/model';
import type { TimelineDefaults } from '../../src/core/timeline';
import { gridMap as makeGridMap } from '../../src/core/timeline';
import type { GridMap, GridSpec } from '../../src/core/timeline';
import type { Project } from '../../src/core/model';

const fixtureScale: ScaleDefinition = Object.freeze({
  fifths: 0,
  mode: 'major',
});

export const timelineDefaults: TimelineDefaults = Object.freeze({
  tempo: Object.freeze({ microsecondsPerQuarter: 500_000 }),
  meter: Object.freeze({ numerator: 4, denominator: 4 }),
  scale: fixtureScale,
});

export function gridMapWithDefaults(project: Project, grid: GridSpec): GridMap {
  return makeGridMap(project, grid, timelineDefaults);
}
