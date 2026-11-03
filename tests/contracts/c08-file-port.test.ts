import { afterEach, describe, expect, test, vi } from 'vitest';
import { createBrowserFilePort } from '../../src/adapters/browser-files';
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

    const open = await files.open('project');
    const currentWrite = await files.save(SAVE_FILE, 'current');
    const newWrite = await files.save(SAVE_FILE, 'new');
    const exportWrite = await files.save(SAVE_FILE, 'export');
    const currentAfterExport = await files.save(SAVE_FILE, 'current');

    expect(open.ok && open.value?.name).toBe('Opened.tonnetz.json');
    expect(showOpenFilePicker).toHaveBeenCalledWith({
      multiple: false,
      types: [
        {
          description: 'Tonnetz Roll プロジェクト',
          accept: { 'application/json': ['.tonnetz.json', '.json'] },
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

  test('remembers the handle from a new save but not an exported file or MIDI open', async () => {
    const projectHandle = fileHandle('Project.tonnetz.json');
    const midiHandle = fileHandle('Song.mid');
    const newTarget = fileHandle('New.tonnetz.json');
    const exportedTarget = fileHandle('Export.tonnetz.json');
    const afterMidiTarget = fileHandle('After MIDI.tonnetz.json');
    const showOpenFilePicker = vi
      .fn()
      .mockResolvedValueOnce([projectHandle])
      .mockResolvedValueOnce([midiHandle]);
    const showSaveFilePicker = vi
      .fn()
      .mockResolvedValueOnce(newTarget)
      .mockResolvedValueOnce(exportedTarget)
      .mockResolvedValueOnce(afterMidiTarget);
    vi.stubGlobal('window', { showOpenFilePicker, showSaveFilePicker });
    const files = createBrowserFilePort();

    await files.open('project');
    await files.save(SAVE_FILE, 'new');
    await files.save(SAVE_FILE, 'export');
    await files.save(SAVE_FILE, 'current');
    await files.open('midi');
    await files.save(SAVE_FILE, 'current');

    expect(showOpenFilePicker).toHaveBeenNthCalledWith(2, {
      multiple: false,
      types: [
        {
          description: 'MIDI ファイル',
          accept: { 'audio/midi': ['.mid', '.midi'] },
        },
      ],
    });
    expect(projectHandle.savedBytes).toEqual(new Uint8Array());
    expect(midiHandle.savedBytes).toEqual(new Uint8Array());
    expect(newTarget.savedBytes).toEqual(SAVE_FILE.bytes);
    expect(exportedTarget.savedBytes).toEqual(SAVE_FILE.bytes);
    expect(afterMidiTarget.savedBytes).toEqual(SAVE_FILE.bytes);
    expect(showSaveFilePicker).toHaveBeenCalledTimes(3);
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

    const opened = await files.open('project');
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

    await files.open('project');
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

    const opened = await files.open('midi');
    const saved = await files.save(SAVE_FILE, 'new');

    expect(opened).toEqual({ ok: true, value: null });
    expect(input.accept).toBe('.mid,.midi');
    expect(saved.ok).toBe(true);
    expect(link.download).toBe(SAVE_FILE.name);
    expect(link.click).toHaveBeenCalledOnce();
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:project');
  });
});
