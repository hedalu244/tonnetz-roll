import { describe, expect, test } from 'vitest';
import type { Tick } from '../../src/core/model';
import { secondsToTick, tempoAt, tickToSeconds } from '../../src/core/timeline';
import { createProject, deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';

describe('C07 tempo conversion', () => {
  test('converts a quarter note at 120 BPM to half a second', () => {
    const project = deepFreeze(createProject());

    expect(tickToSeconds(project, 960, timelineDefaults)).toBe(0.5);
    expect(secondsToTick(project, 0.5, timelineDefaults)).toBe(960);
    expect(
      secondsToTick(
        project,
        tickToSeconds(project, 480.5, timelineDefaults),
        timelineDefaults,
      ),
    ).toBeCloseTo(480.5, 12);
    expect(tickToSeconds(project, -10, timelineDefaults)).toBe(0);
    expect(secondsToTick(project, -10, timelineDefaults)).toBe(0);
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

    expect(tickToSeconds(project, 960, timelineDefaults)).toBe(0.5);
    expect(tickToSeconds(project, 1920, timelineDefaults)).toBe(1.5);
    expect(tickToSeconds(project, 2400, timelineDefaults)).toBe(1.625);
    expect(secondsToTick(project, 0.5, timelineDefaults)).toBe(960);
    expect(secondsToTick(project, 1.5, timelineDefaults)).toBe(1920);
    expect(secondsToTick(project, 1.625, timelineDefaults)).toBe(2400);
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

    expect(tickToSeconds(project, 1920, timelineDefaults)).toBe(1.5);
    expect(secondsToTick(project, 1.5, timelineDefaults)).toBe(1920);
  });

  test('uses defaults before a delayed first tempo event', () => {
    const project = deepFreeze(
      createProject({
        tempoMap: [{ at: 480 as Tick, microsecondsPerQuarter: 1_000_000 }],
      }),
    );
    expect(tickToSeconds(project, 480, timelineDefaults)).toBe(0.25);
    expect(tickToSeconds(project, 1440, timelineDefaults)).toBe(1.25);
    expect(secondsToTick(project, 1.25, timelineDefaults)).toBe(1440);
    expect(tempoAt(project, 240, timelineDefaults)).toEqual({
      at: 0,
      microsecondsPerQuarter: 500_000,
    });
  });

  test('uses the default tempo when the tempo map is empty', () => {
    const project = deepFreeze(createProject({ tempoMap: [] }));
    expect(tempoAt(project, 240, timelineDefaults)).toEqual({
      at: 0,
      microsecondsPerQuarter: 500_000,
    });
    expect(tickToSeconds(project, 960, timelineDefaults)).toBe(0.5);
    expect(secondsToTick(project, 0.5, timelineDefaults)).toBe(960);
  });
});
