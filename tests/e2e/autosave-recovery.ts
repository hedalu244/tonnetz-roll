import { expect, type Page } from '@playwright/test';

// adapter の非公開定数に対応する保存先を直接確認する。
const AUTOSAVE_DATABASE_NAME = 'tonnetz-roll';
const AUTOSAVE_STORE_NAME = 'autosave';
const AUTOSAVE_RECORD_KEY = 'current';

async function readAutosaveRecord(page: Page): Promise<unknown> {
  return page.evaluate(
    async ({ databaseName, storeName, recordKey }) => {
      const databases = await indexedDB.databases();
      if (!databases.some(({ name }) => name === databaseName)) return null;

      const opening = indexedDB.open(databaseName);
      return new Promise<unknown>((resolve, reject) => {
        opening.onerror = () => reject(opening.error);
        opening.onsuccess = () => {
          const database = opening.result;
          if (!database.objectStoreNames.contains(storeName)) {
            database.close();
            resolve(null);
            return;
          }

          try {
            const transaction = database.transaction(storeName, 'readonly');
            const request = transaction.objectStore(storeName).get(recordKey);
            transaction.oncomplete = () => {
              const record = request.result ?? null;
              database.close();
              resolve(record);
            };
            transaction.onerror = () => {
              const error = transaction.error;
              database.close();
              reject(error);
            };
            transaction.onabort = () => {
              const error = transaction.error;
              database.close();
              reject(error);
            };
          } catch (error) {
            database.close();
            reject(error);
          }
        };
      });
    },
    {
      databaseName: AUTOSAVE_DATABASE_NAME,
      storeName: AUTOSAVE_STORE_NAME,
      recordKey: AUTOSAVE_RECORD_KEY,
    },
  );
}

export async function waitForAutosave(page: Page): Promise<void> {
  await expect
    .poll(() => readAutosaveRecord(page), { timeout: 15_000 })
    .not.toBeNull();
}

export async function reloadAndStartNew(page: Page): Promise<void> {
  await waitForAutosave(page);
  await page.reload();
  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  await expect(page).toHaveTitle(/\* - Tonnetz Roll$/);
  await page.getByText('ファイル', { exact: true }).click();
  await page.getByRole('button', { name: /^新規/ }).click();
  const replaceDialog = page.getByRole('dialog', {
    name: '保存していない変更があります',
  });
  await expect(replaceDialog).toBeVisible();
  await replaceDialog.getByRole('button', { name: '続行' }).click();
  await expect(replaceDialog).not.toBeVisible();
  await expect(page.locator('.piano-note')).toHaveCount(0);
  await expect
    .poll(() => readAutosaveRecord(page), { timeout: 15_000 })
    .toBeNull();
  await page.reload();
  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  await expect(page.locator('.piano-note')).toHaveCount(0);
}
