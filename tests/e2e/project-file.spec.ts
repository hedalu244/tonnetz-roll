import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { parseMidi } from 'midi-file';
import { createDefaultProject } from '../../src/composition/defaults';
import { encodeProject } from '../../src/adapters/project-json';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';
import { openFile } from './files';
import { waitForAutosave } from './autosave-recovery';

async function chooseFileMenuItem(page: Page, name: string): Promise<void> {
  await page.getByText('ファイル', { exact: true }).click();
  await page.getByRole('button', { name: new RegExp(`^${name}`) }).click();
}

test('saves, opens, and confirms replacing unsaved project edits', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let savedName = '';
    let savedText = '';
    const handle = {
      getFile: async () => new File([savedText], savedName),
      createWritable: async () => ({
        write: async (bytes: Uint8Array) => {
          savedText = new TextDecoder().decode(bytes);
          document.documentElement.dataset.savedProject = savedText;
        },
        close: async () => undefined,
      }),
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
    };
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async (options: { suggestedName?: string }) => {
        savedName = options.suggestedName ?? 'Project.tonnetz.json';
        document.documentElement.dataset.savedName = savedName;
        return handle;
      },
    });
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: async () => [handle],
    });
  });

  await page.goto('/');
  await chooseFileMenuItem(page, '保存');
  await expect(page).toHaveTitle('Untitled - Tonnetz Roll');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-name',
    'Untitled.tonnetz.json',
  );
  const serialized = await page
    .locator('html')
    .getAttribute('data-saved-project');
  expect(serialized).not.toBeNull();
  expect(JSON.parse(serialized ?? 'null')).toMatchObject({ formatVersion: 0 });

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('編集入力の座標を取得できません。');
  await page.mouse.click(roll.x + 16, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(page).toHaveTitle('Untitled * - Tonnetz Roll');

  await page.getByText('ファイル', { exact: true }).click();
  await page.getByRole('button', { name: /^開く/ }).click();
  const replaceDialog = page.getByRole('dialog');
  await expect(replaceDialog).toContainText('保存していない変更があります');
  await page.getByRole('button', { name: '続行' }).click();

  await expect(page.locator('.piano-note')).toHaveCount(0);
  await expect(page).toHaveTitle('Untitled - Tonnetz Roll');
});

test('keeps unsaved edits when opening a project with an unsupported version', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let savedName = '';
    let savedText = '';
    const handle = {
      getFile: async () => {
        const projectFile = JSON.parse(savedText) as Record<string, unknown>;
        return new File(
          [JSON.stringify({ ...projectFile, formatVersion: 1 })],
          savedName,
        );
      },
      createWritable: async () => ({
        write: async (bytes: Uint8Array) => {
          savedText = new TextDecoder().decode(bytes);
          document.documentElement.dataset.savedProject = savedText;
        },
        close: async () => undefined,
      }),
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
    };
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async (options: { suggestedName?: string }) => {
        savedName = options.suggestedName ?? 'Project.tonnetz.json';
        return handle;
      },
    });
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: async () => [handle],
    });
  });

  await page.goto('/');
  await chooseFileMenuItem(page, '保存');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-project',
    /formatVersion/,
  );
  const serialized = await page
    .locator('html')
    .getAttribute('data-saved-project');
  expect(serialized).not.toBeNull();
  expect(JSON.parse(serialized ?? 'null')).toMatchObject({
    formatVersion: 0,
    project: { schemaVersion: 0 },
  });

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('編集入力の座標を取得できません。');
  await page.mouse.click(roll.x + 16, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(page).toHaveTitle('Untitled * - Tonnetz Roll');

  await chooseFileMenuItem(page, '開く');
  const replaceDialog = page.getByRole('dialog');
  await expect(replaceDialog).toContainText('保存していない変更があります');
  await page.getByRole('button', { name: '続行' }).click();

  await expect(
    page
      .locator('.notice')
      .filter({ hasText: '対応していないプロジェクト形式です。' }),
  ).toBeVisible();
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(page).toHaveTitle('Untitled * - Tonnetz Roll');
});

test('recovers an autosaved note after reload', async ({ page }) => {
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('編集入力の座標を取得できません。');
  await page.mouse.click(roll.x + 16, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(1);

  await waitForAutosave(page);
  await page.reload();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(page).toHaveTitle('Untitled * - Tonnetz Roll');
});

test('exports MIDI from the file menu as an SMF file', async ({ page }) => {
  await page.addInitScript(() => {
    const handle = {
      createWritable: async () => ({
        write: async (bytes: Uint8Array) => {
          document.documentElement.dataset.savedMidiHeader =
            String.fromCharCode(...bytes.slice(0, 4));
        },
        close: async () => undefined,
      }),
    };
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async (options: { suggestedName?: string }) => {
        document.documentElement.dataset.savedMidiName =
          options.suggestedName ?? '';
        return handle;
      },
    });
  });

  await page.goto('/');
  await chooseFileMenuItem(page, 'MIDI書き出し');

  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-midi-name',
    'Untitled.mid',
  );
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-midi-header',
    'MThd',
  );
});

test('keeps unspecified MIDI timeline metadata absent through playback and master round trip', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let savedProject = '';
    let savedName = 'No-meta.tonnetz.json';
    let writingName = '';
    const handle = {
      getFile: async () => new File([savedProject], savedName),
      createWritable: async () => ({
        write: async (bytes: Uint8Array) => {
          if (writingName.endsWith('.tonnetz.json')) {
            savedProject = new TextDecoder().decode(bytes);
            document.documentElement.dataset.savedProject = savedProject;
          } else {
            document.documentElement.dataset.savedMidi = btoa(
              String.fromCharCode(...bytes),
            );
          }
        },
        close: async () => undefined,
      }),
    };
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async (options: { suggestedName?: string }) => {
        writingName = options.suggestedName ?? '';
        savedName = writingName;
        return handle;
      },
    });
    window.addEventListener('restore-project-picker', () => {
      Object.defineProperty(window, 'showOpenFilePicker', {
        configurable: true,
        value: async () => [handle],
      });
    });
  });

  await page.goto('/');
  const source = smfBytes([
    smfTrack(
      smfEvent.trackName(0, 'No metadata'),
      smfEvent.noteOn(0, 0, 60, 90),
      smfEvent.noteOff(960, 0, 60),
    ),
  ]);
  await openFile(page, 'No-meta.mid', source);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(page.locator('.notice')).toHaveCount(0);

  const playHead = page.locator('.head-overlay .play-head-line');
  await page.getByRole('button', { name: '再生' }).click();
  await expect(playHead).toHaveCount(1);
  const initialPlayHead = await playHead.getAttribute('x1');
  await expect
    .poll(() => playHead.getAttribute('x1'), { timeout: 1500 })
    .not.toBe(initialPlayHead);
  await page.getByRole('button', { name: '停止' }).click();
  await expect(playHead).toHaveCount(0);

  await chooseFileMenuItem(page, '保存');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-project',
    /formatVersion/,
  );
  const masterText = await page
    .locator('html')
    .getAttribute('data-saved-project');
  expect(JSON.parse(masterText ?? 'null').project).toMatchObject({
    tempoMap: [],
    meterMap: [],
    scaleMap: [],
  });

  await page.evaluate(() =>
    window.dispatchEvent(new Event('restore-project-picker')),
  );
  await chooseFileMenuItem(page, '開く');
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await chooseFileMenuItem(page, 'MIDI書き出し');

  const savedMidi = await page.locator('html').getAttribute('data-saved-midi');
  expect(savedMidi).not.toBeNull();
  const parsed = parseMidi(
    new Uint8Array(Buffer.from(savedMidi ?? '', 'base64')),
  );
  expect(
    (parsed.tracks[0] ?? [])
      .filter(
        ({ type }) =>
          type === 'setTempo' ||
          type === 'timeSignature' ||
          type === 'keySignature',
      )
      .map(({ type }) => type),
  ).toEqual([]);
});

test('opens MIDI and master files from Open and restores autosave without asking', async ({
  page,
}) => {
  await page.goto('/');
  const midi = smfBytes([
    smfTrack(
      smfEvent.trackName(0, 'Imported'),
      smfEvent.noteOn(0, 0, 60, 96),
      smfEvent.noteOff(960, 0, 60),
    ),
  ]);
  await openFile(page, 'Imported.mid', midi);
  await expect(page.locator('.piano-note')).toHaveCount(1);

  const encoded = encodeProject(createDefaultProject(), {});
  if (!encoded.ok) throw new Error(encoded.error.message);
  await openFile(
    page,
    'Master.tonnetz.json',
    new TextEncoder().encode(encoded.value),
  );
  await expect(page.locator('.piano-note')).toHaveCount(0);
  await expect(page).toHaveTitle('Master - Tonnetz Roll');

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('編集入力の座標を取得できません。');
  await page.mouse.click(roll.x + 16, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(page).toHaveTitle('Master * - Tonnetz Roll');
  await waitForAutosave(page);
  await page.reload();

  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(page).toHaveTitle('Master * - Tonnetz Roll');
});
