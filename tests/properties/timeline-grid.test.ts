import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import type { Tick } from '../../src/core/model';
import type { GridSpec } from '../../src/core/timeline';
import {
  gridLineAfter,
  gridLineBefore,
  gridLinesIn,
} from '../../src/core/timeline';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import { createDefaultProject } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const project = deepFreeze(createDefaultProject());

describe('timeline grid properties', () => {
  test('grid lines are strictly increasing and line neighbors match the range', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(0.0625, 0.125, 0.25, 0.5, 1, 2),
        fc.constantFrom('straight', 'triplet', 'dotted', 'swing'),
        fc.integer({ min: 0, max: 10_000 }),
        fc.integer({ min: 0, max: 75 }),
        (noteQuarters, kind, tick, swingPercent) => {
          const spec = deepFreeze({
            noteQuarters,
            kind,
            swing: swingPercent / 100,
          } satisfies GridSpec);
          const map = gridMap(project, spec);
          const candidates = gridLinesIn(map, 0, tick + 6000);
          expect(
            candidates.every(
              (line, index) => index === 0 || candidates[index - 1]! < line,
            ),
          ).toBe(true);

          const previous = candidates.filter((line) => line < tick).at(-1) ?? 0;
          const next = candidates.find((line) => line > tick);
          expect(gridLineBefore(map, tick as Tick)).toBe(previous);
          expect(next).toBeDefined();
          expect(gridLineAfter(map, tick as Tick)).toBe(next);
        },
      ),
    );
  });
});
