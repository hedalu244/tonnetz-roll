import { describe, expect, test } from 'vitest';
import { createRuntime, dispatch } from '../fixtures/c12-runtime';
import { createDefaultProject } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import { FakeConfigStorage, flushConfigWrites } from '../fixtures/settings';

describe('C12 sound settings runtime', () => {
  test('updates the snapshot and persists the sound preferences', async () => {
    const project = deepFreeze(createDefaultProject());
    const storage = new FakeConfigStorage();
    const editor = createRuntime({ project }, undefined, { config: storage });
    const before = editor.getSnapshot();
    const intent = deepFreeze({
      type: 'update-sound',
      patch: {
        output: 'midi-device',
        outputLatencyMs: 125,
        outputDeviceName: 'USB MIDI',
      },
    } as const);
    dispatch(editor, intent);
    const after = editor.getSnapshot();
    expect(after.sound).toEqual({
      output: 'midi-device',
      soundFontName: null,
      outputLatencyMs: 125,
      outputDeviceName: 'USB MIDI',
      recordingLatencyMs: 0,
    });
    expect(after.editor).toBe(before.editor);
    expect(after.keymap).toBe(before.keymap);
    expect(after.tonnetzShape).toBe(before.tonnetzShape);
    await flushConfigWrites();
    expect(storage.writes.at(-1)).toMatchObject({ sound: after.sound });
    editor.dispose();
  });

  test('rejects an invalid patch without saving and reports a notice', async () => {
    const project = deepFreeze(createDefaultProject());
    const storage = new FakeConfigStorage();
    const editor = createRuntime({ project }, undefined, { config: storage });
    const intent = deepFreeze({
      type: 'update-sound',
      patch: { recordingLatencyMs: -1 },
    } as const);
    dispatch(editor, intent);
    expect(editor.getSnapshot().sound).toEqual({
      output: 'built-in',
      soundFontName: null,
      outputLatencyMs: 0,
      outputDeviceName: null,
      recordingLatencyMs: 0,
    });
    expect(
      editor.getSnapshot().notices.map(({ message }) => message),
    ).toContain('音とMIDI機器の設定が無効です。');
    await flushConfigWrites();
    expect(storage.writes).toEqual([]);
    editor.dispose();
  });
});
