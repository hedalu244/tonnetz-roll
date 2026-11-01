import { describe, expect, test, vi } from 'vitest';
import { createBrowserSettingsPort } from '../../src/adapters/browser-settings';

class FakeStorage {
  readonly values = new Map<string, string>();
  failRead = false;
  failWrite = false;

  getItem(key: string): string | null {
    if (this.failRead) throw new Error('read blocked');
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    if (this.failWrite) throw new Error('write blocked');
    this.values.set(key, value);
  }
}

describe('C10 browser settings port', () => {
  test('reads and writes JSON under the application key', async () => {
    const storage = new FakeStorage();
    const settings = createBrowserSettingsPort(storage);
    expect(await settings.read()).toEqual({ ok: true, value: undefined });

    const config = { version: 1, preferences: { snapEnabled: false } };
    expect(await settings.write(config)).toEqual({
      ok: true,
      value: undefined,
    });
    expect(storage.values.get('tonnetz-roll.settings')).toBe(
      JSON.stringify(config),
    );
    expect(await settings.read()).toEqual({ ok: true, value: config });
  });

  test('reports malformed JSON as a read failure', async () => {
    const storage = new FakeStorage();
    storage.values.set('tonnetz-roll.settings', '{');
    const result = await createBrowserSettingsPort(storage).read();
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'ReadFailed' },
    });
  });

  test('turns storage operation exceptions into Result errors', async () => {
    const storage = new FakeStorage();
    const settings = createBrowserSettingsPort(storage);
    storage.failRead = true;
    expect(await settings.read()).toMatchObject({
      ok: false,
      error: { code: 'ReadFailed' },
    });
    storage.failRead = false;
    storage.failWrite = true;
    expect(await settings.write({ version: 1 })).toMatchObject({
      ok: false,
      error: { code: 'WriteFailed' },
    });
  });

  test('reports an unavailable browser storage object', async () => {
    vi.stubGlobal(
      'window',
      Object.defineProperty({}, 'localStorage', {
        get() {
          throw new Error('storage blocked');
        },
      }),
    );
    try {
      expect(await createBrowserSettingsPort().read()).toMatchObject({
        ok: false,
        error: { code: 'StorageUnavailable' },
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
