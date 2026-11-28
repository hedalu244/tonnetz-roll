import { describe, expect, test } from 'vitest';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type { Tick, TickDuration } from '../../src/core/model';
import { tickToX } from '../../src/core/geometry';
import { tickToSeconds } from '../../src/core/timeline';
import type { AudioPort } from '../../src/ports';
import {
  createDefaultProject,
  createDefaultSession,
  createDefaultAudioConfig,
  createDefaultTimelineDefaults,
} from '../../src/composition/defaults';
import {
  createRuntime,
  dispatch,
  FakeMidiInputPort,
  noteFor,
} from '../fixtures/c12-runtime';
import { deepFreeze } from '../fixtures/project';

function seconds(value: number) {
  const result = makeAudioSeconds(value);
  if (!result.ok) throw new Error('fixture audio time is valid');
  return result.value;
}

function playbackAudio(now: () => number) {
  const scheduled: string[] = [];
  const cancelled: string[] = [];
  const audio: AudioPort = {
    ensureReady: async () => ok(undefined),
    now: () => seconds(now()),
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

describe('C12 playback head navigation', () => {
  test.each([
    {
      fromPlayback: false,
      seek: false,
      expectedHead: 11520,
      expectedCancels: 0,
    },
    {
      fromPlayback: false,
      seek: true,
      expectedHead: 11520,
      expectedCancels: 1,
    },
    {
      fromPlayback: true,
      seek: false,
      expectedHead: 19200,
      expectedCancels: 0,
    },
    { fromPlayback: true, seek: true, expectedHead: 19200, expectedCancels: 1 },
  ])(
    'uses the selected bar reference and seek setting ($fromPlayback, $seek)',
    async ({ fromPlayback, seek, expectedHead, expectedCancels }) => {
      const project = createDefaultProject();
      const note = noteFor(
        project,
        'bar-navigation',
        { two: 0, three: 0 },
        { duration: 50_000 as TickDuration },
      );
      let now = 0;
      const { audio, scheduled, cancelled } = playbackAudio(() => now);
      const editor = createRuntime(
        deepFreeze({
          project: { ...project, notes: [note] },
          session: {
            ...createDefaultSession(project),
            editHead: 15_000 as Tick,
            barNavigationFromPlaybackHead: fromPlayback,
            seekPlaybackOnHeadMove: seek,
          },
        }),
        undefined,
        {
          audio,
          nextRunId: (() => {
            let id = 0;
            return () => `navigation-${++id}`;
          })(),
        },
      );

      dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
      await Promise.resolve();
      await Promise.resolve();
      const initialRun = scheduled[0];
      now = 3.1;
      dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });

      expect(editor.getSnapshot().editor.session.editHead).toBe(expectedHead);
      expect(cancelled).toHaveLength(expectedCancels);
      if (seek) {
        expect(cancelled).toEqual([initialRun]);
        expect(scheduled).toHaveLength(2);
        expect(editor.getSnapshot().playing).toBe(true);
      } else {
        expect(scheduled).toHaveLength(1);
      }
      editor.dispose();
    },
  );

  test('uses the live playback position for every backward bar seek', async () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'current-position-navigation',
      { two: 0, three: 0 },
      { duration: 50_000 as TickDuration },
    );
    let now = 0;
    const { audio, scheduled, cancelled } = playbackAudio(() => now);
    const editor = createRuntime(
      deepFreeze({
        project: { ...project, notes: [note] },
        session: {
          ...createDefaultSession(project),
          editHead: 15_000 as Tick,
          barNavigationFromPlaybackHead: true,
          seekPlaybackOnHeadMove: true,
        },
      }),
      undefined,
      {
        audio,
        nextRunId: (() => {
          let id = 0;
          return () => `position-${++id}`;
        })(),
      },
    );
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    now = 3.1;
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });
    const firstHead = editor.getSnapshot().editor.session.editHead;
    now = 3.3;
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });

    expect(firstHead).toBe(19200);
    expect(editor.getSnapshot().editor.session.editHead).toBe(15360);
    expect(cancelled).toHaveLength(2);
    expect(scheduled).toHaveLength(3);
    editor.dispose();
  });

  test('does not apply the playback-head threshold when playback seeking is off', async () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'without-playback-seek',
      { two: 0, three: 0 },
      { duration: 50_000 as TickDuration },
    );
    let now = 0;
    const { audio, scheduled, cancelled } = playbackAudio(() => now);
    const editor = createRuntime(
      deepFreeze({
        project: { ...project, notes: [note] },
        session: {
          ...createDefaultSession(project),
          editHead: 15_000 as Tick,
          barNavigationFromPlaybackHead: true,
          seekPlaybackOnHeadMove: false,
        },
      }),
      undefined,
      { audio },
    );
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    now = 3.1;
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });
    const firstHead = editor.getSnapshot().editor.session.editHead;
    now = 3.3;
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });

    expect(firstHead).toBe(19200);
    expect(editor.getSnapshot().editor.session.editHead).toBe(firstHead);
    expect(cancelled).toHaveLength(0);
    expect(scheduled).toHaveLength(1);
    editor.dispose();
  });

  test('uses the live playback clock after changing bar-navigation direction', async () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'direction-change-navigation',
      { two: 0, three: 0 },
      { duration: 50_000 as TickDuration },
    );
    let now = 0;
    const { audio, scheduled, cancelled } = playbackAudio(() => now);
    const editor = createRuntime(
      deepFreeze({
        project: { ...project, notes: [note] },
        session: {
          ...createDefaultSession(project),
          editHead: 15_000 as Tick,
          barNavigationFromPlaybackHead: true,
          seekPlaybackOnHeadMove: true,
        },
      }),
      undefined,
      { audio },
    );
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    now = 3.1;
    dispatch(editor, { type: 'shortcut', command: 'head-next-bar' });
    const firstHead = editor.getSnapshot().editor.session.editHead;
    now = 3.3;
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });

    expect(firstHead).toBe(23040);
    expect(editor.getSnapshot().editor.session.editHead).toBe(19200);
    expect(cancelled).toHaveLength(2);
    expect(scheduled).toHaveLength(3);
    editor.dispose();
  });

  test('returns to a nearby bar head after a long gap between actions', async () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'seek-window-expired',
      { two: 0, three: 0 },
      { duration: 50_000 as TickDuration },
    );
    let now = 0;
    const { audio, scheduled } = playbackAudio(() => now);
    const editor = createRuntime(
      deepFreeze({
        project: { ...project, notes: [note] },
        session: {
          ...createDefaultSession(project),
          editHead: 15_000 as Tick,
          barNavigationFromPlaybackHead: true,
          seekPlaybackOnHeadMove: true,
        },
      }),
      undefined,
      { audio },
    );
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    now = 3.1;
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });
    now = 5.4;
    dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });

    expect(editor.getSnapshot().editor.session.editHead).toBe(19200);
    expect(scheduled).toHaveLength(3);
    editor.dispose();
  });

  test('applies the threshold to musical time from the current bar line', async () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'threshold-navigation',
      { two: 0, three: 0 },
      { duration: 50_000 as TickDuration },
    );
    const barStart = 19_200;
    const timelineDefaults = createDefaultTimelineDefaults();
    const editorAt = async (elapsed: number, seek = true) => {
      let now = 0;
      const { audio } = playbackAudio(() => now);
      const editor = createRuntime(
        deepFreeze({
          project: { ...project, notes: [note] },
          session: {
            ...createDefaultSession(project),
            barNavigationFromPlaybackHead: true,
            seekPlaybackOnHeadMove: seek,
          },
        }),
        undefined,
        { audio },
      );
      dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
      await Promise.resolve();
      await Promise.resolve();
      now =
        tickToSeconds(project, barStart, timelineDefaults) +
        elapsed +
        createDefaultAudioConfig().startLeadSeconds;
      dispatch(editor, { type: 'shortcut', command: 'head-previous-bar' });
      const head = editor.getSnapshot().editor.session.editHead;
      editor.dispose();
      return head;
    };

    expect(await editorAt(0.2)).toBe(15360);
    expect(await editorAt(0)).toBe(15360);
    expect(await editorAt(0.5)).toBe(15360);
    expect(await editorAt(0.5001)).toBe(barStart);
    expect(await editorAt(0.2, false)).toBe(barStart);
  });

  test('blocks playback seeking while recording even when the seek setting is on', async () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'recording-navigation',
      { two: 0, three: 0 },
      { duration: 50_000 as TickDuration },
    );
    const { audio, scheduled, cancelled } = playbackAudio(() => 0);
    const midiInput = new FakeMidiInputPort();
    const editor = createRuntime(
      deepFreeze({
        project: { ...project, notes: [note] },
        session: {
          ...createDefaultSession(project),
          seekPlaybackOnHeadMove: true,
        },
      }),
      undefined,
      { audio, midiInput },
    );
    dispatch(editor, { type: 'refresh-midi-devices' });
    await Promise.resolve();
    await Promise.resolve();
    dispatch(editor, { type: 'connect-midi-device', deviceId: 'device-a' });
    await Promise.resolve();
    await Promise.resolve();
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    dispatch(editor, { type: 'shortcut', command: 'toggle-recording' });
    expect(editor.getSnapshot().recording).toBe(true);
    dispatch(editor, { type: 'shortcut', command: 'head-next-bar' });

    expect(editor.getSnapshot().editor.session.editHead).toBe(3840);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(cancelled).toHaveLength(0);
    expect(scheduled).toHaveLength(1);
    editor.dispose();
  });

  test('does not seek the playback run when a note edit is undone with seeking enabled', async () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'edit-navigation',
      { two: 0, three: 0 },
      { duration: 50_000 as TickDuration },
    );
    const { audio, scheduled, cancelled } = playbackAudio(() => 0);
    const editor = createRuntime(
      deepFreeze({
        project: { ...project, notes: [note] },
        session: {
          ...createDefaultSession(project),
          seekPlaybackOnHeadMove: true,
        },
      }),
      undefined,
      { audio },
    );
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    const initialRun = scheduled[0];
    const initialPlayHeadX = editor.getSnapshot().scene.playHeadX;
    const node = editor
      .getSnapshot()
      .scene.tonnetz.nodes.find(
        (candidate) =>
          candidate.step === 0 &&
          candidate.pitch.two === 0 &&
          candidate.pitch.three === 0,
      )!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'tonnetz',
      point: node.center,
      pointerId: 91,
    });
    dispatch(editor, {
      type: 'pointer-up',
      point: node.center,
      pointerId: 91,
    });
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(2);
    dispatch(editor, { type: 'shortcut', command: 'undo' });

    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(cancelled).not.toContain(initialRun);
    expect(editor.getSnapshot().scene.playHeadX).toBe(initialPlayHeadX);
    editor.dispose();
  });

  test('does not seek during a ruler drag until release, and cancellation never seeks', async () => {
    const project = createDefaultProject();
    const note = noteFor(
      project,
      'ruler-navigation',
      { two: 0, three: 0 },
      { duration: 50_000 as TickDuration },
    );
    const { audio, scheduled, cancelled } = playbackAudio(() => 0);
    const editor = createRuntime(
      deepFreeze({
        project: { ...project, notes: [note] },
        session: {
          ...createDefaultSession(project),
          seekPlaybackOnHeadMove: true,
        },
      }),
      undefined,
      {
        audio,
        nextRunId: (() => {
          let id = 0;
          return () => `ruler-${++id}`;
        })(),
      },
    );
    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await Promise.resolve();
    await Promise.resolve();
    const { timeAxis, layout } = editor.getSnapshot().scene.geometry;
    const rulerY = layout.ruler.y + layout.ruler.height / 2;
    const pointAt = (tick: number) => ({
      x: tickToX(timeAxis, tick as Tick),
      y: rulerY,
    });

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: pointAt(480),
      pointerId: 81,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: pointAt(960),
      pointerId: 81,
    });
    expect(cancelled).toHaveLength(0);
    expect(scheduled).toHaveLength(1);
    dispatch(editor, { type: 'cancel-gesture', reason: 'escape' });
    expect(cancelled).toHaveLength(0);
    expect(scheduled).toHaveLength(1);

    dispatch(editor, {
      type: 'pointer-down',
      area: 'ruler',
      point: pointAt(480),
      pointerId: 82,
    });
    dispatch(editor, {
      type: 'pointer-move',
      point: pointAt(960),
      pointerId: 82,
    });
    expect(cancelled).toHaveLength(0);
    dispatch(editor, {
      type: 'pointer-up',
      point: pointAt(960),
      pointerId: 82,
    });
    expect(cancelled).toHaveLength(1);
    expect(scheduled).toHaveLength(2);
    editor.dispose();
  });
});
