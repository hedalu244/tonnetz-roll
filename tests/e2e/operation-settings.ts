import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import type { MousePreferences } from '../../src/application/config';

const defaults = createDefaultAppConfig();

export type OperationSettingsPageName =
  'キー割当' | 'マウス割当' | '編集動作' | '視点操作';

export async function openOperationSettings(
  page: Page,
  pageName: OperationSettingsPageName,
): Promise<Locator> {
  if (pageName === 'キー割当') {
    await page.getByTestId('keymap-open').click();
    const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
    await expect(dialog).toBeVisible();
    return dialog;
  }

  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await expect(dialog).toBeVisible();
  const tabName = pageName === 'マウス割当' ? '割当' : pageName;
  const tab = dialog.getByRole('tab', { name: tabName, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  return dialog;
}

export async function installSavedSettings(
  page: Page,
  mouse: MousePreferences = defaults.mouse,
  keymap = defaults.keymap,
): Promise<void> {
  await page.addInitScript(
    ({ savedMouse, savedKeymap }) => {
      localStorage.setItem(
        'tonnetz-roll.settings',
        JSON.stringify({ version: 0, mouse: savedMouse, keymap: savedKeymap }),
      );
    },
    { savedMouse: mouse, savedKeymap: keymap },
  );
}
