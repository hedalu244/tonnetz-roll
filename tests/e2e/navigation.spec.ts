import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';

async function centerOf(locator: Locator) {
  const bounds = await locator.boundingBox();
  if (bounds === null) throw new Error('対象領域の座標を取得できません。');
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

test('wheel pitch scrolling moves C4 equally in all three pitch areas', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const selectors = [
    '[data-testid="tonnetz-area"] .tonnetz-node-base[data-midi="60"]',
    '[data-testid="keyboard-area"] .keyboard-key-center[data-midi="60"]',
    '[data-testid="piano-roll-area"] .piano-row[data-midi="60"]',
  ];
  const initialY = await Promise.all(
    selectors.map((selector) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return rect.y + rect.height / 2;
        }),
    ),
  );

  for (const areaId of ['tonnetz-area', 'keyboard-area', 'piano-roll-area']) {
    const point = await centerOf(page.getByTestId(areaId));
    await page.mouse.move(point.x, point.y);
    await page.mouse.wheel(0, 20);
  }

  const finalY = await Promise.all(
    selectors.map((selector) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return rect.y + rect.height / 2;
        }),
    ),
  );
  for (let index = 0; index < finalY.length; index += 1) {
    expect(finalY[index]).toBeCloseTo((initialY[index] ?? 0) - 60, 0);
  }
  expect(Math.max(...finalY) - Math.min(...finalY)).toBeLessThanOrEqual(1);
});

test('Ctrl+wheel zooms the roll and prevents page scrolling and browser zoom', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 720 });
  await page.goto('/');
  const zoomOut = page.getByRole('button', { name: '時間を縮小' });
  await zoomOut.click();
  await zoomOut.click();
  await zoomOut.click();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('ピアノロールの座標を取得できません。');
  const point = { x: roll.x + roll.width / 2, y: roll.y + roll.height / 2 };
  const spacing = async () => {
    const bars = await page
      .locator('.time-axis-bar')
      .evaluateAll((elements) =>
        elements
          .map((element) => Number(element.getAttribute('x1')))
          .sort((left, right) => left - right),
      );
    if (bars.length < 2) throw new Error('小節線が2本以上必要です。');
    return (bars[1] ?? 0) - (bars[0] ?? 0);
  };
  const beforeSpacing = await spacing();
  const beforeBrowserState = await page.evaluate(() => ({
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
    pixelRatio: window.devicePixelRatio,
    scale: window.visualViewport?.scale ?? 1,
  }));

  await page.mouse.move(point.x, point.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');

  await expect.poll(spacing).toBeGreaterThan(beforeSpacing);
  expect(await spacing()).toBeCloseTo(beforeSpacing * 1.2, 0);
  const afterBrowserState = await page.evaluate(() => ({
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
    pixelRatio: window.devicePixelRatio,
    scale: window.visualViewport?.scale ?? 1,
  }));
  expect(afterBrowserState).toEqual(beforeBrowserState);
});

test('same unsnapped drag creates a shorter note in ticks after zooming in', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 720 });
  await page.goto('/');
  await page.getByRole('button', { name: 'スナップ: ON' }).click();

  const dragKey = async (midi: number) => {
    const key = page.locator(
      `[data-testid="keyboard-area"] .keyboard-key-center[data-midi="${midi}"]`,
    );
    const point = await centerOf(key);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 60, point.y);
    await page.mouse.up();
  };

  await dragKey(60);
  const firstNote = page.locator('.piano-note[data-midi="60"]');
  await expect(firstNote).toHaveCount(1);
  const firstLabel = await firstNote.getAttribute('aria-label');
  expect(firstLabel).toContain('0.5拍');

  await page.getByRole('button', { name: '時間を拡大' }).click();
  await dragKey(64);
  const secondNote = page.locator('.piano-note[data-midi="64"]');
  await expect(secondNote).toHaveCount(1);
  const secondLabel = await secondNote.getAttribute('aria-label');
  expect(secondLabel).toContain('0.4拍');
  expect(firstLabel).toContain('0.5拍');
});
