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

export async function reloadDiscardingRecovery(page: Page): Promise<void> {
  await expect
    .poll(() => readAutosaveRecord(page), { timeout: 15_000 })
    .not.toBeNull();
  await page.reload();

  const recoveryDialog = page.getByRole('dialog', {
    name: '保存していない内容があります',
  });
  await expect(recoveryDialog).toContainText('前回の編集内容(');
  await recoveryDialog
    .getByRole('button', { name: '破棄', exact: true })
    .click();
  await expect(recoveryDialog).not.toBeVisible();
  await expect
    .poll(() => readAutosaveRecord(page), { timeout: 15_000 })
    .toBeNull();
}
