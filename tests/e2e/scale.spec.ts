import { expect, test } from '@playwright/test';
import {
  openTimelineDialogAt,
  openTimelineDialogAtHead,
} from './timeline-dialog';

function keyboardKey(page: import('@playwright/test').Page, midi: number) {
  return page.locator(`.keyboard-key[data-midi="${midi}"]`).first();
}

async function selectScaleAtHead(
  page: import('@playwright/test').Page,
  label: string,
): Promise<void> {
  const dialog = await openTimelineDialogAtHead(page, 'scale');
  await dialog.getByLabel('調', { exact: true }).selectOption({ label });
  if ((await dialog.getAttribute('aria-label'))?.includes('を追加'))
    await dialog.getByRole('button', { name: '追加' }).click();
  else await page.keyboard.press('Escape');
}

async function rightClickMark(
  page: import('@playwright/test').Page,
  selector: string,
): Promise<void> {
  const mark = page.locator(selector);
  const bounds = await mark.boundingBox();
  if (bounds === null) throw new Error('時間軸の印が見つかりません。');
  const lane = await mark.getAttribute('data-kind');
  if (lane !== 'tempo' && lane !== 'meter' && lane !== 'scale')
    throw new Error('時間軸の印の種類が不正です。');
  await openTimelineDialogAt(page, lane, bounds.x + bounds.width / 2);
}

test('edits the key signature from its lane and supports undo and redo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  await selectScaleAtHead(page, 'Gメジャー');
  await expect(keyboardKey(page, 65)).toHaveAttribute('data-in-scale', 'false');
  await expect(keyboardKey(page, 66)).toHaveAttribute('data-in-scale', 'true');
  await expect(
    page.locator(
      '[data-testid="time-axis-mark"][data-kind="scale"][data-tick="0"]',
    ),
  ).toHaveText('Gメジャー');

  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(keyboardKey(page, 65)).toHaveAttribute('data-in-scale', 'true');
  await expect(keyboardKey(page, 66)).toHaveAttribute('data-in-scale', 'false');
  await expect(
    page.locator('[data-testid="time-axis-mark"][data-kind="scale"]'),
  ).toHaveCount(0);

  await page.getByRole('button', { name: 'やり直す' }).click();
  await expect(
    page.locator(
      '[data-testid="time-axis-mark"][data-kind="scale"][data-tick="0"]',
    ),
  ).toHaveText('Gメジャー');
});

test('renders time-split roll backgrounds, display-tick Tonnetz rows, and matching preview labels', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 720 });
  await page.goto('/');
  await page.getByRole('button', { name: '次の小節へ' }).click();
  const scaleDialog = await openTimelineDialogAtHead(page, 'scale');
  await scaleDialog.getByLabel('調', { exact: true }).selectOption({
    label: 'Fメジャー',
  });
  await scaleDialog.getByRole('button', { name: '追加' }).click();

  const bSegments = page.locator('.piano-row-segment[data-midi="71"]');
  await expect(bSegments).toHaveCount(2);
  await expect(bSegments.nth(0)).toHaveAttribute('data-in-scale', 'true');
  await expect(bSegments.nth(1)).toHaveAttribute('data-in-scale', 'false');
  const fills = await bSegments.evaluateAll((elements) =>
    elements.map((element) => getComputedStyle(element).fill),
  );
  expect(fills[0]).not.toBe(fills[1]);
  const backgroundOpacities = await bSegments.evaluateAll((elements) =>
    elements.map((element) => Number(getComputedStyle(element).fillOpacity)),
  );
  expect(backgroundOpacities).toEqual([1, 1]);
  await expect(page.locator('.piano-row[data-midi="71"]')).toHaveCount(1);

  const tonnetzB = page.locator('.tonnetz-row[data-midi="71"]');
  await expect(tonnetzB).toHaveClass(/piano-row--dark/);
  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  await expect(tonnetzB).toHaveClass(/piano-row--light/);

  const cKey = page.locator(
    '.keyboard-key--white[data-midi="60"] .keyboard-key-center',
  );
  const keyBounds = await cKey.boundingBox();
  if (keyBounds === null) throw new Error('鍵盤の位置を取得できません。');
  await page.mouse.move(
    keyBounds.x + keyBounds.width / 2,
    keyBounds.y + keyBounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    keyBounds.x + keyBounds.width / 2 + 40,
    keyBounds.y + keyBounds.height / 2,
    { steps: 3 },
  );
  await expect(page.locator('.piano-preview')).toBeVisible();
  await expect(
    page.locator(
      '.pitch-band--keyboard[data-band-midi="60"][data-glow="preview"]',
    ),
  ).toBeVisible();
  const keyboardLabel = page.locator('.keyboard-key-label[data-midi="60"]');
  const tonnetzLabel = page
    .locator('.tonnetz-node[data-midi="60"] .tonnetz-node-label')
    .first();
  await expect(keyboardLabel).toBeVisible();
  await expect(tonnetzLabel).toBeVisible();
  await expect(keyboardLabel).toHaveCSS(
    'fill',
    await tonnetzLabel.evaluate((element) => getComputedStyle(element).fill),
  );
  await page.mouse.up();
});

test('deletes a tick-zero key point and undo restores it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const addScale = await openTimelineDialogAtHead(page, 'scale');
  await addScale.getByLabel('調', { exact: true }).selectOption({
    label: 'Gメジャー',
  });
  await addScale.getByRole('button', { name: '追加' }).click();
  await expect(
    page.locator(
      '[data-testid="time-axis-mark"][data-kind="scale"][data-tick="0"]',
    ),
  ).toHaveText('Gメジャー');
  const deletePoint = await openTimelineDialogAtHead(page, 'scale');
  await deletePoint.getByRole('button', { name: '削除' }).click();
  await expect(
    page.locator('[data-testid="time-axis-mark"][data-kind="scale"]'),
  ).toHaveCount(0);
  const resetScale = await openTimelineDialogAtHead(page, 'scale');
  await expect(
    resetScale.getByLabel('調', { exact: true }).locator('option:checked'),
  ).toHaveText('Cメジャー');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(
    page.locator(
      '[data-testid="time-axis-mark"][data-kind="scale"][data-tick="0"]',
    ),
  ).toHaveText('Gメジャー');
});

test('adds a key point at the head and edits that event without moving it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.getByRole('button', { name: '次の小節へ' }).click();
  await expect(page.locator('.head-status output')).toHaveText('2.1.0');

  const addScale = await openTimelineDialogAtHead(page, 'scale');
  await addScale.getByRole('button', { name: '追加' }).click();
  const point = page.locator(
    '[data-testid="time-axis-mark"][data-kind="scale"][data-tick="3840"]',
  );
  await expect(point).toHaveText('Cメジャー');
  await expect(
    page.getByRole('button', { name: '元に戻す', exact: true }),
  ).toBeEnabled();
  await expect.poll(() => page.title()).toContain('*');

  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  const bars = await page
    .locator('.time-axis-bar')
    .evaluateAll((elements) =>
      elements
        .map((element) => Number(element.getAttribute('x1')))
        .sort((left, right) => left - right),
    );
  const first = bars[0];
  const second = bars[1];
  if (first === undefined || second === undefined)
    throw new Error('小節線の位置を取得できません。');
  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (ruler === null) throw new Error('時間軸の位置を取得できません。');
  await page.mouse.click(
    first + (second - first) * 0.65,
    ruler.y + ruler.height / 2,
  );
  await expect(page.locator('.head-status output')).not.toHaveText('1.1.0');
  await page.getByRole('button', { name: '次の小節へ' }).click();
  await selectScaleAtHead(page, 'Dメジャー');
  await expect(
    page.locator(
      '[data-testid="time-axis-mark"][data-kind="scale"][data-tick="3840"]',
    ),
  ).toHaveText('Dメジャー');
});

test('blurring an unchanged meter value does not create an edit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const undo = page.getByRole('button', { name: '元に戻す', exact: true });
  const meterDialog = await openTimelineDialogAtHead(page, 'meter');
  const numerator = meterDialog.getByRole('spinbutton', { name: '拍子の分子' });
  await numerator.fill('4');
  await numerator.press('Tab');
  await expect(undo).toBeDisabled();
  await expect.poll(() => page.title()).not.toContain('*');
});

test('edits marked tempo and key points, deletes them, and adds at the exact head tick', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.getByRole('button', { name: '次の小節へ' }).click();
  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  const tempoDialog = await openTimelineDialogAtHead(page, 'tempo');
  const tempo = tempoDialog.getByRole('spinbutton', { name: 'テンポ' });
  await tempo.fill('90');
  await tempo.press('Enter');
  await expect(
    page.locator(
      '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="0"]',
    ),
  ).toHaveText('♩=90');
  await page.getByRole('button', { name: '次の小節へ' }).click();
  await rightClickMark(
    page,
    '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="0"]',
  );
  const tempoEdit = page.getByRole('dialog', {
    name: 'テンポの変化点（1.1.0）',
  });
  await expect(tempoEdit).toBeVisible();
  await tempoEdit.getByRole('button', { name: '削除' }).click();
  await expect(
    page.locator('[data-testid="time-axis-mark"][data-kind="tempo"]'),
  ).toHaveCount(0);
  const resetTempo = await openTimelineDialogAtHead(page, 'tempo');
  await expect(
    resetTempo.getByRole('spinbutton', { name: 'テンポ' }),
  ).toHaveValue('120');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  await selectScaleAtHead(page, 'Gメジャー');
  await expect(
    page.locator(
      '[data-testid="time-axis-mark"][data-kind="scale"][data-tick="0"]',
    ),
  ).toHaveText('Gメジャー');
  await rightClickMark(
    page,
    '[data-testid="time-axis-mark"][data-kind="scale"][data-tick="0"]',
  );
  const scaleEdit = page.getByRole('dialog', {
    name: '調の変化点（1.1.0）',
  });
  await expect(scaleEdit).toBeVisible();
  await scaleEdit.getByRole('button', { name: '削除' }).click();
  await expect(
    page.locator('[data-testid="time-axis-mark"][data-kind="scale"]'),
  ).toHaveCount(0);
  const resetScale = await openTimelineDialogAtHead(page, 'scale');
  await expect(
    resetScale.getByLabel('調', { exact: true }).locator('option:checked'),
  ).toHaveText('Cメジャー');
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  const bars = await page
    .locator('.time-axis-bar')
    .evaluateAll((elements) =>
      elements
        .map((element) => Number(element.getAttribute('x1')))
        .sort((left, right) => left - right),
    );
  const first = bars[0];
  const second = bars[1];
  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (first === undefined || second === undefined || ruler === null)
    throw new Error('時間軸の位置を取得できません。');
  await page.mouse.click(
    first + (second - first) * 0.65,
    ruler.y + ruler.height / 2,
  );
  const headLabel = page.locator('.head-status output');
  await expect(headLabel).not.toHaveText('1.1.0');
  const [bar, beat, subTick] = (await headLabel.innerText())
    .split('.')
    .map(Number);
  if (bar === undefined || beat === undefined || subTick === undefined)
    throw new Error('編集ヘッドの位置を取得できません。');
  const tick = (bar - 1) * 3840 + (beat - 1) * 960 + subTick;
  const addTempoAtHead = await openTimelineDialogAtHead(page, 'tempo');
  await addTempoAtHead.getByRole('button', { name: '追加' }).click();
  const addScaleAtHead = await openTimelineDialogAtHead(page, 'scale');
  await addScaleAtHead.getByRole('button', { name: '追加' }).click();
  const tempoPoint = page.locator(
    `[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="${tick}"]`,
  );
  const scalePoint = page.locator(
    `[data-testid="time-axis-mark"][data-kind="scale"][data-tick="${tick}"]`,
  );
  await expect(tempoPoint).toHaveText('♩=120');
  await expect(scalePoint).toHaveText('Cメジャー');
});

test('keeps a note whole while drawing and editing its scale-split segments', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 720 });
  await page.goto('/');
  await page.getByRole('button', { name: '次の小節へ' }).click();
  await selectScaleAtHead(page, 'Gメジャー');
  await page.getByRole('button', { name: '曲の先頭へ' }).click();

  const mark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="scale"][data-tick="3840"]',
  );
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

  const note = page.locator('.piano-note');
  await expect(note).toHaveCount(1);
  await expect(note.locator('.piano-note-segment')).toHaveCount(2);
  const noteId = await note.getAttribute('data-note-id');
  if (noteId === null) throw new Error('ノートIDを取得できません。');
  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  await expect(keyboardKey(page, 65)).toHaveAttribute('data-in-scale', 'true');
  await expect(keyboardKey(page, 66)).toHaveAttribute('data-in-scale', 'false');
  const fNode = page.locator('.tonnetz-node[data-midi="65"]').first();
  await expect(fNode).toHaveAttribute('data-in-scale', 'true');

  const shape = note.locator('.piano-note-shape');
  const initial = await shape.boundingBox();
  if (initial === null) throw new Error('ノートの位置を取得できません。');
  await page.mouse.move(
    initial.x + initial.width / 2,
    initial.y + initial.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    initial.x + initial.width / 2 + 40,
    initial.y + initial.height / 2,
    { steps: 3 },
  );
  await page.mouse.up();
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(note).toHaveAttribute('data-selected', 'true');

  const moved = await shape.boundingBox();
  if (moved === null) throw new Error('移動後のノートがありません。');
  expect(moved.x).toBeGreaterThan(initial.x);
  await page.mouse.move(moved.x + moved.width - 3, moved.y + moved.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    moved.x + moved.width + 120,
    moved.y + moved.height / 2,
    { steps: 3 },
  );
  await page.mouse.up();
  await expect(page.locator('.piano-note')).toHaveCount(1);
  const resized = await shape.boundingBox();
  if (resized === null) throw new Error('リサイズ後のノートがありません。');
  expect(resized.width).toBeGreaterThan(moved.width);
  await expect(page.locator('.piano-note')).toHaveAttribute(
    'data-note-id',
    noteId,
  );

  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  await page.getByRole('button', { name: '次の小節へ' }).click();
  await expect(keyboardKey(page, 65)).toHaveAttribute('data-in-scale', 'false');
  await expect(keyboardKey(page, 66)).toHaveAttribute('data-in-scale', 'true');
  await expect(fNode).toHaveAttribute('data-in-scale', 'false');
  await expect(page.locator('.piano-note')).toHaveCount(1);
});
