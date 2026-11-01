import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';

async function centerY(locator: Locator) {
  const rect = await locator.evaluate((element) => {
    const bounds = element.getBoundingClientRect();
    return { y: bounds.y, height: bounds.height };
  });
  return rect.y + rect.height / 2;
}

test('three pitch regions share rows and resize without page scrolling', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  await expect(page.getByTestId('tonnetz-area')).toBeVisible();
  await expect(page.getByTestId('keyboard-area')).toBeVisible();
  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  await expect(page.getByTestId('time-axis-area')).toBeVisible();
  await expect(
    page.locator('.head-status output[aria-live="polite"]'),
  ).toBeVisible();
  const trackHeading = await page
    .locator('.track-panel-header h2')
    .evaluate((element) => ({
      height: element.getBoundingClientRect().height,
      lineHeight: Number.parseFloat(getComputedStyle(element).lineHeight),
    }));
  expect(trackHeading.height).toBe(trackHeading.lineHeight);

  for (const midi of [60, 64, 67]) {
    const node = page
      .locator(
        `[data-testid="tonnetz-area"] .tonnetz-node-base[data-midi="${midi}"]`,
      )
      .first();
    const key = page.locator(
      `[data-testid="keyboard-area"] .keyboard-key-center[data-midi="${midi}"]`,
    );
    const row = page.locator(
      `[data-testid="piano-roll-area"] .piano-row[data-midi="${midi}"]`,
    );
    await expect(node).toBeVisible();
    await expect(key).toBeVisible();
    await expect(row).toBeVisible();

    const centers = await Promise.all([
      centerY(node),
      centerY(key),
      centerY(row),
    ]);
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);
  }

  await page.screenshot({ path: 'test-results/t7-layout.png' });
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(1280);

  await page.setViewportSize({ width: 960, height: 600 });
  await expect
    .poll(() =>
      page
        .getByTestId('piano-roll-area')
        .evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBeGreaterThan(0);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(960);
  await expect
    .poll(() =>
      page
        .locator('.editor-svg')
        .evaluate((element) => element.getBoundingClientRect().width),
    )
    .toBe(
      960 -
        (await page
          .locator('.track-panel')
          .evaluate((element) => element.getBoundingClientRect().width)),
    );
});
