import { expect, test } from '@playwright/test';
import { boundsOf } from './layout-geometry';
import { restoreVelocityLane } from './areas';
import { installSavedSettings, readSavedSettings } from './saved-settings';
import { openAppearanceDialog, toggleViewMenuItem } from './toolbar';
import { openTimelineDialogAtHead } from './timeline-dialog';

test('the default velocity strip restores the lane and its header minimizes it', async ({
  page,
}) => {
  await page.goto('/');
  const velocityStrip = page.getByTestId('area-strip-velocity');
  const roll = await boundsOf(page.getByTestId('piano-roll-area'));
  await expect(velocityStrip).toBeVisible();
  await expect(page.getByTestId('layout-splitter-velocity')).toHaveCount(0);
  const velocityStripBounds = await boundsOf(velocityStrip);
  const velocityStripIcon = await boundsOf(velocityStrip.locator('svg'));
  expect(Math.abs(velocityStripBounds.x - roll.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(velocityStripBounds.width - roll.width)).toBeLessThanOrEqual(
    1,
  );
  expect(velocityStripIcon.x + velocityStripIcon.width / 2).toBeGreaterThan(
    roll.x + roll.width * 0.7,
  );
  expect(velocityStripIcon.x + velocityStripIcon.width / 2).toBeLessThan(
    roll.x + roll.width,
  );

  await restoreVelocityLane(page);
  const velocityMinimizeButton = page.getByTestId('area-header-velocity');
  await expect(velocityMinimizeButton).toBeVisible();
  await expect(velocityMinimizeButton).toHaveText('');
  await expect(page.getByTestId('velocity-lane-area')).toBeVisible();
  const buttonBounds = await boundsOf(velocityMinimizeButton);
  const buttonIcon = await boundsOf(velocityMinimizeButton.locator('svg'));
  expect(buttonBounds.x + buttonBounds.width).toBeCloseTo(
    roll.x + roll.width,
    0,
  );
  expect(buttonIcon.x + buttonIcon.width / 2).toBeGreaterThanOrEqual(roll.x);
  expect(buttonIcon.x + buttonIcon.width / 2).toBeLessThan(roll.x + roll.width);
  await page.getByRole('button', { name: 'ベロシティレーンを最小化' }).click();
  await expect(page.getByTestId('area-header-velocity')).toHaveCount(0);
  await expect(page.getByTestId('area-strip-velocity')).toBeVisible();
  await expect(page.getByTestId('layout-splitter-velocity')).toHaveCount(0);
});

test('Tonnetz minimizes to a 24-pixel strip and restores from the strip body', async ({
  page,
}) => {
  await page.goto('/');
  const keyboardHeader = page.getByTestId('area-header-keyboard');
  const initialKeyboard = await boundsOf(keyboardHeader);
  const initialTonnetz = await boundsOf(
    page.getByTestId('area-header-tonnetz'),
  );
  await page.getByRole('button', { name: 'トネッツ図を最小化' }).click();

  const strip = page.getByTestId('area-strip-tonnetz');
  await expect(strip).toBeVisible();
  const stripBounds = await boundsOf(strip);
  expect(stripBounds.width).toBe(24);
  await expect
    .poll(async () => (await boundsOf(keyboardHeader)).x)
    .toBe(initialKeyboard.x - initialTonnetz.width + 24);

  await strip.click({ position: { x: 12, y: 100 } });
  await expect(page.getByTestId('area-strip-tonnetz')).toHaveCount(0);
  await expect
    .poll(async () => (await boundsOf(keyboardHeader)).x)
    .toBe(initialKeyboard.x);
});

test('keyboard minimizes to a 24-pixel strip and restores from the strip body', async ({
  page,
}) => {
  await page.goto('/');
  const keyboardHeader = page.getByTestId('area-header-keyboard');
  const initialKeyboard = await boundsOf(keyboardHeader);
  const initialRoll = await boundsOf(page.getByTestId('piano-roll-area'));
  await page.getByRole('button', { name: '鍵盤を最小化' }).click();

  const strip = page.getByTestId('area-strip-keyboard');
  await expect(strip).toBeVisible();
  expect((await boundsOf(strip)).width).toBe(24);
  await expect
    .poll(async () => (await boundsOf(page.getByTestId('piano-roll-area'))).x)
    .toBe(initialRoll.x - initialKeyboard.width + 24);

  await strip.click({ position: { x: 12, y: 100 } });
  await expect(page.getByTestId('area-strip-keyboard')).toHaveCount(0);
  await expect
    .poll(async () => (await boundsOf(page.getByTestId('piano-roll-area'))).x)
    .toBe(initialRoll.x);
  await expect(keyboardHeader).toHaveText('');
});

test('track list minimizes to a 24-pixel strip with a restore button and track colors', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'トラック一覧を最小化' }).click();

  const restoreButton = page.getByRole('button', {
    name: 'トラック一覧を元に戻す',
  });
  await expect(restoreButton).toBeVisible();
  expect((await boundsOf(restoreButton)).width).toBe(24);
  expect((await boundsOf(restoreButton)).height).toBe(24);
  expect((await boundsOf(page.locator('.track-panel'))).width).toBe(24);
  await expect(page.locator('.track-panel-chip')).toHaveCount(1);
  await expect(page.locator('.track-panel')).toHaveText('');
  await expect(page.locator('.track-row-color')).toHaveCount(0);
  await expect(page.getByText('全', { exact: true })).toHaveCount(0);

  await restoreButton.click();
  await expect(
    page.getByRole('button', { name: 'トラック一覧を最小化' }),
  ).toBeVisible();
  await expect(page.locator('.track-panel-header h2')).toHaveCount(0);
  await expect(
    page.locator('.track-panel-header .menu > summary'),
  ).toBeVisible();

  await page.getByRole('button', { name: 'トラック一覧を最小化' }).click();
  await toggleViewMenuItem(page, 'トラック一覧');
  await expect(page.locator('.track-panel')).toHaveCount(0);
  await toggleViewMenuItem(page, 'トラック一覧');
  await expect(restoreButton).toBeVisible();
});

test('the display menu hides and restores a minimized Tonnetz column', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'トネッツ図を最小化' }).click();
  await expect(page.getByTestId('area-strip-tonnetz')).toBeVisible();

  await toggleViewMenuItem(page, 'トネッツ図');
  await expect(page.getByTestId('area-strip-tonnetz')).toHaveCount(0);
  await expect(page.getByTestId('area-header-tonnetz')).toHaveCount(0);

  await toggleViewMenuItem(page, 'トネッツ図');
  await expect(page.getByTestId('area-strip-tonnetz')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'トネッツ図を元に戻す' }),
  ).toBeVisible();
});

test('display and minimized states persist after reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'トラック一覧を最小化' }).click();
  await page.getByRole('button', { name: 'トネッツ図を最小化' }).click();
  await toggleViewMenuItem(page, 'トネッツ図');
  await restoreVelocityLane(page);

  await expect
    .poll(() => readSavedSettings(page))
    .toMatchObject({
      layout: {
        trackPanelMinimized: true,
        tonnetzVisible: false,
        tonnetzMinimized: true,
      },
      preferences: {
        velocityLaneVisible: true,
        velocityLaneMinimized: false,
      },
    });

  await page.reload();
  await expect(
    page.getByRole('button', { name: 'トラック一覧を元に戻す' }),
  ).toBeVisible();
  await expect(page.getByTestId('area-header-tonnetz')).toHaveCount(0);
  await expect(page.getByTestId('area-strip-tonnetz')).toHaveCount(0);
  await expect(page.getByTestId('area-header-velocity')).toBeVisible();
  await toggleViewMenuItem(page, 'トネッツ図');
  await expect(page.getByTestId('area-strip-tonnetz')).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'トネッツ図を元に戻す' }),
  ).toBeVisible();
});

test('keyboard activation minimizes and restores Tonnetz from the header button', async ({
  page,
}) => {
  await page.goto('/');
  const button = page.locator('[data-area-header-control="tonnetz"]');
  let focused = false;
  for (let tab = 0; tab < 80; tab += 1) {
    focused = await button.evaluate(
      (element) => element === document.activeElement,
    );
    if (focused) break;
    await page.keyboard.press('Tab');
  }
  expect(focused).toBe(true);

  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-label', 'トネッツ図を元に戻す');
  await expect(button).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(button).toHaveAttribute('aria-label', 'トネッツ図を最小化');
  await expect(button).toBeFocused();
});

test('display menu shows all areas in the specified order', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByText('表示', { exact: true }).click();
  const labels = await page.locator('.menu[open] .menu-item').allTextContents();
  expect(labels).toEqual([
    'トネッツ図の形…',
    'トネッツ図の音名で異名同音を区別',
    'トラック一覧',
    'トネッツ図',
    '鍵盤',
    'ベロシティレーン',
    'テンポのレーン',
    '拍子のレーン',
    '調のレーン',
    '領域の大きさを既定に戻す',
  ]);
  const menuStructure = await page
    .locator('.menu[open] .menu-items')
    .evaluate((element) =>
      [...element.children].map((child) =>
        child.classList.contains('menu-separator')
          ? '|'
          : child.textContent?.trim(),
      ),
    );
  expect(menuStructure).toEqual([
    'トネッツ図の形…',
    'トネッツ図の音名で異名同音を区別',
    '|',
    'トラック一覧',
    'トネッツ図',
    '鍵盤',
    'ベロシティレーン',
    '|',
    'テンポのレーン',
    '拍子のレーン',
    '調のレーン',
    '|',
    '領域の大きさを既定に戻す',
  ]);
});

test('timeline lane visibility changes layout, saves, and restores after reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const tempoRow = page.locator('.time-axis-background[data-row="tempo"]');
  await expect(tempoRow).toBeVisible();
  await expect(
    page.locator('[data-testid="time-axis-carried"][data-kind="tempo"]'),
  ).toHaveCount(1);
  const firstPoint = await openTimelineDialogAtHead(page, 'tempo');
  await firstPoint.getByRole('button', { name: '追加' }).click();
  await page.getByRole('button', { name: '次の小節へ' }).click();
  const secondPoint = await openTimelineDialogAtHead(page, 'tempo');
  await secondPoint.getByRole('button', { name: '追加' }).click();

  const tempoMarks = page.locator(
    '[data-testid="time-axis-mark"][data-kind="tempo"]',
  );
  const tempoCarried = page.locator(
    '[data-testid="time-axis-carried"][data-kind="tempo"]',
  );
  await expect(tempoMarks).toHaveCount(2);
  await expect(tempoCarried).toHaveCount(0);
  const initialTempo = await boundsOf(tempoRow);
  const initialMeter = await boundsOf(
    page.locator('.time-axis-background[data-row="meter"]'),
  );
  const initialBars = await boundsOf(
    page.locator('.time-axis-background[data-row="bars"]'),
  );
  const initialRoll = await boundsOf(page.getByTestId('piano-roll-area'));

  await toggleViewMenuItem(page, 'テンポのレーン');
  await expect(tempoRow).toHaveCount(0);
  await expect(tempoMarks).toHaveCount(0);
  await expect(tempoCarried).toHaveCount(0);
  await expect(page.locator('.time-axis-row-boundary')).toHaveCount(4);
  await expect
    .poll(
      async () =>
        (
          await boundsOf(
            page.locator('.time-axis-background[data-row="meter"]'),
          )
        ).y,
    )
    .toBe(initialTempo.y);
  await expect
    .poll(async () => (await boundsOf(page.getByTestId('piano-roll-area'))).y)
    .toBe(initialRoll.y - 16);
  await page.getByText('表示', { exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'テンポのレーン', exact: true }),
  ).toHaveAttribute('aria-pressed', 'false');
  await page.getByText('表示', { exact: true }).click();

  await toggleViewMenuItem(page, '拍子のレーン');
  await toggleViewMenuItem(page, '調のレーン');
  await expect
    .poll(
      async () =>
        (await boundsOf(page.locator('.time-axis-background[data-row="bars"]')))
          .y,
    )
    .toBe(initialTempo.y);
  await expect
    .poll(async () => (await boundsOf(page.getByTestId('piano-roll-area'))).y)
    .toBe(initialRoll.y - 48);
  await expect
    .poll(() => readSavedSettings(page))
    .toMatchObject({
      layout: {
        tempoLaneVisible: false,
        meterLaneVisible: false,
        scaleLaneVisible: false,
      },
    });

  await page.reload();
  await expect(tempoRow).toHaveCount(0);
  await expect(
    page.locator('.time-axis-background[data-row="meter"]'),
  ).toHaveCount(0);
  await expect(
    page.locator('.time-axis-background[data-row="scale"]'),
  ).toHaveCount(0);
  await page.getByText('表示', { exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'テンポのレーン', exact: true }),
  ).toHaveAttribute('aria-pressed', 'false');
  await page.getByText('表示', { exact: true }).click();
  await toggleViewMenuItem(page, 'テンポのレーン');
  await expect(tempoRow).toBeVisible();
  await expect(
    page.locator('.time-axis-background[data-row="meter"]'),
  ).toHaveCount(0);
  await expect(
    page.locator('.time-axis-background[data-row="scale"]'),
  ).toHaveCount(0);
  expect(initialMeter.y).toBe(initialTempo.y + initialTempo.height);
  expect(initialBars.y).toBe(initialTempo.y + 3 * initialTempo.height);
});

for (const theme of ['dark', 'light'] as const) {
  test(`captures area strips in the ${theme} theme`, async ({ page }) => {
    await installSavedSettings(page, {
      layout: {
        trackPanelMinimized: true,
        tonnetzMinimized: true,
        keyboardMinimized: true,
      },
    });
    await page.goto('/');
    const appearance = await openAppearanceDialog(page);
    await appearance.getByLabel('テーマ', { exact: true }).selectOption(theme);
    await appearance.getByRole('button', { name: '閉じる' }).click();

    await expect(
      page.getByRole('button', { name: 'トラック一覧を元に戻す' }),
    ).toBeVisible();
    await expect(page.getByTestId('area-strip-tonnetz')).toBeVisible();
    await expect(page.getByTestId('area-strip-keyboard')).toBeVisible();
    const trackRestoreButton = page.getByRole('button', {
      name: 'トラック一覧を元に戻す',
    });
    const areaStrips = [
      trackRestoreButton,
      page.getByTestId('area-strip-tonnetz'),
      page.getByTestId('area-strip-keyboard'),
      page.getByTestId('area-strip-velocity'),
    ];
    const tonnetzStrip = page.getByTestId('area-strip-tonnetz');
    const keyboardStrip = page.getByTestId('area-strip-keyboard');
    const tonnetzBounds = await boundsOf(tonnetzStrip);
    const keyboardBounds = await boundsOf(keyboardStrip);
    const tonnetzLabelBounds = await boundsOf(tonnetzStrip.locator('span'));
    const keyboardLabelBounds = await boundsOf(keyboardStrip.locator('span'));
    expect(
      Math.abs(
        tonnetzLabelBounds.y -
          tonnetzBounds.y -
          (keyboardLabelBounds.y - keyboardBounds.y),
      ),
    ).toBeLessThanOrEqual(1);
    for (const strip of areaStrips) {
      await expect(strip).toBeVisible();
      const baseColor = await strip.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      );
      await strip.hover();
      const hoverColor = await strip.evaluate(
        (element) => getComputedStyle(element).backgroundColor,
      );
      expect(hoverColor).not.toBe(baseColor);
    }
    await page.mouse.move(0, 0);
    await page.screenshot({
      path: `test-results/area-strips-${theme}.png`,
      fullPage: true,
    });
  });
}
