import { describe, expect, test } from 'vitest';
import type { SoundOutput } from '../../src/application/config';
import { createDefaultSession } from '../../src/composition/defaults';
import { makeTick } from '../../src/core/model';
import { createRuntime } from '../fixtures/c12-runtime';
import { deepFreeze } from '../fixtures/project';
import { DEFAULT_APP_CONFIG } from '../fixtures/settings';
import {
  connectMidiOutput,
  createMidiRuntimeHarness,
  FakeMidiOutputPort,
  flushMidiMicrotasks,
  MIDI_OUTPUT_DEVICES,
  midiNoteMessages,
  projectWithNotes,
  startRuntimePlayback,
} from '../fixtures/c12-midi-output-runtime';

function configWithOutputName(
  name: string | null,
  output: SoundOutput = 'built-in',
) {
  return deepFreeze({
    ...DEFAULT_APP_CONFIG,
    sound: { ...DEFAULT_APP_CONFIG.sound, output, outputDeviceName: name },
  });
}

describe('C12 MIDI output runtime', () => {
  test('refresh lists outputs and reconnects the saved device by name, but startup does not enumerate', async () => {
    const port = new FakeMidiOutputPort();
    const editor = createRuntime(
      { config: configWithOutputName('Synth B') },
      () => 'midi-output-test-id',
      { midiOutput: port },
    );

    expect(port.listCalls).toBe(0);
    expect(editor.getSnapshot().midiOutput).toEqual({
      devices: [],
      status: 'off',
      deviceId: null,
    });

    editor.dispatch(deepFreeze({ type: 'refresh-midi-devices' }));
    await flushMidiMicrotasks();

    expect(editor.getSnapshot().midiOutput).toEqual({
      devices: MIDI_OUTPUT_DEVICES,
      status: 'connected',
      deviceId: 'output-b',
    });
    expect(editor.getSnapshot().sound.outputDeviceName).toBe('Synth B');
    editor.dispose();

    const noMatchPort = new FakeMidiOutputPort();
    const noMatch = createRuntime(
      { config: configWithOutputName('Missing Synth') },
      () => 'midi-output-no-match',
      { midiOutput: noMatchPort },
    );
    noMatch.dispatch(deepFreeze({ type: 'refresh-midi-devices' }));
    await flushMidiMicrotasks();
    expect(noMatch.getSnapshot().midiOutput.status).toBe('off');
    expect(noMatchPort.connectedId).toBeNull();
    noMatch.dispose();
  });

  test('connect saves the name, user disconnect clears it after channel silence, and device loss retains it', async () => {
    const runtime = createMidiRuntimeHarness({ output: 'built-in' });
    const { editor, midiOutput: port } = runtime;
    await connectMidiOutput(editor);

    expect(editor.getSnapshot().sound.outputDeviceName).toBe('Synth A');
    expect(editor.getSnapshot().midiOutput).toMatchObject({
      status: 'connected',
      deviceId: 'output-a',
    });

    port.sent.length = 0;
    port.actions.length = 0;
    editor.dispatch(deepFreeze({ type: 'disconnect-midi-output' }));
    expect(editor.getSnapshot().sound.outputDeviceName).toBeNull();
    expect(port.sent).toHaveLength(32);
    expect(
      port.sent.map(({ message }) =>
        message.type === 'control-change'
          ? [message.channel, message.controller, message.value]
          : null,
      ),
    ).toEqual(
      Array.from({ length: 16 }, (_, channel) => [channel, 123, 0]).flatMap(
        (allNotesOff) => [allNotesOff, [allNotesOff[0], 64, 0]],
      ),
    );
    expect(port.actions.indexOf('send')).toBeLessThan(
      port.actions.indexOf('disconnect'),
    );

    editor.dispatch(
      deepFreeze({ type: 'connect-midi-output', deviceId: 'output-a' }),
    );
    await flushMidiMicrotasks();
    port.emit({ type: 'disconnected', deviceId: 'output-a' });
    expect(editor.getSnapshot().midiOutput.status).toBe('off');
    expect(editor.getSnapshot().sound.outputDeviceName).toBe('Synth A');
    expect(
      port.sent.some(
        ({ message }) =>
          message.type === 'control-change' && message.controller === 123,
      ),
    ).toBe(true);
    editor.dispose();
  });

  test('silences every channel on the newly connected output', async () => {
    const runtime = createMidiRuntimeHarness({ output: 'built-in' });
    await connectMidiOutput(runtime.editor);

    const silence = runtime.midiOutput.sent.filter(
      ({ message }) =>
        message.type === 'control-change' &&
        (message.controller === 123 || message.controller === 64),
    );
    expect(silence).toHaveLength(32);
    expect(
      silence.map(({ message }) =>
        message.type === 'control-change'
          ? [message.channel, message.controller, message.value]
          : null,
      ),
    ).toEqual(
      Array.from({ length: 16 }, (_, channel) => [channel, 123, 0]).flatMap(
        (allNotesOff) => [allNotesOff, [allNotesOff[0], 64, 0]],
      ),
    );
    expect(silence.every(({ at }) => at === 100)).toBe(true);
    runtime.editor.dispose();
  });

  test('routes notes to the connected output with latency correction and sends note-off within the lead window', async () => {
    const runtime = createMidiRuntimeHarness({ latencyMs: 100 });
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);

    expect(runtime.editor.getSnapshot().soundDestination).toBe('midi-device');
    const noteOn = runtime.midiOutput.sent.find(
      ({ message }) => message.type === 'note-on',
    );
    expect(noteOn?.at).toBeCloseTo(100 - 0.1);
    expect(noteOn?.message).toMatchObject({
      type: 'note-on',
      channel: 3,
      note: 60,
      velocity: 96,
    });
    expect(
      runtime.audio.scheduled
        .flatMap(({ voices }) => voices)
        .some((voice) => 'trackId' in voice),
    ).toBe(false);

    runtime.audio.time = 100.9;
    runtime.timers.fireIntervals();
    expect(
      runtime.midiOutput.sent.some(
        ({ message }) => message.type === 'note-off',
      ),
    ).toBe(true);
    runtime.editor.dispose();
  });

  test('shortens the earlier same-channel note when the next matching note is scheduled', async () => {
    const project = projectWithNotes([
      { id: 'note-first', start: 0, duration: 960 },
      { id: 'note-second', start: 480, duration: 480 },
    ]);
    const runtime = createMidiRuntimeHarness({ project });
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);

    runtime.audio.time = 100.3;
    runtime.timers.fireIntervals();

    const noteOns = midiNoteMessages(runtime.midiOutput).filter(
      ({ message }) => message.type === 'note-on',
    );
    const noteOff = midiNoteMessages(runtime.midiOutput).find(
      ({ message }) => message.type === 'note-off',
    );
    expect(noteOns).toHaveLength(2);
    expect(noteOff?.at).toBeCloseTo(noteOns[1]!.at);
    runtime.editor.dispose();
  });

  test('sends a short voice note-off after its note-on', async () => {
    const project = projectWithNotes([
      { id: 'note-short', start: 0, duration: 1 },
    ]);
    const runtime = createMidiRuntimeHarness({ project });
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);

    expect(
      midiNoteMessages(runtime.midiOutput).map(({ message }) => message.type),
    ).toEqual(['note-on', 'note-off']);
    const [on, off] = midiNoteMessages(runtime.midiOutput);
    expect(on?.at).toBeLessThan(off?.at ?? Number.POSITIVE_INFINITY);
    runtime.editor.dispose();
  });

  test('cancels a scheduled note before its onset at the note start', async () => {
    const project = projectWithNotes([
      { id: 'note-future', start: 480, duration: 480 },
    ]);
    const runtime = createMidiRuntimeHarness({ latencyMs: 100, project });
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);

    runtime.audio.time = 100.11;
    runtime.timers.fireIntervals();
    const noteOn = midiNoteMessages(runtime.midiOutput).find(
      ({ message }) => message.type === 'note-on',
    );
    expect(noteOn?.at).toBeCloseTo(100.15);
    runtime.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'select-all' }),
    );
    runtime.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'delete-selection' }),
    );

    const noteMessages = midiNoteMessages(runtime.midiOutput);
    const noteOff = noteMessages.find(
      ({ message }) => message.type === 'note-off',
    );
    expect(noteMessages.map(({ message }) => message.type)).toEqual([
      'note-on',
      'note-off',
    ]);
    expect(noteOff?.at).toBeCloseTo(noteOn?.at ?? Number.NaN);
    runtime.editor.dispose();
  });

  test('replans a canceled pre-start voice after pitch edits and mute changes', async () => {
    const project = projectWithNotes([
      { id: 'note-prestart-pitch', start: 24, duration: 480 },
    ]);
    const session = deepFreeze({
      ...createDefaultSession(project),
      selection: [project.notes[0]!.id],
    });
    const pitched = createMidiRuntimeHarness({ project, session });
    await connectMidiOutput(pitched.editor);
    await startRuntimePlayback(pitched.editor);

    const originalOn = midiNoteMessages(pitched.midiOutput).find(
      ({ message }) => message.type === 'note-on',
    );
    if (originalOn?.message.type !== 'note-on')
      throw new Error('the pre-start note should be scheduled');
    pitched.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'transpose-up' }),
    );

    const editedMessages = midiNoteMessages(pitched.midiOutput);
    expect(editedMessages.map(({ message }) => message.type)).toEqual([
      'note-on',
      'note-off',
      'note-on',
    ]);
    const editedOn = editedMessages[2];
    if (editedOn?.message.type !== 'note-on')
      throw new Error('the edited note should be rescheduled');
    expect(editedMessages[1]?.at).toBe(originalOn.at);
    expect(editedOn.message.note).not.toBe(originalOn.message.note);

    pitched.audio.time = 100.22;
    pitched.timers.fireIntervals();
    const completedMessages = midiNoteMessages(pitched.midiOutput);
    expect(completedMessages.map(({ message }) => message.type)).toEqual([
      'note-on',
      'note-off',
      'note-on',
      'note-off',
    ]);
    expect(completedMessages[3]?.at).toBeGreaterThan(editedOn.at);
    pitched.editor.dispose();

    const muted = createMidiRuntimeHarness({
      project: projectWithNotes([
        { id: 'note-prestart-mute', start: 24, duration: 480 },
      ]),
    });
    await connectMidiOutput(muted.editor);
    await startRuntimePlayback(muted.editor);
    const trackId = muted.editor.getSnapshot().editor.project.tracks[0]!.id;
    muted.editor.dispatch(
      deepFreeze({
        type: 'set-track-view',
        trackId,
        changes: { muted: true },
      }),
    );
    muted.editor.dispatch(
      deepFreeze({
        type: 'set-track-view',
        trackId,
        changes: { muted: false },
      }),
    );
    expect(
      midiNoteMessages(muted.midiOutput).map(({ message }) => message.type),
    ).toEqual(['note-on', 'note-off', 'note-on']);
    muted.audio.time = 100.22;
    muted.timers.fireIntervals();
    expect(
      midiNoteMessages(muted.midiOutput).map(({ message }) => message.type),
    ).toEqual(['note-on', 'note-off', 'note-on', 'note-off']);
    muted.editor.dispose();
  });

  test('deleting a scheduled note sends note-off, including correction after an earlier off was sent', async () => {
    const project = projectWithNotes([
      { id: 'note-cancel', start: 0, duration: 960 },
    ]);
    const runtime = createMidiRuntimeHarness({ latencyMs: 100, project });
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);
    runtime.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'select-all' }),
    );
    runtime.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'delete-selection' }),
    );
    expect(
      runtime.midiOutput.sent.some(
        ({ message }) => message.type === 'note-off',
      ),
    ).toBe(true);
    expect(runtime.editor.getSnapshot().editor.project.notes).toEqual([]);
    runtime.editor.dispose();

    const shortened = createMidiRuntimeHarness({ latencyMs: 100, project });
    await connectMidiOutput(shortened.editor);
    await startRuntimePlayback(shortened.editor);
    for (
      let time = 100;
      time < 120 &&
      !midiNoteMessages(shortened.midiOutput).some(
        ({ message }) => message.type === 'note-off',
      );
      time += 0.01
    ) {
      shortened.audio.time = time;
      shortened.timers.fireIntervals();
    }
    const offBeforeEdit = midiNoteMessages(shortened.midiOutput).filter(
      ({ message }) => message.type === 'note-off',
    );
    const originalOff = offBeforeEdit[0];
    if (originalOff === undefined)
      throw new Error('the note-off should enter the lead window');
    shortened.audio.time = originalOff.at + 0.1 - 0.01;
    shortened.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'select-all' }),
    );
    shortened.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'delete-selection' }),
    );
    const offAfterEdit = midiNoteMessages(shortened.midiOutput).filter(
      ({ message }) => message.type === 'note-off',
    );
    expect(offAfterEdit.length).toBeGreaterThan(offBeforeEdit.length);
    shortened.editor.dispose();
  });

  test('stop sends all-channel silence and cancels scheduled timers', async () => {
    const runtime = createMidiRuntimeHarness();
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);
    expect(runtime.timers.activeIntervals).toBeGreaterThan(0);
    // 接続時の初期化分とは分けて、停止時に送る無音を数える。
    const silenceBeforeStop = runtime.midiOutput.sent.filter(
      ({ message }) =>
        message.type === 'control-change' &&
        (message.controller === 123 || message.controller === 64),
    ).length;

    runtime.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'toggle-playback' }),
    );

    const silence = runtime.midiOutput.sent
      .filter(
        ({ message }) =>
          message.type === 'control-change' &&
          (message.controller === 123 || message.controller === 64),
      )
      .slice(silenceBeforeStop);
    expect(silence).toHaveLength(32);
    for (let channel = 0; channel < 16; channel += 1) {
      expect(
        silence
          .filter(
            ({ message }) =>
              message.type === 'control-change' && message.channel === channel,
          )
          .map(
            ({ message }) =>
              message.type === 'control-change' && message.controller,
          )
          .sort(),
      ).toEqual([123, 64]);
    }
    expect(runtime.timers.activeIntervals).toBe(0);
    expect(runtime.audio.canceledRuns.length).toBeGreaterThan(0);
    runtime.editor.dispose();
  });

  test('keeps scheduling note-offs across loop passes and clears silence once on stop', async () => {
    const project = projectWithNotes([
      { id: 'loop-note', start: 0, duration: 96 },
    ]);
    const loopStart = makeTick(0);
    const loopEnd = makeTick(240);
    if (!loopStart.ok || !loopEnd.ok)
      throw new Error('fixture loop timing is valid');
    const session = deepFreeze({
      ...createDefaultSession(project),
      loop: { start: loopStart.value, end: loopEnd.value },
      loopEnabled: true,
    });
    const runtime = createMidiRuntimeHarness({ project, session });
    await connectMidiOutput(runtime.editor);
    await startRuntimePlayback(runtime.editor);
    expect(runtime.timers.activeIntervals).toBe(3);

    for (let step = 1; step <= 20; step += 1) {
      runtime.audio.time = 100 + step * 0.025;
      runtime.timers.fireIntervals();
      if (step === 1) expect(runtime.timers.activeIntervals).toBe(3);
    }
    expect(
      midiNoteMessages(runtime.midiOutput).filter(
        ({ message }) => message.type === 'note-on',
      ).length,
    ).toBeGreaterThanOrEqual(5);
    expect(
      midiNoteMessages(runtime.midiOutput).filter(
        ({ message }) => message.type === 'note-off',
      ).length,
    ).toBeGreaterThanOrEqual(4);

    const silenceBeforeStop = runtime.midiOutput.sent.filter(
      ({ message }) =>
        message.type === 'control-change' &&
        (message.controller === 123 || message.controller === 64),
    ).length;
    runtime.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'toggle-playback' }),
    );
    const silenceAfterStop = runtime.midiOutput.sent.filter(
      ({ message }) =>
        message.type === 'control-change' &&
        (message.controller === 123 || message.controller === 64),
    ).length;
    expect(silenceAfterStop - silenceBeforeStop).toBe(32);
    expect(runtime.timers.activeIntervals).toBe(0);
    runtime.editor.dispose();
  });

  test('does not send while the selected MIDI output is disconnected', async () => {
    const runtime = createMidiRuntimeHarness();
    await startRuntimePlayback(runtime.editor);
    expect(runtime.editor.getSnapshot().soundDestination).toBe('built-in');
    expect(runtime.midiOutput.sent).toEqual([]);
    expect(
      runtime.audio.scheduled
        .flatMap(({ voices }) => voices)
        .some((voice) => 'trackId' in voice),
    ).toBe(true);
    runtime.editor.dispose();
  });
});
