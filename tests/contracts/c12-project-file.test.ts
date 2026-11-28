import { describe, expect, test } from 'vitest';
import { parseMidi } from 'midi-file';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import { decodeProject, encodeProject } from '../../src/adapters/project-json';
import { exportMidi, importMidi } from '../../src/adapters/smf';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
  createDefaultPitchSystem,
} from '../../src/composition/defaults';
import { err, makeAudioSeconds, ok } from '../../src/core/model';
import type { TrackId, TrackView } from '../../src/core/model';
import type { FilePort, SaveFile, SaveTarget } from '../../src/ports';
import type { MidiExportOptions } from '../../src/ports';
import type { EditorController } from '../../src/application/interaction';
import { dispatchEditorIntent } from '../fixtures/editor-intent';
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
  createEditor,
  type EditorInitialState,
  type EditorPorts,
} from '../../src/runtime';

const SIZE = Object.freeze({ width: 1100, height: 640 });

class DeferredFilePort implements FilePort {
  readonly opens: Array<{
    resolve: (result: Awaited<ReturnType<FilePort['open']>>) => void;
    reject: () => void;
  }> = [];
  readonly saves: Array<{ file: SaveFile; target: SaveTarget }> = [];
  saveResult: Awaited<ReturnType<FilePort['save']>> = ok('saved');
  deferSaves = false;
  readonly saveResolvers: Array<
    (result: Awaited<ReturnType<FilePort['save']>>) => void
  > = [];

  open() {
    return new Promise<Awaited<ReturnType<FilePort['open']>>>(
      (resolve, reject) => {
        this.opens.push({
          resolve,
          reject: () => reject(new Error('file open failed')),
        });
      },
    );
  }

  save(file: SaveFile, target: SaveTarget) {
    this.saves.push({ file, target });
    if (!this.deferSaves) return Promise.resolve(this.saveResult);
    return new Promise<Awaited<ReturnType<FilePort['save']>>>((resolve) =>
      this.saveResolvers.push(resolve),
    );
  }

  resolveOpen(
    index: number,
    result: Awaited<ReturnType<FilePort['open']>>,
  ): void {
    this.opens[index]?.resolve(result);
  }

  rejectOpen(index: number): void {
    this.opens[index]?.reject();
  }
}

function createRuntime(
  files = new DeferredFilePort(),
  project = createDefaultProject(),
  encodeMidi: EditorPorts['encodeMidi'] = () =>
    ok({
      bytes: new Uint8Array([0x4d, 0x54, 0x68, 0x64]),
      diagnostics: [],
    }),
  decoders: Partial<Pick<EditorPorts, 'decodeMidi' | 'decodeProject'>> = {},
): EditorController {
  const audioTime = makeAudioSeconds(0);
  if (!audioTime.ok) throw new Error('zero is a valid audio time');
  let nextNoteId = 0;
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: DEFAULT_THEME_PRESETS,
    createNewProject: createDefaultProject,
    session: createDefaultSession(project),
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition: DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: SIZE,
    config: DEFAULT_APP_CONFIG,
    initialNotices: [],
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
    initialFile: null,
  });
  return createEditor(initial, {
    nextNoteId: () => `project-file-note-${++nextNoteId}`,
    nextTrackId: () => `project-file-track-${++nextNoteId}`,
    nextRunId: () => 'project-file-run',
    audio: {
      ensureReady: async () => ok(undefined),
      now: () => audioTime.value,
      schedule: () => ok(undefined),
      cancelRun: () => undefined,
      cancelVoices: () => undefined,
      stopAll: () => undefined,
      dispose: () => undefined,
    },
    timers: {
      every: () => () => undefined,
      after: () => () => undefined,
      onFrame: () => () => undefined,
    },
    autosave: NOOP_AUTOSAVE_PORT,
    files,
    decodeMidi:
      decoders.decodeMidi ??
      (() => ({
        ok: false,
        error: { code: 'InvalidFile', message: 'unused MIDI decoder' },
      })),
    decodeProject: decoders.decodeProject ?? decodeProject,
    encodeProject,
    encodeMidi,
    config: NOOP_CONFIG_STORAGE,
    midiInput: NOOP_MIDI_INPUT_PORT,
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
  });
}

function addNote(editor: EditorController, midi: number): void {
  const key = editor
    .getSnapshot()
    .scene.keyboard.keys.find((candidate) => candidate.step === midi - 60);
  if (key === undefined) throw new Error('keyboard fixture is missing');
  const point = { x: key.rect.x + key.rect.width / 2, y: key.centerY };
  dispatchEditorIntent(editor, {
    type: 'pointer-down',
    area: 'keyboard',
    point,
    pointerId: midi,
  });
  dispatchEditorIntent(editor, { type: 'pointer-up', point, pointerId: midi });
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function expectEmptyProjectCenteredAtA4(editor: EditorController): void {
  const snapshot = editor.getSnapshot();
  const viewport = snapshot.editor.session.viewport;
  const roll = snapshot.scene.geometry.layout.roll;
  expect(viewport.scrollY).toBeCloseTo(
    (67 - 9) * viewport.pitchRowHeight - roll.height / 2,
    10,
  );
}

function encodedProject(
  project: ReturnType<typeof createDefaultProject>,
  trackViews: Readonly<Record<TrackId, TrackView>> = {},
): Uint8Array {
  const encoded = encodeProject(project, trackViews);
  if (!encoded.ok) throw new Error(encoded.error.message);
  return new TextEncoder().encode(encoded.value);
}

describe('C12 project file runtime', () => {
  test('saves with new first, current next, and new for save as', async () => {
    const files = new DeferredFilePort();
    const editor = createRuntime(files);

    dispatchEditorIntent(editor, { type: 'save-project' });
    await flush();
    dispatchEditorIntent(editor, { type: 'save-project' });
    await flush();
    dispatchEditorIntent(editor, { type: 'save-project-as' });
    await flush();

    expect(files.saves.map(({ target }) => target)).toEqual([
      'new',
      'current',
      'new',
    ]);
    expect(files.saves[0]?.file.name).toBe('Untitled.tonnetz.json');
    expect(editor.getSnapshot().dirty).toBe(false);
    editor.dispose();
  });

  test('exports with truncate through the export target without changing save state', async () => {
    const files = new DeferredFilePort();
    let receivedOptions: MidiExportOptions | undefined;
    const editor = createRuntime(
      files,
      createDefaultProject(),
      (_project, options) => {
        receivedOptions = options;
        return ok({
          bytes: new Uint8Array([0x4d, 0x54, 0x68, 0x64]),
          diagnostics: [
            {
              code: 'CoordinatesDropped',
              severity: 'info',
              message: '座標情報',
              noteIds: [],
            },
            {
              code: 'overlap-truncated',
              severity: 'warning',
              message: '重なりを補正しました。',
              noteIds: [],
            },
          ],
        });
      },
    );
    addNote(editor, 60);
    const projectBefore = editor.getSnapshot().editor.project;
    expect(editor.getSnapshot().dirty).toBe(true);

    dispatchEditorIntent(editor, { type: 'export-midi' });
    await flush();

    expect(receivedOptions?.overlap).toBe('truncate');
    expect(files.saves).toEqual([
      {
        file: expect.objectContaining({
          name: 'Untitled.mid',
          mimeType: 'audio/midi',
          bytes: new Uint8Array([0x4d, 0x54, 0x68, 0x64]),
        }),
        target: 'export',
      },
    ]);
    expect(editor.getSnapshot().editor.project).toBe(projectBefore);
    expect(editor.getSnapshot().dirty).toBe(true);
    expect(editor.getSnapshot().notices.map(({ message }) => message)).toEqual([
      '重なりを補正しました。',
    ]);

    dispatchEditorIntent(editor, { type: 'save-project' });
    await flush();
    expect(files.saves.map(({ target }) => target)).toEqual(['export', 'new']);
    editor.dispose();
  });

  test('exports MIDI using the opened master file name', async () => {
    const files = new DeferredFilePort();
    const editor = createRuntime(files);
    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(
      0,
      ok({
        name: 'Master Session.tonnetz.json',
        bytes: encodedProject(createDefaultProject()),
      }),
    );
    await flush();

    dispatchEditorIntent(editor, { type: 'export-midi' });
    await flush();

    expect(files.saves[0]?.file.name).toBe('Master Session.mid');
    editor.dispose();
  });

  test('saves an imported MIDI without timeline metadata and exports none after reopening the master', async () => {
    const files = new DeferredFilePort();
    const editor = createRuntime(files, createDefaultProject(), exportMidi, {
      decodeMidi: importMidi,
    });
    const sourceBytes = smfBytes([
      smfTrack(
        smfEvent.trackName(0, 'No metadata'),
        smfEvent.noteOn(0, 0, 60, 90),
        smfEvent.noteOff(480, 0, 60),
      ),
    ]);
    const originalBytes = sourceBytes.slice();

    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(0, ok({ name: 'No-meta.mid', bytes: sourceBytes }));
    await flush();

    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([]);
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([]);
    expect(editor.getSnapshot().notices).toEqual([]);
    expect(sourceBytes).toEqual(originalBytes);

    dispatchEditorIntent(editor, { type: 'save-project' });
    await flush();
    const master = files.saves[0]?.file;
    expect(master?.name).toBe('No-meta.tonnetz.json');
    if (master === undefined) throw new Error('master project was not saved');

    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(1, ok({ name: master.name, bytes: master.bytes }));
    await flush();
    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([]);
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([]);

    dispatchEditorIntent(editor, { type: 'export-midi' });
    await flush();
    const exported = files.saves[1]?.file;
    expect(exported?.mimeType).toBe('audio/midi');
    if (exported === undefined) throw new Error('MIDI was not exported');
    const conductor = parseMidi(exported.bytes).tracks[0] ?? [];
    expect(
      conductor
        .filter(
          ({ type }) =>
            type === 'setTempo' ||
            type === 'timeSignature' ||
            type === 'keySignature',
        )
        .map(({ type }) => type),
    ).toEqual([]);
    editor.dispose();
  });

  test('notifies MIDI export errors without saving', async () => {
    const files = new DeferredFilePort();
    const editor = createRuntime(files, createDefaultProject(), () =>
      err({
        code: 'UnsupportedPitch',
        message: 'MIDI 音高へ変換できません。',
        noteIds: [],
      }),
    );

    dispatchEditorIntent(editor, { type: 'export-midi' });
    await flush();

    expect(files.saves).toEqual([]);
    expect(editor.getSnapshot().notices.map(({ message }) => message)).toEqual([
      'MIDI 音高へ変換できません。',
    ]);
    editor.dispose();
  });

  test('dirty follows project identity and undo returns to the saved snapshot', async () => {
    const editor = createRuntime();
    addNote(editor, 60);
    expect(editor.getSnapshot().dirty).toBe(true);

    dispatchEditorIntent(editor, { type: 'save-project' });
    await flush();
    expect(editor.getSnapshot().dirty).toBe(false);

    addNote(editor, 64);
    expect(editor.getSnapshot().dirty).toBe(true);
    dispatchEditorIntent(editor, { type: 'shortcut', command: 'undo' });
    expect(editor.getSnapshot().dirty).toBe(false);
    editor.dispose();
  });

  test('a save captures the project from its start and a failure only notifies', async () => {
    const files = new DeferredFilePort();
    files.deferSaves = true;
    const editor = createRuntime(files);
    dispatchEditorIntent(editor, { type: 'save-project' });
    const savedAtStart = editor.getSnapshot().editor.project;
    addNote(editor, 60);
    files.saveResolvers[0]?.(ok('saved'));
    await flush();
    expect(editor.getSnapshot().editor.project).not.toBe(savedAtStart);
    expect(editor.getSnapshot().dirty).toBe(true);

    files.deferSaves = false;
    files.saveResult = err({ code: 'WriteFailed', message: 'write failed' });
    const before = editor.getSnapshot().editor;
    dispatchEditorIntent(editor, { type: 'save-project' });
    await flush();
    expect(editor.getSnapshot().editor).toBe(before);
    expect(editor.getSnapshot().dirty).toBe(true);
    expect(editor.getSnapshot().notices.at(-1)?.message).toBe('write failed');
    editor.dispose();
  });

  test('new-project waits for dirty confirmation and resets history and selection', () => {
    const editor = createRuntime();
    addNote(editor, 60);
    const before = editor.getSnapshot().editor;

    dispatchEditorIntent(editor, { type: 'new-project' });
    expect(editor.getSnapshot().pendingReplace).toBe(true);
    expect(editor.getSnapshot().editor).toBe(before);
    dispatchEditorIntent(editor, { type: 'cancel-replace' });
    expect(editor.getSnapshot().editor).toBe(before);
    expect(editor.getSnapshot().dirty).toBe(true);

    dispatchEditorIntent(editor, { type: 'new-project' });
    dispatchEditorIntent(editor, { type: 'confirm-replace' });
    expect(editor.getSnapshot().dirty).toBe(false);
    expect(editor.getSnapshot().editor.project.notes).toEqual([]);
    expect(editor.getSnapshot().editor.session.selection).toEqual([]);
    expect(editor.getSnapshot().canUndo).toBe(false);
    expectEmptyProjectCenteredAtA4(editor);
    editor.dispose();
  });

  test('creates a new project with the active theme track palette', () => {
    const editor = createRuntime();
    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: { themePreset: 'light' },
    });
    dispatchEditorIntent(editor, { type: 'new-project' });

    expect(editor.getSnapshot().editor.project.tracks[0]?.color).toEqual(
      DEFAULT_THEME_PRESETS.light.trackPalette[0],
    );
    editor.dispose();
  });

  test('opens projects with track views and rejects failed, cancelled, stale, and unsupported loads', async () => {
    const files = new DeferredFilePort();
    const editor = createRuntime(files);
    const loaded = createDefaultProject();
    const loadedTrackView: TrackView = Object.freeze({
      visible: false,
      locked: false,
      muted: true,
      soloed: false,
    });
    const contents = encodedProject(loaded, {
      [loaded.tracks[0]!.id]: loadedTrackView,
    });
    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(0, ok({ name: 'My Song.tonnetz.json', bytes: contents }));
    await flush();
    expect(editor.getSnapshot().fileName).toBe('My Song');
    expect(editor.getSnapshot().editor.project).toEqual(loaded);
    expectEmptyProjectCenteredAtA4(editor);
    expect(editor.getSnapshot().dirty).toBe(false);
    expect(
      editor.getSnapshot().editor.session.trackViews[loaded.tracks[0]!.id],
    ).toEqual(loadedTrackView);
    addNote(editor, 60);
    dispatchEditorIntent(editor, { type: 'open-file' });
    expect(editor.getSnapshot().pendingReplace).toBe(true);
    expect(files.opens).toHaveLength(1);
    dispatchEditorIntent(editor, { type: 'confirm-replace' });
    files.resolveOpen(
      1,
      ok({ name: 'Restored.tonnetz.json', bytes: contents }),
    );
    await flush();
    expect(editor.getSnapshot().editor.project).toEqual(loaded);
    expect(editor.getSnapshot().dirty).toBe(false);
    const loadedProject = editor.getSnapshot().editor.project;

    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(2, err({ code: 'ReadFailed', message: 'read failed' }));
    await flush();
    expect(editor.getSnapshot().editor.project).toBe(loadedProject);

    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(3, ok(null));
    await flush();
    expect(editor.getSnapshot().editor.project).toBe(loadedProject);

    dispatchEditorIntent(editor, { type: 'open-file' });
    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(5, ok({ name: 'New.tonnetz.json', bytes: contents }));
    await flush();
    files.resolveOpen(4, ok({ name: 'Old.tonnetz.json', bytes: contents }));
    await flush();
    expect(editor.getSnapshot().fileName).toBe('New');

    const nonStandard = createDefaultProject();
    const unsupported = {
      ...nonStandard,
      space: {
        ...nonStandard.space,
        tuning: {
          kind: 'equal-step' as const,
          originHz: 440,
          periodRatio: { numerator: 2, denominator: 1 },
          stepsPerPeriod: 19,
          generatorSteps: [11, 7] as const,
        },
      },
    };
    const unsupportedContents = encodedProject(unsupported);
    const beforeUnsupported = editor.getSnapshot().editor;
    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(
      6,
      ok({ name: 'Unsupported.tonnetz.json', bytes: unsupportedContents }),
    );
    await flush();
    expect(editor.getSnapshot().editor).toBe(beforeUnsupported);
    expect(editor.getSnapshot().notices.at(-1)?.message).toContain(
      'キーボード表示',
    );
    editor.dispose();
  });

  test('rebuilds the viewport pitch system when a project space is replaced', async () => {
    const baseProject = createDefaultProject();
    const space = {
      ...baseProject.space,
      tuning: {
        ...baseProject.space.tuning,
        originHz: baseProject.space.tuning.originHz * 2 ** (0.1 / 12),
      },
    };
    const loaded = deepFreeze({ ...baseProject, space });
    const system = createDefaultPitchSystem(space);
    const editableStepRange = system.editableStepRange;
    if (editableStepRange === null)
      throw new Error('replacement system has no editable step range');
    expect(editableStepRange).toEqual({ min: -60, max: 66 });
    const files = new DeferredFilePort();
    const editor = createRuntime(files, baseProject, undefined, {
      decodeProject: () =>
        ok({ project: loaded, trackViews: Object.freeze({}), diagnostics: [] }),
    });

    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(
      0,
      ok({
        name: 'shifted-origin.tonnetz.json',
        bytes: new Uint8Array([1]),
      }),
    );
    await flush();

    const snapshot = editor.getSnapshot();
    expect(snapshot.editor.project.space.tuning).toMatchObject({
      originHz: baseProject.space.tuning.originHz * 2 ** (0.1 / 12),
    });
    if (snapshot.scene.scroll === null)
      throw new Error('replacement project has no viewport extents');
    expect(snapshot.scene.scroll.pitch.total).toBe(
      (editableStepRange.max - editableStepRange.min + 1) *
        snapshot.editor.session.viewport.pitchRowHeight,
    );
    expect(snapshot.scene.scroll.pitch.total).toBe(
      127 * snapshot.editor.session.viewport.pitchRowHeight,
    );
    const roll = snapshot.scene.geometry.layout.roll;
    expect(snapshot.editor.session.viewport.scrollY).toBeCloseTo(
      (66 - 8.9) * snapshot.editor.session.viewport.pitchRowHeight -
        roll.height / 2,
      10,
    );
    editor.dispose();
  });

  test('reports a generic notice when opening a file rejects', async () => {
    const files = new DeferredFilePort();
    const editor = createRuntime(files);

    dispatchEditorIntent(editor, { type: 'open-file' });
    files.rejectOpen(0);
    await flush();

    expect(editor.getSnapshot().notices.map(({ message }) => message)).toEqual([
      'ファイルを開けませんでした。',
    ]);
    expect(editor.getSnapshot().loading).toBe(false);
    editor.dispose();
  });

  test('keeps pending file state when an unsaved project open is cancelled', () => {
    const editor = createRuntime();
    addNote(editor, 60);
    const before = editor.getSnapshot().editor;
    dispatchEditorIntent(editor, { type: 'open-file' });
    expect(editor.getSnapshot().pendingReplace).toBe(true);
    dispatchEditorIntent(editor, { type: 'cancel-replace' });
    expect(editor.getSnapshot().editor).toBe(before);
    expect(editor.getSnapshot().dirty).toBe(true);
    editor.dispose();
  });

  test('opens dropped MIDI and project files and rejects other extensions', async () => {
    const midiCalls: Array<Readonly<{ bytes: Uint8Array; title: string }>> = [];
    const loaded = createDefaultProject();
    const editor = createRuntime(
      new DeferredFilePort(),
      createDefaultProject(),
      undefined,
      {
        decodeMidi: (bytes, options) => {
          midiCalls.push({
            bytes: new Uint8Array(bytes),
            title: options.title,
          });
          return ok({ project: loaded, diagnostics: [] });
        },
      },
    );

    for (const extension of ['mid', 'midi']) {
      const bytes = new Uint8Array([0x4d, 0x54, 0x68, 0x64]);
      dispatchEditorIntent(editor, {
        type: 'open-dropped-file',
        name: `Dropped.${extension}`,
        bytes,
      });
      await flush();
    }
    expect(midiCalls.map(({ title }) => title)).toEqual(['Dropped', 'Dropped']);
    expect(midiCalls[0]?.bytes).toEqual(
      new Uint8Array([0x4d, 0x54, 0x68, 0x64]),
    );
    expect(editor.getSnapshot().fileName).toBe('Dropped');

    const projectBytes = new TextEncoder().encode('master payload');
    let decodedText: string | undefined;
    const projectEditor = createRuntime(
      new DeferredFilePort(),
      createDefaultProject(),
      undefined,
      {
        decodeProject: (text) => {
          decodedText = text;
          return ok({
            project: loaded,
            trackViews: Object.freeze({}),
            diagnostics: [],
          });
        },
      },
    );
    dispatchEditorIntent(projectEditor, {
      type: 'open-dropped-file',
      name: 'Master.JSON',
      bytes: projectBytes,
    });
    expect(decodedText).toBe('master payload');
    expect(projectEditor.getSnapshot().fileName).toBe('Master');

    const before = projectEditor.getSnapshot().editor;
    dispatchEditorIntent(projectEditor, {
      type: 'open-dropped-file',
      name: 'notes.txt',
      bytes: new Uint8Array([1]),
    });
    expect(projectEditor.getSnapshot().editor).toBe(before);
    expect(projectEditor.getSnapshot().notices.at(-1)?.message).toContain(
      '対応していない',
    );
    editor.dispose();
    projectEditor.dispose();
  });

  test('holds a dropped file through dirty confirmation and cancellation', () => {
    const editor = createRuntime();
    addNote(editor, 60);
    const before = editor.getSnapshot().editor;
    const originalBytes = new TextEncoder().encode('held master');
    let decodedText: string | undefined;
    const dirtyEditor = createRuntime(
      new DeferredFilePort(),
      createDefaultProject(),
      undefined,
      {
        decodeProject: (text) => {
          decodedText = text;
          return ok({
            project: createDefaultProject(),
            trackViews: {},
            diagnostics: [],
          });
        },
      },
    );
    addNote(dirtyEditor, 60);
    const dirtyBefore = dirtyEditor.getSnapshot().editor;
    dispatchEditorIntent(dirtyEditor, {
      type: 'open-dropped-file',
      name: 'held.json',
      bytes: originalBytes,
    });
    originalBytes.fill(0);
    expect(dirtyEditor.getSnapshot().pendingReplace).toBe(true);
    expect(decodedText).toBeUndefined();
    dispatchEditorIntent(dirtyEditor, { type: 'confirm-replace' });
    expect(decodedText).toBe('held master');
    expect(dirtyEditor.getSnapshot().dirty).toBe(false);
    expect(dirtyEditor.getSnapshot().fileName).toBe('held');

    dispatchEditorIntent(editor, {
      type: 'open-dropped-file',
      name: 'cancel.json',
      bytes: new TextEncoder().encode('ignored'),
    });
    expect(editor.getSnapshot().pendingReplace).toBe(true);
    dispatchEditorIntent(editor, { type: 'cancel-replace' });
    expect(editor.getSnapshot().editor).toBe(before);
    expect(editor.getSnapshot().dirty).toBe(true);
    expect(dirtyEditor.getSnapshot().editor).not.toBe(dirtyBefore);
    editor.dispose();
    dirtyEditor.dispose();
  });

  test('opens selected MIDI and master files by extension and rejects others', async () => {
    const files = new DeferredFilePort();
    const midiProject = { ...createDefaultProject(), title: 'Imported MIDI' };
    const masterProject = { ...createDefaultProject(), title: 'Master data' };
    const midiTitles: string[] = [];
    const projectTexts: string[] = [];
    const editor = createRuntime(files, createDefaultProject(), undefined, {
      decodeMidi: (_bytes, options) => {
        midiTitles.push(options.title);
        return ok({ project: midiProject, diagnostics: [] });
      },
      decodeProject: (text) => {
        projectTexts.push(text);
        return ok({
          project: masterProject,
          trackViews: Object.freeze({}),
          diagnostics: [],
        });
      },
    });

    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(0, ok({ name: 'Song.MID', bytes: new Uint8Array([1]) }));
    await flush();
    expect(midiTitles).toEqual(['Song']);
    expect(editor.getSnapshot().editor.project).toBe(midiProject);
    expect(editor.getSnapshot().fileName).toBe('Song');

    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(
      1,
      ok({
        name: 'Master.tonnetz.json',
        bytes: new TextEncoder().encode('master data'),
      }),
    );
    await flush();
    expect(projectTexts).toEqual(['master data']);
    expect(editor.getSnapshot().editor.project).toBe(masterProject);
    expect(editor.getSnapshot().fileName).toBe('Master');

    const beforeUnsupported = editor.getSnapshot().editor;
    dispatchEditorIntent(editor, { type: 'open-file' });
    files.resolveOpen(2, ok({ name: 'notes.txt', bytes: new Uint8Array([1]) }));
    await flush();
    expect(editor.getSnapshot().editor).toBe(beforeUnsupported);
    expect(editor.getSnapshot().notices.at(-1)?.message).toBe(
      '対応していないファイル形式です。',
    );
    expect(editor.getSnapshot().loading).toBe(false);
    editor.dispose();
  });
});
