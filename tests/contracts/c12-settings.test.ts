import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import {
  NOOP_MIDI_INPUT_PORT,
  NOOP_MIDI_OUTPUT_PORT,
} from '../fixtures/midi-input';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import { resolveConfig } from '../../src/application/config';
import type { AppConfig } from '../../src/application/config';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createThemePresets,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_PITCH_SYSTEM_DEFINITION,
} from '../../src/composition/defaults';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type { EditorController } from '../../src/application/interaction';
import type { Project } from '../../src/core/model';
import type { ConfigStorageError } from '../../src/ports';
import { createEditor } from '../../src/runtime';
import type { EditorInitialState } from '../../src/runtime';
import { dispatchEditorIntent } from '../fixtures/editor-intent';
import { createProject, deepFreeze } from '../fixtures/project';
import {
  DEFAULT_RESOLVED_APPEARANCE,
  FakeConfigStorage as FakeSettings,
  flushConfigWrites as flush,
} from '../fixtures/settings';
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';

const SIZE = Object.freeze({ width: 1100, height: 640 });

function createRuntime(
  settings: FakeSettings,
  initialNotices: readonly string[] = [],
  config: AppConfig = createDefaultAppConfig(),
  project: Project = createDefaultProject(),
  audioCalls = { schedule: 0, cancel: 0, cancelVoices: 0 },
): EditorController {
  const audioTime = makeAudioSeconds(0);
  if (!audioTime.ok) throw new Error('zero is a valid audio time');
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    themePresets: createThemePresets(),
    createNewProject: createDefaultProject,
    session: createDefaultSession(project),
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    pitchSystemDefinition: DEFAULT_PITCH_SYSTEM_DEFINITION,
    size: SIZE,
    config,
    initialNotices,
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
    initialFile: null,
  });
  return createEditor(initial, {
    nextNoteId: () => 'settings-note',
    nextTrackId: () => 'settings-track',
    nextRunId: () => 'settings-run',
    audio: {
      ensureReady: async () => ok(undefined),
      now: () => audioTime.value,
      schedule: () => {
        audioCalls.schedule += 1;
        return ok(undefined);
      },
      cancelRun: () => {
        audioCalls.cancel += 1;
      },
      cancelVoices: () => {
        audioCalls.cancelVoices += 1;
      },
      stopAll: () => undefined,
      dispose: () => undefined,
    },
    timers: {
      every: () => () => undefined,
      after: () => () => undefined,
      onFrame: () => () => undefined,
    },
    autosave: NOOP_AUTOSAVE_PORT,
    files: {
      open: async () => ok(null),
      save: async () => ok('cancelled'),
    },
    decodeMidi: () => ({
      ok: false,
      error: { code: 'InvalidFile', message: 'unused decoder' },
    }),
    decodeProject: () => ({
      ok: false,
      error: { code: 'InvalidJson', message: 'unused decoder' },
    }),
    encodeProject: () => ({
      ok: false,
      error: { code: 'EncodeFailed', message: 'unused encoder' },
    }),
    encodeMidi: () => ({
      ok: false,
      error: {
        code: 'UnsupportedPitch',
        message: 'unused encoder',
        noteIds: [],
      },
    }),
    config: settings,
    midiInput: NOOP_MIDI_INPUT_PORT,
    midiOutput: NOOP_MIDI_OUTPUT_PORT,
  });
}

describe('C12 settings runtime', () => {
  test('persists the Tonnetz fifth-chain start without changing project history', async () => {
    const settings = new FakeSettings();
    const editor = createRuntime(settings);
    const initial = editor.getSnapshot();
    dispatchEditorIntent(editor, {
      type: 'update-layout',
      patch: deepFreeze({ tonnetzFifthsStart: -5 }),
    });
    const changed = editor.getSnapshot();
    expect(changed.layoutPreferences.tonnetzFifthsStart).toBe(-5);
    expect(changed.editor.project).toBe(initial.editor.project);
    expect(changed.canUndo).toBe(initial.canUndo);
    expect(changed.canRedo).toBe(initial.canRedo);
    expect(changed.dirty).toBe(initial.dirty);
    await flush();
    expect(settings.writes).toHaveLength(1);
    expect(settings.writes[0]).toMatchObject({
      layout: { tonnetzFifthsStart: -5 },
    });
    editor.dispose();
  });

  test('publishes mouse preferences and keeps snapshots and adjacent settings stable', async () => {
    const settings = new FakeSettings();
    const defaults = createDefaultAppConfig();
    const nonDefault = resolveConfig(defaults, {
      ...defaults,
      mouse: {
        ...defaults.mouse,
        navigation: {
          ...defaults.mouse.navigation,
          scroll: {
            ...defaults.mouse.navigation.scroll,
            time: { gain: 2, reverse: true },
          },
        },
      },
    }).config;
    const editor = createRuntime(settings, [], deepFreeze(nonDefault));
    const initial = editor.getSnapshot();
    const initialMouse = initial.mouse;
    const initialKeymap = initial.keymap;
    expect(initialMouse.navigation.scroll.time).toEqual({
      gain: 2,
      reverse: true,
    });

    let notifications = 0;
    const unsubscribe = editor.subscribe(() => {
      notifications += 1;
    });
    const mousePatch = deepFreeze({
      navigation: { scroll: { time: { gain: 3 } } },
    });
    dispatchEditorIntent(editor, { type: 'update-mouse', patch: mousePatch });
    const changed = editor.getSnapshot();
    expect(changed.mouse.navigation.scroll.time).toEqual({
      gain: 3,
      reverse: true,
    });
    expect(changed.mouse).not.toBe(initialMouse);
    expect(changed.keymap).toBe(initialKeymap);
    expect(initial.mouse).toBe(initialMouse);
    expect(notifications).toBe(1);
    expect(changed.editor.project).toBe(initial.editor.project);
    expect(changed.canUndo).toBe(initial.canUndo);
    expect(changed.canRedo).toBe(initial.canRedo);
    expect(changed.dirty).toBe(initial.dirty);

    dispatchEditorIntent(editor, { type: 'update-mouse', patch: mousePatch });
    expect(editor.getSnapshot()).toBe(changed);
    expect(editor.getSnapshot().editor).toBe(changed.editor);
    expect(editor.getSnapshot().mouse).toBe(changed.mouse);
    expect(notifications).toBe(1);
    await flush();
    expect(settings.writes).toHaveLength(1);

    dispatchEditorIntent(editor, {
      type: 'update-mouse',
      patch: deepFreeze({ navigation: { scroll: { time: { gain: 0 } } } }),
    });
    expect(editor.getSnapshot()).not.toBe(changed);
    expect(editor.getSnapshot().editor).toBe(changed.editor);
    expect(editor.getSnapshot().mouse).toBe(changed.mouse);
    expect(notifications).toBe(2);
    await flush();
    expect(settings.writes).toHaveLength(1);
    expect(editor.getSnapshot().editor.project).toBe(initial.editor.project);
    expect(editor.getSnapshot().canUndo).toBe(initial.canUndo);
    expect(editor.getSnapshot().dirty).toBe(initial.dirty);

    unsubscribe();
    editor.dispose();
  });

  test('preserves mouse through interleaved settings writes, failures and persisted restoration', async () => {
    const settings = new FakeSettings();
    const editor = createRuntime(settings);
    const initial = editor.getSnapshot();
    dispatchEditorIntent(editor, {
      type: 'update-mouse',
      patch: deepFreeze({ navigation: { scroll: { time: { gain: 2 } } } }),
    });
    dispatchEditorIntent(editor, {
      type: 'update-keymap',
      patch: deepFreeze({
        'save-project': [
          { key: 's', ctrl: false, shift: true, alt: false, meta: false },
        ],
      }),
    });
    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: deepFreeze({ notes: { outsideScale: { enabled: true } } }),
    });
    dispatchEditorIntent(editor, { type: 'set-snap-enabled', value: false });
    dispatchEditorIntent(editor, {
      type: 'update-mouse',
      patch: deepFreeze({ navigation: { scroll: { pitch: { gain: 2 } } } }),
    });
    await flush();

    expect(settings.writes).toHaveLength(5);
    expect(settings.writes[0]).toMatchObject({
      keymap: createDefaultAppConfig().keymap,
      appearance: createDefaultAppConfig().appearance,
      preferences: createDefaultAppConfig().preferences,
      mouse: { navigation: { scroll: { time: { gain: 2 } } } },
    });
    expect(settings.writes[1]).toMatchObject({
      mouse: { navigation: { scroll: { time: { gain: 2 } } } },
    });
    expect(settings.writes[2]).toMatchObject({
      mouse: { navigation: { scroll: { time: { gain: 2 } } } },
    });
    expect(settings.writes[3]).toMatchObject({
      mouse: { navigation: { scroll: { time: { gain: 2 } } } },
    });
    expect(settings.writes[4]).toMatchObject({
      mouse: {
        navigation: { scroll: { time: { gain: 2 }, pitch: { gain: 2 } } },
      },
    });
    expect(settings.writes[4]).toMatchObject({
      keymap: {
        'save-project': [
          { key: 's', ctrl: false, shift: true, alt: false, meta: false },
        ],
      },
      appearance: { notes: { outsideScale: { enabled: true } } },
      preferences: { snapEnabled: false },
    });
    const latest = settings.writes.at(-1);
    const restored = resolveConfig(createDefaultAppConfig(), latest).config;
    expect(restored.mouse).toEqual(editor.getSnapshot().mouse);
    expect(editor.getSnapshot().mouse.navigation.scroll.time.gain).toBe(2);
    expect(editor.getSnapshot().mouse.navigation.scroll.pitch.gain).toBe(2);
    expect(editor.getSnapshot().keymap).not.toBe(initial.keymap);
    expect(editor.getSnapshot().appearance.notes.outsideScale.enabled).toBe(
      true,
    );
    expect(editor.getSnapshot().editor.project).toBe(initial.editor.project);
    expect(editor.getSnapshot().canUndo).toBe(initial.canUndo);
    expect(editor.getSnapshot().canRedo).toBe(initial.canRedo);
    expect(editor.getSnapshot().dirty).toBe(initial.dirty);
    editor.dispose();
  });

  test('keeps active playback reservations unchanged when mouse settings change', async () => {
    const settings = new FakeSettings();
    const audioCalls = { schedule: 0, cancel: 0, cancelVoices: 0 };
    const project = deepFreeze(createProject());
    const editor = createRuntime(
      settings,
      [],
      createDefaultAppConfig(),
      project,
      audioCalls,
    );
    dispatchEditorIntent(editor, {
      type: 'shortcut',
      command: 'toggle-playback',
    });
    await flush();

    expect(audioCalls.schedule).toBeGreaterThan(0);
    const reservations = { ...audioCalls };
    const before = editor.getSnapshot();
    dispatchEditorIntent(editor, {
      type: 'update-mouse',
      patch: deepFreeze({ navigation: { scroll: { time: { gain: 2 } } } }),
    });
    await flush();

    expect(audioCalls).toEqual(reservations);
    expect(editor.getSnapshot().playing).toBe(true);
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().canUndo).toBe(before.canUndo);
    expect(editor.getSnapshot().dirty).toBe(before.dirty);
    editor.dispose();
  });

  test('keeps mouse updates active after a failed save and resumes the save queue', async () => {
    const settings = new FakeSettings();
    settings.result = {
      ok: false,
      error: { code: 'WriteFailed', message: '設定を保存できませんでした。' },
    };
    const editor = createRuntime(settings);
    dispatchEditorIntent(editor, {
      type: 'update-mouse',
      patch: deepFreeze({ navigation: { scroll: { time: { gain: 2 } } } }),
    });
    await flush();
    expect(editor.getSnapshot().mouse.navigation.scroll.time.gain).toBe(2);
    expect(editor.getSnapshot().notices).toHaveLength(1);

    settings.result = ok(undefined);
    dispatchEditorIntent(editor, {
      type: 'update-mouse',
      patch: deepFreeze({ navigation: { scroll: { pitch: { gain: 2 } } } }),
    });
    await flush();
    expect(settings.writes).toHaveLength(2);
    expect(editor.getSnapshot().mouse.navigation.scroll).toMatchObject({
      time: { gain: 2 },
      pitch: { gain: 2 },
    });
    expect(editor.getSnapshot().notices).toHaveLength(1);
    editor.dispose();
  });

  test('updates keymap immediately and saves it with adjacent config patches', async () => {
    const settings = new FakeSettings();
    const editor = createRuntime(settings);
    const before = editor.getSnapshot();
    const keymapPatch = deepFreeze({
      'save-project': [
        { key: 's', ctrl: false, shift: true, alt: false, meta: false },
      ],
    });

    dispatchEditorIntent(editor, { type: 'update-keymap', patch: keymapPatch });
    expect(editor.getSnapshot().keymap['save-project']).toEqual(
      keymapPatch['save-project'],
    );
    const updatedKeymap = editor.getSnapshot().keymap;
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().dirty).toBe(before.dirty);
    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: { notes: { outsideScale: { enabled: true } } },
    });
    const activeKeymap = editor.getSnapshot().keymap;
    expect(activeKeymap).toBe(updatedKeymap);
    dispatchEditorIntent(editor, {
      type: 'update-keymap',
      patch: {
        'save-project': [
          { key: 'S', ctrl: false, shift: true, alt: false, meta: false },
        ],
      },
    });
    await flush();

    expect(settings.writes).toHaveLength(2);
    expect(settings.writes[0]).toMatchObject({
      keymap: { 'save-project': keymapPatch['save-project'] },
    });
    expect(settings.writes[1]).toMatchObject({
      keymap: { 'save-project': keymapPatch['save-project'] },
      appearance: { notes: { outsideScale: { enabled: true } } },
    });
    expect(editor.getSnapshot().keymap).toBe(activeKeymap);
    editor.dispose();
  });

  test('publishes the initial keymap and notifies subscribers on keymap changes', () => {
    const editor = createRuntime(new FakeSettings());
    expect(editor.getSnapshot().keymap['save-project']).toEqual(
      createDefaultAppConfig().keymap['save-project'],
    );
    let notifications = 0;
    const unsubscribe = editor.subscribe(() => {
      notifications += 1;
    });

    dispatchEditorIntent(editor, {
      type: 'update-keymap',
      patch: deepFreeze({
        cancel: [
          { key: 'Escape', ctrl: false, shift: true, alt: false, meta: false },
        ],
      }),
    });

    expect(notifications).toBe(1);
    unsubscribe();
    editor.dispose();
  });

  test('ignores invalid and semantically equivalent keymap updates', async () => {
    const settings = new FakeSettings();
    const editor = createRuntime(settings);
    const before = editor.getSnapshot().keymap;

    dispatchEditorIntent(editor, {
      type: 'update-keymap',
      patch: {
        'save-project': [
          { key: '', ctrl: false, shift: false, alt: false, meta: false },
        ],
      },
    });
    const unchangedSnapshot = editor.getSnapshot();
    let notifications = 0;
    const unsubscribe = editor.subscribe(() => {
      notifications += 1;
    });
    dispatchEditorIntent(editor, {
      type: 'update-keymap',
      patch: deepFreeze({
        'save-project': [
          { key: 'S', ctrl: true, shift: false, alt: false, meta: false },
          { key: 'S', ctrl: false, shift: false, alt: false, meta: true },
        ],
      }),
    });
    await flush();

    expect(editor.getSnapshot().keymap).toBe(before);
    expect(editor.getSnapshot()).toBe(unchangedSnapshot);
    expect(notifications).toBe(0);
    expect(settings.writes).toHaveLength(0);
    expect(editor.getSnapshot().notices).toHaveLength(1);
    unsubscribe();
    editor.dispose();
  });

  test('continues using updated keymap after settings write failure', async () => {
    const settings = new FakeSettings();
    settings.result = {
      ok: false,
      error: {
        code: 'WriteFailed',
        message: '設定を保存できませんでした。',
      } satisfies ConfigStorageError,
    };
    const editor = createRuntime(settings);
    const keymapPatch = deepFreeze({
      cancel: [
        { key: 'Escape', ctrl: false, shift: true, alt: false, meta: false },
      ],
    });
    dispatchEditorIntent(editor, { type: 'update-keymap', patch: keymapPatch });
    await flush();

    expect(editor.getSnapshot().keymap.cancel).toEqual(keymapPatch.cancel);
    expect(editor.getSnapshot().notices).toHaveLength(1);
    expect(settings.writes).toHaveLength(1);
    editor.dispose();
  });

  test('updates appearance, persists v0, and leaves project history state unchanged', async () => {
    const settings = new FakeSettings();
    const editor = createRuntime(settings);
    const before = editor.getSnapshot();

    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: { notes: { outsideScale: { enabled: true } } },
    });
    await flush();

    const after = editor.getSnapshot();
    expect(after.appearance.notes.outsideScale.enabled).toBe(true);
    expect(after.editor.project).toBe(before.editor.project);
    expect(after.canUndo).toBe(before.canUndo);
    expect(after.canRedo).toBe(before.canRedo);
    expect(after.dirty).toBe(before.dirty);
    expect(settings.writes).toHaveLength(1);
    expect(settings.writes[0]).toMatchObject({
      version: 0,
      appearance: {
        notes: {
          outsideScale: {
            enabled: true,
            modulation:
              createDefaultAppConfig().appearance.notes.outsideScale.modulation,
          },
          soundSource: 'track',
        },
      },
    });
    editor.dispose();
  });

  test('persists base intensity independently while retaining pitch colors', async () => {
    const settings = new FakeSettings();
    const editor = createRuntime(settings);
    const before = editor.getSnapshot();
    const base = before.appearance.keyboard.baseIntensity;
    const palette = before.appearance.pitchClassColors;

    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: { keyboard: { baseIntensity: 0.4 } },
    });
    await flush();
    expect(editor.getSnapshot().appearance.keyboard.baseIntensity).toBe(0.4);
    expect(settings.writes.at(-1)).toMatchObject({
      version: 0,
      appearance: {
        keyboard: { baseIntensity: 0.4 },
        pitchClassColors: palette,
      },
    });

    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: { keyboard: { baseIntensity: 0.8 } },
    });
    await flush();
    expect(editor.getSnapshot().appearance.keyboard.baseIntensity).toBe(0.8);
    expect(editor.getSnapshot().editor.project).toBe(before.editor.project);
    expect(editor.getSnapshot().canUndo).toBe(before.canUndo);
    expect(editor.getSnapshot().dirty).toBe(before.dirty);
    expect(base).toBe(1);
    editor.dispose();
  });

  test('changing theme preserves appearance preferences and pitch colors', async () => {
    const settings = new FakeSettings();
    const editor = createRuntime(settings);
    const customColors = DEFAULT_RESOLVED_APPEARANCE.pitchClassColors.map(
      (color, index) => Object.freeze({ ...color, h: index * 12 }),
    );
    const pitchClassColors = Object.freeze(
      customColors,
    ) as typeof DEFAULT_RESOLVED_APPEARANCE.pitchClassColors;
    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: {
        themeOverrides: {
          colors: { background: { l: 0.3, c: 0.02, h: 240, alpha: 1 } },
        },
        pitchClassColors,
        notes: {
          baseSource: 'custom',
          customBaseColor: { l: 0.48, c: 0.06, h: 195, alpha: 0.8 },
          baseIntensity: 0.72,
          soundSource: 'pitch-class',
          soundIntensity: 0.24,
          velocity: { base: true, sound: false },
          outsideScale: {
            enabled: true,
            modulation: { lightnessScale: 0.7, chromaScale: 1.2 },
          },
          opacity: 0.55,
        },
      },
    });
    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: { themePreset: 'light' },
    });
    await flush();

    expect(editor.getSnapshot().appearance.themePreset).toBe('light');
    expect(settings.writes.at(-1)).toMatchObject({
      appearance: {
        themePreset: 'light',
        themeOverrides: {},
        pitchClassColors,
        notes: {
          baseSource: 'custom',
          customBaseColor: { l: 0.48, c: 0.06, h: 195, alpha: 0.8 },
          baseIntensity: 0.72,
          soundSource: 'pitch-class',
          soundIntensity: 0.24,
          velocity: { base: true, sound: false },
          outsideScale: {
            enabled: true,
            modulation: { lightnessScale: 0.7, chromaScale: 1.2 },
          },
          opacity: 0.55,
        },
      },
    });
    editor.dispose();
  });

  test('rejects invalid appearance patches without changing or saving', async () => {
    const settings = new FakeSettings();
    const editor = createRuntime(settings);
    const before = editor.getSnapshot().appearance;
    const shortPalette = DEFAULT_RESOLVED_APPEARANCE.pitchClassColors.slice(
      0,
      11,
    );

    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: {
        pitchClassColors:
          shortPalette as unknown as typeof DEFAULT_RESOLVED_APPEARANCE.pitchClassColors,
      },
    });
    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: {
        keyboard: {
          outsideScale: {
            modulation: {
              lightnessScale: 3,
              chromaScale: 1,
            },
          },
        },
      },
    });
    await flush();

    expect(editor.getSnapshot().appearance).toBe(before);
    expect(editor.getSnapshot().notices.map(({ message }) => message)).toEqual([
      '配色の設定が無効です。',
      '配色の設定が無効です。',
    ]);
    expect(settings.writes).toHaveLength(0);
    editor.dispose();
  });

  test('persists consecutive appearance updates in order', async () => {
    const settings = new FakeSettings();
    const editor = createRuntime(settings);

    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: { notes: { outsideScale: { enabled: true } } },
    });
    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: { notes: { soundSource: 'pitch-class' } },
    });
    await flush();

    expect(settings.writes).toHaveLength(2);
    expect(settings.writes[0]).toMatchObject({
      appearance: {
        notes: { outsideScale: { enabled: true }, soundSource: 'track' },
      },
    });
    expect(settings.writes[1]).toMatchObject({
      appearance: {
        notes: {
          outsideScale: { enabled: true },
          soundSource: 'pitch-class',
        },
      },
    });
    editor.dispose();
  });

  test('continues note editing after an appearance save failure', async () => {
    const settings = new FakeSettings();
    settings.result = {
      ok: false,
      error: {
        code: 'WriteFailed',
        message: '設定を保存できませんでした。',
      } satisfies ConfigStorageError,
    };
    const editor = createRuntime(settings);
    dispatchEditorIntent(editor, {
      type: 'update-appearance',
      patch: { notes: { outsideScale: { enabled: true } } },
    });
    await flush();

    const roll = editor.getSnapshot().scene.geometry.layout.roll;
    const point = { x: roll.x + 40, y: roll.y + roll.height / 2 };
    dispatchEditorIntent(editor, {
      type: 'pointer-down',
      area: 'roll',
      point,
      pointerId: 4,
    });
    dispatchEditorIntent(editor, { type: 'pointer-up', pointerId: 4, point });
    await flush();

    expect(editor.getSnapshot().appearance.notes.outsideScale.enabled).toBe(
      true,
    );
    expect(editor.getSnapshot().editor.project.notes).toHaveLength(1);
    expect(editor.getSnapshot().notices).toHaveLength(1);
    editor.dispose();
  });

  test('resolves persisted v0 appearance in the initial snapshot', () => {
    const settings = new FakeSettings();
    const project = createDefaultProject();
    const audioTime = makeAudioSeconds(0);
    if (!audioTime.ok) throw new Error('zero is a valid audio time');
    const config = {
      ...createDefaultAppConfig(),
      appearance: {
        ...createDefaultAppConfig().appearance,
        themePreset: 'light' as const,
        notes: {
          ...createDefaultAppConfig().appearance.notes,
          soundSource: 'pitch-class' as const,
        },
        pitchClassColors: Object.freeze(
          DEFAULT_RESOLVED_APPEARANCE.pitchClassColors.map((color) =>
            Object.freeze({ ...color, l: 0.65 }),
          ),
        ) as typeof DEFAULT_RESOLVED_APPEARANCE.pitchClassColors,
      },
    };
    const initial: EditorInitialState = deepFreeze({
      project,
      timelineDefaults,
      themePresets: createThemePresets(),
      createNewProject: createDefaultProject,
      session: createDefaultSession(project),
      view: createDefaultViewConfig(),
      interaction: createDefaultInteractionConfig(),
      audio: createDefaultAudioConfig(),
      midiReference: DEFAULT_MIDI_REFERENCE,
      pitchSystemDefinition: DEFAULT_PITCH_SYSTEM_DEFINITION,
      size: SIZE,
      config,
      initialNotices: [],
      autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
      recovered: null,
      initialFile: null,
    });
    const editor = createEditor(initial, {
      nextNoteId: () => 'initial-note',
      nextTrackId: () => 'initial-track',
      nextRunId: () => 'initial-run',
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
      files: {
        open: async () => ok(null),
        save: async () => ok('cancelled'),
      },
      decodeMidi: () => ({
        ok: false,
        error: { code: 'InvalidFile', message: 'unused decoder' },
      }),
      decodeProject: () => ({
        ok: false,
        error: { code: 'InvalidJson', message: 'unused decoder' },
      }),
      encodeProject: () => ({
        ok: false,
        error: { code: 'EncodeFailed', message: 'unused encoder' },
      }),
      encodeMidi: () => ({
        ok: false,
        error: {
          code: 'UnsupportedPitch',
          message: 'unused encoder',
          noteIds: [],
        },
      }),
      config: settings,
      midiInput: NOOP_MIDI_INPUT_PORT,
      midiOutput: NOOP_MIDI_OUTPUT_PORT,
    });

    expect(editor.getSnapshot().appearance.themePreset).toBe('light');
    expect(editor.getSnapshot().appearance.notes.soundSource).toBe(
      'pitch-class',
    );
    expect(editor.getSnapshot().appearance.pitchClassColors[0]?.l).toBe(0.65);
    editor.dispose();
  });

  test('writes changed preferences once and ignores viewport changes', async () => {
    const settings = new FakeSettings();
    const editor = createRuntime(settings);

    dispatchEditorIntent(editor, { type: 'set-snap-enabled', value: false });
    await flush();
    expect(settings.writes).toHaveLength(1);
    dispatchEditorIntent(editor, { type: 'set-snap-enabled', value: false });
    dispatchEditorIntent(editor, {
      type: 'set-grid',
      value: { noteQuarters: 0.5, kind: 'straight', swing: 0 },
    });
    await flush();
    expect(settings.writes).toHaveLength(2);

    dispatchEditorIntent(editor, {
      type: 'set-velocity-lane-visible',
      value: false,
    });
    await flush();
    expect(settings.writes).toHaveLength(3);
    expect(settings.writes.at(-1)).toMatchObject({
      preferences: { velocityLaneVisible: false },
    });

    const beforeMinimized = editor.getSnapshot().editor.session;
    dispatchEditorIntent(editor, {
      type: 'set-velocity-lane-minimized',
      value: false,
    });
    expect(editor.getSnapshot().editor.session.velocityLaneMinimized).toBe(
      false,
    );
    expect(editor.getSnapshot().editor.session).not.toBe(beforeMinimized);
    await flush();
    expect(settings.writes).toHaveLength(4);
    expect(settings.writes.at(-1)).toMatchObject({
      preferences: { velocityLaneMinimized: false },
    });

    const afterMinimized = editor.getSnapshot().editor.session;
    dispatchEditorIntent(editor, {
      type: 'set-velocity-lane-minimized',
      value: false,
    });
    expect(editor.getSnapshot().editor.session).toBe(afterMinimized);
    await flush();
    expect(settings.writes).toHaveLength(4);

    dispatchEditorIntent(editor, {
      type: 'zoom-time',
      factor: 1.2,
      anchorX: 400,
    });
    dispatchEditorIntent(editor, { type: 'scroll-time', deltaX: 12 });
    await flush();
    expect(settings.writes).toHaveLength(4);
    editor.dispose();
  });

  test('continues editing after a save failure and notifies once until success', async () => {
    const settings = new FakeSettings();
    settings.result = {
      ok: false,
      error: {
        code: 'WriteFailed',
        message: '設定を保存できませんでした。',
      } satisfies ConfigStorageError,
    };
    const editor = createRuntime(settings);

    dispatchEditorIntent(editor, { type: 'set-snap-enabled', value: false });
    await flush();
    dispatchEditorIntent(editor, {
      type: 'set-head-after-insert',
      value: 'drag-end',
    });
    await flush();
    expect(editor.getSnapshot().editor.session.snapEnabled).toBe(false);
    expect(editor.getSnapshot().editor.session.headAfterInsert).toBe(
      'drag-end',
    );
    expect(editor.getSnapshot().notices).toHaveLength(1);

    settings.result = ok(undefined);
    dispatchEditorIntent(editor, {
      type: 'set-grid',
      value: { noteQuarters: 0.5, kind: 'straight', swing: 0 },
    });
    await flush();
    settings.result = {
      ok: false,
      error: {
        code: 'WriteFailed',
        message: '設定を保存できませんでした。',
      },
    };
    dispatchEditorIntent(editor, { type: 'set-follow-playback', value: false });
    await flush();
    expect(editor.getSnapshot().editor.session.followPlayback).toBe(false);
    expect(editor.getSnapshot().notices).toHaveLength(2);
    editor.dispose();
  });

  test('publishes initial configuration notices', () => {
    const editor = createRuntime(new FakeSettings(), [
      '保存設定に問題があります。',
    ]);
    expect(editor.getSnapshot().notices.map(({ message }) => message)).toEqual([
      '保存設定に問題があります。',
    ]);
    editor.dispose();
  });
});
