import { describe, expect, test } from 'vitest';
import {
  isPercussionTrack as isModelPercussionTrack,
  makeAudioSeconds,
  makeRunId,
  makeVoiceId,
  type AudioSeconds,
  type BasisId,
  type Note,
  type NoteId,
  type Project,
  type RunId,
  type Tick,
  type TickDuration,
  type Track,
  type TrackId,
} from '../../src/core/model';
import {
  isPercussionTrack,
  playbackTick,
  planWindow,
  startTransport,
  transportEndsAt,
} from '../../src/application/transport';
import { createProject, deepFreeze } from '../fixtures/project';

function audioSeconds(value: number): AudioSeconds {
  const result = makeAudioSeconds(value);
  if (!result.ok) throw new Error('fixture audio time is invalid');
  return result.value;
}

function runId(value: string): RunId {
  const result = makeRunId(value);
  if (!result.ok) throw new Error('fixture run ID is invalid');
  return result.value;
}

function makeTrack(id: string, midiChannel = 0): Track {
  return { id: id as TrackId, name: id, midiChannel };
}

function makeNote(
  id: string,
  start: number,
  duration: number,
  trackId = 'track-1',
  coord: Readonly<{ u: number; v: number }> = { u: 0, v: 0 },
): Note {
  const base = createProject().notes[0]!;
  return {
    ...base,
    id: id as NoteId,
    trackId: trackId as TrackId,
    start: start as Tick,
    duration: duration as TickDuration,
    pitch: { ...base.pitch, coord },
  };
}

function makePlaying(
  project: Project,
  startTick = 0,
  startedAt = 0,
  run = 'run-1',
) {
  const state = startTransport(
    project,
    startTick as Tick,
    runId(run),
    audioSeconds(startedAt),
  );
  if (state === null) throw new Error('fixture transport did not start');
  return state;
}

function window(from: number, to: number, initial = false) {
  return deepFreeze({
    from: audioSeconds(from),
    to: audioSeconds(to),
    initial,
  });
}

describe('C07 transport', () => {
  test('advances from a fake audio clock across a tempo change', () => {
    const project = deepFreeze(
      createProject({
        notes: [makeNote('tempo-note', 480, 1200)],
        tempoMap: [
          { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
          { at: 960 as Tick, microsecondsPerQuarter: 1_000_000 },
        ],
      }),
    );
    const state = makePlaying(project, 480, 10);

    expect(playbackTick(state, audioSeconds(10.25))).toBe(960);
    expect(playbackTick(state, audioSeconds(10.75))).toBe(1440);
    expect(
      playbackTick(deepFreeze({ status: 'stopped' }), audioSeconds(10)),
    ).toBe(null);
  });

  test('plays sustained notes for their remaining duration without doubling the head note', () => {
    const project = deepFreeze(
      createProject({
        notes: [
          makeNote('sustained', 240, 480),
          makeNote('at-head', 480, 240),
          makeNote('ends-at-head', 240, 240),
        ],
      }),
    );
    const state = makePlaying(project, 480, 3);
    const plans = planWindow(state, window(3, 3.5, true), {
      includeSustainedAtStart: true,
    });

    expect(
      plans.map(({ voiceId, startsAt, endsAt }) => ({
        voiceId,
        startsAt,
        endsAt,
      })),
    ).toEqual([
      {
        voiceId: expect.stringContaining('sustained'),
        startsAt: audioSeconds(3),
        endsAt: audioSeconds(3.125),
      },
      {
        voiceId: expect.stringContaining('at-head'),
        startsAt: audioSeconds(3),
        endsAt: audioSeconds(3.125),
      },
    ]);
    expect(
      planWindow(state, window(3, 3.5, true), {
        includeSustainedAtStart: false,
      }).map(({ voiceId }) => voiceId),
    ).toHaveLength(1);
  });

  test('assigns a boundary onset to exactly one adjacent half-open window', () => {
    const project = deepFreeze(
      createProject({ notes: [makeNote('boundary', 480, 240)] }),
    );
    const state = makePlaying(project);
    const options = { includeSustainedAtStart: false } as const;
    const before = planWindow(state, window(0, 0.25), options);
    const after = planWindow(state, window(0.25, 0.5), options);

    expect(before).toEqual([]);
    expect(after).toHaveLength(1);
    expect(after[0]?.startsAt).toBe(audioSeconds(0.25));
  });

  test('plans every onset once across adjacent windows and orders chords by onset', () => {
    const project = deepFreeze(
      createProject({
        notes: [
          makeNote('later', 960, 240),
          makeNote('chord-a', 480, 240, 'track-1', { u: 1, v: 0 }),
          makeNote('chord-b', 480, 240, 'track-1', { u: 0, v: 1 }),
          makeNote('first', 0, 240),
        ],
      }),
    );
    const state = makePlaying(project);
    const options = { includeSustainedAtStart: false } as const;
    const windows = [window(0, 0.25), window(0.25, 0.5), window(0.5, 1.5)];
    const plans = windows.flatMap((range) => planWindow(state, range, options));
    const counts = new Map<string, number>();
    for (const plan of plans) {
      const key = String(plan.voiceId);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }

    expect(plans.map(({ startsAt }) => startsAt)).toEqual([
      audioSeconds(0),
      audioSeconds(0.25),
      audioSeconds(0.25),
      audioSeconds(0.5),
    ]);
    expect(new Set(plans.map(({ voiceId }) => voiceId)).size).toBe(4);
    expect([...counts.values()]).toEqual([1, 1, 1, 1]);
    expect(transportEndsAt(state)).toBe(audioSeconds(0.625));
  });

  test('excludes percussion tracks and shares the model classification', () => {
    const melody = makeTrack('melody');
    const drums = makeTrack('drums', 9);
    const project = deepFreeze(
      createProject({
        tracks: [melody, drums],
        notes: [
          makeNote('melodic', 0, 240, 'melody'),
          makeNote('drum', 0, 480, 'drums'),
        ],
      }),
    );
    const state = makePlaying(project);

    expect(isPercussionTrack(drums)).toBe(true);
    expect(isPercussionTrack(melody)).toBe(false);
    expect(isPercussionTrack(drums)).toBe(isModelPercussionTrack(drums));
    expect(
      planWindow(state, window(0, 1), { includeSustainedAtStart: false }).map(
        ({ voiceId }) => voiceId,
      ),
    ).toHaveLength(1);
    expect(transportEndsAt(state)).toBe(audioSeconds(0.125));
  });

  test('does not start an empty project or a project after its final note', () => {
    const empty = deepFreeze(createProject({ notes: [] }));
    const oneNote = deepFreeze(
      createProject({ notes: [makeNote('last', 240, 240)] }),
    );

    expect(
      startTransport(empty, 0 as Tick, runId('empty'), audioSeconds(0)),
    ).toBe(null);
    expect(
      startTransport(oneNote, 480 as Tick, runId('after'), audioSeconds(0)),
    ).toBeNull();
  });

  test('skips notes whose pitch cannot be resolved', () => {
    const unresolved = makeNote('unresolved', 0, 240);
    const project = deepFreeze(
      createProject({
        notes: [
          {
            ...unresolved,
            pitch: { ...unresolved.pitch, basisId: 'unknown-basis' as BasisId },
          },
        ],
      }),
    );

    expect(
      startTransport(project, 0 as Tick, runId('unresolved'), audioSeconds(0)),
    ).toBeNull();
  });

  test('creates distinct voices for duplicate notes and separate runs', () => {
    const project = deepFreeze(
      createProject({
        notes: [
          makeNote('duplicate-a', 0, 240),
          makeNote('duplicate-b', 0, 240),
        ],
      }),
    );
    const firstRun = makePlaying(project, 0, 0, 'run-a');
    const secondRun = makePlaying(project, 0, 0, 'run-b');
    const options = { includeSustainedAtStart: false } as const;
    const firstIds = planWindow(firstRun, window(0, 0.2), options).map(
      ({ voiceId }) => voiceId,
    );
    const secondIds = planWindow(secondRun, window(0, 0.2), options).map(
      ({ voiceId }) => voiceId,
    );

    expect(new Set(firstIds).size).toBe(2);
    expect(firstIds.every((id) => !secondIds.includes(id))).toBe(true);
  });

  test('keeps the playback plan tied to its immutable project version', () => {
    const project = deepFreeze(
      createProject({ notes: [makeNote('snapshot', 0, 240)] }),
    );
    const state = makePlaying(project);
    const editedProject = deepFreeze(
      createProject({ notes: [makeNote('snapshot', 0, 720)] }),
    );
    const plans = planWindow(state, window(0, 1), {
      includeSustainedAtStart: false,
    });

    expect(state.project).toBe(project);
    expect(editedProject).not.toBe(project);
    expect(editedProject.notes[0]?.duration).toBe(720);
    expect(plans).toHaveLength(1);
    expect(plans[0]?.endsAt).toBe(audioSeconds(0.125));
    expect(transportEndsAt(state)).toBe(audioSeconds(0.125));
  });

  test('plans 1000 short windows quickly for a 50000-note project', () => {
    const base = createProject().notes[0]!;
    const notes = Array.from({ length: 50_000 }, (_, index) => ({
      ...base,
      id: `benchmark-${index}` as NoteId,
      start: (index * 480) as Tick,
      duration: 240 as TickDuration,
    }));
    const project = deepFreeze(createProject({ notes }));
    const state = startTransport(
      project,
      0 as Tick,
      runId('benchmark-run'),
      audioSeconds(0),
    );
    if (state === null) throw new Error('benchmark transport did not start');

    const options = { includeSustainedAtStart: false } as const;
    const ranges = Array.from({ length: 1000 }, (_, index) =>
      window(index * 0.025, (index + 1) * 0.025, index === 0),
    );
    let plannedVoices = 0;
    const startedAt = performance.now();
    for (const range of ranges) {
      plannedVoices += planWindow(state, range, options).length;
    }
    const elapsed = performance.now() - startedAt;

    expect(plannedVoices).toBeGreaterThan(0);
    expect(elapsed).toBeLessThan(200);
  }, 30_000);

  test('accepts finite nonnegative audio times only', () => {
    expect(makeVoiceId('voice-1').ok).toBe(true);
    expect(makeVoiceId('')).toMatchObject({
      ok: false,
      error: { code: 'empty-voice-id' },
    });
    expect(makeRunId('')).toMatchObject({
      ok: false,
      error: { code: 'empty-run-id' },
    });
    expect(makeAudioSeconds(0).ok).toBe(true);
    expect(makeAudioSeconds(1.25).ok).toBe(true);
    expect(makeAudioSeconds(-0.1)).toMatchObject({
      ok: false,
      error: { code: 'invalid-audio-seconds' },
    });
    expect(makeAudioSeconds(Number.POSITIVE_INFINITY).ok).toBe(false);
  });
});
