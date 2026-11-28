import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';
import { waitForAutosave } from './autosave-recovery';

const DEMO_URL = '**/demo/salut-d-amour.mid';
const DEMO_TITLE = "Salut d'Amour - Tonnetz Roll";
const EDITED_DEMO_TITLE = "Salut d'Amour * - Tonnetz Roll";
const DEMO_TRACKS = ['ヴァイオリン', 'ピアノ右手', 'ピアノ左手'];
const BUNDLED_DEMO_TRACKS = ['ピアノ左手', 'ピアノ右手', 'ヴァイオリン'];

function threeTrackMidi(): Uint8Array {
  return smfBytes(
    DEMO_TRACKS.map((name, index) => {
      const encodedName = new TextEncoder().encode(name);
      const latin1Name = String.fromCharCode(...encodedName);
      return smfTrack(
        smfEvent.trackName(0, latin1Name),
        smfEvent.noteOn(0, index, 60 + index * 4, 90),
        smfEvent.noteOff(480, index, 60 + index * 4),
      );
    }),
    { format: 1, ppq: 480 },
  );
}

async function waitForEditor(page: Page): Promise<void> {
  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
}

async function expectDemoProject(
  page: Page,
  tracks: readonly string[] = DEMO_TRACKS,
): Promise<void> {
  await waitForEditor(page);
  await expect(page).toHaveTitle(DEMO_TITLE);
  await expect(page.locator('.track-row-name')).toHaveText(tracks);
  await expect(page.locator('.notice')).toHaveCount(0);
}

type NoteState = Readonly<{
  step: string | null;
  x: string | null;
  y: string | null;
  width: string | null;
  height: string | null;
}>;

async function noteStates(page: Page): Promise<NoteState[]> {
  return page.locator('.piano-note').evaluateAll((notes) =>
    notes.map((note) => {
      const shape = note.querySelector('.piano-note-shape');
      return {
        step: shape?.getAttribute('data-step') ?? null,
        x: shape?.getAttribute('x') ?? null,
        y: shape?.getAttribute('y') ?? null,
        width: shape?.getAttribute('width') ?? null,
        height: shape?.getAttribute('height') ?? null,
      };
    }),
  );
}

async function moveFirstNote(page: Page): Promise<void> {
  const note = page
    .locator('.piano-note[data-editable="true"] .piano-note-shape')
    .first();
  await expect(note).toBeVisible();
  const initial = await note.boundingBox();
  if (initial === null) throw new Error('移動するノートがありません。');
  const centerX = initial.x + initial.width / 2;
  const centerY = initial.y + initial.height / 2;
  await page.mouse.move(centerX, centerY);
  await page.mouse.down();
  await page.mouse.move(centerX + 30, centerY, { steps: 4 });
  await page.mouse.up();
  const moved = await note.boundingBox();
  if (moved === null) throw new Error('移動後のノートがありません。');
  expect(Math.abs(moved.x - initial.x - 30)).toBeLessThanOrEqual(1);
}

async function interceptDemo(page: Page, status = 200): Promise<void> {
  await page.route(DEMO_URL, async (route) => {
    await route.fulfill({
      status,
      contentType: 'audio/midi',
      body: status === 200 ? Buffer.from(threeTrackMidi()) : 'Not found',
    });
  });
}

async function autosaveRecord(page: Page): Promise<unknown> {
  return page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('tonnetz-roll');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => resolve(request.result);
    });
    if (!database.objectStoreNames.contains('autosave')) {
      database.close();
      return null;
    }
    return new Promise<unknown>((resolve, reject) => {
      const transaction = database.transaction('autosave', 'readonly');
      const request = transaction.objectStore('autosave').get('current');
      transaction.oncomplete = () => {
        const value = request.result ?? null;
        database.close();
        resolve(value);
      };
      transaction.onerror = () => {
        database.close();
        reject(transaction.error);
      };
    });
  });
}

test('opens the bundled Salut d’Amour MIDI with its three tracks', async ({
  page,
}) => {
  await page.goto('/');
  await expectDemoProject(page, BUNDLED_DEMO_TRACKS);
});

test('loads an intercepted demo MIDI and uses its filename as the title', async ({
  page,
}) => {
  await interceptDemo(page);
  await page.goto('/');
  await expectDemoProject(page);
});

test('restores an edit to the demo after autosave and reload', async ({
  page,
}) => {
  await interceptDemo(page);
  await page.goto('/');
  await expectDemoProject(page);
  const initialCount = await page.locator('.piano-note').count();
  const initialStates = await noteStates(page);
  await moveFirstNote(page);
  const editedStates = await noteStates(page);
  expect(editedStates).not.toEqual(initialStates);
  await expect(page.locator('.piano-note')).toHaveCount(initialCount);
  await expect(page).toHaveTitle(EDITED_DEMO_TITLE);
  await waitForAutosave(page);
  await page.reload();
  await waitForEditor(page);
  await expect(page.locator('.piano-note')).toHaveCount(initialCount);
  await expect.poll(() => noteStates(page)).toEqual(editedStates);
  await expect(page).toHaveTitle(EDITED_DEMO_TITLE);
});

test('New clears autosave and reload opens the demo again', async ({
  page,
}) => {
  await interceptDemo(page);
  await page.goto('/');
  await expectDemoProject(page);
  await moveFirstNote(page);
  await waitForAutosave(page);
  await page.getByText('ファイル', { exact: true }).click();
  await page.getByRole('button', { name: /^新規/ }).click();
  const replaceDialog = page.getByRole('dialog', {
    name: '保存していない変更があります',
  });
  await expect(replaceDialog).toBeVisible();
  await replaceDialog.getByRole('button', { name: '続行' }).click();
  await expect(page).toHaveTitle('Untitled - Tonnetz Roll');
  await expect.poll(() => autosaveRecord(page), { timeout: 15_000 }).toBeNull();

  await page.reload();
  await expectDemoProject(page);
});

test('falls back to the default project when the demo request returns 404', async ({
  page,
}) => {
  await interceptDemo(page, 404);
  await page.goto('/');
  await waitForEditor(page);
  await expect(page).toHaveTitle('Untitled - Tonnetz Roll');
  await expect(page.locator('.piano-note')).toHaveCount(0);
  await expect(page.locator('.notice')).toContainText(
    'デモ曲を読み込めませんでした。',
  );
});

test('does not request the demo when IndexedDB cannot open', async ({
  page,
}) => {
  let demoRequested = false;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/demo/salut-d-amour.mid') {
      demoRequested = true;
    }
  });
  await page.addInitScript(() => {
    Object.defineProperty(indexedDB, 'open', {
      configurable: true,
      value: () => {
        throw new DOMException('IndexedDB unavailable', 'InvalidStateError');
      },
    });
  });
  await page.goto('/');
  await waitForEditor(page);
  await expect(page).toHaveTitle('Untitled - Tonnetz Roll');
  await expect(page.locator('.piano-note')).toHaveCount(0);
  await expect(page.locator('.notice')).toContainText(
    'ブラウザーの自動保存領域を開けませんでした。',
  );
  expect(demoRequested).toBe(false);
});
