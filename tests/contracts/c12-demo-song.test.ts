import { describe, expect, test } from 'vitest';
import { DEMO_SONG } from '../../src/composition/defaults';
import { loadDemoSong } from '../../src/composition/demo-song';
import { deepFreeze } from '../fixtures/project';

describe('C12 demo song loading', () => {
  test('exposes the frozen demo metadata', () => {
    expect(DEMO_SONG).toEqual({
      path: 'demo/salut-d-amour.mid',
      fileName: "Salut d'Amour.mid",
    });
    expect(Object.isFrozen(DEMO_SONG)).toBe(true);
  });

  test('returns the response bytes with the requested file name', async () => {
    const response = new Response(new Uint8Array([1, 2, 3]));
    const fetcher = deepFreeze(async () => response);

    const result = await loadDemoSong(
      fetcher,
      deepFreeze('/demo.mid'),
      deepFreeze("Salut d'Amour.mid"),
    );

    expect(result).toEqual({
      ok: true,
      value: {
        name: "Salut d'Amour.mid",
        bytes: new Uint8Array([1, 2, 3]),
      },
    });
    if (result.ok) expect(Object.isFrozen(result.value)).toBe(true);
  });

  test('returns an error when the fetcher throws', async () => {
    const fetcher = deepFreeze(async () => {
      throw new Error('network failure');
    });

    await expect(
      loadDemoSong(fetcher, '/demo.mid', 'Demo.mid'),
    ).resolves.toEqual({
      ok: false,
      error: 'デモ曲を読み込めませんでした。',
    });
  });

  test('returns an error for a non-ok response', async () => {
    const response = new Response(null, { status: 404 });
    const fetcher = deepFreeze(async () => response);

    await expect(
      loadDemoSong(fetcher, '/missing.mid', 'Demo.mid'),
    ).resolves.toEqual({
      ok: false,
      error: 'デモ曲を読み込めませんでした。',
    });
  });
});
