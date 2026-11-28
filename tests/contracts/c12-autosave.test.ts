import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import type { EditorController } from '../../src/application/interaction';
import {
  createDefaultProject,
  createDefaultSession,
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import { decodeProject, encodeProject } from '../../src/adapters/project-json';
import { err, makeAudioSeconds, ok } from '../../src/core/model';
import type {
  AutosaveError,
  AutosavePort,
  AutosaveRecord,
  FilePort,
  SaveTarget,
  TimerPort,
} from '../../src/ports';
import {
  createEditor,
  type EditorInitialState,
  type EditorPorts,
} from '../../src/runtime';
import { dispatchEditorIntent } from '../fixtures/editor-intent';
import { deepFreeze } from '../fixtures/project';
import {
  NOOP_CONFIG_STORAGE,
  DEFAULT_APP_CONFIG,
  DEFAULT_THEME_PRESETS,
} from '../fixtures/settings';
import { TEST_AUTOSAVE_DELAY_MS } from '../fixtures/autosave';

const SIZE = Object.freeze({ width: 1100, height: 640 });

type TimerTask = { delayMs: number; callback: () => void; active: boolean };

class ManualTimerPort implements TimerPort {
  readonly tasks: TimerTask[] = [];

  every(): () => void {
    return () => undefined;
  }

  after(delayMs: number, callback: () => void): () => void {
    const task = { delayMs, callback, active: true };
    this.tasks.push(task);
    return () => {
      task.active = false;
    };
  }

  onFrame(): () => void {
    return () => undefined;
  }

  get activeTasks(): readonly TimerTask[] {
    return this.tasks.filter(({ active }) => active);
  }

  fire(): void {
    for (const task of this.activeTasks) {
      task.active = false;
      task.callback();
    }
  }
}

class MemoryAutosavePort implements AutosavePort {
  readonly actions: Array<'write' | 'clear'> = [];
  readonly writes: AutosaveRecord[] = [];
  value: AutosaveRecord | null = null;
  readResult = ok<AutosaveRecord | null, AutosaveError>(null);
  writeResult = ok<void, AutosaveError>(undefined);
  clearResult = ok<void, AutosaveError>(undefined);
  deferWrites = false;
  private readonly writeResolvers: Array<
    (result: Awaited<ReturnType<AutosavePort['write']>>) => void
  > = [];

  async read() {
    return this.readResult;
  }

  write(record: AutosaveRecord) {
    this.actions.push('write');
    this.writes.push(record);
    if (this.deferWrites)
      return new Promise<Awaited<ReturnType<AutosavePort['write']>>>(
        (resolve) => this.writeResolvers.push(resolve),
      );
    if (this.writeResult.ok) this.value = record;
    return Promise.resolve(this.writeResult);
  }

  clear() {
    this.actions.push('clear');
    if (this.clearResult.ok) this.value = null;
    return Promise.resolve(this.clearResult);
  }

  resolveWrite(
    result: Awaited<ReturnType<AutosavePort['write']>> = this.writeResult,
  ): void {
    if (result.ok) this.value = this.writes.at(-1) ?? null;
    this.writeResolvers.shift()?.(result);
  }
}

type RuntimeOptions = Readonly<{
  autosave?: MemoryAutosavePort;
  recovered?: AutosaveRecord | null;
  decodeProject?: EditorPorts['decodeProject'];
  files?: FilePort;
}>;

function runtime(options: RuntimeOptions = {}): {
  editor: EditorController;
  timers: ManualTimerPort;
  autosave: MemoryAutosavePort;
} {
  const project = createDefaultProject();
  const audioTime = makeAudioSeconds(0);
  if (!audioTime.ok) throw new Error('zero is a valid audio time');
  const timers = new ManualTimerPort();
  const autosave = options.autosave ?? new MemoryAutosavePort();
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
    recovered: options.recovered ?? null,
    initialFile: null,
  });
  const editor = createEditor(initial, {
    nextNoteId: () => `autosave-note-${++nextNoteId}`,
    nextTrackId: () => 'autosave-track',
    nextRunId: () => 'autosave-run',
    audio: {
      ensureReady: async () => ok(undefined),
      now: () => audioTime.value,
      schedule: () => ok(undefined),
      cancelRun: () => undefined,
      cancelVoices: () => undefined,
      stopAll: () => undefined,
      dispose: () => undefined,
    },
    timers,
    files:
      options.files ??
      Object.freeze({
        open: async () => ok(null),
        save: async () => ok('saved' as const),
      }),
    autosave,
    decodeMidi: () =>
      err({
        code: 'InvalidFile',
        message: 'unused MIDI decoder',
      }),
    decodeProject: options.decodeProject ?? decodeProject,
    encodeProject,
    encodeMidi: () =>
      err({
        code: 'UnsupportedPpq',
        message: 'unused MIDI encoder',
        noteIds: [],
      }),
    config: NOOP_CONFIG_STORAGE,
    midiInput: NOOP_MIDI_INPUT_PORT,
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
  });
  return { editor, timers, autosave };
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
  for (let index = 0; index < 8; index += 1) await Promise.resolve();
}

function autosaveRecord(project = createDefaultProject()): AutosaveRecord {
  const encoded = encodeProject(project, {});
  if (!encoded.ok) throw new Error(encoded.error.message);
  return Object.freeze({
    fileName: 'Recovered.tonnetz.json',
    text: encoded.value,
  });
}

describe('C12 autosave runtime', () => {
  test('debounces consecutive project edits and keeps the successful recovery record', async () => {
    const { editor, timers, autosave } = runtime();
    addNote(editor, 60);
    addNote(editor, 62);

    expect(editor.getSnapshot().dirty).toBe(true);
    expect(timers.activeTasks.map(({ delayMs }) => delayMs)).toEqual([
      TEST_AUTOSAVE_DELAY_MS,
    ]);
    timers.fire();
    await flush();

    expect(autosave.writes).toHaveLength(1);
    const writtenProject = decodeProject(autosave.writes[0]?.text ?? '');
    expect(
      writtenProject.ok && writtenProject.value.project.notes,
    ).toHaveLength(2);
    expect(autosave.actions).toEqual(['write']);
    expect(autosave.value).not.toBeNull();
    expect(timers.activeTasks).toHaveLength(0);
    editor.dispose();
  });

  test('cancels and clears when Undo returns to the saved project', async () => {
    const { editor, timers, autosave } = runtime();
    addNote(editor, 60);
    dispatchEditorIntent(editor, { type: 'shortcut', command: 'undo' });
    await flush();

    expect(editor.getSnapshot().dirty).toBe(false);
    expect(timers.activeTasks).toHaveLength(0);
    expect(autosave.actions).toEqual(['clear']);
    editor.dispose();
  });

  test('clears after a successful manual save', async () => {
    const { editor, timers, autosave } = runtime();
    addNote(editor, 60);
    dispatchEditorIntent(editor, { type: 'save-project' });
    await flush();

    expect(editor.getSnapshot().dirty).toBe(false);
    expect(timers.activeTasks).toHaveLength(0);
    expect(autosave.actions).toEqual(['clear']);
    editor.dispose();
  });

  test('stops the timer and clears on project replacement', async () => {
    const { editor, timers, autosave } = runtime();
    addNote(editor, 60);
    dispatchEditorIntent(editor, { type: 'new-project' });
    dispatchEditorIntent(editor, { type: 'confirm-replace' });
    await flush();

    expect(editor.getSnapshot().editor.project.notes).toHaveLength(0);
    expect(timers.activeTasks).toHaveLength(0);
    expect(autosave.actions).toEqual(['clear']);
    editor.dispose();
  });

  test('serializes a pending write before a replacement clear', async () => {
    const autosave = new MemoryAutosavePort();
    autosave.deferWrites = true;
    const { editor, timers } = runtime({ autosave });
    addNote(editor, 60);
    timers.fire();
    await flush();
    dispatchEditorIntent(editor, { type: 'new-project' });
    dispatchEditorIntent(editor, { type: 'confirm-replace' });
    await flush();

    expect(autosave.actions).toEqual(['write']);
    autosave.resolveWrite();
    await flush();

    expect(autosave.actions).toEqual(['write', 'clear']);
    expect(autosave.value).toBeNull();
    editor.dispose();
  });

  test('reports a write failure without scheduling a retry', async () => {
    const autosave = new MemoryAutosavePort();
    autosave.writeResult = err({
      code: 'WriteFailed',
      message: '自動保存に失敗しました。',
    });
    const { editor, timers } = runtime({ autosave });
    addNote(editor, 60);
    timers.fire();
    await flush();

    expect(autosave.actions).toEqual(['write']);
    expect(timers.activeTasks).toHaveLength(0);
    expect(editor.getSnapshot().notices.map(({ message }) => message)).toEqual([
      '自動保存に失敗しました。',
    ]);
    editor.dispose();
  });

  test('notifies once across consecutive failures and rearms after a successful write', async () => {
    const autosave = new MemoryAutosavePort();
    const failure = err<void, AutosaveError>({
      code: 'WriteFailed',
      message: '自動保存に失敗しました。',
    });
    autosave.writeResult = failure;
    const { editor, timers } = runtime({ autosave });

    addNote(editor, 60);
    timers.fire();
    await flush();
    addNote(editor, 62);
    timers.fire();
    await flush();
    expect(editor.getSnapshot().notices.map(({ message }) => message)).toEqual([
      '自動保存に失敗しました。',
    ]);

    autosave.writeResult = ok(undefined);
    addNote(editor, 64);
    timers.fire();
    await flush();
    autosave.writeResult = failure;
    addNote(editor, 65);
    timers.fire();
    await flush();

    expect(editor.getSnapshot().notices.map(({ message }) => message)).toEqual([
      '自動保存に失敗しました。',
      '自動保存に失敗しました。',
    ]);
    editor.dispose();
  });

  test('restores the recovered project on startup as dirty without a save target', async () => {
    const recoveredProject = {
      ...createDefaultProject(),
      title: 'Recovered song',
    };
    const recovered = autosaveRecord(recoveredProject);
    const saveTargets: SaveTarget[] = [];
    const files: FilePort = {
      open: async () => ok(null),
      save: async (_file, target) => {
        saveTargets.push(target);
        return ok('saved');
      },
    };
    const { editor, autosave, timers } = runtime({ recovered, files });

    await flush();

    expect(editor.getSnapshot().fileName).toBe(recovered.fileName);
    expect(editor.getSnapshot().editor.project.title).toBe('Recovered song');
    expect(editor.getSnapshot().dirty).toBe(true);
    expect(editor.getSnapshot().notices).toEqual([]);
    expect(timers.activeTasks.map(({ delayMs }) => delayMs)).toEqual([
      TEST_AUTOSAVE_DELAY_MS,
    ]);
    expect(autosave.actions).toEqual(['clear']);

    dispatchEditorIntent(editor, { type: 'save-project' });
    await flush();
    expect(saveTargets).toEqual(['new']);
    editor.dispose();
  });

  test('rejects an unsupported autosave version and preserves current project', async () => {
    const legacy = {
      ...createDefaultProject(),
      title: 'Unsupported old save',
      schemaVersion: 3,
    };
    const recovered = Object.freeze({
      fileName: 'Legacy.tonnetz.json',
      text: JSON.stringify({ formatVersion: 3, project: legacy }),
    });
    const { editor, autosave } = runtime({ recovered });
    const currentProject = editor.getSnapshot().editor.project;

    await flush();

    expect(editor.getSnapshot().editor.project).toBe(currentProject);
    expect(editor.getSnapshot().editor.project.title).toBe('Untitled');
    expect(editor.getSnapshot().notices.length).toBeGreaterThan(0);
    expect(autosave.actions).toEqual(['clear']);
    editor.dispose();
  });

  test('keeps an autosave whose project is not editable by this version', async () => {
    const project = createDefaultProject();
    const unsupportedProject = {
      ...project,
      space: {
        ...project.space,
        tuning: {
          kind: 'equal-step' as const,
          originHz: 440,
          periodRatio: { numerator: 2, denominator: 1 },
          stepsPerPeriod: 19,
          generatorSteps: [11, 7] as const,
        },
      },
    };
    const recovered = autosaveRecord(unsupportedProject);
    const { editor, autosave } = runtime({ recovered });
    await flush();

    expect(editor.getSnapshot().editor.project.title).toBe('Untitled');
    expect(editor.getSnapshot().dirty).toBe(false);
    expect(editor.getSnapshot().notices.at(-1)?.message).toContain(
      'キーボード表示',
    );
    expect(autosave.actions).toEqual([]);
    editor.dispose();
  });

  test('keeps unspecified timeline maps empty through autosave recovery', async () => {
    const recovered = autosaveRecord(createDefaultProject());
    const { editor } = runtime({ recovered });

    expect(editor.getSnapshot().editor.project.tempoMap).toEqual([]);
    expect(editor.getSnapshot().editor.project.meterMap).toEqual([]);
    expect(editor.getSnapshot().editor.project.scaleMap).toEqual([]);
    editor.dispose();
  });

  test('notifies and clears an invalid recovered project', async () => {
    const recovered = Object.freeze({
      fileName: 'Broken.tonnetz.json',
      text: '{',
    });
    const { editor, autosave } = runtime({ recovered });
    await flush();

    expect(editor.getSnapshot().notices.length).toBeGreaterThan(0);
    expect(autosave.actions).toEqual(['clear']);
    editor.dispose();
  });

  test('does not write after dispose cancels a pending timer', () => {
    const { editor, timers, autosave } = runtime();
    addNote(editor, 60);
    editor.dispose();
    timers.fire();

    expect(autosave.actions).toEqual([]);
  });
});
