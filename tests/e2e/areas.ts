import { expect, type Page } from '@playwright/test';

export async function restoreVelocityLane(page: Page): Promise<void> {
  const restoreButton = page.getByRole('button', {
    name: 'ベロシティレーンを元に戻す',
    exact: true,
  });
  await expect(restoreButton).toBeVisible();
  await restoreButton.click();
  await expect(page.getByTestId('layout-splitter-velocity')).toBeVisible();
}
