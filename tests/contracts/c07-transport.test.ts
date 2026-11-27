import { describe, expect, test } from 'vitest';
import {
  isPercussionTrack,
  makeAudioSeconds,
  makeRunId,
  makeVelocity,
  makeVoiceId,
  type AudioSeconds,
  type Note,
  type NoteId,
  type Project,
  type PythagoreanMonzo,
  type RunId,
  type Tick,
  type TickDuration,
  type Track,
  type TrackId,
  type Velocity,
} from '../../src/core/model';
import {
  continuePastSongEnd,
  playbackPosition,
  playbackTick,
  planWindow,
  passthroughChase,
  passthroughChaseAt,
  passthroughMessages,
  metronomeVoices,
  overlappingVoices,
  retargetTransport as retargetTransportApi,
  seekTransport,
  samePlaybackInput,
  startTransport as startTransportApi,
  staleVoiceCuts,
  sustainedVoiceIds,
  transportEndsAt,
  type LoopRequest,
  type PlayingState,
  type TransportEndMode,
} from '../../src/application/transport';
import type { VoicePlan } from '../../src/ports';
import {
  audibleTrackIds,
  soundsPercussion,
} from '../../src/application/editor';
import { createProject, deepFreeze } from '../fixtures/project';
import { createDefaultSession } from '../../src/composition/defaults';
import { timelineDefaults } from '../fixtures/timeline';

function startTransport(
  project: Project,
  startTick: Tick,
  run: RunId,
  startedAt: AudioSeconds,
  loop: LoopRequest,
  endMode: TransportEndMode = 'song',
) {
  return startTransportApi(
    project,
    startTick,
    run,
    startedAt,
    loop,
    timelineDefaults,
    endMode,
  );
}

describe('soundsPercussion', () => {
  test('reports whether each sound destination plays percussion', () => {
    expect(soundsPercussion('built-in')).toBe(false);
    expect(soundsPercussion('midi-device')).toBe(true);
    expect(soundsPercussion('soundfont')).toBe(true);
  });
});

function retargetTransport(
  state: PlayingState,
  project: Project,
  now: AudioSeconds,
  loop: LoopRequest,
) {
  return retargetTransportApi(state, project, now, loop, timelineDefaults);
}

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
  return {
    id: id as TrackId,
    name: id,
    midiChannel,
    color: { l: 0.72, c: 0.17, h: 145, alpha: 1 },
    passthrough: [],
  };
}

function makeNote(
  id: string,
  start: number,
  duration: number,
  trackId = 'track-1',
  pitch: PythagoreanMonzo = { two: 0, three: 0 },
): Note {
  const base = createProject().notes[0]!;
  return {
    ...base,
    id: id as NoteId,
    trackId: trackId as TrackId,
    start: start as Tick,
    duration: duration as TickDuration,
    pitch,
  };
}

function makePlaying(
  project: Project,
  startTick = 0,
  startedAt = 0,
  run = 'run-1',
  loop: LoopRequest = null,
) {
  const state = startTransport(
    project,
    startTick as Tick,
    runId(run),
    audioSeconds(startedAt),
    loop,
  );
  if (state === null) throw new Error('fixture transport did not start');
  return state;
}

function retarget(
  state: ReturnType<typeof makePlaying>,
  project: Project,
  now: AudioSeconds,
) {
  const loop =
    state.loop === null
      ? null
      : { start: state.loop.startTick, end: state.loop.endTick };
  return retargetTransport(state, project, now, loop);
}

function options(
  state: ReturnType<typeof makePlaying>,
  includeSustainedAtStart: boolean,
) {
  return deepFreeze({
    includeSustainedAtStart,
    audibleTrackIds: new Set(state.plan.map(({ note }) => note.trackId)),
  });
}

function window(from: number, to: number, initial = false) {
  return deepFreeze({
    from: audioSeconds(from),
    to: audioSeconds(to),
    initial,
  });
}

describe('C07 transport', () => {
  test('ignores project changes that do not affect playback inputs', () => {
    const project = deepFreeze(createProject());
    expect(samePlaybackInput(project, project)).toBe(true);
    expect(
      samePlaybackInput(
        project,
        deepFreeze({
          ...project,
          scaleMap: [
            { at: 0 as Tick, scale: { fifths: 2, mode: 'minor' as const } },
          ],
          title: 'Renamed',
          conductorEvents: [],
        }),
      ),
    ).toBe(true);
    const originalTrack = project.tracks[0]!;
    for (const metadataChange of [
      { ...project, tracks: [...project.tracks] },
      {
        ...project,
        tracks: [{ ...originalTrack, name: 'Renamed' }],
      },
      {
        ...project,
        tracks: [
          {
            ...originalTrack,
            color: { l: 0.5, c: 0.2, h: 120, alpha: 1 },
          },
        ],
      },
    ])
      expect(samePlaybackInput(project, deepFreeze(metadataChange))).toBe(true);

    const playbackChanges = [
      { ...project, notes: [...project.notes] },
      { ...project, tempoMap: [...project.tempoMap] },
      { ...project, meterMap: [...project.meterMap] },
      {
        ...project,
        tracks: [
          { ...originalTrack, midiChannel: originalTrack.midiChannel + 1 },
        ],
      },
      { ...project, ppq: project.ppq + 1 },
      { ...project, space: { ...project.space } },
    ];
    for (const changed of playbackChanges)
      expect(samePlaybackInput(project, deepFreeze(changed))).toBe(false);
  });

  test('plays empty timeline maps using defaults and keeps them in the state', () => {
    const note = makeNote('default-timeline-note', 960, 960);
    const project = deepFreeze(
      createProject({
        notes: [note],
        tempoMap: [],
        meterMap: [],
        scaleMap: [],
      }),
    );
    const state = startTransportApi(
      project,
      0 as Tick,
      runId('default-timeline-run'),
      audioSeconds(0),
      null,
      timelineDefaults,
    );
    expect(state).not.toBeNull();
    if (state === null) return;
    expect(state.timelineDefaults).toBe(timelineDefaults);
    expect(
      planWindow(state, window(0, 1), options(state, false)).map(
        ({ startsAt }) => startsAt,
      ),
    ).toEqual([audioSeconds(0.5)]);

    const delayed = deepFreeze(
      createProject({
        notes: [makeNote('delayed-tempo-note', 960, 240)],
        tempoMap: [{ at: 480 as Tick, microsecondsPerQuarter: 1_000_000 }],
        meterMap: [],
        scaleMap: [],
      }),
    );
    const delayedState = makePlaying(delayed);
    expect(
      planWindow(delayedState, window(0, 1), options(delayedState, false)).map(
        ({ startsAt }) => startsAt,
      ),
    ).toEqual([audioSeconds(0.75)]);
  });

  test('uses default meter for metronome beats and whole-song loop bounds', () => {
    const project = deepFreeze(
      createProject({
        notes: [makeNote('default-loop-note', 0, 1000)],
        tempoMap: [],
        meterMap: [],
        scaleMap: [],
      }),
    );
    const state = makePlaying(project, 0, 0, 'default-meter-run', 'whole-song');
    expect(state.loop?.endTick).toBe(3840);
    const velocity = makeVelocity(100);
    expect(velocity.ok).toBe(true);
    if (!velocity.ok) return;
    expect(
      metronomeVoices(state, window(0, 1.1), {
        barHz: 1760,
        beatHz: 880,
        seconds: 0.03,
        velocity: velocity.value,
      }).map(({ startsAt, frequencyHz }) => [startsAt, frequencyHz]),
    ).toEqual([
      [audioSeconds(0), 1760],
      [audioSeconds(0.5), 880],
      [audioSeconds(1), 880],
    ]);
  });

  test('resolves mute and solo combinations with mute taking precedence', () => {
    const melody = makeTrack('track-1');
    const harmony = makeTrack('harmony', 1);
    const drums = makeTrack('drums', 9);
    const project = deepFreeze(
      createProject({ tracks: [melody, harmony, drums], notes: [] }),
    );
    const view = (muted: boolean, soloed: boolean) => ({
      visible: true,
      locked: true,
      muted,
      soloed,
    });
    const cases = [
      [{}, ['track-1', 'harmony']],
      [{ [melody.id]: view(true, false) }, ['harmony']],
      [{ [harmony.id]: view(true, false) }, ['track-1']],
      [
        {
          [melody.id]: view(true, false),
          [harmony.id]: view(true, false),
        },
        [],
      ],
      [{ [melody.id]: view(false, true) }, ['track-1']],
      [{ [harmony.id]: view(false, true) }, ['harmony']],
      [{ [melody.id]: view(true, true) }, []],
      [
        { [melody.id]: view(false, true), [harmony.id]: view(false, true) },
        ['track-1', 'harmony'],
      ],
      [{ [drums.id]: view(false, true) }, ['track-1', 'harmony']],
    ] as const;

    for (const [trackViews, expected] of cases) {
      const session = deepFreeze({
        ...createDefaultSession(project),
        trackViews,
      });
      expect([...audibleTrackIds(project, session, 'built-in')].sort()).toEqual(
        [...expected].sort(),
      );
    }
  });

  test('filters muted tracks from scheduled onsets and sustained initial notes', () => {
    const project = deepFreeze(
      createProject({
        tracks: [makeTrack('track-1'), makeTrack('harmony', 1)],
        notes: [
          makeNote('sustained-muted', 0, 960, 'track-1'),
          makeNote('sustained-audible', 0, 960, 'harmony'),
          makeNote('later-muted', 960, 240, 'track-1'),
          makeNote('later-audible', 960, 240, 'harmony'),
        ],
      }),
    );
    const state = makePlaying(project, 480, 3);
    const onlyHarmony = new Set([makeTrack('harmony', 1).id]);
    const plans = planWindow(state, window(3, 3.5, true), {
      includeSustainedAtStart: true,
      audibleTrackIds: onlyHarmony,
    });

    expect(plans.map(({ voiceId }) => voiceId)).toEqual([
      expect.stringContaining('sustained-audible'),
      expect.stringContaining('later-audible'),
    ]);
  });

  test('returns voice IDs for half-open overlaps in sustainedVoiceIds', () => {
    const project = deepFreeze(
      createProject({
        notes: [
          makeNote('active-before', 0, 960),
          makeNote('starts-before-to', 720, 240),
          makeNote('starts-at-to', 960, 240),
        ],
      }),
    );
    const state = makePlaying(project, 480, 3);
    const selectedTracks = new Set([project.tracks[0]!.id]);
    const idFor = (id: string, start: number) => {
      const result = makeVoiceId(
        `${state.runId.length}:${state.runId}${id.length}:${id}:${start}:0`,
      );
      if (!result.ok) throw new Error('fixture voice ID is invalid');
      return result.value;
    };

    expect(
      sustainedVoiceIds(
        state,
        selectedTracks,
        audioSeconds(3.125),
        audioSeconds(3.25),
      ),
    ).toEqual([idFor('active-before', 0), idFor('starts-before-to', 720)]);
    expect(
      sustainedVoiceIds(
        state,
        selectedTracks,
        audioSeconds(3.25),
        audioSeconds(3.5),
      ),
    ).toEqual([idFor('starts-at-to', 960)]);
  });

  test('moves with a fake audio clock across a tempo change', () => {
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

  test('maps playback ticks through loop passes and wraps exactly at the end', () => {
    const project = deepFreeze(
      createProject({ notes: [makeNote('loop-note', 0, 1920)] }),
    );
    const state = makePlaying(project, 0, 3, 'loop-run', {
      start: 0 as Tick,
      end: 960 as Tick,
    });

    expect(state.loop).toEqual({
      startTick: 0,
      endTick: 960,
      startSeconds: 0,
      endSeconds: 0.5,
    });
    expect(playbackTick(state, audioSeconds(3.25))).toBe(480);
    expect(playbackTick(state, audioSeconds(3.5))).toBe(0);
    expect(playbackTick(state, audioSeconds(3.75))).toBe(480);
    expect(playbackTick(state, audioSeconds(4))).toBe(0);
    expect(transportEndsAt(state)).toBeNull();
  });

  test('enables a loop when playback starts before or inside it, but not after it', () => {
    const project = deepFreeze(
      createProject({ notes: [makeNote('loop-note', 0, 2400)] }),
    );
    const loop = { start: 480 as Tick, end: 1440 as Tick };
    const before = makePlaying(project, 0, 0, 'before', loop);
    const inside = makePlaying(project, 720, 0, 'inside', loop);
    const after = makePlaying(project, 1680, 0, 'after', loop);

    expect(before.loop).toEqual({
      startTick: 480,
      endTick: 1440,
      startSeconds: 0.25,
      endSeconds: 0.75,
    });
    expect(inside.loop).toEqual(before.loop);
    expect(after.loop).toBeNull();
  });

  test('starts a range loop from its start when playback begins at its end', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [
          makeNote('before', 0, 960),
          makeNote('head', 480, 240),
          makeNote('cross', 1200, 480),
          makeNote('after', 1440, 240),
        ],
      }),
    );
    const state = makePlaying(project, 1440, 0, 'range-at-end', {
      start: 480 as Tick,
      end: 1440 as Tick,
    });
    const initial = planWindow(
      state,
      window(0, 0.1, true),
      options(state, true),
    );
    const secondPass = planWindow(state, window(1, 1.1), options(state, false));

    expect(state.loop).not.toBeNull();
    expect(transportEndsAt(state)).toBeNull();
    expect(playbackTick(state, audioSeconds(0))).toBe(480);
    expect(playbackTick(state, audioSeconds(0.25))).toBe(720);
    expect(initial).toHaveLength(1);
    expect(initial[0]).toMatchObject({
      voiceId: expect.stringMatching(/:head:480:1$/),
      startsAt: audioSeconds(0),
    });
    expect(
      initial.some(({ voiceId }) =>
        ['before', 'cross', 'after'].some((id) => String(voiceId).includes(id)),
      ),
    ).toBe(false);
    expect(secondPass).toHaveLength(1);
    expect(secondPass[0]).toMatchObject({
      voiceId: expect.stringMatching(/:head:480:2$/),
      startsAt: audioSeconds(1),
    });
  });

  test('does not enter a range loop when playback starts one tick after its end', () => {
    const project = deepFreeze(
      createProject({ ppq: 480, notes: [makeNote('after-range', 1440, 240)] }),
    );
    const state = makePlaying(project, 1441, 0, 'range-one-tick-after', {
      start: 480 as Tick,
      end: 1440 as Tick,
    });

    expect(state.loop).toBeNull();
  });

  test('enters a range loop when requested at the current playback end tick', () => {
    const project = deepFreeze(
      createProject({ ppq: 480, notes: [makeNote('head', 0, 1920)] }),
    );
    const state = makePlaying(project);
    const now = audioSeconds(1);
    const next = retargetTransport(state, project, now, {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const voices = planWindow(next, window(1, 1.1), options(next, false));

    expect(next.loop).not.toBeNull();
    expect(playbackTick(next, now)).toBe(0);
    expect(voices).toHaveLength(1);
    expect(voices[0]).toMatchObject({
      voiceId: expect.stringMatching(/:head:0:1$/),
      startsAt: now,
    });
  });

  test('splits a scheduling window at the loop boundary and clips note endings', () => {
    const project = deepFreeze(
      createProject({
        notes: [
          makeNote('loop-head', 0, 240),
          makeNote('boundary-note', 840, 240),
        ],
      }),
    );
    const state = makePlaying(project, 0, 3, 'split-run', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const plans = planWindow(state, window(3.4, 3.6), options(state, false));

    expect(
      plans.map(({ voiceId, startsAt, endsAt }) => ({
        voiceId: String(voiceId),
        startsAt,
        endsAt,
      })),
    ).toEqual([
      {
        voiceId: expect.stringContaining('boundary-note'),
        startsAt: audioSeconds(3.4375),
        endsAt: audioSeconds(3.5),
      },
      {
        voiceId: expect.stringContaining('loop-head'),
        startsAt: audioSeconds(3.5),
        endsAt: audioSeconds(3.625),
      },
    ]);
  });

  test('does not replay notes that began before the loop on later passes', () => {
    const project = deepFreeze(
      createProject({
        notes: [
          makeNote('before-loop', 0, 1440),
          makeNote('inside-loop', 960, 240),
        ],
      }),
    );
    const state = makePlaying(project, 0, 3, 'later-pass', {
      start: 480 as Tick,
      end: 1440 as Tick,
    });
    const plans = planWindow(state, window(3.75, 4.25), options(state, false));

    expect(
      plans.map(({ voiceId, startsAt }) => ({
        voiceId: String(voiceId),
        startsAt,
      })),
    ).toEqual([
      {
        voiceId: expect.stringContaining('inside-loop'),
        startsAt: audioSeconds(4),
      },
    ]);
  });

  test('uses a distinct pass in repeated voice IDs and sustained voice queries', () => {
    const project = deepFreeze(
      createProject({ notes: [makeNote('repeat', 0, 1920)] }),
    );
    const state = makePlaying(project, 0, 3, 'repeat-run', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const ids = planWindow(state, window(3, 4), options(state, false)).map(
      ({ voiceId }) => String(voiceId),
    );
    const sustained = sustainedVoiceIds(
      state,
      new Set([project.tracks[0]!.id]),
      audioSeconds(3.25),
      audioSeconds(3.75),
    ).map(String);

    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
    expect(sustained).toHaveLength(2);
    expect(new Set(sustained).size).toBe(2);
  });

  test('plans metronome clicks from changing bar and beat lines for each pass', () => {
    const project = deepFreeze(
      createProject({
        notes: [makeNote('metronome-host', 0, 240)],
        meterMap: [
          { at: 0 as Tick, numerator: 4, denominator: 4 },
          { at: 480 as Tick, numerator: 3, denominator: 16 },
        ],
      }),
    );
    const state = makePlaying(project, 0, 3, 'click-run', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const velocity = makeVelocity(100);
    if (!velocity.ok) throw new Error('fixture velocity is invalid');
    const clicks = metronomeVoices(state, window(3, 4.1), {
      barHz: 1760,
      beatHz: 880,
      seconds: 0.03,
      velocity: velocity.value,
    });

    expect(
      clicks.map(({ voiceId, frequencyHz, startsAt }) => ({
        voiceId: String(voiceId),
        frequencyHz,
        startsAt,
      })),
    ).toEqual([
      {
        voiceId: 'click:click-run:0:0',
        frequencyHz: 1760,
        startsAt: audioSeconds(3),
      },
      {
        voiceId: 'click:click-run:0:480',
        frequencyHz: 1760,
        startsAt: audioSeconds(3.25),
      },
      {
        voiceId: 'click:click-run:0:720',
        frequencyHz: 880,
        startsAt: audioSeconds(3.375),
      },
      {
        voiceId: 'click:click-run:1:0',
        frequencyHz: 1760,
        startsAt: audioSeconds(3.5),
      },
      {
        voiceId: 'click:click-run:1:480',
        frequencyHz: 1760,
        startsAt: audioSeconds(3.75),
      },
      {
        voiceId: 'click:click-run:1:720',
        frequencyHz: 880,
        startsAt: audioSeconds(3.875),
      },
      {
        voiceId: 'click:click-run:2:0',
        frequencyHz: 1760,
        startsAt: audioSeconds(4),
      },
    ]);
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
    const plans = planWindow(state, window(3, 3.5, true), options(state, true));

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
      planWindow(state, window(3, 3.5, true), options(state, false)).map(
        ({ voiceId }) => voiceId,
      ),
    ).toHaveLength(1);
  });

  test('assigns a boundary onset to exactly one adjacent half-open window', () => {
    const project = deepFreeze(
      createProject({ notes: [makeNote('boundary', 480, 240)] }),
    );
    const state = makePlaying(project);
    const planOptions = options(state, false);
    const before = planWindow(state, window(0, 0.25), planOptions);
    const after = planWindow(state, window(0.25, 0.5), planOptions);

    expect(before).toEqual([]);
    expect(after).toHaveLength(1);
    expect(after[0]?.startsAt).toBe(audioSeconds(0.25));
  });

  test('plans every onset once across adjacent windows and orders chords by onset', () => {
    const project = deepFreeze(
      createProject({
        notes: [
          makeNote('later', 960, 240),
          makeNote('chord-a', 480, 240, 'track-1', { two: 5, three: -3 }),
          makeNote('chord-b', 480, 240, 'track-1', { two: -6, three: 4 }),
          makeNote('first', 0, 240),
        ],
      }),
    );
    const state = makePlaying(project);
    const planOptions = options(state, false);
    const windows = [window(0, 0.25), window(0.25, 0.5), window(0.5, 1.5)];
    const plans = windows.flatMap((range) =>
      planWindow(state, range, planOptions),
    );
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

  test('plans percussion notes but only includes them for MIDI output', () => {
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
    const session = deepFreeze(createDefaultSession(project));
    const builtInTracks = audibleTrackIds(project, session, 'built-in');
    const midiTracks = audibleTrackIds(project, session, 'midi-device');
    const builtInVoices = planWindow(state, window(0, 1), {
      includeSustainedAtStart: false,
      audibleTrackIds: builtInTracks,
    });
    const midiVoices = planWindow(state, window(0, 1), {
      includeSustainedAtStart: false,
      audibleTrackIds: midiTracks,
    });

    expect(state.plan.map(({ note }) => note.trackId)).toEqual([
      melody.id,
      drums.id,
    ]);
    expect(builtInVoices.map(({ trackId }) => trackId)).toEqual([melody.id]);
    expect(midiVoices.map(({ trackId }) => trackId)).toEqual([
      melody.id,
      drums.id,
    ]);
    expect(transportEndsAt(state)).toBe(audioSeconds(0.25));
  });

  test('maps supported passthrough events using the track channel', () => {
    const track = {
      ...makeTrack('source', 4),
      passthrough: [
        {
          tick: 192 as Tick,
          event: {
            type: 'controller',
            channel: 15,
            controllerType: 7,
            value: 99,
          },
        },
        {
          tick: 384 as Tick,
          event: { type: 'programChange', channel: 15, programNumber: 10 },
        },
        {
          tick: 576 as Tick,
          event: { type: 'pitchBend', channel: 15, value: -8192 },
        },
        {
          tick: 600 as Tick,
          event: { type: 'pitchBend', channel: 15, value: 0 },
        },
        {
          tick: 624 as Tick,
          event: { type: 'pitchBend', channel: 15, value: 8191 },
        },
        { tick: 648 as Tick, event: { type: 'sysex', data: [1, 2, 3] } },
        {
          tick: 672 as Tick,
          event: {
            type: 'controller',
            channel: 4,
            controllerType: 7,
            value: 128,
          },
        },
        {
          tick: 696 as Tick,
          event: { type: 'programChange', channel: 4, programNumber: -1 },
        },
        {
          tick: 720 as Tick,
          event: { type: 'pitchBend', channel: 4, value: 8192 },
        },
        {
          tick: 744 as Tick,
          event: {
            type: 'controller',
            channel: 4,
            controllerType: 7,
            value: 'not-a-number',
          },
        },
      ],
    };
    const other = {
      ...makeTrack('other', 6),
      passthrough: [
        {
          tick: 192 as Tick,
          event: {
            type: 'controller',
            channel: 6,
            controllerType: 7,
            value: 1,
          },
        },
      ],
    };
    const project = deepFreeze(
      createProject({
        tracks: [track, other],
        notes: [makeNote('passthrough-span', 0, 1920, 'source')],
      }),
    );
    const state = makePlaying(project);
    const before = structuredClone({ project, state });
    const selected = deepFreeze(new Set([track.id]));
    const messages = passthroughMessages(state, window(0, 0.5), selected);

    expect(messages).toEqual([
      {
        at: audioSeconds(0.1),
        message: {
          type: 'control-change',
          channel: 4,
          controller: 7,
          value: 99,
        },
      },
      {
        at: audioSeconds(0.2),
        message: { type: 'program-change', channel: 4, program: 10 },
      },
      {
        at: audioSeconds(0.3),
        message: { type: 'pitch-bend', channel: 4, value: 0 },
      },
      {
        at: audioSeconds(0.3125),
        message: { type: 'pitch-bend', channel: 4, value: 8192 },
      },
      {
        at: audioSeconds(0.325),
        message: { type: 'pitch-bend', channel: 4, value: 16383 },
      },
    ]);
    expect(passthroughMessages(state, window(0, 0.5), selected)).toEqual(
      messages,
    );
    expect(project).toEqual(before.project);
    expect(state).toEqual(before.state);
    expect(Object.isFrozen(messages)).toBe(true);
    expect(
      messages.every(
        (entry) => Object.isFrozen(entry) && Object.isFrozen(entry.message),
      ),
    ).toBe(true);
  });

  test('keeps same-tick RPN selection and data events in file order', () => {
    const track = {
      ...makeTrack('rpn-order', 3),
      passthrough: [
        {
          tick: 0 as Tick,
          event: { type: 'controller', controllerType: 101, value: 0 },
        },
        {
          tick: 0 as Tick,
          event: { type: 'controller', controllerType: 100, value: 0 },
        },
        {
          tick: 0 as Tick,
          event: { type: 'controller', controllerType: 6, value: 12 },
        },
      ],
    };
    const project = deepFreeze(
      createProject({
        tracks: [track],
        notes: [makeNote('rpn-order-span', 0, 1920, track.id)],
      }),
    );
    const state = makePlaying(project);

    expect(
      passthroughMessages(
        state,
        window(0, 0.1, true),
        deepFreeze(new Set([track.id])),
      ),
    ).toEqual([
      {
        at: audioSeconds(0),
        message: {
          type: 'control-change',
          channel: 3,
          controller: 101,
          value: 0,
        },
      },
      {
        at: audioSeconds(0),
        message: {
          type: 'control-change',
          channel: 3,
          controller: 100,
          value: 0,
        },
      },
      {
        at: audioSeconds(0),
        message: {
          type: 'control-change',
          channel: 3,
          controller: 6,
          value: 12,
        },
      },
    ]);
  });

  test('chases the last state before an initial start in the order it was last set', () => {
    const track = {
      ...makeTrack('chase', 5),
      passthrough: [
        {
          tick: 0 as Tick,
          event: {
            type: 'controller',
            channel: 12,
            controllerType: 0,
            value: 4,
          },
        },
        {
          tick: 10 as Tick,
          event: {
            type: 'controller',
            channel: 12,
            controllerType: 32,
            value: 5,
          },
        },
        {
          tick: 20 as Tick,
          event: { type: 'programChange', channel: 12, programNumber: 10 },
        },
        {
          tick: 30 as Tick,
          event: {
            type: 'controller',
            channel: 12,
            controllerType: 7,
            value: 12,
          },
        },
        {
          tick: 40 as Tick,
          event: {
            type: 'controller',
            channel: 12,
            controllerType: 1,
            value: 21,
          },
        },
        {
          tick: 480 as Tick,
          event: {
            type: 'controller',
            channel: 12,
            controllerType: 7,
            value: 13,
          },
        },
        {
          tick: 600 as Tick,
          event: { type: 'pitchBend', channel: 12, value: -8192 },
        },
        {
          tick: 700 as Tick,
          event: { type: 'pitchBend', channel: 12, value: 0 },
        },
        {
          tick: 800 as Tick,
          event: { type: 'programChange', channel: 12, programNumber: 22 },
        },
        {
          tick: 960 as Tick,
          event: {
            type: 'controller',
            channel: 12,
            controllerType: 7,
            value: 99,
          },
        },
      ],
    };
    const project = deepFreeze(
      createProject({
        tracks: [track],
        notes: [makeNote('chase-span', 0, 1920, 'chase')],
      }),
    );
    const state = makePlaying(project, 960, 2);
    const messages = passthroughMessages(
      state,
      window(2, 2.1, true),
      deepFreeze(new Set([track.id])),
    );

    expect(messages).toEqual([
      {
        at: audioSeconds(2),
        message: {
          type: 'control-change',
          channel: 5,
          controller: 1,
          value: 21,
        },
      },
      {
        at: audioSeconds(2),
        message: {
          type: 'control-change',
          channel: 5,
          controller: 7,
          value: 13,
        },
      },
      {
        at: audioSeconds(2),
        message: { type: 'pitch-bend', channel: 5, value: 8192 },
      },
      {
        at: audioSeconds(2),
        message: {
          type: 'control-change',
          channel: 5,
          controller: 0,
          value: 4,
        },
      },
      {
        at: audioSeconds(2),
        message: {
          type: 'control-change',
          channel: 5,
          controller: 32,
          value: 5,
        },
      },
      {
        at: audioSeconds(2),
        message: { type: 'program-change', channel: 5, program: 22 },
      },
      {
        at: audioSeconds(2),
        message: {
          type: 'control-change',
          channel: 5,
          controller: 7,
          value: 99,
        },
      },
    ]);
  });

  test('chases the last controller value across tracks sharing a MIDI channel', () => {
    const first = makeTrack('chase-first', 4);
    const second = makeTrack('chase-second', 4);
    const project = deepFreeze(
      createProject({
        tracks: [
          {
            ...first,
            passthrough: [
              {
                tick: 20 as Tick,
                event: { type: 'controller', controllerType: 7, value: 11 },
              },
            ],
          },
          {
            ...second,
            passthrough: [
              {
                tick: 10 as Tick,
                event: { type: 'controller', controllerType: 7, value: 22 },
              },
            ],
          },
        ],
      }),
    );
    const at = audioSeconds(1);
    const tracks = deepFreeze(new Set([first.id, second.id]));

    expect(passthroughChaseAt(project, 30 as Tick, at, tracks)).toEqual([
      {
        at,
        message: {
          type: 'control-change',
          channel: 4,
          controller: 7,
          value: 11,
        },
      },
    ]);
  });

  test('keeps reset all controllers before later state in the chased sequence', () => {
    const track = {
      ...makeTrack('reset-chase', 5),
      passthrough: [
        {
          tick: 0 as Tick,
          event: { type: 'controller', controllerType: 121, value: 0 },
        },
        {
          tick: 10 as Tick,
          event: { type: 'controller', controllerType: 1, value: 50 },
        },
      ],
    };
    const project = deepFreeze(
      createProject({
        tracks: [track],
        notes: [makeNote('reset-chase-span', 0, 1920, track.id)],
      }),
    );
    const state = makePlaying(project, 960, 2);

    expect(
      passthroughMessages(
        state,
        window(2, 2.1, true),
        deepFreeze(new Set([track.id])),
      ),
    ).toEqual([
      {
        at: audioSeconds(2),
        message: {
          type: 'control-change',
          channel: 5,
          controller: 121,
          value: 0,
        },
      },
      {
        at: audioSeconds(2),
        message: {
          type: 'control-change',
          channel: 5,
          controller: 1,
          value: 50,
        },
      },
    ]);
  });

  test('chases the current position inside a loop and only selected tracks', () => {
    const loopTrack = {
      ...makeTrack('loop-current', 4),
      passthrough: [
        {
          tick: 0 as Tick,
          event: { type: 'programChange', channel: 4, programNumber: 8 },
        },
        {
          tick: 480 as Tick,
          event: {
            type: 'controller',
            channel: 4,
            controllerType: 7,
            value: 10,
          },
        },
        {
          tick: 960 as Tick,
          event: {
            type: 'controller',
            channel: 4,
            controllerType: 7,
            value: 20,
          },
        },
        {
          tick: 1200 as Tick,
          event: { type: 'programChange', channel: 4, programNumber: 12 },
        },
      ],
    };
    const otherTrack = {
      ...makeTrack('loop-other', 6),
      passthrough: [
        {
          tick: 0 as Tick,
          event: { type: 'programChange', channel: 6, programNumber: 2 },
        },
      ],
    };
    const project = deepFreeze(
      createProject({
        tracks: [loopTrack, otherTrack],
        notes: [makeNote('loop-chase-span', 0, 2880, loopTrack.id)],
      }),
    );
    const state = makePlaying(project, 0, 0, 'loop-current-run', {
      start: 960 as Tick,
      end: 1920 as Tick,
    });
    const at = audioSeconds(1.125);
    const tracks = deepFreeze(new Set([loopTrack.id]));
    const before = structuredClone({ project, state, tracks });

    expect(playbackPosition(state, at)).toEqual({
      ok: true,
      value: { tick: 1200, pass: 1 },
    });
    const messages = passthroughChase(state, at, tracks);
    expect(messages).toEqual([
      {
        at,
        message: { type: 'program-change', channel: 4, program: 8 },
      },
      {
        at,
        message: {
          type: 'control-change',
          channel: 4,
          controller: 7,
          value: 20,
        },
      },
    ]);
    expect({ project, state, tracks }).toEqual(before);
    expect(Object.isFrozen(messages)).toBe(true);
  });

  test('chases the last values before the playback tick after a tempo change', () => {
    const track = {
      ...makeTrack('tempo-chase', 3),
      passthrough: [
        {
          tick: 240 as Tick,
          event: { type: 'programChange', channel: 3, programNumber: 9 },
        },
        {
          tick: 480 as Tick,
          event: {
            type: 'controller',
            channel: 3,
            controllerType: 7,
            value: 51,
          },
        },
        {
          tick: 720 as Tick,
          event: {
            type: 'controller',
            channel: 3,
            controllerType: 7,
            value: 52,
          },
        },
      ],
    };
    const project = deepFreeze(
      createProject({
        tracks: [track],
        notes: [makeNote('tempo-chase-span', 0, 1920, track.id)],
        tempoMap: [
          { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
          { at: 480 as Tick, microsecondsPerQuarter: 1_000_000 },
        ],
      }),
    );
    const state = makePlaying(project);
    const at = audioSeconds(0.5);
    const tracks = deepFreeze(new Set([track.id]));
    const before = structuredClone({ project, state, tracks });

    expect(playbackPosition(state, at)).toEqual({
      ok: true,
      value: { tick: 720, pass: 0 },
    });
    expect(passthroughChase(state, at, tracks)).toEqual([
      {
        at,
        message: { type: 'program-change', channel: 3, program: 9 },
      },
      {
        at,
        message: {
          type: 'control-change',
          channel: 3,
          controller: 7,
          value: 51,
        },
      },
    ]);
    expect({ project, state, tracks }).toEqual(before);
  });

  test('repeats loop events and chase state at segment starts without sending the end tick', () => {
    const track = {
      ...makeTrack('loop-midi', 3),
      passthrough: [
        {
          tick: 0 as Tick,
          event: { type: 'programChange', channel: 3, programNumber: 8 },
        },
        {
          tick: 960 as Tick,
          event: {
            type: 'controller',
            channel: 3,
            controllerType: 1,
            value: 9,
          },
        },
      ],
    };
    const project = deepFreeze(
      createProject({
        tracks: [track],
        notes: [makeNote('loop-midi-span', 0, 1920, 'loop-midi')],
      }),
    );
    const state = makePlaying(project, 0, 0, 'loop-midi-run', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const repeated = passthroughMessages(
      state,
      window(0.5, 1),
      deepFreeze(new Set([track.id])),
    );

    expect(repeated).toEqual([
      {
        at: audioSeconds(0.5),
        message: { type: 'program-change', channel: 3, program: 8 },
      },
    ]);

    const chaseTrack = {
      ...makeTrack('loop-chase', 2),
      passthrough: [
        {
          tick: 480 as Tick,
          event: {
            type: 'controller',
            channel: 2,
            controllerType: 7,
            value: 11,
          },
        },
        {
          tick: 960 as Tick,
          event: {
            type: 'controller',
            channel: 2,
            controllerType: 7,
            value: 12,
          },
        },
      ],
    };
    const chaseProject = deepFreeze(
      createProject({
        tracks: [chaseTrack],
        notes: [makeNote('loop-chase-span', 0, 2880, 'loop-chase')],
      }),
    );
    const chaseState = makePlaying(chaseProject, 0, 0, 'loop-chase-run', {
      start: 960 as Tick,
      end: 1920 as Tick,
    });
    expect(
      passthroughMessages(
        chaseState,
        window(1, 1.1),
        deepFreeze(new Set([chaseTrack.id])),
      ),
    ).toEqual([
      {
        at: audioSeconds(1),
        message: {
          type: 'control-change',
          channel: 2,
          controller: 7,
          value: 11,
        },
      },
      {
        at: audioSeconds(1),
        message: {
          type: 'control-change',
          channel: 2,
          controller: 7,
          value: 12,
        },
      },
    ]);
  });

  test('converts passthrough event ticks through tempo changes', () => {
    const track = {
      ...makeTrack('tempo-midi', 1),
      passthrough: [
        {
          tick: 480 as Tick,
          event: { type: 'programChange', channel: 1, programNumber: 3 },
        },
        {
          tick: 720 as Tick,
          event: { type: 'programChange', channel: 1, programNumber: 4 },
        },
        {
          tick: 960 as Tick,
          event: { type: 'programChange', channel: 1, programNumber: 5 },
        },
      ],
    };
    const project = deepFreeze(
      createProject({
        tracks: [track],
        notes: [makeNote('tempo-midi-span', 0, 1920, 'tempo-midi')],
        tempoMap: [
          { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
          { at: 480 as Tick, microsecondsPerQuarter: 1_000_000 },
        ],
      }),
    );
    const state = makePlaying(project);

    expect(
      passthroughMessages(state, window(0, 1), deepFreeze(new Set([track.id]))),
    ).toEqual([
      {
        at: audioSeconds(0.25),
        message: { type: 'program-change', channel: 1, program: 3 },
      },
      {
        at: audioSeconds(0.5),
        message: { type: 'program-change', channel: 1, program: 4 },
      },
      {
        at: audioSeconds(0.75),
        message: { type: 'program-change', channel: 1, program: 5 },
      },
    ]);
  });

  test('applies percussion solo only for MIDI output', () => {
    const melody = makeTrack('melody');
    const drums = makeTrack('drums', 9);
    const project = deepFreeze(createProject({ tracks: [melody, drums] }));
    const session = deepFreeze({
      ...createDefaultSession(project),
      trackViews: {
        [drums.id]: {
          visible: false,
          locked: true,
          muted: false,
          soloed: true,
        },
      },
    });

    expect([...audibleTrackIds(project, session, 'built-in')]).toEqual([
      melody.id,
    ]);
    expect([...audibleTrackIds(project, session, 'midi-device')]).toEqual([
      drums.id,
    ]);
  });

  test('returns note voice track and pitch with the audio plan', () => {
    const project = deepFreeze(createProject());
    const state = makePlaying(project);
    const [voice] = planWindow(state, window(0, 0.1), options(state, false));

    expect(voice).toMatchObject({
      trackId: project.notes[0]!.trackId,
      pitch: project.notes[0]!.pitch,
    });
  });

  test('does not start an empty project or a project after its final note', () => {
    const empty = deepFreeze(createProject({ notes: [] }));
    const oneNote = deepFreeze(
      createProject({ notes: [makeNote('last', 240, 240)] }),
    );

    expect(
      startTransport(empty, 0 as Tick, runId('empty'), audioSeconds(0), null),
    ).toBe(null);
    expect(
      startTransport(
        oneNote,
        480 as Tick,
        runId('after'),
        audioSeconds(0),
        null,
      ),
    ).toBeNull();
  });

  test('skips notes whose pitch cannot be resolved', () => {
    const unresolved = makeNote('unresolved', 0, 240);
    const project = deepFreeze(
      createProject({
        notes: [
          {
            ...unresolved,
            pitch: { ...unresolved.pitch, two: Number.MAX_SAFE_INTEGER },
          },
        ],
      }),
    );

    expect(
      startTransport(
        project,
        0 as Tick,
        runId('unresolved'),
        audioSeconds(0),
        null,
      ),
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
    const firstOptions = options(firstRun, false);
    const secondOptions = options(secondRun, false);
    const firstIds = planWindow(firstRun, window(0, 0.2), firstOptions).map(
      ({ voiceId }) => voiceId,
    );
    const secondIds = planWindow(secondRun, window(0, 0.2), secondOptions).map(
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
    const plans = planWindow(state, window(0, 1), options(state, false));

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
      null,
    );
    if (state === null) throw new Error('benchmark transport did not start');

    const planOptions = options(state, false);
    const ranges = Array.from({ length: 1000 }, (_, index) =>
      window(index * 0.025, (index + 1) * 0.025, index === 0),
    );
    let plannedVoices = 0;
    const startedAt = performance.now();
    for (const range of ranges) {
      plannedVoices += planWindow(state, range, planOptions).length;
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

describe('C07 transport follows the project', () => {
  test('retargets an edit with the same tempo without moving the playhead', () => {
    const original = deepFreeze(
      createProject({ notes: [makeNote('same-tempo', 0, 960)] }),
    );
    const state = makePlaying(original, 240, 4, 'same-tempo-run', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const edited = deepFreeze({
      ...original,
      title: 'Edited title',
      notes: [makeNote('same-tempo', 0, 960)],
    });
    const now = audioSeconds(4.125);
    const beforePosition = playbackTick(state, now);
    const next = retarget(state, edited, now);

    expect(next.startTick).toBe(state.startTick);
    expect(next.audioStartedAt).toBe(state.audioStartedAt);
    expect(next.startSeconds).toBe(state.startSeconds);
    expect(next.firstPass).toBe(state.firstPass);
    expect(next.loop).toBe(state.loop);
    expect(next.runId).toBe(state.runId);
    expect(next.project).toBe(edited);
    expect(playbackTick(next, now)).toBe(beforePosition);
    expect(state.project).toBe(original);
    expect(Object.isFrozen(next)).toBe(true);
  });

  test('rebuilds notes after same-tempo additions and deletions while preserving unchanged voices', () => {
    const original = deepFreeze(
      createProject({
        notes: [makeNote('keep', 0, 480), makeNote('remove', 960, 240)],
      }),
    );
    const state = makePlaying(original);
    const edited = deepFreeze({
      ...original,
      notes: [makeNote('keep', 0, 480), makeNote('add', 480, 240)],
    });
    const now = audioSeconds(0.125);
    const next = retarget(state, edited, now);
    const beforeVoices = overlappingVoices(
      state,
      null,
      now,
      audioSeconds(0.25),
    );
    const afterVoices = overlappingVoices(next, null, now, audioSeconds(0.25));
    const added = planWindow(next, window(0.125, 0.5), options(next, false));

    expect(next.plan.map(({ note }) => note.id)).toEqual(['keep', 'add']);
    expect(afterVoices).toEqual(beforeVoices);
    expect(added.some(({ voiceId }) => String(voiceId).includes('add'))).toBe(
      true,
    );
    expect(
      added.some(({ voiceId }) => String(voiceId).includes('remove')),
    ).toBe(false);
    expect(afterVoices[0]).toMatchObject({
      startsAt: audioSeconds(0),
      endsAt: audioSeconds(0.25),
    });
  });

  test('preserves the tick at a tempo edit and uses the new tempo afterwards', () => {
    const original = deepFreeze(
      createProject({ notes: [makeNote('future', 960, 240)] }),
    );
    const state = makePlaying(original, 0, 0.25);
    const edited = deepFreeze({
      ...original,
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 1_000_000 }],
    });
    const now = audioSeconds(0.5);
    const previousTick = playbackTick(state, now)!;
    const next = retarget(state, edited, now);
    const future = planWindow(next, window(0.5, 1.1), options(next, false));

    expect(playbackTick(next, now)).toBeCloseTo(previousTick, 6);
    expect(next.startTick).toBe(480);
    expect(next.audioStartedAt).toBe(now);
    expect(playbackTick(next, audioSeconds(0.75))).toBe(720);
    expect(future[0]?.startsAt).toBe(audioSeconds(1));
  });

  test('keeps the scheduled start time when tempo changes during the lead-in', () => {
    const original = deepFreeze(
      createProject({ notes: [makeNote('lead-note', 480, 480)] }),
    );
    const state = makePlaying(original, 480, 0.2);
    const edited = deepFreeze({
      ...original,
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 1_000_000 }],
    });
    const next = retarget(state, edited, audioSeconds(0.1));

    expect(next.audioStartedAt).toBe(audioSeconds(0.2));
    expect(next.startTick).toBe(480);
    expect(playbackTick(next, audioSeconds(0.1))).toBe(480);
  });

  test('keeps absolute loop pass numbers unique after retargeting on the second pass', () => {
    const original = deepFreeze(
      createProject({ notes: [makeNote('loop-voice', 0, 240)] }),
    );
    const state = makePlaying(original, 0, 2, 'pass-run', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const edited = deepFreeze({
      ...original,
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 1_000_000 }],
    });
    const next = retarget(state, edited, audioSeconds(2.75));
    const secondPass = planWindow(
      next,
      window(3.25, 3.4),
      options(next, false),
    );
    const thirdPass = planWindow(next, window(4.25, 4.4), options(next, false));

    expect(next.firstPass).toBe(1);
    expect(next.loop?.endSeconds).toBe(1);
    expect(playbackTick(next, audioSeconds(3.25))).toBe(0);
    expect(playbackTick(next, audioSeconds(3.5))).toBe(240);
    expect(secondPass[0]?.startsAt).toBe(audioSeconds(3.25));
    expect(String(secondPass[0]?.voiceId)).toContain(':0:2');
    expect(String(thirdPass[0]?.voiceId)).toContain(':0:3');
    expect(thirdPass[0]?.voiceId).not.toBe(secondPass[0]?.voiceId);
  });

  test('keeps first-pass loop notes and excludes pre-loop notes on later passes', () => {
    const original = deepFreeze(
      createProject({
        notes: [
          makeNote('pre-loop', 0, 960),
          makeNote('inside-loop', 960, 240),
        ],
      }),
    );
    const state = makePlaying(original, 0, 2, 'first-pass-run', {
      start: 480 as Tick,
      end: 1440 as Tick,
    });
    const edited = deepFreeze({
      ...original,
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 1_000_000 }],
    });
    const next = retarget(state, edited, audioSeconds(2.25));
    const repeated = planWindow(next, window(3.25, 4), options(next, false));

    expect(next.firstPass).toBe(0);
    expect(
      repeated.some(({ voiceId }) => String(voiceId).includes('inside-loop')),
    ).toBe(true);
    expect(
      repeated.some(({ voiceId }) => String(voiceId).includes('pre-loop')),
    ).toBe(false);
  });

  test('retargets natural ends and keeps empty loops running', () => {
    const original = deepFreeze(
      createProject({
        notes: [makeNote('early', 0, 480), makeNote('late', 960, 480)],
      }),
    );
    const state = makePlaying(original);
    const now = audioSeconds(0.3);
    const extended = deepFreeze({
      ...original,
      notes: [...original.notes, makeNote('later', 1920, 240)],
    });
    const shortened = deepFreeze({
      ...original,
      notes: [makeNote('early', 0, 480)],
    });
    const noFutureNotes = deepFreeze({
      ...original,
      notes: [makeNote('early', 0, 480)],
    });
    const empty = deepFreeze({ ...original, notes: [] });

    expect(transportEndsAt(retarget(state, extended, now))).toBe(
      audioSeconds(1.125),
    );
    expect(transportEndsAt(retarget(state, shortened, now))).toBe(
      audioSeconds(0.25),
    );
    expect(transportEndsAt(retarget(state, noFutureNotes, now))).toBe(
      audioSeconds(0.25),
    );
    expect(transportEndsAt(retarget(state, empty, now))).toBe(now);

    const loopState = makePlaying(original, 0, 0, 'empty-loop-run', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const emptyLoop = retarget(loopState, empty, audioSeconds(0.75));
    expect(transportEndsAt(emptyLoop)).toBeNull();
    expect(playbackTick(emptyLoop, audioSeconds(1.25))).toBe(480);
  });

  test('turns a loop on at the current position and wraps at its end', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [
          makeNote('a', 0, 240),
          makeNote('b', 480, 240),
          makeNote('c', 1200, 240),
        ],
      }),
    );
    const state = makePlaying(project);
    const requested = deepFreeze({ start: 480 as Tick, end: 960 as Tick });
    const now = audioSeconds(0.75);
    const next = retargetTransport(state, project, now, requested);
    const planned = planWindow(next, window(1, 1.2), options(next, false));

    expect(next.startTick).toBe(720);
    expect(next.audioStartedAt).toBe(now);
    expect(next.firstPass).toBe(0);
    expect(transportEndsAt(next)).toBeNull();
    expect(playbackTick(next, now)).toBe(720);
    expect(playbackTick(next, audioSeconds(1))).toBe(480);
    expect(playbackTick(next, audioSeconds(1.125))).toBe(600);
    expect(planned).toHaveLength(1);
    expect(planned[0]).toMatchObject({ startsAt: audioSeconds(1) });
    expect(String(planned[0]?.voiceId)).toMatch(/:b:480:1$/);
    expect(planned.some(({ voiceId }) => String(voiceId).includes(':c:'))).toBe(
      false,
    );
  });

  test('allows pre-loop notes in the first segment after a nonzero pass retarget', () => {
    const original = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('before-new-start', 720, 120)],
      }),
    );
    const state = makePlaying(original, 0, 0, 'nonzero-first-pass', {
      start: 0 as Tick,
      end: 480 as Tick,
    });
    const tempoChanged = deepFreeze({
      ...original,
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 1_000_000 }],
    });
    const atThirdPass = retargetTransport(
      state,
      tempoChanged,
      audioSeconds(1.75),
      deepFreeze({ start: 0 as Tick, end: 480 as Tick }),
    );
    const requested = deepFreeze({ start: 1440 as Tick, end: 1920 as Tick });
    const next = retargetTransport(
      atThirdPass,
      tempoChanged,
      audioSeconds(1.75),
      requested,
    );
    const firstSegment = planWindow(
      next,
      window(2.75, 3),
      options(next, false),
    );
    const repeatedSegment = planWindow(
      next,
      window(5.25, 5.5),
      options(next, false),
    );

    expect(atThirdPass.firstPass).toBe(3);
    expect(firstSegment).toHaveLength(1);
    expect(String(firstSegment[0]?.voiceId)).toMatch(
      /:before-new-start:720:3$/,
    );
    expect(repeatedSegment).toHaveLength(0);
  });

  test('does not enter a loop requested after its end, including later syncs', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('early', 0, 240), makeNote('late', 1200, 240)],
      }),
    );
    const state = makePlaying(project);
    const requested = deepFreeze({ start: 480 as Tick, end: 960 as Tick });
    const first = retargetTransport(
      state,
      project,
      audioSeconds(1.25),
      requested,
    );
    const later = retargetTransport(
      first,
      project,
      audioSeconds(1.4),
      requested,
    );

    expect(first.loop).toBeNull();
    expect(first.startTick).toBe(state.startTick);
    expect(first.audioStartedAt).toBe(state.audioStartedAt);
    expect(transportEndsAt(first)).toBe(transportEndsAt(state));
    expect(later.loop).toBeNull();
    expect(later.startTick).toBe(state.startTick);
    expect(later.audioStartedAt).toBe(state.audioStartedAt);
    expect(transportEndsAt(later)).toBe(transportEndsAt(state));
  });

  test('turns a loop off without moving the head and restores the natural end', () => {
    const project = deepFreeze(
      createProject({ ppq: 480, notes: [makeNote('late', 1440, 240)] }),
    );
    const state = makePlaying(project, 0, 0, 'turn-off-loop', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const now = audioSeconds(2.25);
    const next = retargetTransport(state, project, now, null);
    const planned = planWindow(next, window(3.4, 3.8), options(next, false));

    expect(next.loop).toBeNull();
    expect(next.firstPass).toBe(2);
    expect(next.startTick).toBe(240);
    expect(next.audioStartedAt).toBe(now);
    expect(planned).toHaveLength(1);
    expect(planned[0]).toMatchObject({
      startsAt: audioSeconds(3.5),
      endsAt: audioSeconds(3.75),
    });
    expect(transportEndsAt(next)).toBe(audioSeconds(3.75));
    expect(playbackTick(next, audioSeconds(3))).toBe(960);
  });

  test('ends immediately when turning off after all notes have ended', () => {
    const project = deepFreeze(
      createProject({ ppq: 480, notes: [makeNote('finished', 0, 240)] }),
    );
    const state = makePlaying(project, 0, 0, 'finished-loop', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const now = audioSeconds(2.25);
    const next = retargetTransport(state, project, now, null);

    expect(next.loop).toBeNull();
    expect(transportEndsAt(next)).toBeLessThanOrEqual(now);
  });

  test('shrinks a loop at its new end and declines a range already passed', () => {
    const project = deepFreeze(
      createProject({ ppq: 480, notes: [makeNote('long', 0, 3840)] }),
    );
    const state = makePlaying(project, 0, 0, 'shrink-loop', {
      start: 0 as Tick,
      end: 1920 as Tick,
    });
    const shorter = deepFreeze({ start: 0 as Tick, end: 960 as Tick });
    const beforeEnd = retargetTransport(
      state,
      project,
      audioSeconds(0.75),
      shorter,
    );
    const afterEnd = retargetTransport(
      state,
      project,
      audioSeconds(1.25),
      shorter,
    );

    expect(playbackTick(beforeEnd, audioSeconds(1))).toBe(0);
    expect(afterEnd.loop).toBeNull();
    expect(transportEndsAt(afterEnd)).toBe(audioSeconds(4));
    expect(playbackTick(afterEnd, audioSeconds(1.5))).toBe(1440);
  });

  test('cuts voices at a shortened loop end and cancels the next pass on OFF', () => {
    const project = deepFreeze(
      createProject({ ppq: 480, notes: [makeNote('held', 0, 1920)] }),
    );
    const tracks = new Set([project.tracks[0]!.id]);
    const state = makePlaying(project, 0, 0, 'loop-cut', {
      start: 0 as Tick,
      end: 1920 as Tick,
    });
    const now = audioSeconds(0.75);
    const shorter = retargetTransport(
      state,
      project,
      now,
      deepFreeze({ start: 0 as Tick, end: 960 as Tick }),
    );
    const before = overlappingVoices(state, tracks, now, audioSeconds(1.1));
    const after = overlappingVoices(shorter, tracks, now, audioSeconds(1.1));
    const shortenedCut = staleVoiceCuts(before, after, now).find(
      ({ voiceId }) => voiceId === before[0]?.voiceId,
    );

    expect(shortenedCut?.at).toBe(audioSeconds(1));

    const shortLoop = makePlaying(project, 0, 0, 'loop-off-cut', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const offAt = audioSeconds(0.9);
    const off = retargetTransport(shortLoop, project, offAt, null);
    const loopVoices = overlappingVoices(
      shortLoop,
      tracks,
      offAt,
      audioSeconds(1.2),
    );
    const linearVoices = overlappingVoices(
      off,
      tracks,
      offAt,
      audioSeconds(1.2),
    );
    const cuts = staleVoiceCuts(loopVoices, linearVoices, offAt);
    const nextPassVoice = loopVoices.find(({ startsAt }) =>
      Object.is(startsAt, audioSeconds(1)),
    );

    expect(nextPassVoice).toBeDefined();
    expect(cuts).toContainEqual({ voiceId: nextPassVoice?.voiceId, at: offAt });
  });

  test('keeps separate pass voice IDs unique through ON, OFF, and ON', () => {
    const project = deepFreeze(
      createProject({ ppq: 480, notes: [makeNote('pass-identity', 480, 120)] }),
    );
    const initial = makePlaying(project, 0, 0, 'toggle-pass-identity', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const history = [
      ...planWindow(initial, window(0, 1.5), options(initial, false)),
    ];
    const off = retargetTransport(initial, project, audioSeconds(0.75), null);
    const on = retargetTransport(
      off,
      project,
      audioSeconds(0.75),
      deepFreeze({ start: 0 as Tick, end: 1920 as Tick }),
    );
    history.push(...planWindow(on, window(0.75, 3.5), options(on, false)));
    const offAgain = retargetTransport(on, project, audioSeconds(2.1), null);
    history.push(
      ...planWindow(offAgain, window(2.1, 3.5), options(offAgain, false)),
    );
    const onAgain = retargetTransport(
      offAgain,
      project,
      audioSeconds(2.1),
      deepFreeze({ start: 0 as Tick, end: 1920 as Tick }),
    );
    history.push(
      ...planWindow(onAgain, window(2.1, 5), options(onAgain, false)),
    );

    const startsById = new Map<string, Set<number>>();
    for (const voice of history) {
      const starts = startsById.get(String(voice.voiceId)) ?? new Set<number>();
      starts.add(voice.startsAt);
      startsById.set(String(voice.voiceId), starts);
    }

    expect([...startsById.values()].every((starts) => starts.size === 1)).toBe(
      true,
    );
    expect(startsById.size).toBeGreaterThan(2);
  });

  test('does not mutate frozen inputs and returns frozen retargeted state', () => {
    const project = deepFreeze(
      createProject({ notes: [makeNote('immutable', 0, 480)] }),
    );
    const state = makePlaying(project);
    const projectBefore = structuredClone(project);
    const stateBefore = structuredClone(state);
    const edited = deepFreeze({ ...project, notes: [...project.notes] });

    const next = retarget(state, edited, audioSeconds(0.1));

    expect(project).toEqual(projectBefore);
    expect(state).toEqual(stateBefore);
    expect(Object.isFrozen(next)).toBe(true);
    expect(next.plan.every((entry) => Object.isFrozen(entry))).toBe(true);
  });

  test('includes note start tick in voice IDs but ignores pitch, velocity, and duration', () => {
    const original = deepFreeze(
      createProject({ notes: [makeNote('identity', 0, 240)] }),
    );
    const moved = deepFreeze(
      createProject({ notes: [makeNote('identity', 120, 240)] }),
    );
    const alteredNote = {
      ...makeNote('identity', 0, 480),
      velocity: 80 as Velocity,
      pitch: { two: 5, three: -3 },
    };
    const altered = deepFreeze(createProject({ notes: [alteredNote] }));
    const ids = (project: Project) =>
      planWindow(
        makePlaying(project),
        window(0, 1),
        options(makePlaying(project), false),
      ).map(({ voiceId }) => voiceId);

    expect(ids(original)[0]).not.toBe(ids(moved)[0]);
    expect(ids(original)[0]).toBe(ids(altered)[0]);
  });

  test('returns full half-open overlapping voices and filters tracks', () => {
    const secondTrack = makeTrack('track-2', 1);
    const project = deepFreeze(
      createProject({
        tracks: [...createProject().tracks, secondTrack],
        notes: [
          makeNote('active', 0, 960),
          makeNote('ends-at-from', 0, 240),
          makeNote('starts-at-from', 240, 240),
          makeNote('other-track', 480, 240, 'track-2'),
          makeNote('starts-at-to', 720, 240),
        ],
      }),
    );
    const state = makePlaying(project);
    const from = audioSeconds(0.125);
    const to = audioSeconds(0.375);
    const all = overlappingVoices(state, null, from, to);
    const oneTrack = overlappingVoices(
      state,
      new Set([project.tracks[0]!.id]),
      from,
      to,
    );

    expect(all.map(({ voiceId }) => String(voiceId))).toEqual([
      expect.stringContaining('active'),
      expect.stringContaining('starts-at-from'),
      expect.stringContaining('other-track'),
    ]);
    expect(all[0]).toMatchObject({
      startsAt: audioSeconds(0),
      endsAt: audioSeconds(0.5),
    });
    expect(all[1]).toMatchObject({
      startsAt: from,
      endsAt: audioSeconds(0.25),
    });
    expect(oneTrack.map(({ voiceId }) => String(voiceId))).toEqual([
      expect.stringContaining('active'),
      expect.stringContaining('starts-at-from'),
    ]);
  });

  test('clips overlapping voices at loop ends and excludes pre-loop notes after pass one', () => {
    const crossing = deepFreeze(
      createProject({ notes: [makeNote('crossing', 840, 240)] }),
    );
    const crossingState = makePlaying(crossing, 0, 3, 'clip-run', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const clipped = overlappingVoices(
      crossingState,
      null,
      audioSeconds(3.4),
      audioSeconds(3.6),
    );
    const preLoop = deepFreeze(
      createProject({
        notes: [
          makeNote('pre-loop-overlap', 0, 1440),
          makeNote('inside-loop-overlap', 960, 240),
        ],
      }),
    );
    const preLoopState = makePlaying(preLoop, 0, 3, 'filter-run', {
      start: 480 as Tick,
      end: 1440 as Tick,
    });
    const later = overlappingVoices(
      preLoopState,
      null,
      audioSeconds(3.75),
      audioSeconds(4.25),
    );

    expect(clipped[0]?.endsAt).toBe(audioSeconds(3.5));
    expect(later.map(({ voiceId }) => String(voiceId))).toEqual([
      expect.stringContaining('inside-loop-overlap'),
    ]);
  });

  test('cuts stale voices according to their start and changed fields', () => {
    const voice = (
      id: string,
      startsAt: number,
      endsAt: number,
      frequencyHz = 440,
      velocityValue = 96,
    ): VoicePlan => {
      const voiceId = makeVoiceId(id);
      const velocity = makeVelocity(velocityValue);
      if (!voiceId.ok || !velocity.ok)
        throw new Error('fixture voice is invalid');
      return {
        voiceId: voiceId.value,
        frequencyHz,
        velocity: velocity.value,
        startsAt: audioSeconds(startsAt),
        endsAt: audioSeconds(endsAt),
      };
    };
    const future = voice('future', 1, 2);
    const started = voice('started', 0, 2);
    const now = audioSeconds(1);
    const before = deepFreeze([
      future,
      voice('future-frequency', 1, 2),
      voice('future-velocity', 1, 2),
      voice('future-start', 1, 2),
      voice('future-end', 1, 2),
      voice('future-missing', 1, 2),
      started,
      voice('started-frequency', 0, 2),
      voice('started-velocity', 0, 2),
      voice('started-end-shortened', 0, 2),
      voice('started-end-extended', 0, 2),
    ]);
    const after = deepFreeze([
      future,
      voice('future-frequency', 1, 2, 880),
      voice('future-velocity', 1, 2, 440, 80),
      voice('future-start', 1.1, 2),
      voice('future-end', 1, 2.1),
      voice('started-frequency', 0, 2, 880),
      voice('started-velocity', 0, 2, 440, 80),
      voice('started-end-shortened', 0, 1.5),
      voice('started-end-extended', 0, 3),
    ]);

    expect(staleVoiceCuts(before, after, now)).toEqual([
      { voiceId: before[1]!.voiceId, at: now },
      { voiceId: before[2]!.voiceId, at: now },
      { voiceId: before[3]!.voiceId, at: now },
      { voiceId: before[4]!.voiceId, at: now },
      { voiceId: before[5]!.voiceId, at: now },
      { voiceId: before[6]!.voiceId, at: now },
      { voiceId: before[7]!.voiceId, at: now },
      { voiceId: before[9]!.voiceId, at: audioSeconds(1.5) },
    ]);
    expect(Object.isFrozen(staleVoiceCuts(before, after, now))).toBe(true);
  });

  test('keeps loop-head notes in a later pass when early audio time would be negative', () => {
    const project = deepFreeze(
      createProject({
        notes: [makeNote('negative-first-audio', 4800, 120)],
      }),
    );
    const state = makePlaying(project, 5280, 0, 'negative-loop-run', {
      start: 4800 as Tick,
      end: 5760 as Tick,
    });
    const repeated = planWindow(
      state,
      window(0.25, 0.3),
      options(state, false),
    );

    expect(state.plan.map(({ note }) => note.id)).toContain(
      'negative-first-audio',
    );
    expect(repeated[0]?.startsAt).toBe(audioSeconds(0.25));
  });

  test.each([
    { end: 2000, meterChange: false, expected: 3840 },
    { end: 1920, meterChange: false, expected: 1920 },
    { end: 2000, meterChange: true, expected: 3360 },
  ])(
    'rounds a whole-song loop end to a bar line: %s',
    ({ end, meterChange, expected }) => {
      const base = createProject({ ppq: 480 });
      const project = deepFreeze(
        createProject({
          ...base,
          notes: [makeNote('whole-song-rounding', end - 480, 480)],
          meterMap: meterChange
            ? [
                { at: 0 as Tick, numerator: 4, denominator: 4 },
                { at: 1920 as Tick, numerator: 3, denominator: 4 },
              ]
            : base.meterMap,
        }),
      );
      const state = makePlaying(
        project,
        0,
        0,
        'whole-song-rounding',
        'whole-song',
      );

      expect(state.loop?.startTick).toBe(0);
      expect(state.loop?.endTick).toBe(expected);
    },
  );

  test('keeps a whole-song loop running after the project becomes empty', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('empty-loop-source', 0, 480)],
      }),
    );
    const state = makePlaying(project, 0, 0, 'empty-whole-song', 'whole-song');
    const empty = deepFreeze({ ...project, notes: [] });
    const now = audioSeconds(0.5);
    const next = retargetTransport(state, empty, now, 'whole-song');

    expect(next.loop).toMatchObject({ startTick: 0, endTick: 1920 });
    expect(playbackTick(next, now)).toBe(480);
    expect(transportEndsAt(next)).toBeNull();
    expect(
      startTransport(empty, 0 as Tick, runId('empty-start'), now, 'whole-song'),
    ).toBeNull();
  });

  test('extends a whole-song loop and keeps the playback tick continuous', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('whole-song-initial', 0, 1920)],
      }),
    );
    const state = makePlaying(project, 0, 0, 'whole-song-extend', 'whole-song');
    const extended = deepFreeze({
      ...project,
      notes: [...project.notes, makeNote('whole-song-tail', 2520, 480)],
    });
    const now = audioSeconds(1.25);
    const next = retargetTransport(state, extended, now, 'whole-song');

    expect(next.loop?.endTick).toBe(3840);
    expect(playbackTick(next, now)).toBe(1200);
    expect(playbackTick(next, audioSeconds(3.5))).toBe(3360);
    expect(playbackTick(next, audioSeconds(4))).toBe(0);
  });

  test('preserves the loop reference and timing when an edit keeps its range', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('whole-song-same', 0, 1920)],
      }),
    );
    const state = makePlaying(
      project,
      0,
      0,
      'whole-song-same-run',
      'whole-song',
    );
    const edited = deepFreeze({ ...project, notes: [...project.notes] });
    const now = audioSeconds(0.5);
    const next = retargetTransport(state, edited, now, 'whole-song');

    expect(next.loop).toBe(state.loop);
    expect(next.startTick).toBe(state.startTick);
    expect(next.audioStartedAt).toBe(state.audioStartedAt);
    expect(playbackTick(next, now)).toBe(480);
  });

  test('shrinks a whole-song loop while the playback head remains inside it', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('whole-song-long', 0, 3840)],
      }),
    );
    const state = makePlaying(
      project,
      0,
      0,
      'whole-song-shrink-inside',
      'whole-song',
    );
    const shortened = deepFreeze({
      ...project,
      notes: [makeNote('whole-song-short', 1020, 480)],
    });
    const now = audioSeconds(1.25);
    const next = retargetTransport(state, shortened, now, 'whole-song');

    expect(next.loop?.endTick).toBe(1920);
    expect(playbackTick(next, now)).toBe(1200);
  });

  test('restarts at the beginning when a shrink moves the playhead beyond the whole-song loop', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('whole-song-long', 0, 3840)],
      }),
    );
    const state = makePlaying(
      project,
      0,
      0,
      'whole-song-shrink-outside',
      'whole-song',
    );
    const shortened = deepFreeze({
      ...project,
      notes: [makeNote('whole-song-short', 0, 1000)],
    });
    const now = audioSeconds(2.5);
    const next = retargetTransport(state, shortened, now, 'whole-song');
    const voices = planWindow(next, window(2.5, 2.6), options(next, false));

    expect(next.loop?.endTick).toBe(1920);
    expect(next.startTick).toBe(0);
    expect(next.audioStartedAt).toBe(now);
    expect(next.firstPass).toBe(state.firstPass + 1);
    expect(playbackTick(next, now)).toBe(0);
    expect(voices[0]?.startsAt).toBe(now);
    expect(String(voices[0]?.voiceId)).toMatch(/:1$/);
  });

  test('turns a loop on at the current playback tick with a whole-song request', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('whole-song-enable', 0, 3840)],
      }),
    );
    const state = makePlaying(project);
    const now = audioSeconds(2.5);
    const next = retargetTransport(state, project, now, 'whole-song');

    expect(next.loop?.endTick).toBe(3840);
    expect(playbackTick(next, now)).toBe(2400);
    expect(playbackTick(next, audioSeconds(4))).toBe(0);
  });

  test('starts a whole-song loop at zero when the requested start is at its end', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('whole-song-start', 0, 1920)],
      }),
    );
    const atEnd = makePlaying(
      project,
      1920,
      0,
      'whole-song-at-end',
      'whole-song',
    );
    const beyondEnd = makePlaying(
      project,
      2400,
      0,
      'whole-song-beyond-end',
      'whole-song',
    );
    const inside = makePlaying(
      project,
      480,
      0,
      'whole-song-inside',
      'whole-song',
    );

    expect(atEnd.startTick).toBe(0);
    expect(playbackTick(atEnd, audioSeconds(0.25))).toBe(240);
    expect(beyondEnd.startTick).toBe(0);
    expect(inside.startTick).toBe(480);
  });

  test('does not reposition when a specified loop range is already behind the start', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('specified-loop-late', 0, 3840)],
      }),
    );
    const requested = deepFreeze({ start: 0 as Tick, end: 960 as Tick });
    const state = makePlaying(
      project,
      1200,
      0,
      'specified-loop-late',
      requested,
    );

    expect(state.loop).toBeNull();
    expect(state.startTick).toBe(1200);
  });

  test('keeps song mode as the default and lets manual mode continue without notes', () => {
    const empty = deepFreeze(createProject({ ppq: 480, notes: [] }));
    const song = startTransport(
      empty,
      0 as Tick,
      runId('empty-song-default'),
      audioSeconds(0),
      null,
    );
    const manual = startTransport(
      empty,
      0 as Tick,
      runId('empty-manual'),
      audioSeconds(0),
      null,
      'manual',
    );

    expect(song).toBeNull();
    expect(manual).toMatchObject({
      mode: 'manual',
      loop: null,
      transportEnd: null,
      plan: [],
    });
    expect(
      manual === null ? null : playbackPosition(manual, audioSeconds(0.5)),
    ).toEqual({
      ok: true,
      value: { tick: 480, pass: 0 },
    });
  });

  test('starts manual mode after the song end and keeps it through retargeting', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('manual-past-end', 0, 120)],
      }),
    );
    const state = startTransport(
      project,
      240 as Tick,
      runId('manual-past-end'),
      audioSeconds(1),
      null,
      'manual',
    );
    if (state === null) throw new Error('manual transport did not start');
    const empty = deepFreeze({ ...project, notes: [] });
    const next = retargetTransportApi(
      state,
      empty,
      audioSeconds(1.125),
      null,
      timelineDefaults,
    );

    expect(state.plan).toEqual([]);
    expect(transportEndsAt(state)).toBeNull();
    expect(playbackPosition(state, audioSeconds(1.125))).toEqual({
      ok: true,
      value: { tick: 360, pass: 0 },
    });
    expect(next.mode).toBe('manual');
    expect(transportEndsAt(next)).toBeNull();
    expect(playbackPosition(next, audioSeconds(1.25))).toEqual({
      ok: true,
      value: { tick: 480, pass: 0 },
    });
  });

  test('continues past the song end without stopping playback or resetting the plan', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('continue-past-end', 0, 120)],
      }),
    );
    const song = startTransport(
      project,
      0 as Tick,
      runId('continue-past-end'),
      audioSeconds(0),
      null,
    );
    if (song === null) throw new Error('song transport did not start');
    const before = structuredClone(song);
    const continued = continuePastSongEnd(song);

    expect(song).toEqual(before);
    expect(continued.mode).toBe('manual');
    expect(transportEndsAt(continued)).toBeNull();
    expect(continued.plan).toBe(song.plan);
    expect(playbackPosition(continued, audioSeconds(0.5))).toEqual({
      ok: true,
      value: { tick: 480, pass: 0 },
    });

    const manual = startTransport(
      project,
      0 as Tick,
      runId('continue-manual'),
      audioSeconds(0),
      null,
      'manual',
    );
    if (manual === null) throw new Error('manual transport did not start');
    expect(continuePastSongEnd(manual)).toBe(manual);
  });

  test('allows manual mode to keep an empty loop running', () => {
    const empty = deepFreeze(createProject({ ppq: 480, notes: [] }));
    const state = startTransport(
      empty,
      0 as Tick,
      runId('empty-manual-loop'),
      audioSeconds(0),
      { start: 0 as Tick, end: 960 as Tick },
      'manual',
    );
    if (state === null) throw new Error('manual loop did not start');

    expect(state.plan).toEqual([]);
    expect(state.loop?.endTick).toBe(960);
    expect(transportEndsAt(state)).toBeNull();
    expect(playbackPosition(state, audioSeconds(1))).toEqual({
      ok: true,
      value: { tick: 0, pass: 1 },
    });
    expect(playbackPosition(state, audioSeconds(1.25))).toEqual({
      ok: true,
      value: { tick: 240, pass: 1 },
    });
  });

  test('returns fractional ticks and absolute pass numbers from playback position', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('position-note', 0, 1920)],
      }),
    );
    const state = makePlaying(project, 0, 0, 'position-run', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const first = playbackPosition(state, audioSeconds(0.125));
    const fractional = playbackPosition(state, audioSeconds(0.123));
    const boundary = playbackPosition(state, audioSeconds(1));
    const later = playbackPosition(state, audioSeconds(1.125));
    const retargeted = retargetTransport(
      state,
      deepFreeze({
        ...project,
        tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 1_000_000 }],
      }),
      audioSeconds(2.25),
      { start: 0 as Tick, end: 960 as Tick },
    );
    const afterRetarget = playbackPosition(retargeted, audioSeconds(2.25));

    expect(first).toEqual({ ok: true, value: { tick: 120, pass: 0 } });
    expect(fractional).toEqual({
      ok: true,
      value: { tick: 118.08, pass: 0 },
    });
    expect(boundary).toEqual({ ok: true, value: { tick: 0, pass: 1 } });
    expect(later).toEqual({ ok: true, value: { tick: 120, pass: 1 } });
    expect(afterRetarget).toEqual({ ok: true, value: { tick: 240, pass: 2 } });
    expect(playbackTick(state, audioSeconds(1.125))).toBe(120);
    expect(
      playbackPosition(deepFreeze({ status: 'stopped' }), audioSeconds(0)),
    ).toEqual({
      ok: true,
      value: null,
    });
  });

  test('returns typed errors for invalid times and unsafe positions', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('position-range', 0, 480)],
      }),
    );
    const state = makePlaying(project);
    const invalidTimes = [Number.NaN, Number.POSITIVE_INFINITY, -1];

    for (const value of invalidTimes) {
      expect(playbackPosition(state, value as AudioSeconds)).toMatchObject({
        ok: false,
        error: { code: 'InvalidAudioTime' },
      });
    }
    expect(
      playbackPosition(state, audioSeconds(Number.MAX_VALUE)),
    ).toMatchObject({
      ok: false,
      error: { code: 'OutOfRange' },
    });
    expect(playbackTick(state, audioSeconds(Number.MAX_VALUE))).toBeNull();
    expect(playbackPosition(state, audioSeconds(0))).toMatchObject({
      ok: true,
      value: { tick: 0, pass: 0 },
    });
  });

  test('freezes returned positions without mutating inputs', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('frozen-span', 0, 960)],
      }),
    );
    const state = makePlaying(project, 0, 0, 'frozen-span-run', {
      start: 0 as Tick,
      end: 960 as Tick,
    });
    const before = structuredClone({ project, state });
    const position = playbackPosition(state, audioSeconds(0.25));

    expect(project).toEqual(before.project);
    expect(state).toEqual(before.state);
    expect(position.ok && Object.isFrozen(position)).toBe(true);
    expect(position.ok && Object.isFrozen(position.value)).toBe(true);
  });

  test('seeks to a new run and plans sustained notes and MIDI chase at its head', () => {
    const track = {
      ...makeTrack('track-1', 0),
      passthrough: [
        {
          tick: 0 as Tick,
          event: { type: 'controller', controllerType: 7, value: 52 },
        },
      ],
    };
    const project = deepFreeze(
      createProject({
        ppq: 480,
        tracks: [track],
        notes: [makeNote('seek-sustain', 0, 960)],
      }),
    );
    const started = startTransport(
      project,
      0 as Tick,
      runId('seek-old'),
      audioSeconds(0),
      null,
    );
    if (started === null) throw new Error('transport did not start');
    const state = deepFreeze(started);
    const before = structuredClone(state);
    const result = seekTransport(
      state,
      480 as Tick,
      runId('seek-new'),
      audioSeconds(4),
      null,
    );
    expect(result.ok).toBe(true);
    if (!result.ok || result.value === null) throw new Error('seek failed');
    expect(result.value).toMatchObject({
      runId: runId('seek-new'),
      startTick: 480,
      audioStartedAt: audioSeconds(4),
      startSeconds: 0.5,
    });
    expect(
      planWindow(
        result.value,
        window(4, 4.1, true),
        options(result.value, true),
      )[0],
    ).toMatchObject({ startsAt: audioSeconds(4), endsAt: audioSeconds(4.5) });
    expect(
      passthroughChase(result.value, audioSeconds(4), new Set([track.id])),
    ).toEqual([
      {
        at: audioSeconds(4),
        message: {
          type: 'control-change',
          channel: 0,
          controller: 7,
          value: 52,
        },
      },
    ]);
    expect(state).toEqual(before);
  });

  test('starts an explicit loop before its beginning and wraps at its exact end', () => {
    const project = deepFreeze(
      createProject({ ppq: 480, notes: [makeNote('seek-explicit', 0, 1920)] }),
    );
    const source = startTransport(
      project,
      0 as Tick,
      runId('seek-explicit-source'),
      audioSeconds(0),
      null,
    );
    if (source === null) throw new Error('transport did not start');
    const requested = { start: 480 as Tick, end: 960 as Tick };
    const beforeStart = seekTransport(
      deepFreeze(source),
      0 as Tick,
      runId('seek-before-loop'),
      audioSeconds(2),
      requested,
    );
    const atEnd = seekTransport(
      deepFreeze(source),
      960 as Tick,
      runId('seek-loop-end'),
      audioSeconds(2),
      requested,
    );
    expect(beforeStart.ok && beforeStart.value).toMatchObject({
      startTick: 0,
      loop: { startTick: 480, endTick: 960 },
    });
    expect(atEnd.ok && atEnd.value?.startTick).toBe(480);
  });

  test('drops a loop seeked beyond its end and stops at the natural end', () => {
    const project = deepFreeze(
      createProject({ ppq: 480, notes: [makeNote('seek-end', 0, 1920)] }),
    );
    const source = startTransport(
      project,
      0 as Tick,
      runId('seek-end-source'),
      audioSeconds(0),
      { start: 480 as Tick, end: 960 as Tick },
    );
    if (source === null) throw new Error('transport did not start');
    const pastLoop = seekTransport(
      deepFreeze(source),
      1200 as Tick,
      runId('seek-past-loop'),
      audioSeconds(2),
      { start: 480 as Tick, end: 960 as Tick },
    );
    const atSongEnd = seekTransport(
      deepFreeze(source),
      1920 as Tick,
      runId('seek-song-end'),
      audioSeconds(2),
      null,
    );
    expect(pastLoop.ok && pastLoop.value?.loop).toBeNull();
    expect(atSongEnd).toEqual({ ok: true, value: null });
  });

  test('restarts whole-song beyond its end and keeps manual empty playback', () => {
    const project = deepFreeze(
      createProject({ ppq: 480, notes: [makeNote('seek-whole', 0, 1920)] }),
    );
    const whole = startTransport(
      project,
      0 as Tick,
      runId('seek-whole-source'),
      audioSeconds(0),
      'whole-song',
    );
    if (whole === null) throw new Error('whole-song transport did not start');
    const restarted = seekTransport(
      deepFreeze(whole),
      2400 as Tick,
      runId('seek-whole-past'),
      audioSeconds(2),
      'whole-song',
    );
    expect(restarted.ok && restarted.value?.startTick).toBe(0);

    const manualProject = deepFreeze(createProject({ ppq: 480, notes: [] }));
    const manualSource = startTransport(
      manualProject,
      0 as Tick,
      runId('seek-manual-empty-source'),
      audioSeconds(0),
      null,
      'manual',
    );
    if (manualSource === null)
      throw new Error('manual empty transport did not start');
    const manual = seekTransport(
      deepFreeze(manualSource),
      2400 as Tick,
      runId('seek-manual-empty'),
      audioSeconds(2),
      null,
    );
    expect(manual.ok && manual.value?.mode).toBe('manual');
    expect(manual.ok && manual.value?.plan).toEqual([]);
  });

  test('keeps loop sustain in the initial pass only and preserves an emptied loop', () => {
    const project = deepFreeze(
      createProject({
        ppq: 480,
        notes: [makeNote('seek-loop-sustain', 0, 1440)],
      }),
    );
    const source = startTransport(
      project,
      0 as Tick,
      runId('seek-loop-sustain-source'),
      audioSeconds(0),
      { start: 480 as Tick, end: 1440 as Tick },
    );
    if (source === null) throw new Error('transport did not start');
    const sought = seekTransport(
      deepFreeze(source),
      0 as Tick,
      runId('seek-loop-sustain-new'),
      audioSeconds(2),
      { start: 480 as Tick, end: 1440 as Tick },
    );
    if (!sought.ok || sought.value === null) throw new Error('seek failed');
    const first = planWindow(
      sought.value,
      window(2, 2.5, true),
      options(sought.value, true),
    );
    const repeated = planWindow(
      sought.value,
      window(3.5, 4),
      options(sought.value, false),
    );
    expect(first.map(({ voiceId }) => String(voiceId))).toEqual([
      expect.stringContaining('seek-loop-sustain'),
    ]);
    expect(repeated).toEqual([]);

    const edited = deepFreeze({ ...project, notes: [] });
    const emptied = deepFreeze(
      retargetTransportApi(
        source,
        edited,
        audioSeconds(0.5),
        { start: 480 as Tick, end: 1440 as Tick },
        timelineDefaults,
      ),
    );
    const emptySeek = seekTransport(
      emptied,
      480 as Tick,
      runId('seek-empty-loop'),
      audioSeconds(2),
      { start: 480 as Tick, end: 1440 as Tick },
    );
    expect(emptySeek.ok && emptySeek.value?.loop?.endTick).toBe(1440);
  });
});
