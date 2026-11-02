import { describe, expect, test } from 'vitest';
import fc from 'fast-check';
import {
  makeAudioSeconds,
  makeRunId,
  type Note,
  type NoteId,
  type Tick,
  type TickDuration,
  type TrackId,
} from '../../src/core/model';
import {
  barLineAtOrBefore as barLineAtOrBeforeApi,
  lastNoteEnd,
  tickToSeconds as tickToSecondsApi,
} from '../../src/core/timeline';
import {
  playbackTick,
  planWindow,
  retargetTransport as retargetTransportApi,
  startTransport as startTransportApi,
  sustainedVoiceIds,
  type LoopRequest,
  type PlayingState,
} from '../../src/application/transport';
import { createProject, deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';

const barLineAtOrBefore = (
  project: Parameters<typeof barLineAtOrBeforeApi>[0],
  tick: Tick,
) => barLineAtOrBeforeApi(project, tick, timelineDefaults);
const tickToSeconds = (
  project: Parameters<typeof tickToSecondsApi>[0],
  tick: number,
) => tickToSecondsApi(project, tick, timelineDefaults);
const startTransport = (
  project: Parameters<typeof startTransportApi>[0],
  startTick: Parameters<typeof startTransportApi>[1],
  runId: Parameters<typeof startTransportApi>[2],
  audioStartedAt: Parameters<typeof startTransportApi>[3],
  requestedLoop: Parameters<typeof startTransportApi>[4],
): ReturnType<typeof startTransportApi> =>
  startTransportApi(
    project,
    startTick,
    runId,
    audioStartedAt,
    requestedLoop,
    timelineDefaults,
  );
const retargetTransport = (
  state: PlayingState,
  project: Parameters<typeof retargetTransportApi>[1],
  now: Parameters<typeof retargetTransportApi>[2],
  requestedLoop: LoopRequest,
) => retargetTransportApi(state, project, now, requestedLoop, timelineDefaults);

function audioSeconds(value: number) {
  const result = makeAudioSeconds(value);
  if (!result.ok) throw new Error('generated audio time is invalid');
  return result.value;
}

describe('C07 transport properties', () => {
  test('preserves the playback tick when retargeting a loop request that contains it', () => {
    const range = fc.record({
      start: fc.integer({ min: 0, max: 10_000 }),
      length: fc.integer({ min: 1, max: 4000 }),
    });
    fc.assert(
      fc.property(
        range,
        fc.oneof(range, fc.constant(null), fc.constant('whole-song' as const)),
        fc.integer({ min: 0, max: 20_000 }),
        (initialRange, requested, milliseconds) => {
          const base = createProject();
          const note: Note = {
            ...base.notes[0]!,
            id: 'retarget-tick-property' as NoteId,
            trackId: 'track-1' as TrackId,
            start: 0 as Tick,
            duration: 6000 as TickDuration,
          };
          const project = deepFreeze(createProject({ notes: [note] }));
          const run = makeRunId('retarget-tick-property-run');
          if (!run.ok) throw new Error('property run ID is invalid');
          const initialLoop = deepFreeze({
            start: initialRange.start as Tick,
            end: (initialRange.start + initialRange.length) as Tick,
          });
          const requestedLoop: LoopRequest =
            requested === null || requested === 'whole-song'
              ? requested
              : deepFreeze({
                  start: requested.start as Tick,
                  end: (requested.start + requested.length) as Tick,
                });
          const state = startTransport(
            project,
            0 as Tick,
            run.value,
            audioSeconds(0),
            initialLoop,
          );
          if (state === null)
            throw new Error('retarget property transport did not start');
          const now = audioSeconds(milliseconds / 1000);
          const before = playbackTick(state, now);
          const next = retargetTransport(state, project, now, requestedLoop);
          const after = playbackTick(next, now);

          expect(before).not.toBeNull();
          expect(after).not.toBeNull();
          if (requestedLoop === 'whole-song' && before! >= 7680) return;
          expect(Math.abs(after! - before!)).toBeLessThanOrEqual(1e-6);
        },
      ),
    );
  });

  test('whole-song loop ends are bar lines less than one bar past the last note', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            start: fc.integer({ min: 0, max: 20_000 }),
            duration: fc.integer({ min: 1, max: 2000 }),
          }),
          { minLength: 1, maxLength: 12 },
        ),
        (values) => {
          const base = createProject({ ppq: 480 });
          const notes: Note[] = values.map(({ start, duration }, index) => ({
            ...base.notes[0]!,
            id: `whole-song-property-${index}` as NoteId,
            trackId: 'track-1' as TrackId,
            start: start as Tick,
            duration: duration as TickDuration,
          }));
          const project = deepFreeze(createProject({ ...base, notes }));
          const run = makeRunId('whole-song-property-run');
          if (!run.ok) throw new Error('property run ID is invalid');
          const state = startTransport(
            project,
            0 as Tick,
            run.value,
            audioSeconds(0),
            'whole-song',
          );
          if (state?.loop === null || state === null)
            throw new Error('whole-song loop did not start');

          expect(barLineAtOrBefore(project, state.loop.endTick)).toBe(
            state.loop.endTick,
          );
          expect(
            state.loop.endTick - lastNoteEnd(project),
          ).toBeGreaterThanOrEqual(0);
          expect(state.loop.endTick - lastNoteEnd(project)).toBeLessThan(1920);
        },
      ),
    );
  });

  test('plans every onset at or after the start tick exactly once over any partition', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 32767 }),
        fc.integer({ min: 100_000, max: 2_000_000 }),
        fc.array(
          fc.record({
            delta: fc.integer({ min: 1, max: 500 }),
            microsecondsPerQuarter: fc.integer({
              min: 100_000,
              max: 2_000_000,
            }),
          }),
          { maxLength: 5 },
        ),
        fc.integer({ min: 0, max: 800 }),
        fc.array(
          fc.record({
            start: fc.integer({ min: 0, max: 1000 }),
            duration: fc.integer({ min: 1, max: 300 }),
            u: fc.integer({ min: -4, max: 4 }),
            v: fc.integer({ min: -4, max: 4 }),
          }),
          { minLength: 1, maxLength: 12 },
        ),
        fc.array(fc.integer({ min: 0, max: 18_000 }), { maxLength: 12 }),
        (ppq, initialTempo, changes, startTick, noteValues, cuts) => {
          let at = 0;
          const tempoMap = [
            { at: 0 as Tick, microsecondsPerQuarter: initialTempo },
          ];
          for (const change of changes) {
            at += change.delta;
            tempoMap.push({
              at: at as Tick,
              microsecondsPerQuarter: change.microsecondsPerQuarter,
            });
          }

          const base = createProject();
          const notes: Note[] = noteValues.map((value, index) => ({
            ...base.notes[0]!,
            id: `generated-${index}` as NoteId,
            trackId: 'track-1' as TrackId,
            start: (value.start + index * 1500) as Tick,
            duration: value.duration as TickDuration,
            pitch: {
              ...base.notes[0]!.pitch,
              coord: { u: value.u, v: value.v },
            },
          }));
          const project = deepFreeze(createProject({ ppq, tempoMap, notes }));
          const runResult = makeRunId('property-run');
          if (!runResult.ok) throw new Error('property run ID is invalid');
          const audioStartedAt = audioSeconds(2);
          const state = startTransport(
            project,
            startTick as Tick,
            runResult.value,
            audioStartedAt,
            null,
          );

          const lastEnd = Math.max(
            ...notes.map(({ start, duration }) => start + duration),
          );
          const boundaries =
            lastEnd <= startTick
              ? []
              : [
                  startTick,
                  ...cuts.filter((cut) => cut > startTick && cut < lastEnd),
                  lastEnd,
                ]
                  .sort((left, right) => left - right)
                  .filter(
                    (tick, index, values) =>
                      index === 0 || tick !== values[index - 1],
                  );
          const voiceIds: string[] = [];
          const startsAt: number[] = [];

          if (state !== null) {
            for (let index = 0; index + 1 < boundaries.length; index += 1) {
              const fromTick = boundaries[index]!;
              const toTick = boundaries[index + 1]!;
              const from =
                audioStartedAt +
                tickToSeconds(project, fromTick) -
                tickToSeconds(project, startTick);
              const to =
                audioStartedAt +
                tickToSeconds(project, toTick) -
                tickToSeconds(project, startTick);
              const plans = planWindow(
                state,
                {
                  from: audioSeconds(from),
                  to: audioSeconds(to),
                  initial: index === 0,
                },
                {
                  includeSustainedAtStart: false,
                  audibleTrackIds: new Set(
                    state.plan.map(({ note }) => note.trackId),
                  ),
                  metronome: false,
                },
              );
              for (const plan of plans) {
                voiceIds.push(String(plan.voiceId));
                startsAt.push(plan.startsAt);
              }
            }
          }

          const expectedStarts = notes
            .filter((note) => note.start >= startTick)
            .map(
              (note) =>
                audioStartedAt +
                tickToSeconds(project, note.start) -
                tickToSeconds(project, startTick),
            )
            .sort((left, right) => left - right);
          expect(startsAt.sort((left, right) => left - right)).toEqual(
            expectedStarts,
          );
          expect(new Set(voiceIds).size).toBe(expectedStarts.length);
        },
      ),
    );
  });

  test('produces the same loop voices when an audio range is split at arbitrary points', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 50, max: 2400 }),
        fc.array(fc.integer({ min: 0, max: 960 }), {
          minLength: 1,
          maxLength: 10,
        }),
        fc.array(fc.integer({ min: 0, max: 2400 }), { maxLength: 12 }),
        (durationMs, starts, cuts) => {
          const base = createProject();
          const notes: Note[] = starts.map((start, index) => ({
            ...base.notes[0]!,
            id: `loop-property-${index}` as NoteId,
            trackId: 'track-1' as TrackId,
            start: start as Tick,
            duration: (120 + (index % 3) * 240) as TickDuration,
          }));
          const project = deepFreeze(createProject({ notes }));
          const run = makeRunId('loop-property-run');
          if (!run.ok) throw new Error('property run ID is invalid');
          const startedAt = audioSeconds(2);
          const state = startTransport(
            project,
            0 as Tick,
            run.value,
            startedAt,
            deepFreeze({ start: 0 as Tick, end: 960 as Tick }),
          );
          if (state === null)
            throw new Error('loop property transport did not start');

          const end = 2 + durationMs / 1000;
          const boundaries = [
            2,
            ...cuts
              .map((cut) => 2 + cut / 1000)
              .filter((cut) => cut > 2 && cut < end),
            end,
          ]
            .sort((left, right) => left - right)
            .filter(
              (value, index, all) => index === 0 || value !== all[index - 1],
            );
          const options = {
            includeSustainedAtStart: false,
            audibleTrackIds: new Set(
              state.plan.map(({ note }) => note.trackId),
            ),
            metronome: false,
          } as const;
          const all = planWindow(
            state,
            {
              from: startedAt,
              to: audioSeconds(end),
              initial: false,
            },
            options,
          ).map(({ voiceId, startsAt, endsAt }) => [
            String(voiceId),
            startsAt,
            endsAt,
          ]);
          const partitioned = boundaries.slice(0, -1).flatMap((from, index) =>
            planWindow(
              state,
              {
                from: audioSeconds(from),
                to: audioSeconds(boundaries[index + 1]!),
                initial: false,
              },
              options,
            ).map(({ voiceId, startsAt, endsAt }) => [
              String(voiceId),
              startsAt,
              endsAt,
            ]),
          );

          expect(partitioned).toEqual(all);
        },
      ),
    );
  });

  test('replays a note at the loop start across inexact tempo and tick pairs', () => {
    fc.assert(
      fc.property(
        fc.constantFrom(
          { microsecondsPerQuarter: 487013, loopStart: 7 },
          { microsecondsPerQuarter: 500000, loopStart: 5 },
          { microsecondsPerQuarter: 499999, loopStart: 15 },
          { microsecondsPerQuarter: 523107, loopStart: 23 },
        ),
        ({ microsecondsPerQuarter, loopStart }) => {
          const base = createProject();
          const note: Note = {
            ...base.notes[0]!,
            id: 'loop-start-property' as NoteId,
            trackId: 'track-1' as TrackId,
            start: loopStart as Tick,
            duration: 24 as TickDuration,
          };
          const project = deepFreeze(
            createProject({
              ppq: 96,
              tempoMap: [
                {
                  at: 0 as Tick,
                  microsecondsPerQuarter,
                },
              ],
              notes: [note],
            }),
          );
          const run = makeRunId('loop-start-property-run');
          if (!run.ok) throw new Error('property run ID is invalid');
          const startedAt = audioSeconds(2);
          const loopEnd = loopStart + 96;
          const state = startTransport(
            project,
            0 as Tick,
            run.value,
            startedAt,
            deepFreeze({ start: loopStart as Tick, end: loopEnd as Tick }),
          );
          if (state === null)
            throw new Error('loop start property transport did not start');

          const passStart =
            startedAt + tickToSeconds(project, loopEnd) - state.startSeconds;
          const passEnd = passStart + tickToSeconds(project, note.duration);
          const options = {
            includeSustainedAtStart: false,
            audibleTrackIds: new Set([note.trackId]),
            metronome: false,
          } as const;
          const plans = planWindow(
            state,
            {
              from: audioSeconds(passStart),
              to: audioSeconds(passEnd),
              initial: false,
            },
            options,
          );

          expect(plans).toHaveLength(1);
          expect(plans[0]).toMatchObject({
            startsAt: audioSeconds(passStart),
          });
          expect(String(plans[0]!.voiceId)).toMatch(/:1$/);
          expect(
            sustainedVoiceIds(
              state,
              new Set([note.trackId]),
              audioSeconds(passStart),
              audioSeconds(passEnd),
            ).map(String),
          ).toEqual([String(plans[0]!.voiceId)]);
        },
      ),
    );
  });
});
