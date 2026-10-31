import { describe, expect, test } from 'vitest';
import type { Tick } from '../../src/core/model';
import { secondsToTick, tickToSeconds } from '../../src/core/timeline';
import { createProject, deepFreeze } from '../fixtures/project';

describe('C07 tempo conversion', () => {
  test('converts a quarter note at 120 BPM to half a second', () => {
    const project = deepFreeze(createProject());

    expect(tickToSeconds(project, 960)).toBe(0.5);
    expect(secondsToTick(project, 0.5)).toBe(960);
    expect(secondsToTick(project, tickToSeconds(project, 480.5))).toBeCloseTo(
      480.5,
      12,
    );
    expect(tickToSeconds(project, -10)).toBe(0);
    expect(secondsToTick(project, -10)).toBe(0);
  });

  test('integrates tempo changes and uses the new tempo at its exact tick', () => {
    const project = deepFreeze(
      createProject({
        tempoMap: [
          { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
          { at: 960 as Tick, microsecondsPerQuarter: 1_000_000 },
          { at: 1920 as Tick, microsecondsPerQuarter: 250_000 },
        ],
      }),
    );

    expect(tickToSeconds(project, 960)).toBe(0.5);
    expect(tickToSeconds(project, 1920)).toBe(1.5);
    expect(tickToSeconds(project, 2400)).toBe(1.625);
    expect(secondsToTick(project, 0.5)).toBe(960);
    expect(secondsToTick(project, 1.5)).toBe(1920);
    expect(secondsToTick(project, 1.625)).toBe(2400);
  });

  test('extends the final tempo beyond the last tempo point', () => {
    const project = deepFreeze(
      createProject({
        tempoMap: [
          { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
          { at: 960 as Tick, microsecondsPerQuarter: 1_000_000 },
        ],
      }),
    );

    expect(tickToSeconds(project, 1920)).toBe(1.5);
    expect(secondsToTick(project, 1.5)).toBe(1920);
  });
});
