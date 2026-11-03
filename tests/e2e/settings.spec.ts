import { expect, test } from '@playwright/test';

test('restores the editing head preference and grid after reload', async ({
  page,
}) => {
  await page.goto('/');
  const headControl = page.getByTitle('ノートを入力した後の編集ヘッドの位置');
  await headControl.click();
  await page.getByLabel('スナップ間隔').selectOption('0.5');

  await expect
    .poll(async () =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('drag-end');
  const storedSettings = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  expect(JSON.parse(storedSettings ?? 'null')).toMatchObject({ version: 0 });
  await page.reload();

  await expect(headControl).toContainText('終点に移動');
  await expect(page.getByLabel('スナップ間隔')).toHaveValue('0.5');
});
