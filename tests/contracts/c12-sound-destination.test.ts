import { describe, expect, test } from 'vitest';
import { trackViewOf } from '../../src/application/editor';
import {
  createDefaultAudioConfig,
  createDefaultProject,
  createDefaultSession,
} from '../../src/composition/defaults';
import {
  DEFAULT_TRACK_VIEW,
  makeAudioSeconds,
  makeDuration,
  makeMidiNote,
  makeTick,
  makeTrackId,
  makeVelocity,
} from '../../src/core/model';
import type { Project } from '../../src/core/model';
import type { MidiInputEvent } from '../../src/ports';
import { dispatch, FakeMidiInputPort, noteFor } from '../fixtures/c12-runtime';
import { deepFreeze } from '../fixtures/project';
import {
  connectMidiOutput,
  createMidiRuntimeHarness,
  flushMidiMicrotasks,
  midiNoteMessages,
  projectWithNotes,
  startRuntimePlayback,
} from '../fixtures/c12-midi-output-runtime';

function multiTrackProject(): Readonly<{
  project: Project;
  pitchedTrackId: Project['tracks'][number]['id'];
  percussionTrackId: Project['tracks'][number]['id'];
}> {
  const base = createDefaultProject();
  const pitched = Object.freeze({ ...base.tracks[0]!, midiChannel: 3 });
  const madePercussionId = makeTrackId('percussion-track');
  if (!madePercussionId.ok) throw new Error('fixture track ID is valid');
  const percussion = Object.freeze({
    ...base.tracks[0]!,
    id: madePercussionId.value,
    name: 'Drums',
    midiChannel: 9,
  });
  const start = makeTick(0);
  const duration = makeDuration(960);
  if (!start.ok || !duration.ok)
    throw new Error('fixture note timing is valid');
  const project = deepFreeze({
    ...base,
    tracks: [pitched, percussion],
    notes: [
      noteFor(
        base,
        'pitched-note',
        { two: 0, three: 0 },
        {
          trackId: pitched.id,
          start: start.value,
          duration: duration.value,
        },
      ),
      noteFor(
        base,
        'percussion-note',
        { two: 0, three: 0 },
        {
          trackId: percussion.id,
          start: start.value,
          duration: duration.value,
        },
      ),
    ],
  });
  return Object.freeze({
    project,
    pitchedTrackId: pitched.id,
    percussionTrackId: percussion.id,
  });
}

function sessionWithViews(
  project: Project,
  changes: Readonly<Record<string, Partial<typeof DEFAULT_TRACK_VIEW>>>,
) {
  const session = createDefaultSession(project);
  const trackViews = Object.freeze(
    Object.fromEntries(
      project.tracks.map((track) => [
        track.id,
        Object.freeze({
          ...trackViewOf(session, track.id),
          ...changes[track.id],
        }),
      ]),
    ),
  );
  return deepFreeze({ ...session, trackViews });
}

function passthroughProject(): Readonly<{
  project: Project;
  session: ReturnType<typeof createDefaultSession>;
}> {
  const base = projectWithNotes([
    { id: 'held-note', start: 480, duration: 960 },
  ]);
  const tick0 = makeTick(0);
  const tick240 = makeTick(240);
  const tick500 = makeTick(500);
  if (!tick0.ok || !tick240.ok || !tick500.ok)
    throw new Error('fixture event timing is valid');
  const project = deepFreeze({
    ...base,
    tracks: [
      {
        ...base.tracks[0]!,
        passthrough: [
          {
            tick: tick0.value,
            event: {
              type: 'controller',
              channel: 15,
              controllerType: 7,
              value: 1,
            },
          },
          {
            tick: tick240.value,
            event: {
              type: 'controller',
              channel: 15,
              controllerType: 7,
              value: 2,
            },
          },
          {
            tick: tick500.value,
            event: {
              type: 'controller',
              channel: 15,
              controllerType: 7,
              value: 3,
            },
          },
        ],
      },
    ],
  });
  const start = makeTick(480);
  if (!start.ok) throw new Error('fixture edit head is valid');
  const session = deepFreeze({
    ...createDefaultSession(project),
    editHead: start.value,
    selection: [project.notes[0]!.id],
  });
  return Object.freeze({ project, session });
}

function midiInputEvent(
  type: 'note-on' | 'note-off',
  noteNumber: number,
  time: number,
): MidiInputEvent {
  const note = makeMidiNote(noteNumber);
  const velocity = makeVelocity(96);
  const receivedAt = makeAudioSeconds(time);
  if (!note.ok || !velocity.ok || !receivedAt.ok)
    throw new Error('fixture MIDI input is valid');
  return type === 'note-on'
    ? deepFreeze({
        type,
        deviceId: 'device-a',
        channel: 2,
        note: note.value,
        velocity: velocity.value,
        receivedAt: receivedAt.value,
      })
    : deepFreeze({
        type,
        deviceId: 'device-a',
        channel: 2,
        note: note.value,
        receivedAt: receivedAt.value,
      });
}

describe('C12 sound destination runtime', () => {
  test('uses MIDI for notes only while connected and keeps the metronome on built-in audio', async () => {
    const project = projectWithNotes([
      { id: 'route-note', start: 0, duration: 960 },
    ]);
    const session = deepFreeze({
      ...createDefaultSession(project),
      metronomeEnabled: true,
    });
    const runtime = createMidiRuntimeHarness({ project, session });
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);

    expect(
      midiNoteMessages(runtime.midiOutput).map(({ message }) => message.type),
    ).toContain('note-on');
    expect(
      runtime.audio.scheduled
        .flatMap(({ voices }) => voices)
        .some((voice) => 'trackId' in voice),
    ).toBe(false);
    expect(
      runtime.audio.scheduled.flatMap(({ voices }) => voices).length,
    ).toBeGreaterThan(0);
    runtime.editor.dispose();

    const disconnected = createMidiRuntimeHarness({ project, session });
    await startRuntimePlayback(disconnected.editor);
    expect(disconnected.editor.getSnapshot().soundDestination).toBe('built-in');
    expect(
      disconnected.audio.scheduled
        .flatMap(({ voices }) => voices)
        .some((voice) => 'trackId' in voice),
    ).toBe(true);
    disconnected.editor.dispose();
  });

  test('includes percussion only for MIDI output and applies its mute and solo state', async () => {
    const { project, pitchedTrackId, percussionTrackId } = multiTrackProject();
    const normalSession = createDefaultSession(project);
    const builtIn = createMidiRuntimeHarness({
      output: 'built-in',
      project,
      session: normalSession,
    });
    await startRuntimePlayback(builtIn.editor);
    const builtInNotes = builtIn.audio.scheduled
      .flatMap(({ voices }) => voices)
      .filter((voice) => 'trackId' in voice);
    expect(
      builtInNotes.map((voice) => 'trackId' in voice && voice.trackId),
    ).toEqual([pitchedTrackId]);
    builtIn.editor.dispose();

    const midi = createMidiRuntimeHarness({ project, session: normalSession });
    await connectMidiOutput(midi.editor);
    await startRuntimePlayback(midi.editor);
    expect(
      midi.midiOutput.sent
        .filter(({ message }) => message.type === 'note-on')
        .map(({ message }) => message.channel),
    ).toEqual([3, 9]);
    midi.editor.dispose();

    const mutedSession = sessionWithViews(project, {
      [percussionTrackId]: { muted: true },
    });
    const muted = createMidiRuntimeHarness({ project, session: mutedSession });
    await connectMidiOutput(muted.editor);
    await startRuntimePlayback(muted.editor);
    expect(
      muted.midiOutput.sent
        .filter(({ message }) => message.type === 'note-on')
        .map(({ message }) => message.channel),
    ).toEqual([3]);
    muted.editor.dispose();

    const soloSession = sessionWithViews(project, {
      [percussionTrackId]: { soloed: true },
    });
    const solo = createMidiRuntimeHarness({ project, session: soloSession });
    await connectMidiOutput(solo.editor);
    await startRuntimePlayback(solo.editor);
    expect(
      solo.midiOutput.sent
        .filter(({ message }) => message.type === 'note-on')
        .map(({ message }) => message.channel),
    ).toEqual([9]);
    solo.editor.dispose();
  });

  test('plans MIDI notes through the schedule lead plus output latency correction', async () => {
    const defaults = createDefaultAudioConfig();
    const horizon = defaults.midiScheduleAheadSeconds + 0.1;
    const ppq = createDefaultProject().ppq;
    const ticksPerSecond = ppq / 0.5;
    const insideTick = Math.floor((horizon - 0.005) * ticksPerSecond);
    const outsideTick = Math.ceil((horizon + 0.02) * ticksPerSecond);
    const project = projectWithNotes([
      { id: 'lead-start', start: 0, duration: 2400 },
      { id: 'lead-inside', start: insideTick, duration: 2400 },
      { id: 'lead-outside', start: outsideTick, duration: 2400 },
    ]);
    const runtime = createMidiRuntimeHarness({ latencyMs: 100, project });
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);

    expect(
      runtime.midiOutput.sent.filter(
        ({ message }) => message.type === 'note-on',
      ),
    ).toHaveLength(2);
    expect(
      runtime.midiOutput.sent.some(
        ({ at, message }) =>
          message.type === 'note-on' && at > 100 + horizon - 0.1,
      ),
    ).toBe(false);
    runtime.editor.dispose();
  });

  test('chases held state at playback start, sends in-range CCs, and does not resend on an edit replan', async () => {
    const { project, session } = passthroughProject();
    const runtime = createMidiRuntimeHarness({ project, session });
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);
    const controllerMessages = () =>
      runtime.midiOutput.sent.filter(
        ({ message }) =>
          message.type === 'control-change' &&
          message.channel === 3 &&
          message.controller === 7,
      );
    expect(controllerMessages()).toEqual([
      {
        at: 100,
        message: {
          type: 'control-change',
          channel: 3,
          controller: 7,
          value: 2,
        },
      },
      expect.objectContaining({
        message: {
          type: 'control-change',
          channel: 3,
          controller: 7,
          value: 3,
        },
      }),
    ]);

    runtime.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'shorten-selection' }),
    );
    expect(controllerMessages()).toHaveLength(2);
    expect(
      midiNoteMessages(runtime.midiOutput).filter(
        ({ message }) => message.type === 'note-on',
      ),
    ).toHaveLength(1);
    expect(
      controllerMessages().map(
        ({ message }) => message.type === 'control-change' && message.value,
      ),
    ).toEqual([2, 3]);
    runtime.editor.dispose();
  });

  test('mutes a sounding percussion note with a MIDI note-off', async () => {
    const { project, percussionTrackId } = multiTrackProject();
    const runtime = createMidiRuntimeHarness({ project });
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);
    runtime.editor.dispatch(
      deepFreeze({
        type: 'set-track-view',
        trackId: percussionTrackId,
        changes: { muted: true },
      }),
    );
    expect(
      runtime.midiOutput.sent.some(
        ({ message }) => message.type === 'note-off' && message.channel === 9,
      ),
    ).toBe(true);
    runtime.editor.dispose();
  });

  test('reroutes future notes to built-in audio when the setting changes or the output device is lost', async () => {
    const project = projectWithNotes([
      { id: 'already-started', start: 0, duration: 960 },
      { id: 'next-note', start: 480, duration: 960 },
    ]);
    const changed = createMidiRuntimeHarness({ project });
    await connectMidiOutput(changed.editor);
    await startRuntimePlayback(changed.editor);
    changed.audio.time = 100.1;
    changed.editor.dispatch(
      deepFreeze({ type: 'update-sound', patch: { output: 'built-in' } }),
    );
    expect(changed.editor.getSnapshot().soundDestination).toBe('built-in');
    expect(
      changed.midiOutput.sent.some(
        ({ message }) =>
          message.type === 'control-change' && message.controller === 123,
      ),
    ).toBe(true);
    expect(
      changed.audio.scheduled
        .flatMap(({ voices }) => voices)
        .some((voice) => 'trackId' in voice),
    ).toBe(true);
    changed.editor.dispose();

    const lost = createMidiRuntimeHarness({ project });
    await connectMidiOutput(lost.editor);
    await startRuntimePlayback(lost.editor);
    lost.audio.time = 100.1;
    lost.midiOutput.emit({ type: 'disconnected', deviceId: 'output-a' });
    expect(lost.editor.getSnapshot().soundDestination).toBe('built-in');
    expect(
      lost.audio.scheduled
        .flatMap(({ voices }) => voices)
        .some((voice) => 'trackId' in voice),
    ).toBe(true);
    lost.editor.dispose();
  });

  test('chases program change and controller state when connecting MIDI during playback', async () => {
    const { project: baseProject, session } = passthroughProject();
    const track = baseProject.tracks[0]!;
    const tick0 = makeTick(0);
    const tick240 = makeTick(240);
    // 切替時の再生位置から、新しいMIDI先読み区間に入るtickを使う。
    const tick600 = makeTick(600);
    if (!tick0.ok || !tick240.ok || !tick600.ok)
      throw new Error('fixture event timing is valid');
    const project = deepFreeze({
      ...baseProject,
      tracks: [
        {
          ...track,
          passthrough: [
            {
              tick: tick0.value,
              event: {
                type: 'programChange',
                channel: 15,
                programNumber: 8,
              },
            },
            {
              tick: tick240.value,
              event: {
                type: 'controller',
                channel: 15,
                controllerType: 7,
                value: 22,
              },
            },
            {
              tick: tick600.value,
              event: {
                type: 'controller',
                channel: 15,
                controllerType: 7,
                value: 33,
              },
            },
          ],
        },
      ],
    });
    const runtime = createMidiRuntimeHarness({ project, session });
    await startRuntimePlayback(runtime.editor);
    expect(runtime.editor.getSnapshot().soundDestination).toBe('built-in');
    runtime.audio.time = 100.05;
    await connectMidiOutput(runtime.editor);

    expect(runtime.editor.getSnapshot().soundDestination).toBe('midi-device');
    expect(
      runtime.midiOutput.sent.filter(
        ({ message }) =>
          message.type === 'program-change' ||
          (message.type === 'control-change' &&
            message.channel === 3 &&
            message.controller === 7),
      ),
    ).toEqual([
      {
        at: 100.05,
        message: { type: 'program-change', channel: 3, program: 8 },
      },
      {
        at: 100.05,
        message: {
          type: 'control-change',
          channel: 3,
          controller: 7,
          value: 22,
        },
      },
      {
        at: 100.0625,
        message: {
          type: 'control-change',
          channel: 3,
          controller: 7,
          value: 33,
        },
      },
    ]);
    expect(
      runtime.midiOutput.sent.some(({ message }) => message.type === 'note-on'),
    ).toBe(false);
    runtime.editor.dispose();
  });

  test('switching MIDI devices chases state and sends future notes to the new device', async () => {
    const baseProject = projectWithNotes([
      { id: 'already-on-a', start: 480, duration: 960 },
      { id: 'future-on-b', start: 640, duration: 240 },
    ]);
    const track = baseProject.tracks[0]!;
    const tick0 = makeTick(0);
    const tick240 = makeTick(240);
    const tick600 = makeTick(600);
    const start = makeTick(480);
    if (!tick0.ok || !tick240.ok || !tick600.ok || !start.ok)
      throw new Error('fixture event timing is valid');
    const project = deepFreeze({
      ...baseProject,
      tracks: [
        {
          ...track,
          passthrough: [
            {
              tick: tick0.value,
              event: {
                type: 'programChange',
                channel: 15,
                programNumber: 8,
              },
            },
            {
              tick: tick240.value,
              event: {
                type: 'controller',
                channel: 15,
                controllerType: 7,
                value: 22,
              },
            },
            {
              tick: tick600.value,
              event: {
                type: 'controller',
                channel: 15,
                controllerType: 7,
                value: 33,
              },
            },
          ],
        },
      ],
    });
    const session = deepFreeze({
      ...createDefaultSession(project),
      editHead: start.value,
    });
    const runtime = createMidiRuntimeHarness({ project, session });
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);
    runtime.audio.time = 100.05;
    runtime.editor.dispatch(
      deepFreeze({ type: 'connect-midi-output', deviceId: 'output-b' }),
    );
    await flushMidiMicrotasks();

    expect(runtime.editor.getSnapshot().midiOutput.deviceId).toBe('output-b');
    const sentToB = runtime.midiOutput.transmissions
      .filter(({ deviceId }) => deviceId === 'output-b')
      .flatMap(({ messages }) => messages);
    expect(
      sentToB.filter(
        ({ message }) =>
          message.type === 'control-change' &&
          (message.controller === 123 || message.controller === 64),
      ),
    ).toHaveLength(32);
    expect(
      sentToB
        .filter(
          ({ message }) =>
            message.type === 'program-change' ||
            (message.type === 'control-change' &&
              message.channel === 3 &&
              message.controller === 7),
        )
        .map(({ at, message }) => ({ at, message })),
    ).toEqual([
      {
        at: 100.05,
        message: { type: 'program-change', channel: 3, program: 8 },
      },
      {
        at: 100.05,
        message: {
          type: 'control-change',
          channel: 3,
          controller: 7,
          value: 22,
        },
      },
      {
        at: 100.0625,
        message: {
          type: 'control-change',
          channel: 3,
          controller: 7,
          value: 33,
        },
      },
    ]);
    expect(
      sentToB.some(
        ({ message }) =>
          message.type === 'note-on' &&
          message.channel === 3 &&
          message.note === 60,
      ),
    ).toBe(true);
    runtime.editor.dispose();
  });

  test('routes pointer audition, step input, and recording monitor to MIDI and releases each voice', async () => {
    const pointer = createMidiRuntimeHarness();
    await connectMidiOutput(pointer.editor);
    const releaseAt =
      100 +
      createDefaultAudioConfig().safetySeconds +
      createDefaultAudioConfig().auditionMinSeconds +
      0.01;
    const key = pointer.editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
    const point = { x: key.rect.x + 4, y: key.centerY };
    dispatch(pointer.editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point,
      pointerId: 1,
    });
    await flushMidiMicrotasks();
    dispatch(pointer.editor, {
      type: 'pointer-up',
      point,
      pointerId: 1,
    });
    pointer.audio.time = releaseAt;
    pointer.timers.fireIntervals();
    expect(
      midiNoteMessages(pointer.midiOutput).map(({ message }) => message.type),
    ).toEqual(['note-on', 'note-off']);
    pointer.editor.dispose();

    const input = new FakeMidiInputPort();
    const stepInput = createMidiRuntimeHarness({ midiInput: input });
    await connectMidiOutput(stepInput.editor);
    stepInput.editor.dispatch(
      deepFreeze({ type: 'connect-midi-device', deviceId: 'device-a' }),
    );
    await flushMidiMicrotasks();
    input.emit(midiInputEvent('note-on', 60, 100));
    await flushMidiMicrotasks();
    input.emit(midiInputEvent('note-off', 60, 100.2));
    stepInput.audio.time = releaseAt;
    stepInput.timers.fireIntervals();
    expect(
      stepInput.midiOutput.sent.some(
        ({ message }) => message.type === 'note-on' && message.channel === 3,
      ),
    ).toBe(true);
    expect(
      stepInput.midiOutput.sent.some(
        ({ message }) => message.type === 'note-off' && message.channel === 3,
      ),
    ).toBe(true);
    stepInput.editor.dispose();

    const base = createDefaultProject();
    const recordTrack = Object.freeze({ ...base.tracks[0]!, midiChannel: 5 });
    const emptyProject = deepFreeze({
      ...base,
      tracks: [recordTrack],
      notes: [],
    });
    const recordingInput = new FakeMidiInputPort();
    const recording = createMidiRuntimeHarness({
      midiInput: recordingInput,
      project: emptyProject,
    });
    await connectMidiOutput(recording.editor);
    recording.editor.dispatch(
      deepFreeze({ type: 'connect-midi-device', deviceId: 'device-a' }),
    );
    await flushMidiMicrotasks();
    recording.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'toggle-recording' }),
    );
    await flushMidiMicrotasks();
    recordingInput.time = 100.2;
    recordingInput.emit(midiInputEvent('note-on', 60, 100.2));
    await flushMidiMicrotasks();
    recordingInput.time = 100.4;
    recordingInput.emit(midiInputEvent('note-off', 60, 100.4));
    recording.audio.time = releaseAt;
    recording.timers.fireIntervals();
    expect(
      recording.midiOutput.sent.some(
        ({ message }) => message.type === 'note-on' && message.channel === 5,
      ),
    ).toBe(true);
    expect(
      recording.midiOutput.sent.some(
        ({ message }) => message.type === 'note-off' && message.channel === 5,
      ),
    ).toBe(true);
    recording.editor.dispose();
  });
});
