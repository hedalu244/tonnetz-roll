import { expect, type Locator, type Page } from '@playwright/test';

export const SURFACE_TABLE = 'ピアノロール・鍵盤・トネッツ図の開始割当';

export async function selectLightTheme(
  page: import('@playwright/test').Page,
): Promise<void> {
  await page.getByRole('button', { name: '配色' }).click();
  const appearance = page.getByRole('dialog', { name: '配色', exact: true });
  await appearance.getByLabel('テーマ', { exact: true }).selectOption('light');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"themePreset":"light"');
  await appearance.getByRole('button', { name: '閉じる' }).click();
}

export async function captureConflictDialog(
  page: import('@playwright/test').Page,
  dialog: Locator,
  name: string,
  theme: 'dark' | 'light',
): Promise<void> {
  for (const width of [1280, 480]) {
    await page.setViewportSize({ width, height: width === 480 ? 1100 : 900 });
    await expect(dialog).toBeVisible();
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await dialog.screenshot({
      path: `test-results/${name}-${width}-${theme}.png`,
    });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

export async function choosePointerInput(
  dialog: Locator,
  label: string,
): Promise<void> {
  await dialog.getByRole('radio', { name: label, exact: true }).check();
}

export async function captureKeys(
  page: Page,
  dialog: Locator,
  keys: readonly string[],
): Promise<void> {
  const field = dialog.getByRole('group', { name: 'キー', exact: true });
  await field.focus();
  for (const key of keys) await page.keyboard.down(key);
  for (const key of [...keys].reverse()) await page.keyboard.up(key);
}

export async function captureInputButton(
  page: Page,
  dialog: Locator,
  button: 'left' | 'middle' | 'right',
  keys: readonly string[] = [],
): Promise<void> {
  const field = dialog.getByRole('group', { name: '入力', exact: true });
  const bounds = await field.boundingBox();
  if (bounds === null) throw new Error('入力欄の位置を取得できません。');
  for (const key of keys) await page.keyboard.down(key);
  try {
    await page.mouse.move(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    );
    await page.mouse.down({ button });
    await page.mouse.up({ button });
  } finally {
    for (const key of [...keys].reverse()) await page.keyboard.up(key);
  }
}
