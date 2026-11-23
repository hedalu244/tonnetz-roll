import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import type {
  AudioPort,
  FileError,
  FilePort,
  MidiDecoder,
  TimerPort,
} from '../../src/ports';
import { importMidi } from '../../src/adapters/smf';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import type { AudioSeconds, Result, Tick } from '../../src/core/model';
import { makeAudioSeconds, ok } from '../../src/core/model';
import { representativeProjection, tickToX } from '../../src/core/geometry';
import {
  editorAreaLayout,
  velocityLaneDisplay,
} from '../../src/application/editor';
import type { EditorController } from '../../src/application/interaction';
import {
  dispatchEditorIntent,
  type EditorIntentInput,
} from '../fixtures/editor-intent';
import { createEditor, type EditorInitialState } from '../../src/runtime';
import { deepFreeze } from '../fixtures/project';
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';
import {
  DEFAULT_APP_CONFIG,
  DEFAULT_THEME_PRESETS,
  NOOP_CONFIG_STORAGE,
} from '../fixtures/settings';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';
import {
  DEFAULT_TEST_FILE_PORT,
  UNUSED_PROJECT_DECODER,
  UNUSED_PROJECT_ENCODER,
  UNUSED_MIDI_ENCODER,
} from '../fixtures/project-file';

const SIZE = Object.freeze({ width: 1100, height: 640 });

type OpenResult = Awaited<ReturnType<FilePort['open']>>;

class DeferredFilePort implements FilePort {
  readonly resolvers: Array<(result: OpenResult) => void> = [];

  open(): Promise<OpenResult> {
    return new Promise((resolve) => this.resolvers.push(resolve));
  }

  async save(): Promise<Result<'saved' | 'cancelled', FileError>> {
    return ok('cancelled');
  }

  resolve(index: number, result: OpenResult): void {
    this.resolvers[index]?.(result);
  }
}

type ScheduledRun = Readonly<{
  run: string;
  voices: Parameters<AudioPort['schedule']>[1];
}>;

class TestAudioPort implements AudioPort {
  time = 0;
  readonly scheduled: ScheduledRun[] = [];
  readonly cancelled: string[] = [];

  ensureReady(): Promise<Result<void, never>> {
    return Promise.resolve(ok(undefined));
  }

  now(): AudioSeconds {
    const result = makeAudioSeconds(this.time);
    if (!result.ok) throw new Error('audio clock fixture is invalid');
    return result.value;
  }

  schedule(
    run: Parameters<AudioPort['schedule']>[0],
    voices: ScheduledRun['voices'],
  ) {
    this.scheduled.push({ run, voices });
    return ok(undefined);
  }

  cancelRun(run: Parameters<AudioPort['cancelRun']>[0]): void {
    this.cancelled.push(run);
  }

  cancelVoices(): void {}

  stopAll(): void {}
  dispose(): void {}
}

class TestTimerPort implements TimerPort {
  readonly frames: Array<() => void> = [];

  every(): () => void {
    return () => undefined;
  }

  after(): () => void {
    return () => undefined;
  }

  onFrame(callback: () => void): () => void {
    this.frames.push(callback);
    return () => undefined;
  }

  fireFrames(): void {
    for (const frame of this.frames) frame();
  }
}

function midiBytes(): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Melody'),
        smfEvent.tempo(0, 500000),
        smfEvent.meter(0, 4, 4),
        {
          deltaTime: 0,
          type: 'controller',
          channel: 0,
          controllerType: 1,
          value: 24,
        },
        smfEvent.noteOn(0, 0, 60, 90),
        smfEvent.tempo(480, 1000000),
        smfEvent.meter(0, 3, 4),
        smfEvent.noteOff(480, 0, 60),
      ),
      smfTrack(
        smfEvent.trackName(0, 'Harmony'),
        smfEvent.noteOn(0, 1, 64, 80),
        smfEvent.noteOff(960, 1, 64),
      ),
      smfTrack(
        smfEvent.trackName(0, 'Drums'),
        smfEvent.noteOn(0, 9, 36, 110),
        smfEvent.noteOff(960, 9, 36),
      ),
    ],
    { format: 1, ppq: 480 },
  );
}

function decoder(): MidiDecoder {
  return (bytes, options) => importMidi(bytes, options);
}

function createRuntime(
  options: Readonly<{
    filePort?: FilePort;
    decodeMidi?: MidiDecoder;
    audio?: AudioPort;
    timers?: TimerPort;
    initial?: Partial<EditorInitialState>;
  }> = {},
): EditorController {
  const project = options.initial?.project ?? createDefaultProject();
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: options.initial?.session ?? createDefaultSession(project),
    view: options.initial?.view ?? createDefaultViewConfig(),
    interaction:
      options.initial?.interaction ?? createDefaultInteractionConfig(),
    audio: options.initial?.audio ?? createDefaultAudioConfig(),
    midiReference: options.initial?.midiReference ?? DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition:
      options.initial?.pitchSystemDefinition ?? DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: options.initial?.size ?? SIZE,
    config: options.initial?.config ?? DEFAULT_APP_CONFIG,
    initialNotices: options.initial?.initialNotices ?? [],
    autosaveDelayMs: options.initial?.autosaveDelayMs ?? TEST_AUTOSAVE_DELAY_MS,
    recovered: options.initial?.recovered ?? null,
  });
  let nextId = 0;
  return createEditor(initial, {
    nextNoteId: () => `load-id-${++nextId}`,
    nextTrackId: () => `load-track-${++nextId}`,
    nextRunId: () => 'load-run',
    audio: options.audio ?? new TestAudioPort(),
    timers: options.timers ?? new TestTimerPort(),
    autosave: NOOP_AUTOSAVE_PORT,
    files: options.filePort ?? DEFAULT_TEST_FILE_PORT,
    decodeMidi: options.decodeMidi ?? decoder(),
    decodeProject: UNUSED_PROJECT_DECODER,
    encodeProject: UNUSED_PROJECT_ENCODER,
    encodeMidi: UNUSED_MIDI_ENCODER,
    config: NOOP_CONFIG_STORAGE,
    midiInput: NOOP_MIDI_INPUT_PORT,
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
  });
}

function dispatch(editor: EditorController, intent: EditorIntentInput): void {
  dispatchEditorIntent(editor, intent);
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

async function load(
  editor: EditorController,
  files: DeferredFilePort,
): Promise<void> {
  dispatch(editor, { type: 'open-file' });
  expect(editor.getSnapshot().loading).toBe(true);
  files.resolve(0, ok({ name: 'Loaded.mid', bytes: midiBytes() }));
  await flush();
}

function addSelectedNote(editor: EditorController): void {
  const key = editor
    .getSnapshot()
    .scene.keyboard.keys.find((candidate) => candidate.step === 0);
  if (key === undefined) throw new Error('keyboard fixture is missing');
  const point = { x: key.rect.x + key.rect.width / 2, y: key.centerY };
  dispatch(editor, {
    type: 'pointer-down',
    area: 'keyboard',
    point,
    pointerId: 3,
  });
  dispatch(editor, { type: 'pointer-up', point, pointerId: 3 });
}

describe('C12 MIDI load runtime', () => {
  test('replaces the whole editor state once after a successful decode', async () => {
    const files = new DeferredFilePort();
    const editor = createRuntime({ filePort: files });
    addSelectedNote(editor);
    dispatch(editor, { type: 'set-head-after-insert', value: 'drag-end' });
    const before = editor.getSnapshot();
    let notifications = 0;
    editor.subscribe(() => {
      notifications += 1;
    });

    dispatch(editor, { type: 'open-file' });
    expect(editor.getSnapshot().pendingReplace).toBe(true);
    dispatch(editor, { type: 'confirm-replace' });
    expect(editor.getSnapshot().loading).toBe(true);
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().editor.history).toBe(before.editor.history);
    files.resolve(0, ok({ name: 'Loaded.mid', bytes: midiBytes() }));
    await flush();

    const after = editor.getSnapshot();
    expect(after.editor.project.title).toBe('Loaded');
    expect(after.editor.project.ppq).toBe(480);
    expect(after.editor.project.tempoMap.map(({ at }) => at)).toEqual([0, 480]);
    expect(after.editor.project.meterMap.map(({ at }) => at)).toEqual([0, 480]);
    expect(after.editor.history.past).toEqual([]);
    expect(after.canUndo).toBe(false);
    expect(after.editor.session.selection).toEqual([]);
    expect(after.editor.session.editHead).toBe(0);
    expect(after.editor.session.viewport.scrollTick).toBe(0);
    const loadedPitchHeight = editorAreaLayout(
      createDefaultViewConfig(),
      DEFAULT_APP_CONFIG.layout,
      SIZE,
      velocityLaneDisplay(after.editor.session),
    ).roll.height;
    expect(after.editor.session.viewport.scrollY).toBe(
      (127 - (60 + 64) / 2) *
        createDefaultSession(after.editor.project).viewport.pitchRowHeight -
        loadedPitchHeight / 2,
    );
    expect(after.editor.session.trackViews).toEqual({});
    expect(after.editor.session.editTrackId).toBe(
      after.editor.project.tracks[0]?.id,
    );
    expect(after.loading).toBe(false);
    expect(
      after.notices.some(({ message }) => message.includes('打楽器')),
    ).toBe(true);
    expect(notifications).toBe(3);
    editor.dispose();
  });

  test('keeps project, history, and selection after read failure or chooser cancellation', async () => {
    for (const result of [
      {
        ok: false as const,
        error: { code: 'ReadFailed' as const, message: 'read failed' },
      },
      ok(null),
    ]) {
      const files = new DeferredFilePort();
      const editor = createRuntime({ filePort: files });
      addSelectedNote(editor);
      const before = editor.getSnapshot().editor;
      dispatch(editor, { type: 'open-file' });
      dispatch(editor, { type: 'confirm-replace' });
      files.resolve(0, result);
      await flush();

      const after = editor.getSnapshot();
      expect(after.editor.project).toBe(before.project);
      expect(after.editor.history).toBe(before.history);
      expect(after.editor.session.selection).toEqual(before.session.selection);
      expect(after.loading).toBe(false);
      if (!result.ok) {
        expect(after.notices.at(-1)?.message).toBe('read failed');
      }
      editor.dispose();
    }
  });

  test('waits for replace confirmation and cancel-replace changes nothing', () => {
    const files = new DeferredFilePort();
    const editor = createRuntime({ filePort: files });
    addSelectedNote(editor);
    const before = editor.getSnapshot().editor;

    dispatch(editor, { type: 'open-file' });
    expect(editor.getSnapshot().pendingReplace).toBe(true);
    expect(files.resolvers).toHaveLength(0);
    dispatch(editor, { type: 'cancel-replace' });

    const after = editor.getSnapshot();
    expect(after.pendingReplace).toBe(false);
    expect(after.editor.project).toBe(before.project);
    expect(after.editor.history).toBe(before.history);
    expect(after.editor.session.selection).toEqual(before.session.selection);
    expect(files.resolvers).toHaveLength(0);
    editor.dispose();
  });

  test('discards completion after dispose and discards an older consecutive open', async () => {
    const disposedFiles = new DeferredFilePort();
    const disposedEditor = createRuntime({ filePort: disposedFiles });
    const disposedProject = disposedEditor.getSnapshot().editor.project;
    dispatch(disposedEditor, { type: 'open-file' });
    disposedEditor.dispose();
    disposedFiles.resolve(0, ok({ name: 'Disposed.mid', bytes: midiBytes() }));
    await flush();
    expect(disposedEditor.getSnapshot().editor.project).toBe(disposedProject);

    const files = new DeferredFilePort();
    const editor = createRuntime({ filePort: files });
    dispatch(editor, { type: 'open-file' });
    dispatch(editor, { type: 'open-file' });
    expect(files.resolvers).toHaveLength(2);
    files.resolve(1, ok({ name: 'Newer.mid', bytes: midiBytes() }));
    await flush();
    expect(editor.getSnapshot().editor.project.title).toBe('Newer');
    files.resolve(0, ok({ name: 'Older.mid', bytes: midiBytes() }));
    await flush();
    expect(editor.getSnapshot().editor.project.title).toBe('Newer');
    editor.dispose();
  });

  test('opening cancels an active gesture and stops playback', async () => {
    const files = new DeferredFilePort();
    const editor = createRuntime({ filePort: files });
    const key = editor
      .getSnapshot()
      .scene.keyboard.keys.find((candidate) => candidate.step === 0)!;
    dispatch(editor, {
      type: 'pointer-down',
      area: 'keyboard',
      point: { x: key.rect.x + key.rect.width / 2, y: key.centerY },
      pointerId: 5,
    });
    expect(editor.getSnapshot().gestureActive).toBe(true);
    dispatch(editor, { type: 'open-file' });
    expect(editor.getSnapshot().gestureActive).toBe(false);
    expect(editor.getSnapshot().playing).toBe(false);
    editor.dispose();

    const audio = new TestAudioPort();
    const timers = new TestTimerPort();
    const playbackFiles = new DeferredFilePort();
    const playbackEditor = createRuntime({
      filePort: playbackFiles,
      audio,
      timers,
      initial: { project: createProjectWithNote() },
    });
    dispatch(playbackEditor, { type: 'shortcut', command: 'toggle-playback' });
    await flush();
    expect(playbackEditor.getSnapshot().playing).toBe(true);
    dispatch(playbackEditor, { type: 'open-file' });
    expect(playbackEditor.getSnapshot().playing).toBe(false);
    expect(audio.cancelled).toContain('load-run');
    playbackEditor.dispose();
  });

  test('uses the projection captured when opening began', async () => {
    const files = new DeferredFilePort();
    let usedProjection: unknown;
    let usedTrackPalette: unknown;
    const editor = createRuntime({
      filePort: files,
      decodeMidi: (bytes, options) => {
        usedProjection = options.projection;
        usedTrackPalette = options.trackPalette;
        return importMidi(bytes, options);
      },
    });
    dispatch(editor, {
      type: 'update-appearance',
      patch: { themePreset: 'light' },
    });
    const beforeProjection = representativeProjection(
      editor.getSnapshot().scene.geometry.tonnetz!,
    );
    dispatch(editor, { type: 'open-file' });
    dispatch(editor, { type: 'pan-tonnetz', deltaX: 20 });
    expect(editor.getSnapshot().scene.geometry.tonnetz?.projection).not.toBe(
      beforeProjection,
    );
    files.resolve(0, ok({ name: 'Projection.mid', bytes: midiBytes() }));
    await flush();

    expect(usedProjection).toBe(beforeProjection);
    expect(usedTrackPalette).toEqual(DEFAULT_THEME_PRESETS.light.trackPalette);
    editor.dispose();
  });

  test('analysis track changes only the scene and leaves the playback plan intact', async () => {
    const files = new DeferredFilePort();
    const audio = new TestAudioPort();
    const editor = createRuntime({ filePort: files, audio });
    await load(editor, files);
    const before = editor.getSnapshot();
    expect(before.scene.roll.notes).toHaveLength(2);
    expect(
      before.scene.tonnetz.nodes.some(
        (node) => node.step === 4 && node.glow !== null,
      ),
    ).toBe(true);

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flush();
    const scheduled = [...audio.scheduled];
    const project = editor.getSnapshot().editor.project;
    const history = editor.getSnapshot().editor.history;
    const firstTrack = project.tracks[0];
    if (firstTrack === undefined)
      throw new Error('MIDI track fixture is missing');
    dispatch(editor, { type: 'show-only-track', trackId: firstTrack.id });

    const after = editor.getSnapshot();
    expect(after.editor.project).toBe(project);
    expect(after.editor.history).toBe(history);
    expect(after.scene.roll.notes).toHaveLength(1);
    expect(
      after.scene.tonnetz.nodes.some(
        (node) => node.step === 4 && node.glow !== null,
      ),
    ).toBe(false);
    expect(
      after.scene.keyboard.keys.some(
        (key) =>
          key.step === 4 &&
          after.scene.pitchBands.some(({ step }) => step === key.step),
      ),
    ).toBe(false);
    expect(audio.scheduled).toEqual(scheduled);
    dispatch(editor, { type: 'show-all-tracks' });
    expect(editor.getSnapshot().scene.roll.notes).toHaveLength(2);
    editor.dispose();
  });

  test('dismiss-all-notices clears multiple diagnostics', async () => {
    const files = new DeferredFilePort();
    const editor = createRuntime({ filePort: files });
    await load(editor, files);
    expect(editor.getSnapshot().notices.length).toBeGreaterThanOrEqual(2);

    dispatch(editor, { type: 'dismiss-all-notices' });

    expect(editor.getSnapshot().notices).toEqual([]);
    editor.dispose();
  });

  test('playback head follows tick time across a tempo change', async () => {
    const files = new DeferredFilePort();
    const audio = new TestAudioPort();
    const timers = new TestTimerPort();
    const editor = createRuntime({ filePort: files, audio, timers });
    dispatch(editor, { type: 'open-file' });
    const bytes = smfBytes(
      [
        smfTrack(
          smfEvent.tempo(0, 500000),
          smfEvent.noteOn(0, 0, 60, 90),
          smfEvent.tempo(480, 1000000),
          smfEvent.noteOff(960, 0, 60),
        ),
      ],
      { ppq: 480 },
    );
    files.resolve(0, ok({ name: 'Tempo.mid', bytes }));
    await flush();

    dispatch(editor, { type: 'shortcut', command: 'toggle-playback' });
    await flush();
    audio.time = 0.55;
    timers.fireFrames();
    const atHalfSecond = editor.getSnapshot();
    expect(atHalfSecond.scene.playHeadX).toBe(
      tickToX(atHalfSecond.scene.geometry.timeAxis, 480 as Tick),
    );

    audio.time = 0.8;
    timers.fireFrames();
    const atThreeQuarterSeconds = editor.getSnapshot();
    expect(atThreeQuarterSeconds.scene.playHeadX).toBe(
      tickToX(atThreeQuarterSeconds.scene.geometry.timeAxis, 600 as Tick),
    );
    editor.dispose();
  });
});

function createProjectWithNote(): ReturnType<typeof createDefaultProject> {
  const project = createDefaultProject();
  const note = {
    id: 'loaded-note' as (typeof project.notes)[number]['id'],
    trackId: project.tracks[0]!.id,
    pitch: {
      basisId: project.space.basis.id,
      coord: { u: 0, v: 0 },
    },
    start: 0 as (typeof project.notes)[number]['start'],
    duration: 960 as (typeof project.notes)[number]['duration'],
    velocity: 96 as (typeof project.notes)[number]['velocity'],
  };
  return { ...project, notes: [note] };
}
