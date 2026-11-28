import { describe, expect, test } from 'vitest';
import { makeAudioSeconds } from '../../src/core/model';
import type { Tick, TickDuration } from '../../src/core/model';
import type { AudioPort } from '../../src/ports';
import { ok } from '../../src/core/model';
import {
  createDefaultAudioConfig,
  createDefaultProject,
  createDefaultSession,
} from '../../src/composition/defaults';
import {
  createRuntime,
  dispatch,
  FakeMidiInputPort,
  noteFor,
} from '../fixtures/c12-runtime';
import { deepFreeze } from '../fixtures/project';
import { timelineDefaults } from '../fixtures/timeline';
import { tickToSeconds } from '../../src/core/timeline';

function audioPort(now: () => number) {
  const scheduled: string[] = [];
  const cancelled: string[] = [];
  const audio: AudioPort = {
    ensureReady: async () => ok(undefined),
    now: () => {
      const result = makeAudioSeconds(now());
      if (!result.ok) throw new Error('test audio clock is valid');
      return result.value;
    },
    schedule: (runId) => {
      scheduled.push(runId);
      return ok(undefined);
    },
    cancelRun: (runId) => cancelled.push(runId),
    cancelVoices: () => undefined,
    stopAll: () => undefined,
    dispose: () => undefined,
  };
  return { audio, scheduled, cancelled };
}

async function start(editor: ReturnType<typeof createRuntime>) {
  dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
  await Promise.resolve();
  await Promise.resolve();
}

describe('C12 previous-bar threshold boundaries', () => {
  test('a short bar advances back by one bar only inside the threshold', async () => {
    const base = createDefaultProject();
    const project = {
      ...base,
      tempoMap: [{ at: 0 as Tick, microsecondsPerQuarter: 250_000 }],
      meterMap: [{ at: 0 as Tick, numerator: 1, denominator: 4 }],
    };
    const note = noteFor(
      project,
      'short-bars',
      { two: 0, three: 0 },
      { duration: 50_000 as TickDuration },
    );
    let now = 0;
    const { audio } = audioPort(() => now);
    const editor = createRuntime(
      deepFreeze({
        project: { ...project, notes: [note] },
        session: {
          ...createDefaultSession(project),
          barNavigationFromPlaybackHead: true,
          seekPlaybackOnHeadMove: true,
          followPlayback: false,
        },
      }),
      undefined,
      { audio },
    );
    await start(editor);
    now = 5.1 + createDefaultAudioConfig().startLeadSeconds;
    const previousSnapshot = editor.getSnapshot();
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });

    expect(editor.getSnapshot().editor.session.editHead).toBe(18_240 as Tick);
    expect(previousSnapshot.editor.session.editHead).toBe(0 as Tick);
    editor.dispose();
  });

  test.each([
    { elapsedFromStart: 2.4, expected: 0 },
    { elapsedFromStart: 2.55, expected: 3_840 },
  ])(
    'measures threshold elapsed time across a tempo change ($elapsedFromStart seconds)',
    async ({ elapsedFromStart, expected }) => {
      const base = createDefaultProject();
      const project = {
        ...base,
        tempoMap: [
          { at: 0 as Tick, microsecondsPerQuarter: 500_000 },
          { at: 4_320 as Tick, microsecondsPerQuarter: 250_000 },
        ],
      };
      const note = noteFor(
        project,
        'tempo-change',
        { two: 0, three: 0 },
        { duration: 50_000 as TickDuration },
      );
      let now = 0;
      const { audio } = audioPort(() => now);
      const editor = createRuntime(
        deepFreeze({
          project: { ...project, notes: [note] },
          session: {
            ...createDefaultSession(project),
            barNavigationFromPlaybackHead: true,
            seekPlaybackOnHeadMove: true,
            followPlayback: false,
          },
        }),
        undefined,
        { audio },
      );
      await start(editor);
      now = elapsedFromStart + createDefaultAudioConfig().startLeadSeconds;
      dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });

      expect(editor.getSnapshot().editor.session.editHead).toBe(
        expected as Tick,
      );
      editor.dispose();
    },
  );

  test('uses the meter change to find the current bar head', async () => {
    const base = createDefaultProject();
    const project = {
      ...base,
      meterMap: [
        { at: 0 as Tick, numerator: 4, denominator: 4 },
        { at: 6_000 as Tick, numerator: 3, denominator: 4 },
      ],
    };
    const note = noteFor(
      project,
      'meter-change',
      { two: 0, three: 0 },
      { duration: 50_000 as TickDuration },
    );
    let now = 0;
    const { audio } = audioPort(() => now);
    const editor = createRuntime(
      deepFreeze({
        project: { ...project, notes: [note] },
        session: {
          ...createDefaultSession(project),
          barNavigationFromPlaybackHead: true,
          seekPlaybackOnHeadMove: true,
          followPlayback: false,
        },
      }),
      undefined,
      { audio },
    );
    await start(editor);
    now =
      tickToSeconds(project, 7_152 as Tick, timelineDefaults) +
      createDefaultAudioConfig().startLeadSeconds;
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });

    expect(editor.getSnapshot().editor.session.editHead).toBe(6_000 as Tick);
    editor.dispose();
  });

  test('uses the current loop cycle immediately after wraparound', async () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'loop-wrap',
      { two: 0, three: 0 },
      { duration: 50_000 as TickDuration },
    );
    let now = 0;
    const { audio } = audioPort(() => now);
    const editor = createRuntime(
      deepFreeze({
        project: { ...project, notes: [note] },
        session: {
          ...createDefaultSession(project),
          editHead: 3_840 as Tick,
          loop: { start: 3_840 as Tick, end: 11_520 as Tick },
          loopEnabled: true,
          barNavigationFromPlaybackHead: true,
          seekPlaybackOnHeadMove: true,
          followPlayback: false,
        },
      }),
      undefined,
      { audio },
    );
    await start(editor);
    now = 4.1 + createDefaultAudioConfig().startLeadSeconds;
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });

    expect(editor.getSnapshot().editor.session.editHead).toBe(0 as Tick);
    editor.dispose();
  });

  test.each([
    {
      label: 'playback-head reference off',
      fromPlayback: false,
      recording: false,
    },
    { label: 'seek off', fromPlayback: true, recording: false, seek: false },
    { label: 'recording', fromPlayback: true, recording: true },
  ])(
    'does not apply the threshold when $label',
    async ({ fromPlayback, recording, seek = true }) => {
      const project = createDefaultProject();
      const note = noteFor(
        project,
        'excluded-mode',
        { two: 0, three: 0 },
        { duration: 50_000 as TickDuration },
      );
      let now = 0;
      const { audio, scheduled, cancelled } = audioPort(() => now);
      const midiInput = new FakeMidiInputPort();
      const editor = createRuntime(
        deepFreeze({
          project: { ...project, notes: [note] },
          session: {
            ...createDefaultSession(project),
            editHead: 7_680 as Tick,
            barNavigationFromPlaybackHead: fromPlayback,
            seekPlaybackOnHeadMove: seek,
            followPlayback: false,
          },
        }),
        undefined,
        { audio, midiInput },
      );
      if (recording) {
        dispatch(editor, { type: 'refresh-midi-devices' });
        await Promise.resolve();
        await Promise.resolve();
        dispatch(editor, { type: 'connect-midi-device', deviceId: 'device-a' });
        await Promise.resolve();
        await Promise.resolve();
      }
      await start(editor);
      if (recording)
        dispatch(editor, { type: 'shortcut', command: 'toggle-recording' });
      now = 0.1 + createDefaultAudioConfig().startLeadSeconds;
      dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });

      expect(editor.getSnapshot().editor.session.editHead).toBe(
        fromPlayback && (!seek || recording)
          ? (7_680 as Tick)
          : (3_840 as Tick),
      );
      expect(cancelled).toHaveLength(seek && !recording ? 1 : 0);
      expect(scheduled).toHaveLength(seek && !recording ? 2 : 1);
      editor.dispose();
    },
  );

  test.each([
    { at: 0, expected: 0 },
    { at: 3_840, expected: 0 },
  ])(
    'clamps threshold navigation at the song start ($at)',
    async ({ at, expected }) => {
      const project = createDefaultProject();
      const note = noteFor(
        project,
        'start-clamp',
        { two: 0, three: 0 },
        { duration: 50_000 as TickDuration },
      );
      let now = 0;
      const { audio } = audioPort(() => now);
      const editor = createRuntime(
        deepFreeze({
          project: { ...project, notes: [note] },
          session: {
            ...createDefaultSession(project),
            barNavigationFromPlaybackHead: true,
            seekPlaybackOnHeadMove: true,
            followPlayback: false,
          },
        }),
        undefined,
        { audio },
      );
      await start(editor);
      now =
        tickToSeconds(project, at as Tick, timelineDefaults) +
        createDefaultAudioConfig().startLeadSeconds;
      dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });

      expect(editor.getSnapshot().editor.session.editHead).toBe(
        expected as Tick,
      );
      editor.dispose();
    },
  );
});
