import { describe, expect, test } from 'vitest';
import { importMidi } from '../../src/adapters/smf';
import { decodeProject } from '../../src/adapters/project-json';
import { createDefaultProject } from '../../src/composition/defaults';
import { ok } from '../../src/core/model';
import type {
  AutosavePort,
  FilePort,
  SaveFile,
  TimerPort,
} from '../../src/ports';
import { dispatch } from '../fixtures/c12-runtime';
import { createRuntime } from '../fixtures/c12-runtime';
import { deepFreeze } from '../fixtures/project';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';

function midiBytes(): Uint8Array {
  return smfBytes([
    smfTrack(
      smfEvent.trackName(0, 'Melody'),
      smfEvent.keySignature(0, 1, 0),
      smfEvent.noteOn(0, 0, 60, 90),
      smfEvent.noteOff(240, 0, 60),
    ),
  ]);
}

describe('C12 initial file', () => {
  test('opens an initial MIDI file cleanly without autosaving and saves as new', async () => {
    const initialFile = deepFreeze({
      name: 'Demo.mid',
      bytes: deepFreeze(midiBytes()),
    });
    const afterCallbacks: Array<() => void> = [];
    const timers: TimerPort = {
      every: () => () => undefined,
      after: (_delay, callback) => {
        afterCallbacks.push(callback);
        return () => undefined;
      },
      onFrame: () => () => undefined,
    };
    let autosaveWrites = 0;
    const autosave: AutosavePort = {
      read: async () => ok(null),
      write: async () => {
        autosaveWrites += 1;
        return ok(undefined);
      },
      clear: async () => ok(undefined),
    };
    const saves: Array<{
      file: SaveFile;
      target: Parameters<FilePort['save']>[1];
    }> = [];
    const files: FilePort = {
      open: async () => ok(null),
      save: async (file, target) => {
        saves.push({ file, target });
        return ok('saved');
      },
    };
    const editor = createRuntime(deepFreeze({ initialFile }), undefined, {
      timers,
      autosave,
      files,
      decodeMidi: importMidi,
      encodeProject: () => ok('saved project'),
    });

    const snapshot = editor.getSnapshot();
    expect(snapshot.editor.project.title).toBe('Demo');
    expect(snapshot.editor.project.tracks[0]?.name).toBe('Melody');
    expect(snapshot.editor.project.notes).toHaveLength(1);
    expect(snapshot.editor.project.scaleMap).toHaveLength(1);
    expect(snapshot.dirty).toBe(false);
    for (const callback of afterCallbacks) callback();
    await Promise.resolve();
    await Promise.resolve();
    expect(autosaveWrites).toBe(0);

    dispatch(editor, { type: 'save-project' });
    await Promise.resolve();
    await Promise.resolve();
    expect(saves).toHaveLength(1);
    expect(saves[0]?.target).toBe('new');
    editor.dispose();
  });

  test('recovered state takes precedence over an initial file', () => {
    const recovered = { ...createDefaultProject(), title: 'Recovered' };
    const initialFile = deepFreeze({
      name: 'Ignored.mid',
      bytes: deepFreeze(midiBytes()),
    });
    const recoveredRecord = deepFreeze({
      fileName: 'Recovered',
      text: 'recovered',
    });
    const editor = createRuntime(
      deepFreeze({ initialFile, recovered: recoveredRecord }),
      undefined,
      {
        decodeProject: (text) =>
          text === 'recovered'
            ? ok({ project: recovered, trackViews: {}, diagnostics: [] })
            : decodeProject(text),
      },
    );
    expect(editor.getSnapshot().editor.project.title).toBe('Recovered');
    editor.dispose();
  });

  test.each(
    deepFreeze([
      { name: 'broken.mid', bytes: new Uint8Array([0x4d, 0x54]) },
      { name: 'demo.txt', bytes: new Uint8Array([1, 2, 3]) },
    ]),
  )(
    'keeps the default project and reports a notice for $name',
    ({ name, bytes }) => {
      const initialFile = deepFreeze({ name, bytes: deepFreeze(bytes) });
      const editor = createRuntime(deepFreeze({ initialFile }), undefined, {
        decodeMidi: importMidi,
      });
      expect(editor.getSnapshot().editor.project.title).toBe('Untitled');
      expect(editor.getSnapshot().notices.at(-1)?.message).toBe(
        name === 'demo.txt'
          ? '対応していないファイル形式です。'
          : 'Track 1, tick 0: MIDI 構文を解析できません。',
      );
      editor.dispose();
    },
  );
});
