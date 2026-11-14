import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

export async function openAppearanceDialog(page: Page): Promise<Locator> {
  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '配色', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '配色', exact: true });
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function toggleViewMenuItem(
  page: Page,
  name: string,
): Promise<void> {
  await page.getByText('表示', { exact: true }).click();
  await page.getByRole('button', { name, exact: true }).click();
}
