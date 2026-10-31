import { expect, test } from '@playwright/test';

test('plays notes with a moving playhead, stops by Space, and stops at the natural end', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();

  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-midi="60"]',
  );
  const bounds = await key.boundingBox();
  if (bounds === null) throw new Error('鍵盤の座標を取得できません。');
  const start = {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 300, start.y, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.piano-note[data-midi="60"]')).toHaveCount(1);

  const editHeadX = await page.locator('.edit-head-line').getAttribute('x1');
  const playButton = page.getByRole('button', { name: '再生' });
  await playButton.click();
  await expect(page.getByRole('button', { name: '停止' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeDisabled();
  const playHead = page.locator('.play-head-line');
  await expect(playHead).toHaveCount(1);
  const initialPlayHeadX = await playHead.getAttribute('x1');
  await expect
    .poll(async () => playHead.getAttribute('x1'), { timeout: 1_000 })
    .not.toBe(initialPlayHeadX);

  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: '再生' })).toBeVisible();
  await expect(playHead).toHaveCount(0);
  expect(await page.locator('.edit-head-line').getAttribute('x1')).toBe(
    editHeadX,
  );
  await expect(page.locator('.head-status output')).toHaveText('1.1.0');

  await page.getByRole('button', { name: '再生' }).click();
  await expect(page.getByRole('button', { name: '停止' })).toBeVisible();
  await page.keyboard.down('Space');
  await page.waitForTimeout(800);
  await expect(page.getByRole('button', { name: '再生' })).toBeVisible();
  await expect(playHead).toHaveCount(0);
  await page.keyboard.up('Space');
  await expect(page.getByRole('button', { name: '再生' })).toBeVisible();

  await page.getByRole('button', { name: '再生' }).click();
  await expect(page.getByRole('button', { name: '停止' })).toBeVisible();
  await expect(page.getByRole('button', { name: '再生' })).toBeVisible({
    timeout: 2_000,
  });
  await expect(playHead).toHaveCount(0);
  expect(await page.locator('.edit-head-line').getAttribute('x1')).toBe(
    editHeadX,
  );
});
