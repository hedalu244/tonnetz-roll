import { describe, expect, test } from 'vitest';
import type { FilePort, OpenedFile } from '../../src/ports';
import { err, ok } from '../../src/core/model';
import {
  makeAudioSeconds,
  makeMidiNote,
  makeTick,
  makeVelocity,
} from '../../src/core/model';
import { createDefaultSession } from '../../src/composition/defaults';
import type { MidiInputEvent } from '../../src/ports';
import {
  createMidiRuntimeHarness,
  FakeSoundFontPort,
  flushMidiMicrotasks,
  projectWithNotes,
  startRuntimePlayback,
} from '../fixtures/c12-midi-output-runtime';
import { FakeMidiInputPort, dispatch } from '../fixtures/c12-runtime';
import { deepFreeze } from '../fixtures/project';

function filesWith(...files: (OpenedFile | null)[]): FilePort {
  const queue = [...files];
  return {
    async open() {
      return ok(null);
    },
    async openSoundFont() {
      return ok(queue.shift() ?? null);
    },
    async save() {
      return ok('saved');
    },
  };
}

function opened(
  name: string,
  bytes: readonly number[] = [1, 2, 3],
): OpenedFile {
  return deepFreeze({ name, bytes: new Uint8Array(bytes) });
}

type SoundFontOpenResult = Awaited<
  ReturnType<NonNullable<FilePort['openSoundFont']>>
>;

function midiInputEvent(
  type: 'note-on' | 'note-off',
  at: number,
): MidiInputEvent {
  const note = makeMidiNote(60);
  const velocity = makeVelocity(96);
  const receivedAt = makeAudioSeconds(at);
  if (!note.ok || !velocity.ok || !receivedAt.ok)
    throw new Error('fixture MIDI event is valid');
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

describe('C12 SoundFont runtime', () => {
  test('loads a local bank, selects it, and schedules notes through the SoundFont port', async () => {
    const soundFont = new FakeSoundFontPort();
    const project = projectWithNotes([
      { id: 'soundfont-note', start: 0, duration: 960 },
    ]);
    const runtime = createMidiRuntimeHarness({
      output: 'built-in',
      project,
      soundFont,
      files: filesWith(opened('local.sf2')),
    });
    const source = opened('local.sf2');
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();

    expect(soundFont.loads).toEqual([source.bytes]);
    expect(runtime.editor.getSnapshot().soundFont).toEqual({
      status: 'ready',
      name: 'local.sf2',
      error: null,
    });
    expect(runtime.editor.getSnapshot().sound.output).toBe('soundfont');
    expect(runtime.editor.getSnapshot().sound.soundFontName).toBe('local.sf2');
    await startRuntimePlayback(runtime.editor);
    expect(soundFont.scheduled.flatMap(({ voices }) => voices)).toEqual([
      expect.objectContaining({ channel: 3, percussion: false }),
    ]);
    expect(runtime.audio.scheduled.flatMap(({ voices }) => voices)).toEqual([]);
    runtime.editor.dispose();
  });

  test('keeps the current project and settings when a replacement bank fails or selection is cancelled', async () => {
    const soundFont = new FakeSoundFontPort();
    const project = projectWithNotes([
      { id: 'unchanged-note', start: 0, duration: 960 },
    ]);
    const filePort = filesWith(opened('first.sf2'), opened('broken.sf2'), null);
    const runtime = createMidiRuntimeHarness({
      output: 'built-in',
      project,
      soundFont,
      files: filePort,
    });
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();
    const priorSound = runtime.editor.getSnapshot().sound;
    const priorProject = runtime.editor.getSnapshot().editor.project;
    const noticesBeforeFailure = runtime.editor.getSnapshot().notices.length;

    soundFont.loadResult = err({
      code: 'InvalidSoundFont',
      message: 'invalid bank',
    });
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();
    expect(runtime.editor.getSnapshot().sound).toBe(priorSound);
    expect(runtime.editor.getSnapshot().editor.project).toBe(priorProject);
    expect(runtime.editor.getSnapshot().soundFont.name).toBe('first.sf2');
    expect(runtime.editor.getSnapshot().soundFont.error).toBe('invalid bank');
    expect(runtime.editor.getSnapshot().notices).toHaveLength(
      noticesBeforeFailure + 1,
    );
    expect(runtime.editor.getSnapshot().notices.at(-1)?.message).toBe(
      'invalid bank',
    );

    const noticesBeforeCancellation =
      runtime.editor.getSnapshot().notices.length;
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();
    expect(runtime.editor.getSnapshot().sound).toBe(priorSound);
    expect(runtime.editor.getSnapshot().soundFont.name).toBe('first.sf2');
    expect(runtime.editor.getSnapshot().notices).toHaveLength(
      noticesBeforeCancellation,
    );
    runtime.editor.dispose();
  });

  test('falls back before load and clears the active bank on unload', async () => {
    const soundFont = new FakeSoundFontPort();
    const runtime = createMidiRuntimeHarness({
      output: 'soundfont',
      soundFont,
      files: filesWith(),
    });
    expect(runtime.editor.getSnapshot().soundDestination).toBe('built-in');
    runtime.editor.dispatch(deepFreeze({ type: 'unload-soundfont' }));
    expect(runtime.editor.getSnapshot().sound.output).toBe('built-in');
    expect(runtime.editor.getSnapshot().sound.soundFontName).toBeNull();
    expect(soundFont.unloadCount).toBe(1);
    runtime.editor.dispose();
  });

  test('routes pointer, step input, and recording monitor auditions through SoundFont', async () => {
    const soundFont = new FakeSoundFontPort();
    const input = new FakeMidiInputPort();
    const base = projectWithNotes([
      { id: 'monitor-note', start: 0, duration: 960 },
    ]);
    const tick0 = makeTick(0);
    if (!tick0.ok) throw new Error('fixture tick is valid');
    const project = deepFreeze({
      ...base,
      tracks: [
        {
          ...base.tracks[0]!,
          passthrough: [
            {
              tick: tick0.value,
              event: {
                type: 'programChange' as const,
                channel: 15,
                programNumber: 8,
              },
            },
          ],
        },
      ],
    });
    const runtime = createMidiRuntimeHarness({
      output: 'built-in',
      soundFont,
      midiInput: input,
      project,
      files: filesWith(opened('tone.sf2')),
    });
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();
    const key = runtime.editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
    const point = deepFreeze({ x: key.rect.x + 4, y: key.centerY });
    dispatch(
      runtime.editor,
      deepFreeze({
        type: 'pointer-down',
        area: 'keyboard',
        point,
        pointerId: 1,
      }),
    );
    await flushMidiMicrotasks();
    expect(soundFont.scheduled.length).toBeGreaterThan(0);
    expect(soundFont.sent).toContainEqual(
      expect.objectContaining({
        message: { type: 'program-change', channel: 3, program: 8 },
      }),
    );
    dispatch(
      runtime.editor,
      deepFreeze({ type: 'pointer-up', point, pointerId: 1 }),
    );

    runtime.editor.dispatch(
      deepFreeze({ type: 'connect-midi-device', deviceId: 'device-a' }),
    );
    await flushMidiMicrotasks();
    input.emit(midiInputEvent('note-on', 100));
    await flushMidiMicrotasks();
    const afterStepInput = soundFont.scheduled.length;
    expect(afterStepInput).toBeGreaterThan(1);

    runtime.editor.dispatch(
      deepFreeze({ type: 'shortcut', command: 'toggle-recording' }),
    );
    await flushMidiMicrotasks();
    input.emit(midiInputEvent('note-on', 100.2));
    await flushMidiMicrotasks();
    expect(soundFont.scheduled.length).toBeGreaterThan(afterStepInput);
    runtime.editor.dispose();
  });

  test('does not call a SoundFont port after disposing it during playback and audition', async () => {
    const soundFont = new FakeSoundFontPort();
    const runtime = createMidiRuntimeHarness({
      output: 'built-in',
      soundFont,
      files: filesWith(opened('tone.sf2')),
    });
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();
    await startRuntimePlayback(runtime.editor);

    const key = runtime.editor
      .getSnapshot()
      .scene.keyboard.keys.find(({ step }) => step === 0)!;
    const point = deepFreeze({ x: key.rect.x + 4, y: key.centerY });
    dispatch(
      runtime.editor,
      deepFreeze({
        type: 'pointer-down',
        area: 'keyboard',
        point,
        pointerId: 1,
      }),
    );
    await flushMidiMicrotasks();
    expect(soundFont.scheduled.length).toBeGreaterThan(1);

    runtime.editor.dispose();

    const disposedAt = soundFont.actions.indexOf('dispose');
    expect(disposedAt).toBeGreaterThanOrEqual(0);
    expect(
      soundFont.actions
        .slice(disposedAt + 1)
        .filter((action) =>
          [
            'schedule',
            'send',
            'cancelRun',
            'cancelVoices',
            'cancelControls',
            'stopAll',
          ].includes(action),
        ),
    ).toEqual([]);
  });

  test('includes percussion voices and cancels the old run when a ready bank is replaced', async () => {
    const soundFont = new FakeSoundFontPort();
    const base = projectWithNotes([
      { id: 'drum-note', start: 0, duration: 960 },
    ]);
    const project = deepFreeze({
      ...base,
      tracks: [{ ...base.tracks[0]!, midiChannel: 9 }],
    });
    const runtime = createMidiRuntimeHarness({
      output: 'built-in',
      project,
      soundFont,
      files: filesWith(opened('first.sf2'), opened('second.sf2')),
    });
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();
    await startRuntimePlayback(runtime.editor);
    expect(soundFont.scheduled.flatMap(({ voices }) => voices)).toEqual([
      expect.objectContaining({ channel: 9, percussion: true }),
    ]);
    const playbackRun = soundFont.scheduled[0]?.run;

    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();
    expect(runtime.editor.getSnapshot().soundFont.name).toBe('second.sf2');
    expect(soundFont.canceledRuns.some(({ run }) => run === playbackRun)).toBe(
      true,
    );
    runtime.editor.dispose();
  });

  test('keeps the old bank active while a reload picker is pending and invalidates a load on unload', async () => {
    let resolvePicker: (value: SoundFontOpenResult) => void = () => undefined;
    let openCount = 0;
    const filePort: FilePort = {
      async open() {
        return ok(null);
      },
      openSoundFont() {
        openCount += 1;
        if (openCount === 1)
          return Promise.resolve(ok(opened('first.sf2', [1, 2, 3])));
        return new Promise((resolve) => {
          resolvePicker = resolve;
        });
      },
      async save() {
        return ok('saved');
      },
    };
    const soundFont = new FakeSoundFontPort();
    const runtime = createMidiRuntimeHarness({
      output: 'built-in',
      soundFont,
      files: filePort,
    });
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();
    runtime.editor.dispatch(
      deepFreeze({ type: 'update-sound', patch: { output: 'soundfont' } }),
    );
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    expect(runtime.editor.getSnapshot().soundFont.status).toBe('loading');
    expect(runtime.editor.getSnapshot().soundDestination).toBe('soundfont');
    runtime.editor.dispatch(deepFreeze({ type: 'unload-soundfont' }));
    resolvePicker(ok(opened('late.sf2', [9, 8, 7])));
    await flushMidiMicrotasks();
    expect(soundFont.loads.map((bytes) => [...bytes])).toEqual([[1, 2, 3]]);
    expect(runtime.editor.getSnapshot().soundFont.status).toBe('empty');
    runtime.editor.dispose();
  });

  test('clears queued controls when a SoundFont track becomes muted', async () => {
    const soundFont = new FakeSoundFontPort();
    const base = projectWithNotes([
      { id: 'control-note', start: 0, duration: 960 },
    ]);
    const tick0 = makeTick(0);
    const tick480 = makeTick(480);
    if (!tick0.ok || !tick480.ok) throw new Error('fixture ticks are valid');
    const project = deepFreeze({
      ...base,
      tracks: [
        {
          ...base.tracks[0]!,
          passthrough: [
            {
              tick: tick0.value,
              event: {
                type: 'controller' as const,
                channel: 15,
                controllerType: 7,
                value: 10,
              },
            },
            {
              tick: tick480.value,
              event: {
                type: 'controller' as const,
                channel: 15,
                controllerType: 7,
                value: 20,
              },
            },
          ],
        },
      ],
    });
    const runtime = createMidiRuntimeHarness({
      output: 'built-in',
      project,
      soundFont,
      files: filesWith(opened('tone.sf2')),
    });
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();
    await startRuntimePlayback(runtime.editor);
    const run = soundFont.scheduled[0]?.run;
    runtime.editor.dispatch(
      deepFreeze({
        type: 'set-track-view',
        trackId: project.tracks[0]!.id,
        changes: { muted: true },
      }),
    );
    expect(soundFont.canceledControls).toContainEqual(
      expect.objectContaining({ run }),
    );
    runtime.editor.dispose();
  });

  test('resends chased and forward SoundFont controls after a track is unmuted', async () => {
    const soundFont = new FakeSoundFontPort();
    const base = projectWithNotes([
      { id: 'unmuted-control-note', start: 480, duration: 960 },
    ]);
    const tick240 = makeTick(240);
    const tick480 = makeTick(480);
    const tick481 = makeTick(481);
    if (!tick240.ok || !tick480.ok || !tick481.ok)
      throw new Error('fixture ticks are valid');
    const track = base.tracks[0]!;
    const project = deepFreeze({
      ...base,
      tracks: [
        {
          ...track,
          passthrough: [
            {
              tick: tick240.value,
              event: {
                type: 'controller' as const,
                channel: 15,
                controllerType: 7,
                value: 22,
              },
            },
            {
              tick: tick481.value,
              event: {
                type: 'controller' as const,
                channel: 15,
                controllerType: 7,
                value: 33,
              },
            },
          ],
        },
      ],
    });
    const initialSession = createDefaultSession(project);
    const session = deepFreeze({
      ...initialSession,
      editHead: tick480.value,
      trackViews: {
        ...initialSession.trackViews,
        [track.id]: {
          ...initialSession.trackViews[track.id]!,
          muted: true,
        },
      },
    });
    const runtime = createMidiRuntimeHarness({
      output: 'built-in',
      project,
      session,
      soundFont,
      files: filesWith(opened('tone.sf2')),
    });
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();
    await startRuntimePlayback(runtime.editor);
    const actionCount = soundFont.actions.length;
    const messageCount = soundFont.sent.length;

    runtime.editor.dispatch(
      deepFreeze({
        type: 'set-track-view',
        trackId: track.id,
        changes: { muted: false },
      }),
    );

    expect(
      soundFont.actions
        .slice(actionCount)
        .filter((action) => action === 'cancelControls' || action === 'send'),
    ).toEqual(['cancelControls', 'send', 'send']);
    expect(soundFont.sent.slice(messageCount)).toEqual(
      expect.arrayContaining([
        {
          at: 100,
          message: {
            type: 'control-change',
            channel: 3,
            controller: 7,
            value: 22,
          },
        },
        expect.objectContaining({
          message: {
            type: 'control-change',
            channel: 3,
            controller: 7,
            value: 33,
          },
        }),
      ]),
    );
    runtime.editor.dispose();
  });

  test('does not load a selected file after the editor is disposed during the picker', async () => {
    let resolvePicker: (value: SoundFontOpenResult) => void = () => undefined;
    const filePort: FilePort = {
      async open() {
        return ok(null);
      },
      openSoundFont() {
        return new Promise((resolve) => {
          resolvePicker = resolve;
        });
      },
      async save() {
        return ok('saved');
      },
    };
    const soundFont = new FakeSoundFontPort();
    const runtime = createMidiRuntimeHarness({
      output: 'built-in',
      soundFont,
      files: filePort,
    });
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    runtime.editor.dispose();
    resolvePicker(ok(opened('late.sf2')));
    await flushMidiMicrotasks();
    expect(soundFont.loads).toHaveLength(0);
    expect(soundFont.unloadCount).toBeGreaterThan(0);
  });

  test('sends program state at the start and each loop pass', async () => {
    const soundFont = new FakeSoundFontPort();
    const base = projectWithNotes([
      { id: 'loop-note', start: 0, duration: 960 },
    ]);
    const start = makeTick(0);
    const end = makeTick(240);
    if (!start.ok || !end.ok) throw new Error('fixture loop ticks are valid');
    const project = deepFreeze({
      ...base,
      tracks: [
        {
          ...base.tracks[0]!,
          passthrough: [
            {
              tick: start.value,
              event: {
                type: 'programChange' as const,
                channel: 15,
                programNumber: 8,
              },
            },
          ],
        },
      ],
    });
    const session = deepFreeze({
      ...createDefaultSession(project),
      loop: { start: start.value, end: end.value },
      loopEnabled: true,
    });
    const runtime = createMidiRuntimeHarness({
      output: 'built-in',
      project,
      session,
      soundFont,
      files: filesWith(opened('tone.sf2')),
    });
    runtime.editor.dispatch(deepFreeze({ type: 'load-soundfont' }));
    await flushMidiMicrotasks();
    await startRuntimePlayback(runtime.editor);
    const programChangeTimes = () =>
      soundFont.sent
        .filter(
          ({ message }) =>
            message.type === 'program-change' && message.program === 8,
        )
        .map(({ at }) => at);
    // 100 s開始、0 sの開始余裕、120 BPM・960 PPQ、240 tick/周で各周は0.125 s。
    expect(programChangeTimes()).toEqual([100, 100.125, 100.25, 100.375]);
    runtime.audio.time = 100.51;
    runtime.timers.fireIntervals();
    expect(programChangeTimes()).toEqual([
      100, 100.125, 100.25, 100.375, 100.5, 100.625, 100.75, 100.875, 101,
    ]);
    runtime.editor.dispose();
  });
});
