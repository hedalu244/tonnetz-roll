import type { Locator } from '@playwright/test';

export async function centerY(locator: Locator): Promise<number> {
  const bounds = await locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { y: rect.y, height: rect.height };
  });
  return bounds.y + bounds.height / 2;
}
