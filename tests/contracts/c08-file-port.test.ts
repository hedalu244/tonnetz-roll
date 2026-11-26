import { afterEach, describe, expect, test, vi } from 'vitest';
import { createBrowserFilePort } from '../../src/adapters/browser-files';
import { openedFileKind } from '../../src/ports';
import type { SaveFile } from '../../src/ports';

function fileHandle(
  name: string,
  options: Readonly<{ permission?: 'granted' | 'denied' | 'prompt' }> = {},
) {
  let savedBytes = new Uint8Array();
  const handle = {
    get savedBytes() {
      return savedBytes;
    },
    getFile: async () => ({
      name,
      arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    }),
    createWritable: async () => ({
      write: async (bytes: Uint8Array) => {
        savedBytes = new Uint8Array(bytes);
      },
      close: async () => undefined,
    }),
    queryPermission: async () => options.permission ?? 'granted',
    requestPermission: async () => options.permission ?? 'granted',
  };
  return handle;
}

const SAVE_FILE: SaveFile = Object.freeze({
  name: 'Song.tonnetz.json',
  mimeType: 'application/json',
  bytes: new TextEncoder().encode('{"formatVersion":0}'),
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('C08 browser FilePort', () => {
  test('classifies supported opened file extensions', () => {
    expect(openedFileKind('a.mid')).toBe('midi');
    expect(openedFileKind('A.MIDI')).toBe('midi');
    expect(openedFileKind('a.tonnetz.json')).toBe('project');
    expect(openedFileKind('a.json')).toBe('project');
    expect(openedFileKind('a.txt')).toBeNull();
    expect(openedFileKind('a')).toBeNull();
  });

  test('uses picker handles for current, new, and export targets', async () => {
    const opened = fileHandle('Opened.tonnetz.json');
    const newTarget = fileHandle('New.tonnetz.json');
    const exported = fileHandle('Export.tonnetz.json');
    const showOpenFilePicker = vi.fn(async () => [opened]);
    const showSaveFilePicker = vi
      .fn()
      .mockResolvedValueOnce(newTarget)
      .mockResolvedValueOnce(exported);
    vi.stubGlobal('window', { showOpenFilePicker, showSaveFilePicker });
    const files = createBrowserFilePort();

    const open = await files.open();
    const currentWrite = await files.save(SAVE_FILE, 'current');
    const newWrite = await files.save(SAVE_FILE, 'new');
    const exportWrite = await files.save(SAVE_FILE, 'export');
    const currentAfterExport = await files.save(SAVE_FILE, 'current');

    expect(open.ok && open.value?.name).toBe('Opened.tonnetz.json');
    expect(showOpenFilePicker).toHaveBeenCalledWith({
      multiple: false,
      types: [
        {
          description: 'MIDI ファイルと Tonnetz Roll プロジェクト',
          accept: {
            'audio/midi': ['.mid', '.midi'],
            'application/json': ['.tonnetz.json', '.json'],
          },
        },
      ],
    });
    expect(currentWrite.ok).toBe(true);
    expect(newWrite.ok).toBe(true);
    expect(exportWrite.ok).toBe(true);
    expect(currentAfterExport.ok).toBe(true);
    expect(showSaveFilePicker).toHaveBeenCalledTimes(2);
    expect(opened.savedBytes).toEqual(SAVE_FILE.bytes);
    expect(newTarget.savedBytes).toEqual(SAVE_FILE.bytes);
    expect(exported.savedBytes).toEqual(SAVE_FILE.bytes);
  });

  test('opens a local SF2 without replacing the remembered project file handle', async () => {
    const project = fileHandle('Project.tonnetz.json');
    const soundFont = fileHandle('Local.sf2');
    const showOpenFilePicker = vi
      .fn()
      .mockResolvedValueOnce([project])
      .mockResolvedValueOnce([soundFont]);
    vi.stubGlobal('window', { showOpenFilePicker });
    const files = createBrowserFilePort();

    const openedProject = await files.open();
    const openedSoundFont = await files.openSoundFont?.();
    const saved = await files.save(SAVE_FILE, 'current');

    expect(openedProject.ok && openedProject.value?.name).toBe(
      'Project.tonnetz.json',
    );
    expect(openedSoundFont).toEqual({
      ok: true,
      value: { name: 'Local.sf2', bytes: new Uint8Array([1, 2, 3]) },
    });
    expect(saved).toEqual({ ok: true, value: 'saved' });
    expect(project.savedBytes).toEqual(SAVE_FILE.bytes);
    expect(soundFont.savedBytes).toHaveLength(0);
    expect(showOpenFilePicker).toHaveBeenNthCalledWith(2, {
      multiple: false,
      types: [
        {
          description: 'SoundFont 2',
          accept: { 'audio/sf2': ['.sf2'] },
        },
      ],
    });
  });

  test('clears current handle after MIDI or unknown open', async () => {
    const projectHandle = fileHandle('Project.tonnetz.json');
    const midiHandle = fileHandle('Song.mid');
    const newTarget = fileHandle('New.tonnetz.json');
    const exportedTarget = fileHandle('Export.tonnetz.json');
    const afterMidiTarget = fileHandle('After MIDI.tonnetz.json');
    const afterUnknownTarget = fileHandle('After unknown.tonnetz.json');
    const showOpenFilePicker = vi
      .fn()
      .mockResolvedValueOnce([projectHandle])
      .mockResolvedValueOnce([midiHandle])
      .mockResolvedValueOnce([fileHandle('Notes.txt')]);
    const showSaveFilePicker = vi
      .fn()
      .mockResolvedValueOnce(newTarget)
      .mockResolvedValueOnce(exportedTarget)
      .mockResolvedValueOnce(afterMidiTarget)
      .mockResolvedValueOnce(afterUnknownTarget);
    vi.stubGlobal('window', { showOpenFilePicker, showSaveFilePicker });
    const files = createBrowserFilePort();

    await files.open();
    await files.save(SAVE_FILE, 'new');
    await files.save(SAVE_FILE, 'export');
    await files.save(SAVE_FILE, 'current');
    await files.open();
    await files.save(SAVE_FILE, 'current');
    await files.open();
    await files.save(SAVE_FILE, 'current');

    expect(showOpenFilePicker).toHaveBeenNthCalledWith(2, {
      multiple: false,
      types: [
        {
          description: 'MIDI ファイルと Tonnetz Roll プロジェクト',
          accept: {
            'audio/midi': ['.mid', '.midi'],
            'application/json': ['.tonnetz.json', '.json'],
          },
        },
      ],
    });
    expect(projectHandle.savedBytes).toEqual(new Uint8Array());
    expect(midiHandle.savedBytes).toEqual(new Uint8Array());
    expect(newTarget.savedBytes).toEqual(SAVE_FILE.bytes);
    expect(exportedTarget.savedBytes).toEqual(SAVE_FILE.bytes);
    expect(afterMidiTarget.savedBytes).toEqual(SAVE_FILE.bytes);
    expect(afterUnknownTarget.savedBytes).toEqual(SAVE_FILE.bytes);
    expect(showSaveFilePicker).toHaveBeenCalledTimes(4);
  });

  test('maps picker aborts to cancellation', async () => {
    const abort = Object.assign(new Error('cancelled'), { name: 'AbortError' });
    const showOpenFilePicker = vi.fn(async () => {
      throw abort;
    });
    const showSaveFilePicker = vi.fn(async () => {
      throw abort;
    });
    vi.stubGlobal('window', { showOpenFilePicker, showSaveFilePicker });
    const files = createBrowserFilePort();

    const opened = await files.open();
    const saved = await files.save(SAVE_FILE, 'new');

    expect(opened).toEqual({ ok: true, value: null });
    expect(saved).toEqual({ ok: true, value: 'cancelled' });
  });

  test('falls back to a new target when current write permission is denied', async () => {
    const denied = fileHandle('Denied.tonnetz.json', { permission: 'denied' });
    const selected = fileHandle('Selected.tonnetz.json');
    const showOpenFilePicker = vi.fn(async () => [denied]);
    const showSaveFilePicker = vi.fn(async () => selected);
    vi.stubGlobal('window', { showOpenFilePicker, showSaveFilePicker });
    const files = createBrowserFilePort();

    await files.open();
    const saved = await files.save(SAVE_FILE, 'current');

    expect(saved.ok).toBe(true);
    expect(showSaveFilePicker).toHaveBeenCalledTimes(1);
    expect(denied.savedBytes).toEqual(new Uint8Array());
    expect(selected.savedBytes).toEqual(SAVE_FILE.bytes);
  });

  test('uses input and download fallbacks when pickers are unavailable', async () => {
    const eventListeners = new Map<
      string,
      EventListenerOrEventListenerObject
    >();
    const input = {
      type: '',
      accept: '',
      files: null,
      addEventListener: (
        type: string,
        listener: EventListenerOrEventListenerObject,
      ) => eventListeners.set(type, listener),
      removeEventListener: () => undefined,
      remove: () => undefined,
      click: () => {
        const listener = eventListeners.get('cancel');
        if (typeof listener === 'function') listener(new Event('cancel'));
      },
    } as unknown as HTMLInputElement;
    const link = {
      href: '',
      download: '',
      click: vi.fn(),
      remove: vi.fn(),
    } as unknown as HTMLAnchorElement;
    const documentFake = {
      body: { append: vi.fn() },
      createElement: (tag: string) => (tag === 'input' ? input : link),
    } as unknown as Document;
    const createObjectURL = vi.fn(() => 'blob:project');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', documentFake);
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    const files = createBrowserFilePort();

    const opened = await files.open();
    const saved = await files.save(SAVE_FILE, 'new');

    expect(opened).toEqual({ ok: true, value: null });
    expect(input.accept).toBe('.mid,.midi,.tonnetz.json,.json');
    expect(saved.ok).toBe(true);
    expect(link.download).toBe(SAVE_FILE.name);
    expect(link.click).toHaveBeenCalledOnce();
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:project');
  });
});
