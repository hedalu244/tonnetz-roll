import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

type Bounds = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

async function boundsOf(locator: Locator): Promise<Bounds> {
  const bounds = await locator.boundingBox();
  if (bounds === null) throw new Error('対象要素の座標を取得できません。');
  return bounds;
}

async function noteBounds(page: Page, index: number): Promise<Bounds> {
  return boundsOf(
    page.locator('.piano-note').nth(index).locator('.piano-note-shape'),
  );
}

test('selects note ranges, extends selection, selects all, and deletes them together', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();

  const roll = await boundsOf(page.getByTestId('piano-roll-area'));
  const row = await boundsOf(page.locator('.piano-row[data-midi="48"]'));
  const y = row.y + row.height / 2;
  for (const offset of [45, 105, 165])
    await page.mouse.click(roll.x + offset, y);
  await expect(page.locator('.piano-note')).toHaveCount(3);

  const first = await noteBounds(page, 0);
  const second = await noteBounds(page, 1);
  await page.mouse.move(first.x - 3, first.y - 3);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(
    second.x + second.width + 3,
    second.y + second.height + 3,
    { steps: 4 },
  );
  await page.mouse.up({ button: 'right' });

  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    2,
  );
  await expect(page.locator('.piano-note').nth(2)).toHaveAttribute(
    'data-selected',
    'false',
  );

  const third = await noteBounds(page, 2);
  await page.keyboard.down('Control');
  await page.mouse.move(third.x - 3, third.y - 3);
  await page.mouse.down();
  await page.mouse.move(third.x + third.width + 3, third.y + third.height + 3, {
    steps: 4,
  });
  await page.mouse.up();
  await page.keyboard.up('Control');

  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    1,
  );
  const firstAfterRange = await noteBounds(page, 0);
  await page.keyboard.down('Shift');
  await page.mouse.click(
    firstAfterRange.x + firstAfterRange.width / 2,
    firstAfterRange.y + firstAfterRange.height / 2,
  );
  await page.keyboard.up('Shift');
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    2,
  );

  await page.keyboard.press('Control+a');
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    3,
  );
  await page.keyboard.press('Delete');
  await expect(page.locator('.piano-note')).toHaveCount(0);
});
