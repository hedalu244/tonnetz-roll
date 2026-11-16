import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { openOperationSettings } from './operation-settings';
import { openAppearanceDialog, toggleViewMenuItem } from './toolbar';
import { readSavedSettings } from './saved-settings';
import {
  openTimelineDialogAt,
  openTimelineDialogAtHead,
  timelineLaneBounds,
} from './timeline-dialog';

type LaneName = 'tempo' | 'meter' | 'scale';

async function openLane(page: import('@playwright/test').Page, lane: LaneName) {
  return openTimelineDialogAtHead(page, lane);
}

async function lanePoint(
  page: import('@playwright/test').Page,
  lane: LaneName,
  fraction: number,
) {
  await expect(
    page.locator(`.time-axis-background[data-row="${lane}"]`),
  ).toBeVisible();
  const axis = await page
    .locator('.time-axis-background[data-row="bars"]')
    .boundingBox();
  const row = await timelineLaneBounds(page, lane);
  if (axis === null) throw new Error('時間軸レーンの座標を取得できません。');
  return { x: axis.x + axis.width * fraction, y: row.y + row.height / 2 };
}

async function timeAxisXAtTick(
  page: import('@playwright/test').Page,
  tick: number,
): Promise<number> {
  const bars = await page.locator('.time-axis-bar').evaluateAll((elements) =>
    elements
      .map((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.x + bounds.width / 2;
      })
      .sort((left, right) => left - right),
  );
  const first = bars[0];
  const second = bars[1];
  if (first === undefined || second === undefined)
    throw new Error('小節線からtickの座標を求められません。');
  return first + ((second - first) * tick) / 3840;
}

async function addPointAtHead(
  page: import('@playwright/test').Page,
  lane: LaneName,
): Promise<void> {
  const dialog = await openTimelineDialogAtHead(page, lane);
  await dialog.getByRole('button', { name: '追加' }).click();
}

async function clickRulerLabel(
  page: Page,
  label: Locator,
  modifiers: ('Shift' | 'Control' | 'Alt' | 'Meta')[] = [],
): Promise<void> {
  const bounds = await label.boundingBox();
  if (bounds === null) throw new Error('時間軸の値の座標がありません。');
  for (const modifier of modifiers) await page.keyboard.down(modifier);
  try {
    await page.mouse.click(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    );
  } finally {
    for (const modifier of [...modifiers].reverse())
      await page.keyboard.up(modifier);
  }
}

async function expectCursorAt(
  page: Page,
  point: Readonly<{ x: number; y: number }>,
  cursor: string,
): Promise<void> {
  await page.mouse.move(point.x, point.y);
  await expect
    .poll(() =>
      page.evaluate(({ x, y }) => {
        const element = document.elementFromPoint(x, y);
        return element === null ? null : getComputedStyle(element).cursor;
      }, point),
    )
    .toBe(cursor);
}

test('renders tempo, meter and scale marks on aligned separate lanes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const tempoDialog = await openLane(page, 'tempo');
  const tempo = tempoDialog.getByRole('spinbutton', { name: 'テンポ' });
  await tempo.fill('90');
  await tempo.press('Enter');
  const meterDialog = await openLane(page, 'meter');
  const numerator = meterDialog.getByRole('spinbutton', {
    name: '拍子の分子',
  });
  await numerator.fill('3');
  await numerator.press('Enter');
  const scaleDialog = await openLane(page, 'scale');
  await scaleDialog.getByLabel('調', { exact: true }).selectOption({
    label: 'Gメジャー',
  });
  await scaleDialog.getByRole('button', { name: '追加' }).click();

  const marks = [
    page.locator('[data-testid="time-axis-mark"][data-kind="tempo"]'),
    page.locator('[data-testid="time-axis-mark"][data-kind="meter"]'),
    page.locator('[data-testid="time-axis-mark"][data-kind="scale"]'),
  ];
  await expect(marks[0]!).toHaveText('♩=90');
  await expect(marks[1]!).toHaveText('3/4');
  await expect(marks[2]!).toHaveText('Gメジャー');
  const rulerColors = await page
    .getByTestId('time-axis-area')
    .evaluate((area) => {
      const mark = area.querySelector('.time-axis-mark');
      const label = area.querySelector('.time-axis-label');
      const markLine = area.querySelector('.time-axis-mark-line');
      const barLine = area.querySelector('.time-axis-bar');
      const editHeadLine = area.querySelector('.edit-head-line');
      if (
        mark === null ||
        label === null ||
        markLine === null ||
        barLine === null ||
        editHeadLine === null
      )
        return null;
      return {
        markText: getComputedStyle(mark).fill,
        regularText: getComputedStyle(label).fill,
        markLine: getComputedStyle(markLine).stroke,
        markOpacity: getComputedStyle(markLine).strokeOpacity,
        barLine: getComputedStyle(barLine).stroke,
        headLine: getComputedStyle(editHeadLine).stroke,
      };
    });
  expect(rulerColors).not.toBeNull();
  if (rulerColors === null) throw new Error('譎る俣霆ｸの色を取得できません。');
  expect(rulerColors.markText).toBe(rulerColors.regularText);
  expect(rulerColors.markLine).not.toBe(rulerColors.barLine);
  expect(Number(rulerColors.markOpacity)).toBeLessThan(1);
  expect(rulerColors.markLine).not.toBe(rulerColors.headLine);
  const positions = await Promise.all(
    marks.map((mark) =>
      mark.evaluate((element) => {
        const rect = element.getBoundingClientRect();
        return { x: rect.x, y: rect.y };
      }),
    ),
  );
  expect(new Set(positions.map(({ y }) => y)).size).toBe(3);
  expect(positions[0]!.x).toBeCloseTo(positions[1]!.x, 0);
  expect(positions[1]!.x).toBeCloseTo(positions[2]!.x, 0);

  const tempoMark = await marks[0]!.boundingBox();
  const barNumber = await page
    .locator('.time-axis-label')
    .first()
    .boundingBox();
  if (tempoMark === null || barNumber === null)
    throw new Error('レーンの印または小節番号の座標がありません。');
  expect(tempoMark.y).toBeLessThan(barNumber.y);

  const barRowBounds = await page
    .getByTestId('time-axis-area')
    .locator('.time-axis-background')
    .last()
    .boundingBox();
  const tonnetzMinimize = await page
    .getByRole('button', { name: 'トネッツ図を最小化' })
    .boundingBox();
  if (barRowBounds === null || tonnetzMinimize === null)
    throw new Error('小節行またはトネッツ図の見出しの座標がありません。');
  expect(
    Math.abs(
      barRowBounds.y +
        barRowBounds.height -
        (tonnetzMinimize.y + tonnetzMinimize.height),
    ),
  ).toBeLessThanOrEqual(1);
});

test('select all and delete leave a hidden timeline lane unchanged', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await addPointAtHead(page, 'tempo');
  await addPointAtHead(page, 'meter');
  const tempoMark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"]',
  );
  const meterMark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="meter"]',
  );
  await expect(tempoMark).toHaveCount(1);
  await expect(meterMark).toHaveCount(1);

  await toggleViewMenuItem(page, 'テンポのレーン');
  await expect(
    page.locator('.time-axis-background[data-row="tempo"]'),
  ).toHaveCount(0);
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('ピアノロールの座標がありません。');
  await page.mouse.click(roll.x + roll.width / 2, roll.y + roll.height / 2, {
    button: 'right',
  });
  await page
    .getByRole('menu', { name: '編集メニュー' })
    .getByRole('menuitem', { name: 'すべて選択' })
    .click();
  await expect(meterMark).toHaveCount(1);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect(meterMark).toHaveCount(0);

  await toggleViewMenuItem(page, 'テンポのレーン');
  await expect(tempoMark).toHaveCount(1);
  await expect(meterMark).toHaveCount(0);
});

test('deletes a selected timeline point from the piano roll context menu', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await addPointAtHead(page, 'tempo');
  const mark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"]',
  );
  await expect(mark).toHaveCount(1);
  await clickRulerLabel(page, mark);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('ピアノロールの座標がありません。');
  await page.mouse.click(roll.x + roll.width / 2, roll.y + roll.height / 2, {
    button: 'right',
  });
  const menu = page.getByRole('menu', { name: '編集メニュー' });
  const deleteItem = menu.getByRole('menuitem', { name: '削除' });
  await expect(deleteItem).toBeEnabled();
  await deleteItem.click();
  await expect(mark).toHaveCount(0);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(0);
});

test('draws a draggable-looking edit head handle on the bar row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const rollHead = page.locator('.head-overlay .edit-head-line');
  const handle = page.getByTestId('edit-head-handle');
  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  const barRow = await page
    .getByTestId('time-axis-area')
    .locator('.time-axis-background')
    .last()
    .boundingBox();
  if (ruler === null || barRow === null)
    throw new Error('時間軸の座標がありません。');

  const handleX = async () => {
    const points = await handle.getAttribute('points');
    if (points === null) throw new Error('編集ヘッドのつまみがありません。');
    return Number(points.split(' ')[2]?.split(',')[0]);
  };
  const initialHeadX = Number(await rollHead.getAttribute('x1'));
  expect(await handleX()).toBeCloseTo(initialHeadX, 5);

  await page.mouse.click(
    ruler.x + ruler.width * 0.6,
    barRow.y + barRow.height / 2,
  );
  await expect
    .poll(async () => Number(await rollHead.getAttribute('x1')))
    .not.toBe(initialHeadX);
  expect(await handleX()).toBeCloseTo(
    Number(await rollHead.getAttribute('x1')),
    5,
  );
});

test('moves a tempo point with a left drag, shows its preview, and undoes it', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const dialog = await openTimelineDialogAtHead(page, 'tempo');
  await dialog.getByRole('spinbutton', { name: 'テンポ' }).fill('100');
  await dialog.getByRole('button', { name: '追加' }).click();

  const initial = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="0"]',
  );
  await expect(initial).toHaveText('♩=100');
  const bounds = await initial.boundingBox();
  const bars = await page
    .locator('.time-axis-bar')
    .evaluateAll((elements) =>
      elements
        .map((element) => element.getBoundingClientRect().x)
        .sort((left, right) => left - right),
    );
  const firstBar = bars[0];
  const secondBar = bars[1];
  if (bounds === null || firstBar === undefined || secondBar === undefined)
    throw new Error('テンポの印または小節線の座標がありません。');
  const deltaX = secondBar - firstBar;
  const start = {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + deltaX, start.y, { steps: 5 });

  const preview = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"]',
  );
  await expect(preview).toHaveCount(1);
  await expect(preview).toHaveAttribute('data-tick', '3840');
  await expect(preview).toHaveText('♩=100');
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/tempo-drag-preview.png' });
  await page.mouse.up();
  await expect(preview).toHaveText('♩=100');
  await page.screenshot({ path: 'test-results/tempo-drag-committed.png' });

  await page.keyboard.press('Control+z');
  await expect(initial).toHaveText('♩=100');
  await expect(preview).toHaveAttribute('data-tick', '0');
});

test('shows move, timeline and loop-edge cursors on the time axis', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const dialog = await openTimelineDialogAtHead(page, 'tempo');
  await dialog.getByRole('spinbutton', { name: 'テンポ' }).fill('100');
  await dialog.getByRole('button', { name: '追加' }).click();

  const mark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="0"]',
  );
  const markBounds = await mark.boundingBox();
  if (markBounds === null) throw new Error('テンポの印が見つかりません。');
  await expectCursorAt(
    page,
    {
      x: markBounds.x + markBounds.width / 2,
      y: markBounds.y + markBounds.height / 2,
    },
    'move',
  );

  await expectCursorAt(page, await lanePoint(page, 'tempo', 0.75), 'ew-resize');

  const bars = await page
    .locator('.time-axis-background[data-row="bars"]')
    .boundingBox();
  if (bars === null) throw new Error('小節行が見つかりません。');
  const start = { x: bars.x + bars.width * 0.2, y: bars.y + bars.height / 2 };
  const end = { x: bars.x + bars.width * 0.4, y: start.y };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  await expect(page.getByTestId('loop-range')).toBeVisible();

  const loopEndBounds = await page.getByTestId('loop-range-end').boundingBox();
  if (loopEndBounds === null) throw new Error('ループの端が見つかりません。');
  await expectCursorAt(
    page,
    {
      x: loopEndBounds.x + loopEndBounds.width / 2,
      y: bars.y + bars.height / 2,
    },
    'col-resize',
  );
});

test('moves selected notes and tempo and meter points together and redraws bars in the new meter', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const tempoDialog = await openTimelineDialogAtHead(page, 'tempo');
  await tempoDialog.getByRole('spinbutton', { name: 'テンポ' }).fill('100');
  await tempoDialog.getByRole('button', { name: '追加' }).click();
  const meterDialog = await openTimelineDialogAt(
    page,
    'meter',
    await timeAxisXAtTick(page, 960),
  );
  await meterDialog.getByRole('spinbutton', { name: '拍子の分子' }).fill('3');
  await meterDialog.getByRole('button', { name: '追加' }).click();

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ノートを追加する座標がありません。');
  const noteY = row.y + row.height / 2;
  for (const offset of [45, 105])
    await page.mouse.click(roll.x + offset, noteY);
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await page.keyboard.press('Control+a');
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    2,
  );
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(2);

  const marks = {
    tempo: page.locator(
      '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="0"]',
    ),
    meter: page.locator(
      '[data-testid="time-axis-mark"][data-kind="meter"][data-tick="960"]',
    ),
  };
  await expect(marks.tempo).toHaveText('♩=100');
  await expect(marks.meter).toHaveText('3/4');
  const barLinesBefore = await page
    .locator('.time-axis-bar')
    .evaluateAll((elements) =>
      elements
        .map((element) => element.getBoundingClientRect().x)
        .sort((left, right) => left - right),
    );
  const firstBar = barLinesBefore[0];
  const secondBar = barLinesBefore[1];
  if (firstBar === undefined || secondBar === undefined)
    throw new Error('拍子に沿った小節線がありません。');
  const fourFourBar = secondBar - firstBar;
  const deltaX = fourFourBar / 4;
  const firstNote = await page
    .locator('.piano-note .piano-note-shape')
    .first()
    .boundingBox();
  if (firstNote === null) throw new Error('移動するノートがありません。');
  const start = {
    x: firstNote.x + firstNote.width / 2,
    y: firstNote.y + firstNote.height / 2,
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + deltaX, start.y, { steps: 4 });
  await expect(
    page.locator(
      '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="240"]',
    ),
  ).toHaveText('♩=100');
  await expect(
    page.locator(
      '[data-testid="time-axis-mark"][data-kind="meter"][data-tick="1200"]',
    ),
  ).toHaveText('3/4');
  await page.mouse.up();
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    2,
  );
  await expect(
    page.locator(
      '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="240"]',
    ),
  ).toHaveText('♩=100');
  await expect(
    page.locator(
      '[data-testid="time-axis-mark"][data-kind="meter"][data-tick="1200"]',
    ),
  ).toHaveText('3/4');

  const barXsAfter = await page
    .locator('.time-axis-bar')
    .evaluateAll((elements) =>
      elements.map((element) => element.getBoundingClientRect().x),
    );
  const expectedThirdBar = firstBar + (fourFourBar * 4080) / 960;
  expect(barXsAfter.some((x) => Math.abs(x - expectedThirdBar) < 1)).toBe(true);
});

test('selects a carried tempo without seeking after scrolling past its event', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const tempoDialog = await openLane(page, 'tempo');
  const tempo = tempoDialog.getByRole('spinbutton', { name: 'テンポ' });
  await tempo.fill('90');
  await tempo.press('Enter');
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  const scrollbar = page.getByRole('scrollbar', { name: '時間のスクロール' });
  const scrollbarBounds = await scrollbar.boundingBox();
  if (scrollbarBounds === null)
    throw new Error('時間スクロールバーの座標がありません。');
  await page.mouse.click(
    scrollbarBounds.x + scrollbarBounds.width - 2,
    scrollbarBounds.y + scrollbarBounds.height / 2,
  );
  await expect
    .poll(async () => Number(await scrollbar.getAttribute('aria-valuenow')))
    .toBeGreaterThan(0);

  const carried = page.locator(
    '[data-testid="time-axis-carried"][data-kind="tempo"]',
  );
  await expect(carried).toHaveText('♩=90');
  await expect(carried).toHaveAttribute('data-tick', '0');
  await expect(
    carried.locator('xpath=..').locator('.time-axis-mark-selection'),
  ).toHaveCount(1);
  await clickRulerLabel(page, carried);
  await expect(page.locator('.head-status output')).toHaveText('1.1.0');
  await expect(
    carried.locator('xpath=..').locator('.time-axis-mark-selection'),
  ).toHaveCount(1);
});

test('selects timeline marks, deletes them together, and restores them with undo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const point = await lanePoint(page, 'tempo', 0.24);
  const headStatus = page.locator('.head-status output');
  const tempoDialog = await openTimelineDialogAt(page, 'tempo', point.x);
  await tempoDialog.getByRole('button', { name: '追加' }).click();
  const meterDialog = await openTimelineDialogAt(page, 'meter', point.x);
  await meterDialog.getByRole('button', { name: '追加' }).click();

  const tempoMark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"]',
  );
  const meterMark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="meter"]',
  );
  await expect(tempoMark).toHaveCount(1);
  await expect(meterMark).toHaveCount(1);
  await page.keyboard.press('Escape');
  await clickRulerLabel(page, tempoMark);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  await clickRulerLabel(page, meterMark, ['Shift']);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(2);
  await expect(page.locator('.time-axis-mark-selection')).toHaveCount(2);
  await page.keyboard.press('Delete');
  await expect(tempoMark).toHaveCount(0);
  await expect(meterMark).toHaveCount(0);
  await expect(page.locator('.time-axis-mark-selection')).toHaveCount(0);
  await expect(headStatus).toHaveText('1.2.0');

  await page.keyboard.press('Control+z');
  await expect(tempoMark).toHaveCount(1);
  await expect(meterMark).toHaveCount(1);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(2);

  await clickRulerLabel(page, tempoMark);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの入力位置がありません。');
  await page.mouse.click(roll.x + roll.width * 0.35, row.y + row.height / 2);
  const note = page.locator('.piano-note-shape').first();
  await expect(note).toHaveCount(1);
  const noteBounds = await note.boundingBox();
  if (noteBounds === null)
    throw new Error('入力したノートの座標がありません。');
  await page.mouse.click(
    noteBounds.x + noteBounds.width / 2,
    noteBounds.y + noteBounds.height / 2,
  );
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(0);
  await clickRulerLabel(page, tempoMark);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(0);
  await expect(page.locator('.time-axis-mark-selection')).toHaveCount(0);
});

test('time-range selects notes and timeline points together during the drag and restores them with undo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(page.locator('.head-status output')).toHaveText('1.1.0');
  const tempoX = await timeAxisXAtTick(page, 1200);
  const meterX = await timeAxisXAtTick(page, 3000);
  await (
    await openTimelineDialogAt(page, 'tempo', tempoX)
  )
    .getByRole('button', { name: '追加' })
    .click();
  await (
    await openTimelineDialogAt(page, 'meter', meterX)
  )
    .getByRole('button', { name: '追加' })
    .click();

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const firstRow = await page
    .locator('.piano-row[data-midi="48"]')
    .boundingBox();
  const secondRow = await page
    .locator('.piano-row[data-midi="52"]')
    .boundingBox();
  if (roll === null || firstRow === null || secondRow === null)
    throw new Error('ノートの入力位置がありません。');
  await page.mouse.click(
    await timeAxisXAtTick(page, 960),
    firstRow.y + firstRow.height / 2,
  );
  await page.mouse.click(
    await timeAxisXAtTick(page, 3200),
    secondRow.y + secondRow.height / 2,
  );
  await expect(page.locator('.piano-note')).toHaveCount(2);

  const tempoMark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"]',
  );
  const meterMark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="meter"]',
  );
  await expect(tempoMark).toHaveCount(1);
  await expect(meterMark).toHaveCount(1);
  await page.keyboard.down('Control');
  await page.mouse.move(
    await timeAxisXAtTick(page, 900),
    (await timelineLaneBounds(page, 'tempo')).y + 10,
  );
  await page.mouse.down();
  await page.mouse.move(
    await timeAxisXAtTick(page, 1800),
    (await timelineLaneBounds(page, 'tempo')).y + 10,
    { steps: 4 },
  );
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    1,
  );
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  await expect(page.locator('.piano-note[data-midi="52"]')).toHaveAttribute(
    'data-selected',
    'false',
  );
  await expect(
    meterMark.locator('xpath=..').locator('.time-axis-mark-line--selected'),
  ).toHaveCount(0);
  await page.mouse.up();
  await page.keyboard.up('Control');

  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    1,
  );
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  await page.keyboard.press('Delete');
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(tempoMark).toHaveCount(0);
  await expect(meterMark).toHaveCount(1);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(0);

  await page.keyboard.press('Control+z');
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    1,
  );
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  await expect(tempoMark).toHaveCount(1);
  await expect(meterMark).toHaveCount(1);
});

test('adds a tempo point with a lane right-click, Enter, and one undo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const point = await lanePoint(page, 'tempo', 0.2);
  const headBefore = await page.locator('.head-status output').innerText();
  const dialog = await openTimelineDialogAt(page, 'tempo', point.x);

  await expect(dialog).toHaveAttribute('open', '');
  await expect(dialog.locator('h2')).toHaveText('テンポの変化点を追加');
  const pending = page.locator('.time-axis-pending-line');
  await expect(pending).toHaveCount(1);
  const pendingBounds = await pending.boundingBox();
  if (pendingBounds === null) throw new Error('追加位置の縦線がありません。');
  const dialogBounds = await dialog.boundingBox();
  const viewport = page.viewportSize();
  if (dialogBounds === null) throw new Error('ダイアログの座標がありません。');
  if (viewport === null) throw new Error('表示領域の大きさがありません。');
  expect(
    Math.abs(dialogBounds.x + dialogBounds.width / 2 - viewport.width / 2),
  ).toBeLessThanOrEqual(5);
  expect(
    Math.abs(dialogBounds.y + dialogBounds.height / 2 - viewport.height / 2),
  ).toBeLessThanOrEqual(5);
  await expect
    .poll(() => dialog.evaluate((element) => element.matches(':modal')))
    .toBe(true);
  await expect(page.locator('.head-status output')).toHaveText('1.1.0');
  const tempo = dialog.getByRole('spinbutton', { name: 'テンポ' });
  await tempo.fill('100');
  await tempo.press('Enter');

  const mark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"]',
  );
  await expect(mark).toHaveText('♩=100');
  await expect(page.locator('.head-status output')).toHaveText('1.2.0');
  await expect(page.locator('.time-axis-pending-line')).toHaveCount(0);
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(mark).toHaveCount(0);
  await expect(page.locator('.head-status output')).toHaveText(headBefore);
});

test('edits a meter mark from its lane and deletes it', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const point = await lanePoint(page, 'meter', 0.16);
  const addDialog = await openTimelineDialogAt(page, 'meter', point.x);
  await addDialog.getByRole('spinbutton', { name: '拍子の分子' }).fill('3');
  await addDialog
    .getByRole('spinbutton', { name: '拍子の分子' })
    .press('Enter');

  const mark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="meter"]',
  );
  await expect(mark).toHaveText('3/4');
  const bounds = await mark.boundingBox();
  if (bounds === null) throw new Error('拍子の印が見つかりません。');
  const editDialog = await openTimelineDialogAt(
    page,
    'meter',
    bounds.x + bounds.width / 2,
  );
  await expect(editDialog).toHaveAttribute('aria-label', /拍子の変化点（/);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  await expect(page.locator('.time-axis-pending-line')).toHaveCount(0);
  await editDialog.getByLabel('拍子の分母').selectOption('8');
  await expect(mark).toHaveText('3/8');
  await editDialog.getByRole('button', { name: '削除' }).click();
  await expect(mark).toHaveCount(0);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(0);
});

test('keeps the delete row of the change dialog apart from the value row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  for (const lane of ['tempo', 'meter', 'scale'] as const) {
    await addPointAtHead(page, lane);
    const mark = page.locator(
      `[data-testid="time-axis-mark"][data-kind="${lane}"]`,
    );
    await expect(mark).toHaveCount(1);
    const bounds = await mark.boundingBox();
    if (bounds === null) throw new Error('変化点の印が見つかりません。');
    const dialog = await openTimelineDialogAt(
      page,
      lane,
      bounds.x + bounds.width / 2,
    );
    const spacing = await dialog.evaluate((element) => {
      const fields = element.querySelector('.timeline-point-fields');
      const actions = element.querySelector('.timeline-point-dialog-actions');
      if (fields === null || actions === null)
        throw new Error('入力行または削除行が見つかりません。');
      return {
        distance:
          actions.getBoundingClientRect().top -
          fields.getBoundingClientRect().bottom,
        rowGap: Number.parseFloat(getComputedStyle(element).rowGap),
      };
    });
    expect(Math.abs(spacing.distance - spacing.rowGap)).toBeLessThanOrEqual(
      0.5,
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  }
});

test('has no lane headings when the Tonnetz and keyboard are hidden', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  for (const label of ['テンポ', '拍子', '調']) {
    await expect(
      page.getByRole('button', { name: label, exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByTestId('time-axis-area').getByText(label, { exact: true }),
    ).toHaveCount(0);
  }
  await expect(page.locator('.ruler-lane-header')).toHaveCount(0);
  await toggleViewMenuItem(page, 'トネッツ図');
  await toggleViewMenuItem(page, '鍵盤');
  for (const row of ['tempo', 'meter', 'scale', 'bars']) {
    const bounds = await page
      .locator(`.time-axis-background[data-row="${row}"]`)
      .boundingBox();
    if (bounds === null) throw new Error(`${row}行がありません。`);
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.width).toBeGreaterThan(0);
  }
  for (const label of ['テンポ', '拍子', '調']) {
    await expect(
      page.getByRole('button', { name: label, exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByTestId('time-axis-area').getByText(label, { exact: true }),
    ).toHaveCount(0);
  }
});

test('moves the head for additions and snaps it after editing an off-grid mark', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const headStatus = page.locator('.head-status output');
  await expect(headStatus).toHaveText('1.1.0');
  const snap = page.getByRole('button', { name: 'スナップ', exact: true });
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  const x = await timeAxisXAtTick(page, 850);

  const snappedDialog = await openTimelineDialogAt(page, 'tempo', x);
  await expect(snappedDialog.locator('h2')).toHaveText('テンポの変化点を追加');
  await snappedDialog.getByRole('button', { name: '追加' }).click();
  const snappedMark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="960"]',
  );
  await expect(snappedMark).toHaveCount(1);
  await expect(headStatus).toHaveText('1.2.0');
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(snappedMark).toHaveCount(0);

  await snap.click();
  await expect(snap).toHaveAttribute('aria-pressed', 'false');
  const unsnappedDialog = await openTimelineDialogAt(page, 'tempo', x);
  await expect(unsnappedDialog.locator('h2')).toHaveText(
    'テンポの変化点を追加',
  );
  await unsnappedDialog.getByRole('spinbutton', { name: 'テンポ' }).fill('110');
  await unsnappedDialog.getByRole('button', { name: '追加' }).click();
  const mark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="850"]',
  );
  await expect(mark).toHaveText('♩=110');
  await expect(headStatus).toHaveText('1.1.850');

  await snap.click();
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  const editDialog = await openTimelineDialogAt(
    page,
    'tempo',
    await timeAxisXAtTick(page, 850),
  );
  await expect(editDialog).toHaveAttribute(
    'aria-label',
    /テンポの変化点（1\.1\./,
  );
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  await editDialog.getByRole('spinbutton', { name: 'テンポ' }).fill('100');
  await editDialog.getByRole('spinbutton', { name: 'テンポ' }).press('Tab');
  await expect(mark).toHaveText('♩=100');
  await expect(headStatus).toHaveText('1.2.0');
  await editDialog.getByRole('button', { name: '削除' }).click();
  await expect(mark).toHaveCount(0);
  await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(0);
  await expect(headStatus).toHaveText('1.2.0');
});

test('selection leaves the head alone and edits use the configured head-after-edit policy', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const headStatus = page.locator('.head-status output');
  const snap = page.getByRole('button', { name: 'スナップ', exact: true });
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await snap.click();
  await expect(snap).toHaveAttribute('aria-pressed', 'false');
  const pointX = await timeAxisXAtTick(page, 850);
  const dialog = await openTimelineDialogAt(page, 'tempo', pointX);
  await expect(dialog.locator('h2')).toHaveText('テンポの変化点を追加');
  await expect(headStatus).toHaveText('1.1.0');
  await dialog.getByRole('button', { name: '追加' }).click();
  const mark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="850"]',
  );
  await expect(mark).toHaveCount(1);
  await expect(headStatus).toHaveText('1.1.850');

  await page.getByRole('button', { name: '曲の先頭へ', exact: true }).click();
  await expect(headStatus).toHaveText('1.1.0');
  await clickRulerLabel(page, mark);
  await expect(headStatus).toHaveText('1.1.0');
  await snap.click();
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  const editDialog = await openTimelineDialogAt(
    page,
    'tempo',
    await timeAxisXAtTick(page, 850),
  );
  await expect(headStatus).toHaveText('1.1.0');
  await editDialog.getByRole('spinbutton', { name: 'テンポ' }).fill('100');
  await editDialog.getByRole('spinbutton', { name: 'テンポ' }).press('Tab');
  await expect(mark).toHaveText('♩=100');
  await expect(headStatus).toHaveText('1.2.0');

  const positionSettings = await openOperationSettings(page, '編集動作');
  await positionSettings
    .getByLabel('既にあるノートや変化点を編集した後の編集ヘッド', {
      exact: true,
    })
    .selectOption('position');
  await expect
    .poll(
      async () => (await readSavedSettings(page))?.mouse?.editing.headAfterEdit,
    )
    .toBe('position');
  await positionSettings.getByRole('button', { name: '閉じる' }).click();
  await page.getByRole('button', { name: '曲の先頭へ', exact: true }).click();
  await expect(headStatus).toHaveText('1.1.0');
  const positionDialog = await openTimelineDialogAt(
    page,
    'tempo',
    await timeAxisXAtTick(page, 850),
  );
  await positionDialog.getByRole('spinbutton', { name: 'テンポ' }).fill('90');
  await positionDialog.getByRole('spinbutton', { name: 'テンポ' }).press('Tab');
  await expect(mark).toHaveText('♩=90');
  await expect(headStatus).toHaveText('1.1.850');

  const preserveSettings = await openOperationSettings(page, '編集動作');
  await preserveSettings
    .getByLabel('既にあるノートや変化点を編集した後の編集ヘッド', {
      exact: true,
    })
    .selectOption('preserve');
  await expect
    .poll(
      async () => (await readSavedSettings(page))?.mouse?.editing.headAfterEdit,
    )
    .toBe('preserve');
  await preserveSettings.getByRole('button', { name: '閉じる' }).click();
  await page.getByRole('button', { name: '曲の先頭へ', exact: true }).click();
  await snap.click();
  await expect(snap).toHaveAttribute('aria-pressed', 'false');
  const addDialog = await openTimelineDialogAt(
    page,
    'tempo',
    await timeAxisXAtTick(page, 1920),
  );
  await addDialog.getByRole('spinbutton', { name: 'テンポ' }).fill('120');
  await addDialog.getByRole('button', { name: '追加' }).click();
  const addedMark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="1920"]',
  );
  await expect(addedMark).toHaveCount(1);
  await expect(headStatus).toHaveText('1.3.0');
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(addedMark).toHaveCount(0);
  await expect(headStatus).toHaveText('1.1.0');
});

test('captures change and addition dialogs in both themes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('/');
    const appearance = await openAppearanceDialog(page);
    await appearance.getByLabel('テーマ', { exact: true }).selectOption(theme);
    await appearance.getByRole('button', { name: '閉じる' }).click();

    for (const lane of ['tempo', 'meter', 'scale'] as const)
      await addPointAtHead(page, lane);
    await page.getByRole('button', { name: '次の小節へ' }).click();
    for (const lane of ['tempo', 'meter', 'scale'] as const)
      await addPointAtHead(page, lane);

    const ruler = await page.getByTestId('time-axis-area').boundingBox();
    if (ruler === null) throw new Error('時間軸の座標がありません。');
    const addX = await timeAxisXAtTick(page, 1920);
    const addDialog = await openTimelineDialogAt(page, 'tempo', addX);
    await expect(addDialog.locator('h2')).toHaveText('テンポの変化点を追加');
    const addBounds = await addDialog.boundingBox();
    const pendingBounds = await page
      .locator('.time-axis-pending-line')
      .boundingBox();
    if (addBounds === null || pendingBounds === null)
      throw new Error('追加ダイアログまたは位置線の座標がありません。');
    expect(
      Math.abs(addBounds.x + addBounds.width / 2 - 640),
    ).toBeLessThanOrEqual(5);
    await expect
      .poll(() => addDialog.evaluate((element) => element.matches(':modal')))
      .toBe(true);
    await page.screenshot({
      path: `test-results/timeline-dialog-${theme}-add.png`,
    });
    await page.keyboard.press('Escape');
    await expect(page.locator('.time-axis-pending-line')).toHaveCount(0);

    const barRow = await page
      .locator('.time-axis-background[data-row="bars"]')
      .boundingBox();
    if (barRow === null) throw new Error('小節行の座標がありません。');
    await page.mouse.click(addX, barRow.y + barRow.height / 2);
    await expect(page.locator('.head-status output')).toHaveText('1.3.0');

    const changeMark = page.locator(
      '[data-testid="time-axis-mark"][data-kind="tempo"][data-tick="3840"]',
    );
    const markBounds = await changeMark.boundingBox();
    if (markBounds === null) throw new Error('変更対象の印がありません。');
    const changeDialog = await openTimelineDialogAt(
      page,
      'tempo',
      markBounds.x + markBounds.width / 2,
    );
    await expect(changeDialog).toHaveAttribute(
      'aria-label',
      /テンポの変化点（/,
    );
    await expect
      .poll(() =>
        changeDialog.evaluate(
          (element) =>
            !(
              element instanceof HTMLDialogElement && element.matches(':modal')
            ),
        ),
      )
      .toBe(true);
    const changeBounds = await changeDialog.boundingBox();
    if (changeBounds === null)
      throw new Error('変更ダイアログの座標がありません。');
    expect(changeBounds.x).toBeGreaterThanOrEqual(ruler.x);
    expect(changeBounds.x + changeBounds.width).toBeLessThanOrEqual(
      ruler.x + ruler.width + 1,
    );
    await page.screenshot({
      path: `test-results/timeline-dialog-${theme}-change.png`,
    });
    await page.keyboard.press('Escape');
    await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
  }
});

test('captures selected and unselected ruler marks in both themes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('/');
    const appearance = await openAppearanceDialog(page);
    await appearance.getByLabel('テーマ', { exact: true }).selectOption(theme);
    await appearance.getByRole('button', { name: '閉じる' }).click();

    const initialDialog = await openLane(page, 'tempo');
    await initialDialog.getByRole('button', { name: '追加' }).click();
    const scrollbar = page.getByRole('scrollbar', { name: '時間のスクロール' });
    const scrollbarBounds = await scrollbar.boundingBox();
    if (scrollbarBounds === null)
      throw new Error('時間スクロールバーの座標がありません。');
    await page.mouse.click(
      scrollbarBounds.x + scrollbarBounds.width - 2,
      scrollbarBounds.y + scrollbarBounds.height / 2,
    );
    await expect
      .poll(async () => Number(await scrollbar.getAttribute('aria-valuenow')))
      .toBeGreaterThan(0);

    for (const fraction of [0.38, 0.72]) {
      const point = await lanePoint(page, 'tempo', fraction);
      const dialog = await openTimelineDialogAt(page, 'tempo', point.x);
      await dialog.getByRole('button', { name: '追加' }).click();
    }

    const carried = page.locator(
      '[data-testid="time-axis-carried"][data-kind="tempo"][data-tick="0"]',
    );
    await expect(carried).toHaveCount(1);
    const marks = page.locator(
      '[data-testid="time-axis-mark"][data-kind="tempo"]',
    );
    await expect(marks).toHaveCount(2);
    await clickRulerLabel(page, carried);
    await clickRulerLabel(page, marks.first(), ['Shift']);
    await expect(page.locator('.time-axis-mark-line')).toHaveCount(2);
    await expect(page.locator('.time-axis-mark-line--selected')).toHaveCount(1);
    await expect(
      carried.locator('xpath=..').locator('.time-axis-mark-selection'),
    ).toHaveCount(1);
    await expect(page.locator('.time-axis-mark-selection')).toHaveCount(2);
    await page.screenshot({ path: `test-results/ruler-${theme}.png` });
  }
});

test('opens the scale editor at the edit head with Escape', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const dialog = await openTimelineDialogAtHead(page, 'scale');
  await expect(dialog.getByLabel('調', { exact: true })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(
    page.locator('[data-testid="time-axis-mark"][data-kind="scale"]'),
  ).toHaveCount(0);
});

test('add modal stays open on the backdrop, while edit dialog closes on an outside timeline click', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const firstPoint = await lanePoint(page, 'tempo', 0.2);
  const dialog = await openTimelineDialogAt(page, 'tempo', firstPoint.x);
  const before = await page.locator('.head-status output').innerText();
  const titleBefore = await page.title();
  const nextPoint = await lanePoint(page, 'tempo', 0.7);
  await page.mouse.click(nextPoint.x, nextPoint.y);
  await expect(dialog).toHaveCount(1);
  await expect(page.locator('.head-status output')).toHaveText(before);
  await expect(page).toHaveTitle(titleBefore);
  await expect(
    page.locator('[data-testid="time-axis-mark"][data-kind="tempo"]'),
  ).toHaveCount(0);

  await dialog.getByRole('button', { name: 'キャンセル' }).click();
  await expect(dialog).toHaveCount(0);
  const laneMarkX = await lanePoint(page, 'tempo', 0.2);
  const addDialog = await openTimelineDialogAt(page, 'tempo', laneMarkX.x);
  await page.keyboard.press('Escape');
  await expect(addDialog).toHaveCount(0);
  await expect(
    page.locator('[data-testid="time-axis-mark"][data-kind="tempo"]'),
  ).toHaveCount(0);

  const addPoint = await lanePoint(page, 'tempo', 0.35);
  const pointDialog = await openTimelineDialogAt(page, 'tempo', addPoint.x);
  await pointDialog.getByRole('button', { name: '追加' }).click();
  const mark = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"]',
  );
  await expect(mark).toHaveCount(1);
  const markBounds = await mark.first().boundingBox();
  if (markBounds === null) throw new Error('テンポの印がありません。');
  const editDialog = await openTimelineDialogAt(
    page,
    'tempo',
    markBounds.x + markBounds.width / 2,
  );
  await page.mouse.click(nextPoint.x, nextPoint.y);
  await expect(editDialog).toHaveCount(0);
  await expect(page.locator('.head-status output')).not.toHaveText(before);
});

test('invalid tempo stays in the add modal and does not add a point', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const point = await lanePoint(page, 'tempo', 0.2);
  const dialog = await openTimelineDialogAt(page, 'tempo', point.x);
  await dialog.getByRole('spinbutton', { name: 'テンポ' }).fill('19');
  await dialog.getByRole('button', { name: '追加' }).click();
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('open', '');
  await expect(page.locator('.notice-list')).toContainText('テンポは');
  await expect(
    page.locator('[data-testid="time-axis-mark"][data-kind="tempo"]'),
  ).toHaveCount(0);
});
