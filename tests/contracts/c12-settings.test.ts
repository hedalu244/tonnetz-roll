import { describe, expect, test } from 'vitest';
import { timelineDefaults } from '../fixtures/timeline';
import { NOOP_MIDI_INPUT_PORT } from '../fixtures/midi-input';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import {
  createDefaultAudioConfig,
  createDefaultInteractionConfig,
  createDefaultProject,
  createDefaultSession,
  createDefaultViewConfig,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { makeAudioSeconds, ok } from '../../src/core/model';
import type { EditorController } from '../../src/application/interaction';
import type { ConfigStorageError, ConfigStoragePort } from '../../src/ports';
import { createEditor } from '../../src/runtime';
import type { EditorInitialState } from '../../src/runtime';
import { dispatchEditorIntent } from '../fixtures/editor-intent';
import { deepFreeze } from '../fixtures/project';
import { DEFAULT_RESOLVED_APPEARANCE } from '../fixtures/settings';
import {
  NOOP_AUTOSAVE_PORT,
  TEST_AUTOSAVE_DELAY_MS,
} from '../fixtures/autosave';

const SIZE = Object.freeze({ width: 1100, height: 640 });

class FakeSettings implements ConfigStoragePort {
  readonly writes: unknown[] = [];
  result: Awaited<ReturnType<ConfigStoragePort['write']>> = ok(undefined);

  async read() {
    return ok(undefined);
  }

  async write(config: unknown) {
    this.writes.push(config);
    return this.result;
  }
}

function createRuntime(
  settings: FakeSettings,
  initialNotices: readonly string[] = [],
): EditorController {
  const project = createDefaultProject();
  const audioTime = makeAudioSeconds(0);
  if (!audioTime.ok) throw new Error('zero is a valid audio time');
  const initial: EditorInitialState = deepFreeze({
    project,
    timelineDefaults,
    appearance: DEFAULT_RESOLVED_APPEARANCE,
    createNewProject: createDefaultProject,
    session: createDefaultSession(project),
    view: createDefaultViewConfig(),
    interaction: createDefaultInteractionConfig(),
    audio: createDefaultAudioConfig(),
    midiReference: DEFAULT_MIDI_REFERENCE,
    size: SIZE,
    config: createDefaultAppConfig(),
    initialNotices,
    autosaveDelayMs: TEST_AUTOSAVE_DELAY_MS,
    recovered: null,
  });
  return createEditor(initial, {
    nextNoteId: () => 'settings-note',
    nextTrackId: () => 'settings-track',
    nextRunId: () => 'settings-run',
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
  });
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('C12 settings runtime', () => {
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
      value: true,
    });
    await flush();
    expect(settings.writes).toHaveLength(3);
    expect(settings.writes.at(-1)).toMatchObject({
      preferences: { velocityLaneVisible: true },
    });

    dispatchEditorIntent(editor, {
      type: 'zoom-time',
      factor: 1.2,
      anchorX: 400,
    });
    dispatchEditorIntent(editor, { type: 'scroll-time', deltaX: 12 });
    await flush();
    expect(settings.writes).toHaveLength(3);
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
