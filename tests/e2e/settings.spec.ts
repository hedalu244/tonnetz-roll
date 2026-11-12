import { expect, test } from '@playwright/test';
import { openOperationSettings } from './operation-settings';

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

test('restores key bindings, palette, and general preferences after reload', async ({
  page,
}) => {
  await page.goto('/');
  const keymap = await openOperationSettings(page, 'キー割当');
  await keymap
    .locator('[data-command="toggle-snap"]')
    .getByRole('button', { name: '追加' })
    .click();
  await page.keyboard.press('z');
  await keymap
    .getByRole('dialog', { name: 'キー入力' })
    .getByRole('button', { name: '追加' })
    .click();
  await keymap.getByRole('button', { name: '閉じる' }).last().click();

  await page.getByRole('button', { name: '配色' }).click();
  const appearance = page.getByRole('dialog', { name: '配色', exact: true });
  await appearance.getByLabel('音の配色').selectOption('pitch-class');
  await appearance.getByRole('button', { name: '閉じる' }).click();

  await page.getByTitle('ノートを入力した後の編集ヘッドの位置').click();
  await page.getByLabel('スナップ間隔').selectOption('0.5');
  await expect
    .poll(async () =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('z');
  await page.reload();

  await openOperationSettings(page, 'キー割当');
  await expect(
    page.locator('[data-command="toggle-snap"] kbd').last(),
  ).toHaveText('Z');
  await page
    .getByRole('dialog', { name: '操作設定' })
    .getByRole('button', { name: '閉じる' })
    .last()
    .click();
  await expect(
    page.getByTitle('ノートを入力した後の編集ヘッドの位置'),
  ).toContainText('終点に移動');
  await expect(page.getByLabel('スナップ間隔')).toHaveValue('0.5');
  await page.getByRole('button', { name: '配色' }).click();
  await expect(
    page
      .getByRole('dialog', { name: '配色', exact: true })
      .getByLabel('音の配色'),
  ).toHaveValue('pitch-class');
});
