import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

export type OperationSettingsPageName =
  'キー割当' | 'マウス割当' | '編集動作' | '視点操作';

export async function openOperationSettings(
  page: Page,
  pageName: OperationSettingsPageName,
): Promise<Locator> {
  await page.getByText('設定', { exact: true }).click();
  await page.getByTestId('operation-settings-open').click();
  const dialog = page.getByRole('dialog', { name: '操作設定' });
  await expect(dialog).toBeVisible();
  const tab = dialog.getByRole('tab', { name: pageName, exact: true });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
  return dialog;
}
