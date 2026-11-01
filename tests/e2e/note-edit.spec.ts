import { expect, test } from '@playwright/test';

test('moves, resizes, copies, and deletes piano-roll notes', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの座標を取得できません。');
  const y = row.y + row.height / 2;
  await page.mouse.click(roll.x + 60, y);
  const note = page.locator('.piano-note').first().locator('.piano-note-shape');
  await expect(note).toBeVisible();

  const initial = await note.boundingBox();
  if (initial === null) throw new Error('ノートの座標を取得できません。');
  await page.mouse.move(
    initial.x + initial.width / 2,
    initial.y + initial.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    initial.x + initial.width / 2 + 30,
    initial.y + initial.height / 2,
    { steps: 4 },
  );
  await page.mouse.up();
  const moved = await note.boundingBox();
  if (moved === null) throw new Error('移動後のノートがありません。');
  expect(moved.x - initial.x).toBeCloseTo(30, 0);

  const rightHandleX = moved.x + moved.width - 3;
  await page.mouse.move(rightHandleX, moved.y + moved.height / 2);
  await page.mouse.down();
  await page.mouse.move(rightHandleX + 30, moved.y + moved.height / 2, {
    steps: 4,
  });
  await page.mouse.up();
  const extended = await note.boundingBox();
  if (extended === null)
    throw new Error('右端リサイズ後のノートがありません。');
  expect(extended.width - moved.width).toBeCloseTo(30, 0);

  const leftHandleX = extended.x + 3;
  await page.mouse.move(leftHandleX, extended.y + extended.height / 2);
  await page.mouse.down();
  await page.mouse.move(leftHandleX + 30, extended.y + extended.height / 2, {
    steps: 4,
  });
  await page.mouse.up();
  const shortenedFromStart = await note.boundingBox();
  if (shortenedFromStart === null)
    throw new Error('左端リサイズ後のノートがありません。');
  expect(shortenedFromStart.x - extended.x).toBeCloseTo(30, 0);
  expect(shortenedFromStart.x + shortenedFromStart.width).toBeCloseTo(
    extended.x + extended.width,
    0,
  );

  await page.keyboard.down('Control');
  await page.mouse.move(
    shortenedFromStart.x + shortenedFromStart.width / 2,
    shortenedFromStart.y + shortenedFromStart.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    shortenedFromStart.x + shortenedFromStart.width / 2 + 30,
    shortenedFromStart.y + shortenedFromStart.height / 2,
    { steps: 4 },
  );
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect(page.locator('.piano-note')).toHaveCount(2);

  const duplicate = page
    .locator('.piano-note')
    .last()
    .locator('.piano-note-shape');
  const duplicateBounds = await duplicate.boundingBox();
  if (duplicateBounds === null) throw new Error('複製ノートがありません。');
  await page.mouse.dblclick(
    duplicateBounds.x + duplicateBounds.width / 2,
    duplicateBounds.y + duplicateBounds.height / 2,
  );
  await expect(page.locator('.piano-note')).toHaveCount(1);
});
