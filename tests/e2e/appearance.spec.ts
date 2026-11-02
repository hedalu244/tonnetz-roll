import { expect, test } from '@playwright/test';
import { colorHueDifference } from './color-hue';

async function openAppearance(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: '配色' }).click();
  return page.getByRole('dialog', { name: '配色' });
}

async function nodeFill(
  page: import('@playwright/test').Page,
  midi: number,
): Promise<string> {
  return page
    .locator(
      `.tonnetz-node[data-midi="${midi}"]:not([data-glow]) .tonnetz-node-base`,
    )
    .first()
    .evaluate((element) => getComputedStyle(element).fill);
}

test('applies and restores the light theme', async ({ page }) => {
  await page.goto('/');
  const originalBackground = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue('--color-background')
      .trim(),
  );

  const dialog = await openAppearance(page);
  await dialog.getByLabel('テーマ').selectOption('light');
  const lightBackground = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue('--color-background')
      .trim(),
  );
  expect(lightBackground).not.toBe(originalBackground);
  await expect
    .poll(async () =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"themePreset":"light"');

  await page.reload();
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement)
          .getPropertyValue('--color-background')
          .trim(),
      ),
    )
    .toBe(lightBackground);
});

test('applies and restores fifths pitch class colors', async ({ page }) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog
    .getByLabel('ピッチクラス色のプリセット')
    .selectOption('fifths-hues');
  await dialog.getByRole('button', { name: '適用' }).click();

  const cFill = await nodeFill(page, 60);
  const gFill = await nodeFill(page, 67);
  expect(colorHueDifference(cFill, gFill)).toBeGreaterThan(1);
  await expect
    .poll(async () =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('pitchClassColors');
  await page.reload();

  await expect(page.locator('.tonnetz-node').first()).toBeVisible();
  expect(await nodeFill(page, 60)).toBe(cFill);
  expect(await nodeFill(page, 67)).toBe(gFill);
});

test('edits C lightness and restores an out of range value', async ({
  page,
}) => {
  await page.goto('/');
  const key = page.locator('.keyboard-key[data-midi="60"] .keyboard-key-shape');
  const node = page
    .locator('.tonnetz-node[data-midi="60"] .tonnetz-node-base')
    .first();
  const originalKeyFill = await key.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const originalNodeFill = await node.evaluate(
    (element) => getComputedStyle(element).fill,
  );

  const dialog = await openAppearance(page);
  const lightness = dialog.getByRole('spinbutton', { name: 'C の L' });
  await lightness.fill('0.55');
  await lightness.press('Enter');
  await expect
    .poll(() => key.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(originalKeyFill);
  await expect
    .poll(() => node.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(originalNodeFill);

  const changedKeyFill = await key.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const changedNodeFill = await node.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  await lightness.fill('1.5');
  await lightness.press('Enter');
  await expect(lightness).toHaveValue('0.55');
  expect(await key.evaluate((element) => getComputedStyle(element).fill)).toBe(
    changedKeyFill,
  );
  expect(await node.evaluate((element) => getComputedStyle(element).fill)).toBe(
    changedNodeFill,
  );
});

test('dims notes across a scale change only while enabled', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 720 });
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog.getByLabel('スケール外を暗くする').check();
  await dialog.getByRole('button', { name: '閉じる' }).click();

  await page.getByRole('button', { name: '次の小節へ' }).click();
  await page.getByLabel('調', { exact: true }).selectOption('1:major');
  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  const mark = page.locator('[data-kind="scale"][data-tick="3840"]');
  const markBounds = await mark.boundingBox();
  const row = await page.locator('.piano-row[data-midi="65"]').boundingBox();
  if (markBounds === null || row === null)
    throw new Error('調号または音高の位置を取得できません。');

  const startX = markBounds.x - 80;
  const endX = markBounds.x + 100;
  const y = row.y + row.height / 2;
  await page.mouse.move(startX, y);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(endX, y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Alt');

  const segments = page.locator('.piano-note-segment');
  await expect(segments).toHaveCount(2);
  const enabledFills = await segments.evaluateAll((elements) =>
    elements.map((element) => getComputedStyle(element).fill),
  );
  expect(enabledFills[0]).not.toBe(enabledFills[1]);

  const updatedDialog = await openAppearance(page);
  await updatedDialog.getByLabel('スケール外を暗くする').uncheck();
  await expect
    .poll(() =>
      segments.evaluateAll((elements) =>
        elements.map((element) => getComputedStyle(element).fill),
      ),
    )
    .toEqual([enabledFills[0], enabledFills[0]]);
});

test('does not start playback when Space is pressed inside the appearance dialog', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog.getByRole('button', { name: '適用' }).focus();
  await page.keyboard.press('Space');

  await expect(page.getByRole('button', { name: '再生' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});
