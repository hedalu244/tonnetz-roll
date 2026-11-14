import { expect, test } from '@playwright/test';

test('renders tempo, meter and scale marks on aligned separate lanes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const tempo = page.getByRole('spinbutton', { name: 'テンポ' });
  await tempo.fill('90');
  await tempo.press('Enter');
  const numerator = page.getByRole('spinbutton', { name: '拍子の分子' });
  await numerator.fill('3');
  await numerator.press('Enter');
  await page.getByLabel('調', { exact: true }).selectOption({
    label: 'Gメジャー',
  });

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
      if (
        mark === null ||
        label === null ||
        markLine === null ||
        barLine === null
      )
        return null;
      return {
        markText: getComputedStyle(mark).fill,
        regularText: getComputedStyle(label).fill,
        markLine: getComputedStyle(markLine).stroke,
        barLine: getComputedStyle(barLine).stroke,
      };
    });
  expect(rulerColors).not.toBeNull();
  if (rulerColors === null) throw new Error('譎る俣霆ｸの色を取得できません。');
  expect(rulerColors.markText).toBe(rulerColors.regularText);
  expect(rulerColors.markLine).not.toBe(rulerColors.barLine);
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

test('shows and seeks to a carried tempo after scrolling past its event', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const tempo = page.getByRole('spinbutton', { name: 'テンポ' });
  await tempo.fill('90');
  await tempo.press('Enter');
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
  const carriedBounds = await carried.boundingBox();
  if (carriedBounds === null)
    throw new Error('引き継がれたテンポの座標がありません。');
  await page.mouse.click(
    carriedBounds.x + carriedBounds.width / 2,
    carriedBounds.y + carriedBounds.height / 2,
  );
  await expect(page.locator('.head-status output')).toHaveText('1.1.0');
});
