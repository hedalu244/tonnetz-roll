import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import type { Tick } from '../../src/core/model';
import {
  secondsToTick as secondsToTickApi,
  tickToSeconds as tickToSecondsApi,
} from '../../src/core/timeline';
import { createProject, deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';

const tickToSeconds = (
  project: Parameters<typeof tickToSecondsApi>[0],
  tick: number,
) => tickToSecondsApi(project, tick, timelineDefaults);
const secondsToTick = (
  project: Parameters<typeof secondsToTickApi>[0],
  seconds: number,
) => secondsToTickApi(project, seconds, timelineDefaults);

describe('C07 tempo properties', () => {
  test('round-trips ticks and increases elapsed seconds for increasing ticks', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 32767 }),
        fc.integer({ min: 1000, max: 10_000_000 }),
        fc.array(
          fc.record({
            delta: fc.integer({ min: 1, max: 5000 }),
            microsecondsPerQuarter: fc.integer({ min: 1000, max: 10_000_000 }),
          }),
          { maxLength: 8 },
        ),
        fc.integer({ min: 0, max: 100_000 }),
        (ppq, initialTempo, changes, tick) => {
          let at = 0;
          const tempoMap = [
            {
              at: 0 as Tick,
              microsecondsPerQuarter: initialTempo,
            },
          ];
          for (const change of changes) {
            at += change.delta;
            tempoMap.push({
              at: at as Tick,
              microsecondsPerQuarter: change.microsecondsPerQuarter,
            });
          }
          const project = deepFreeze(createProject({ ppq, tempoMap }));
          const seconds = tickToSeconds(project, tick);
          const roundTrip = secondsToTick(project, seconds);
          const laterSeconds = tickToSeconds(project, tick + 1);

          expect(Math.abs(roundTrip - tick)).toBeLessThanOrEqual(1e-7);
          expect(laterSeconds).toBeGreaterThan(seconds);
        },
      ),
    );
  });
});
