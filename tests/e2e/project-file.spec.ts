import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

async function chooseFileMenuItem(page: Page, name: string): Promise<void> {
  await page.getByText('ファイル', { exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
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
  expect(JSON.parse(serialized ?? 'null')).toMatchObject({ formatVersion: 2 });

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('編集入力の座標を取得できません。');
  await page.mouse.click(roll.x + 16, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(page).toHaveTitle('Untitled * - Tonnetz Roll');

  await page.getByText('ファイル', { exact: true }).click();
  await page.getByRole('button', { name: '開く', exact: true }).click();
  const replaceDialog = page.getByRole('dialog');
  await expect(replaceDialog).toContainText('保存していない変更があります');
  await page.getByRole('button', { name: '続行' }).click();

  await expect(page.locator('.piano-note')).toHaveCount(0);
  await expect(page).toHaveTitle('Untitled - Tonnetz Roll');
});

test('recovers an autosaved note after reload', async ({ page }) => {
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('編集入力の座標を取得できません。');
  await page.mouse.click(roll.x + 16, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(1);

  await page.waitForTimeout(3500);
  await page.reload();

  const recoveryDialog = page.getByRole('dialog');
  await expect(recoveryDialog).toContainText('保存していない内容があります');
  await expect(recoveryDialog).toContainText(
    '前回の編集内容(Untitled)を復元しますか？',
  );
  await page.getByRole('button', { name: '復元', exact: true }).click();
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
