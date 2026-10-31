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

test('shows audition, seeks on the ruler, and highlights the note at playback start', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();

  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-midi="60"]',
  );
  const keyBounds = await key.boundingBox();
  if (keyBounds === null) throw new Error('鍵盤の座標を取得できません。');
  const keyPoint = {
    x: keyBounds.x + keyBounds.width / 2,
    y: keyBounds.y + keyBounds.height / 2,
  };
  await page.mouse.move(keyPoint.x, keyPoint.y);
  await page.mouse.down();
  await expect(
    page.locator(
      '[data-testid="keyboard-area"] .keyboard-key.scene-emphasis--audition[data-midi="60"]',
    ),
  ).toBeVisible();
  await page.mouse.up();

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (roll === null || row === null || ruler === null)
    throw new Error('シーク位置の座標を取得できません。');
  const notePoint = { x: roll.x + 80, y: row.y + row.height / 2 };
  await page.mouse.click(notePoint.x, notePoint.y);
  await expect(page.locator('.piano-note[data-midi="60"]')).toHaveCount(2);

  await page.mouse.click(roll.x + 60, ruler.y + ruler.height / 2);
  await expect(page.locator('.head-status output')).toHaveText('1.1.480');
  await page.getByRole('button', { name: '再生' }).click();
  await expect(page.getByRole('button', { name: '停止' })).toBeVisible();
  await expect(page.locator('.piano-note--active[data-midi="60"]')).toHaveCount(
    1,
  );
});
