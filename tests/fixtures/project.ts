import type {
  BasisId,
  NoteId,
  Project,
  Tick,
  TickDuration,
  TrackId,
  Velocity,
} from '../../src/core/model';

export function createProject(overrides: Partial<Project> = {}): Project {
  const project: Project = {
    schemaVersion: 0,
    title: 'Fixture project',
    ppq: 960,
    space: {
      basis: {
        id: 'basis-1' as BasisId,
        generators: [
          { two: 5, three: -3 },
          { two: -6, three: 4 },
        ],
      },
      tuning: {
        kind: 'equal-step',
        originHz: 261.625565,
        periodRatio: { numerator: 2, denominator: 1 },
        stepsPerPeriod: 12,
        generatorSteps: [7, 4],
      },
    },
    tracks: [
      {
        id: 'track-1' as TrackId,
        name: 'Track 1',
        midiChannel: 0,
        color: { l: 0.72, c: 0.17, h: 145, alpha: 1 },
        passthrough: [],
      },
    ],
    conductorEvents: [],
    notes: [
      {
        id: 'note-1' as NoteId,
        trackId: 'track-1' as TrackId,
        pitch: {
          basisId: 'basis-1' as BasisId,
          coord: { u: 0, v: 0 },
        },
        start: 0 as Tick,
        duration: 240 as TickDuration,
        velocity: 96 as Velocity,
      },
    ],
    tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 500000 }],
    meterMap: [{ at: 0 as Tick, numerator: 4, denominator: 4 }],
    scaleMap: [],
  };

  return { ...project, ...overrides };
}

export function deepFreeze<T>(value: T): T {
  if (ArrayBuffer.isView(value)) return value;
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.keys(value).forEach((key) => {
      const child = (value as Record<string, unknown>)[key];
      deepFreeze(child);
    });
  }

  return value;
}
