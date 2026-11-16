import { expect } from '@playwright/test';
import type { Locator } from '@playwright/test';

export type Bounds = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

export async function boundsOf(locator: Locator): Promise<Bounds> {
  await expect(locator).toBeVisible();
  const bounds = await locator.boundingBox();
  if (bounds === null) throw new Error('対象要素の座標を取得できません。');
  return bounds;
}

export async function centerOf(
  locator: Locator,
): Promise<Readonly<{ x: number; y: number }>> {
  const bounds = await boundsOf(locator);
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

export async function centerY(locator: Locator): Promise<number> {
  const bounds = await locator.evaluate((element) => {
    const rect = element.getBoundingClientRect();
    return { y: rect.y, height: rect.height };
  });
  return bounds.y + bounds.height / 2;
}
