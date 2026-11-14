import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

type Point = Readonly<{ x: number; y: number }>;

async function centerOf(locator: Locator): Promise<Point> {
  const bounds = await locator.boundingBox();
  if (bounds === null) throw new Error('対象要素の座標を取得できません。');
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

async function clickCenter(page: Page, locator: Locator): Promise<void> {
  const point = await centerOf(locator);
  await page.mouse.click(point.x, point.y);
}

async function noteCount(page: Page): Promise<number> {
  return page.locator('.piano-note[data-note-id]').count();
}

async function editHeadX(page: Page): Promise<number> {
  return Number(
    await page.locator('.head-overlay .edit-head-line').getAttribute('x1'),
  );
}

async function ready(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();
}

function keyboardMidi(page: Page, midi: number): Locator {
  return page.locator(
    `[data-testid="keyboard-area"] .keyboard-key-center[data-midi="${midi}"]`,
  );
}

function tonnetzMidi(page: Page, midi: number): Locator {
  return page
    .locator(
      `[data-testid="tonnetz-area"] .tonnetz-node-base[data-midi="${midi}"]`,
    )
    .first();
}

test('keyboard input creates a note and highlights its pitch', async ({
  page,
}) => {
  await ready(page);

  await clickCenter(page, keyboardMidi(page, 60));

  await expect(page.locator('.piano-note[data-midi="60"]')).toHaveCount(1);
  await expect(
    page.locator(
      '[data-testid="keyboard-area"] [data-band-midi="60"][data-glow="selected"]',
    ),
  ).toBeVisible();
  await expect(
    page.locator('.tonnetz-node[data-glow="selected"][data-midi="60"]').first(),
  ).toBeVisible();
  await expect(page.locator('.head-status output')).toHaveText('1.1.0');
});

test('piano-roll click moves the edit head to the note and lights its pitch', async ({
  page,
}) => {
  await ready(page);
  const row = page.locator('.piano-row[data-midi="48"]');
  const rowBounds = await row.boundingBox();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (rowBounds === null || roll === null)
    throw new Error('ピアノロールのセル座標を取得できません。');

  await page.mouse.click(roll.x + 80, rowBounds.y + rowBounds.height / 2);

  const note = page.locator('.piano-note[data-midi="48"]');
  await expect(note).toHaveCount(1);
  await expect(page.locator('.head-status output')).toHaveText('1.1.480');
  await expect(
    page.locator(
      '[data-band-area="roll"][data-band-midi="48"][data-glow="selected"]',
    ),
  ).toBeVisible();
});

test('piano-roll click creates a note one selected quarter-note grid cell wide', async ({
  page,
}) => {
  await ready(page);
  await page.getByLabel('スナップ間隔').selectOption('1');

  const row = page.locator('.piano-row[data-midi="48"]');
  const rowBounds = await row.boundingBox();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (rowBounds === null || roll === null)
    throw new Error('ピアノロールのセル座標を取得できません。');
  const snapXs = await page
    .locator('.roll-grid-line--grid')
    .evaluateAll((lines) =>
      lines
        .map((line) => Number(line.getAttribute('x1')))
        .filter(Number.isFinite)
        .sort((left, right) => left - right),
    );
  const startX = snapXs.find((x) => x >= roll.x + 24);
  const nextX =
    startX === undefined ? undefined : snapXs.find((x) => x > startX);
  if (startX === undefined || nextX === undefined)
    throw new Error('ピアノロールのスナップセルを取得できません。');

  await page.mouse.click(startX + 1, rowBounds.y + rowBounds.height / 2);

  const shape = page.locator('.piano-note[data-midi="48"] .piano-note-shape');
  await expect(shape).toHaveCount(1);
  const width = Number(await shape.getAttribute('width'));
  expect(width).toBeCloseTo(nextX - startX, 5);
});

test('piano-roll drag ends on the grid line nearest the pointer', async ({
  page,
}) => {
  await ready(page);
  const firstRow = page.locator('.piano-row[data-midi="48"]');
  const secondRow = page.locator('.piano-row[data-midi="50"]');
  const firstBounds = await firstRow.boundingBox();
  const secondBounds = await secondRow.boundingBox();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const svg = await page.locator('.editor-svg').boundingBox();
  if (
    firstBounds === null ||
    secondBounds === null ||
    roll === null ||
    svg === null
  )
    throw new Error('ピアノロールの座標を取得できません。');
  const snapXs = await page
    .locator('.roll-grid-line--grid')
    .evaluateAll((lines) =>
      lines
        .map((line) => Number(line.getAttribute('x1')))
        .filter(Number.isFinite)
        .sort((left, right) => left - right),
    );
  const startX = snapXs.find(
    (x) => x >= roll.x - svg.x + 24 && x + 50 <= roll.x + roll.width - svg.x,
  );
  if (startX === undefined)
    throw new Error('ピアノロールの開始スナップ線を取得できません。');

  const firstY = firstBounds.y + firstBounds.height / 2;
  await page.mouse.move(svg.x + startX + 25, firstY);
  await page.mouse.down();
  await page.mouse.move(svg.x + startX + 50, firstY, { steps: 3 });
  await page.mouse.up();

  const firstShape = page.locator(
    '.piano-note[data-midi="48"] .piano-note-shape',
  );
  await expect(firstShape).toHaveCount(1);
  expect(Number(await firstShape.getAttribute('x'))).toBeCloseTo(startX, 5);
  expect(Number(await firstShape.getAttribute('width'))).toBeCloseTo(60, 5);

  const secondY = secondBounds.y + secondBounds.height / 2;
  await page.mouse.move(svg.x + startX + 25, secondY);
  await page.mouse.down();
  await page.mouse.move(svg.x + startX + 10, secondY, { steps: 3 });
  await page.mouse.up();

  const secondShape = page.locator(
    '.piano-note[data-midi="50"] .piano-note-shape',
  );
  await expect(secondShape).toHaveCount(1);
  expect(Number(await secondShape.getAttribute('x'))).toBeCloseTo(startX, 5);
  expect(Number(await secondShape.getAttribute('width'))).toBeCloseTo(30, 5);
});

test('changing the snap interval blurs its select so Space starts playback', async ({
  page,
}) => {
  await ready(page);
  await clickCenter(page, keyboardMidi(page, 60));

  const snapSelect = page.getByLabel('スナップ間隔');
  await snapSelect.selectOption('0.5');
  await expect(snapSelect).not.toBeFocused();
  await page.keyboard.press('Space');

  await expect(page.getByRole('button', { name: '停止' })).toBeVisible();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: '再生' })).toBeVisible();
});

test('swing slider keeps keyboard focus and blurs after pointer release', async ({
  page,
}) => {
  await ready(page);
  await page.getByLabel('グリッドの種類').selectOption('swing');

  const swing = page.getByRole('slider', { name: 'スウィング' });
  await swing.focus();
  await page.keyboard.press('ArrowRight');
  await expect(swing).toBeFocused();

  await swing.click({ position: { x: 1, y: 10 } });
  await expect(swing).not.toBeFocused();
});

test('swing presets snap a piano-roll note to the dotted rhythm', async ({
  page,
}) => {
  await ready(page);

  const gridKind = page.getByLabel('グリッドの種類');
  await expect(gridKind.locator('option')).toHaveText([
    '等間隔',
    '3連',
    'スウィング',
  ]);
  await expect(
    page.getByRole('option', { name: '付点', exact: true }),
  ).toHaveCount(0);
  await gridKind.selectOption('swing');

  const slider = page.getByRole('slider', { name: 'スウィング' });
  await expect(slider).toHaveAttribute('max', '100');
  const evenRhythm = page.getByRole('button', {
    name: 'スウィング 50%(等間隔と同じ)',
    exact: true,
  });
  await expect(evenRhythm).toHaveAttribute('title', '等間隔と同じ');
  await evenRhythm.click();
  await expect(page.locator('.swing-control output')).toHaveText('50%');
  await expect(evenRhythm).toHaveAttribute('aria-pressed', 'true');

  const tripletShuffle = page.getByRole('button', {
    name: 'スウィング 66.7%(3連のシャッフル)',
    exact: true,
  });
  await expect(tripletShuffle).toHaveAttribute('title', '3連のシャッフル');
  await tripletShuffle.click();
  await expect(page.locator('.swing-control output')).toHaveText('66.7%');
  await expect(tripletShuffle).toHaveAttribute('aria-pressed', 'true');

  const dottedRhythm = page.getByRole('button', {
    name: 'スウィング 75%(付点のリズム)',
    exact: true,
  });
  await expect(dottedRhythm).toHaveAttribute('title', '付点のリズム');
  await dottedRhythm.click();
  await expect(page.locator('.swing-control output')).toHaveText('75%');
  await expect(dottedRhythm).toHaveAttribute('aria-pressed', 'true');

  await page.getByLabel('スナップ間隔').selectOption('0.25');
  const row = page.locator('.piano-row[data-midi="48"]');
  const rowBounds = await row.boundingBox();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const svg = await page.locator('.editor-svg').boundingBox();
  if (rowBounds === null || roll === null || svg === null)
    throw new Error('ピアノロールのセル座標を取得できません。');
  const swingLineXs = await page
    .locator('.roll-grid-line--grid')
    .evaluateAll((lines) =>
      lines
        .map((line) => Number(line.getAttribute('x1')))
        .filter(Number.isFinite)
        .sort((left, right) => left - right),
    );
  const secondSwingLineX = swingLineXs.find((x) => x >= roll.x - svg.x + 24);
  if (secondSwingLineX === undefined)
    throw new Error('付点のリズムの裏線を取得できません。');

  await page.mouse.click(
    svg.x + secondSwingLineX + 1,
    rowBounds.y + rowBounds.height / 2,
  );

  await expect(page.locator('.piano-note[data-midi="48"]')).toHaveCount(1);
  await expect(page.locator('.head-status output')).toHaveText('1.1.360');
});

test('wraps toolbar groups without horizontal overflow at 1280 pixels', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await ready(page);

  const metrics = await page.locator('.toolbar').evaluate((element) => ({
    wrap: getComputedStyle(element).flexWrap,
    clientWidth: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(metrics.wrap).toBe('wrap');
  expect(metrics.scrollWidth).toBeLessThanOrEqual(metrics.clientWidth);
});

test('tonnetz drag previews outside its region and commits snapped length', async ({
  page,
}) => {
  await ready(page);
  const start = await centerOf(tonnetzMidi(page, 64));
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('ピアノロールの座標を取得できません。');
  const end = { x: roll.x + 12, y: roll.y - 8 };
  const dx = end.x - start.x;

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 6 });
  await expect(page.locator('.piano-preview')).toBeVisible();
  await expect(page.locator('.piano-preview-label')).toContainText('拍');
  await expect.poll(() => noteCount(page)).toBe(0);
  await page.screenshot({ path: 'test-results/t10-input.png' });

  await page.mouse.up();

  const note = page.locator('.piano-note[data-midi="64"]');
  await expect(note).toHaveCount(1);
  const expectedTicks = Math.max(240, Math.round(dx / 0.125 / 240) * 240);
  const shape = note.locator('.piano-note-shape');
  const width = await shape.getAttribute('width');
  if (width === null) throw new Error('確定したノートの長さを取得できません。');
  expect(Number(width)).toBeCloseTo(expectedTicks * 0.125, 5);
  await expect(page.locator('.piano-preview')).toHaveCount(0);
});

test('Escape cancels a preview without creating undo history', async ({
  page,
}) => {
  await ready(page);
  const start = await centerOf(tonnetzMidi(page, 64));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 80, start.y, { steps: 3 });
  await expect(page.locator('.piano-preview')).toBeVisible();
  await page.keyboard.press('Escape');

  await expect(page.locator('.piano-preview')).toHaveCount(0);
  await expect(page.locator('.piano-note[data-note-id]')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: '元に戻す', exact: true }),
  ).toBeDisabled();
  await page.mouse.up();
});

test('leftward drag at edit head zero does not create a note', async ({
  page,
}) => {
  await ready(page);
  const start = await centerOf(tonnetzMidi(page, 64));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x - 80, start.y, { steps: 3 });
  await expect(page.locator('.piano-preview--invalid')).toBeVisible();
  await page.mouse.up();

  await expect(page.locator('.piano-note[data-note-id]')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: '元に戻す', exact: true }),
  ).toBeDisabled();
});

test('the end-position setting moves the head and undo restores it', async ({
  page,
}) => {
  await ready(page);
  await clickCenter(page, keyboardMidi(page, 60));
  await expect(page.locator('.head-status output')).toHaveText('1.1.0');

  await page
    .getByRole('button', { name: '入力後の編集ヘッド: 始点に残す' })
    .click();
  await clickCenter(page, keyboardMidi(page, 64));
  await expect(page.locator('.head-status output')).toHaveText('1.1.240');
  await expect(page.locator('.piano-note[data-note-id]')).toHaveCount(2);

  await page.keyboard.press('Control+z');
  await expect(page.locator('.head-status output')).toHaveText('1.1.0');
  await expect(page.locator('.piano-note[data-note-id]')).toHaveCount(1);
});

test('keyboard left drags show a leftward ghost and create adjacent notes', async ({
  page,
}) => {
  await ready(page);
  await page
    .getByRole('button', { name: '入力後の編集ヘッド: 始点に残す' })
    .click();
  await clickCenter(page, keyboardMidi(page, 60));
  await clickCenter(page, keyboardMidi(page, 62));
  await expect(page.locator('.head-status output')).toHaveText('1.1.480');

  const firstStart = await centerOf(keyboardMidi(page, 64));
  const anchorX = Number(
    await page.locator('.head-overlay .edit-head-line').getAttribute('x1'),
  );
  await page.mouse.move(firstStart.x, firstStart.y);
  await page.mouse.down();
  await page.mouse.move(firstStart.x - 30, firstStart.y, { steps: 3 });
  await expect(page.locator('.piano-preview')).toBeVisible();
  await expect(page.locator('.piano-preview-label')).toContainText(
    '開始 1.1.240',
  );
  const firstPreview = page.locator('.piano-preview-shape');
  const firstPreviewX = Number(await firstPreview.getAttribute('x'));
  const firstPreviewWidth = Number(await firstPreview.getAttribute('width'));
  expect(firstPreviewX).toBeLessThan(anchorX);
  expect(firstPreviewX + firstPreviewWidth).toBeCloseTo(anchorX, 5);
  await page.mouse.up();
  await expect(page.locator('.head-status output')).toHaveText('1.1.240');

  const secondStart = await centerOf(keyboardMidi(page, 67));
  await page.mouse.move(secondStart.x, secondStart.y);
  await page.mouse.down();
  await page.mouse.move(secondStart.x - 30, secondStart.y, { steps: 3 });
  await expect(page.locator('.piano-preview-label')).toContainText(
    '開始 1.1.0',
  );
  await page.mouse.up();

  await expect(page.locator('.head-status output')).toHaveText('1.1.0');
  const earlier = page.locator('.piano-note[data-midi="67"] .piano-note-shape');
  const later = page.locator('.piano-note[data-midi="64"] .piano-note-shape');
  const earlierX = Number(await earlier.getAttribute('x'));
  const earlierWidth = Number(await earlier.getAttribute('width'));
  const laterX = Number(await later.getAttribute('x'));
  expect(earlierX + earlierWidth).toBeCloseTo(laterX, 5);
});

test('piano roll left drag uses the pressed cell start as note off and Escape restores the head', async ({
  page,
}) => {
  await ready(page);
  const row = page.locator('.piano-row[data-midi="48"]');
  const rowBounds = await row.boundingBox();
  const svg = await page.locator('.editor-svg').boundingBox();
  if (rowBounds === null || svg === null)
    throw new Error('ピアノロールのセル座標を取得できません。');
  const snapXs = await page
    .locator('.roll-grid-line--grid')
    .evaluateAll((lines) =>
      lines
        .map((line) => Number(line.getAttribute('x1')))
        .filter(Number.isFinite)
        .sort((left, right) => left - right),
    );
  const cellIndex = Math.min(3, snapXs.length - 2);
  const cellStart = snapXs[cellIndex];
  const nextCell = snapXs[cellIndex + 1];
  if (cellStart === undefined || nextCell === undefined)
    throw new Error('ピアノロールのスナップ線を取得できません。');
  const point = {
    x: svg.x + cellStart + (nextCell - cellStart) * 0.75,
    y: rowBounds.y + rowBounds.height / 2,
  };
  const initialHeadX = await editHeadX(page);

  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await expect.poll(() => editHeadX(page)).toBe(cellStart);
  await page.mouse.move(point.x - 30, point.y, { steps: 3 });
  await expect(page.locator('.piano-preview')).toBeVisible();
  await expect(page.locator('.piano-preview-label')).toContainText('開始');
  const preview = page.locator('.piano-preview-shape');
  const previewX = Number(await preview.getAttribute('x'));
  const previewWidth = Number(await preview.getAttribute('width'));
  expect(previewX + previewWidth).toBeCloseTo(cellStart, 5);
  await page.keyboard.press('Escape');
  await expect.poll(() => editHeadX(page)).toBe(initialHeadX);
  await expect(page.locator('.piano-preview')).toHaveCount(0);
  await page.mouse.up();

  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x - 30, point.y, { steps: 3 });
  await page.mouse.up();

  await expect(page.locator('.piano-note[data-midi="48"]')).toHaveCount(1);
  const shape = page.locator('.piano-note[data-midi="48"] .piano-note-shape');
  const noteX = Number(await shape.getAttribute('x'));
  const noteWidth = Number(await shape.getAttribute('width'));
  expect(noteX + noteWidth).toBeCloseTo(cellStart, 5);
});

test('drag-end keeps the head line on the note endpoint for direct and indirect input', async ({
  page,
}) => {
  await ready(page);
  await page
    .getByRole('button', { name: '入力後の編集ヘッド: 始点に残す' })
    .click();
  const row = page.locator('.piano-row[data-midi="48"]');
  const rowBounds = await row.boundingBox();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const svg = await page.locator('.editor-svg').boundingBox();
  if (rowBounds === null || roll === null || svg === null)
    throw new Error('ピアノロールのセル座標を取得できません。');
  const snapXs = await page
    .locator('.roll-grid-line--grid')
    .evaluateAll((lines) =>
      lines
        .map((line) => Number(line.getAttribute('x1')))
        .filter(Number.isFinite)
        .sort((left, right) => left - right),
    );
  const startX = snapXs.find((x) => x >= roll.x - svg.x + 24);
  if (startX === undefined)
    throw new Error('ピアノロールの開始スナップ線を取得できません。');
  const y = rowBounds.y + rowBounds.height / 2;

  await page.mouse.move(svg.x + startX, y);
  await page.mouse.down();
  await expect.poll(() => editHeadX(page)).toBe(startX);
  await page.mouse.move(svg.x + startX + 30, y, { steps: 3 });
  await expect.poll(() => editHeadX(page)).toBe(startX + 30);
  await page.mouse.up();

  const anchorX = await editHeadX(page);
  const keyboardPoint = await centerOf(keyboardMidi(page, 60));
  await page.mouse.move(keyboardPoint.x, keyboardPoint.y);
  await page.mouse.down();
  await page.mouse.move(keyboardPoint.x + 30, keyboardPoint.y, { steps: 3 });
  await expect.poll(() => editHeadX(page)).toBe(anchorX + 30);
  await page.mouse.up();
});

test('roll input, selection, deletion, undo and redo work from buttons and keys', async ({
  page,
}) => {
  await ready(page);
  const row = page.locator('.piano-row[data-midi="48"]');
  const rowBounds = await row.boundingBox();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (rowBounds === null || roll === null)
    throw new Error('ピアノロールのセル座標を取得できません。');
  await page.mouse.click(roll.x + 80, rowBounds.y + rowBounds.height / 2);

  const note = page.locator('.piano-note[data-midi="48"]');
  await expect(note).toHaveCount(1);
  await clickCenter(page, note.locator('.piano-note-shape'));
  await expect(note).toHaveAttribute('data-selected', 'true');
  await page.keyboard.press('Delete');
  await expect(note).toHaveCount(0);

  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(page.locator('.piano-note[data-midi="48"]')).toHaveCount(1);
  await page.getByRole('button', { name: 'やり直す' }).click();
  await expect(page.locator('.piano-note[data-midi="48"]')).toHaveCount(0);

  await page.keyboard.press('Control+z');
  await expect(page.locator('.piano-note[data-midi="48"]')).toHaveCount(1);
  await page.keyboard.press('Control+Shift+z');
  await expect(page.locator('.piano-note[data-midi="48"]')).toHaveCount(0);
});

test('repeating the same input creates no duplicate history entry', async ({
  page,
}) => {
  await ready(page);
  await clickCenter(page, keyboardMidi(page, 60));
  await clickCenter(page, keyboardMidi(page, 60));

  await expect(page.locator('.piano-note[data-midi="60"]')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.piano-note[data-note-id]')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: '元に戻す', exact: true }),
  ).toBeDisabled();
});

test('window blur cancels an active drag', async ({ page }) => {
  await ready(page);
  const start = await centerOf(tonnetzMidi(page, 64));

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 80, start.y, { steps: 3 });
  await expect(page.locator('.piano-preview')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));

  await expect(page.locator('.piano-preview')).toHaveCount(0);
  await expect(page.locator('.piano-note[data-note-id]')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: '元に戻す', exact: true }),
  ).toBeDisabled();
  await page.mouse.up();
});
