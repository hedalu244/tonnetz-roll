import { expect, test } from '@playwright/test';
import { centerOf } from './layout-geometry';

test('Escape closes the context menu from outside and restores its opening focus', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const focusTarget = page.getByRole('img', { name: 'Tonnetz Roll エディタ' });
  await focusTarget.focus();
  await expect(focusTarget).toBeFocused();

  const roll = page.getByTestId('piano-roll-area');
  const center = await centerOf(roll);
  await page.mouse.click(center.x, center.y, { button: 'right' });
  const menu = page.getByRole('menu', { name: '編集メニュー' });
  await expect(menu).toBeVisible();
  const menuItem = menu.getByRole('menuitem', { name: 'すべて選択' });
  await menuItem.focus();
  await expect(menuItem).toBeFocused();
  await focusTarget.focus();
  await expect(focusTarget).toBeFocused();

  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);
  await expect(focusTarget).toBeFocused();
});
