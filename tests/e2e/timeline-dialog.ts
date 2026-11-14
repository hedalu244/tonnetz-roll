import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';

export type TimelineLane = 'tempo' | 'meter' | 'scale';

export async function timelineLaneBounds(page: Page, lane: TimelineLane) {
  const bounds = await page
    .locator(`.time-axis-background[data-row="${lane}"]`)
    .boundingBox();
  if (bounds === null) throw new Error('時間軸レーンの座標がありません。');
  return bounds;
}

export async function timelineLaneCenterY(
  page: Page,
  lane: TimelineLane,
): Promise<number> {
  const bounds = await timelineLaneBounds(page, lane);
  return bounds.y + bounds.height / 2;
}

export async function openTimelineDialogAt(
  page: Page,
  lane: TimelineLane,
  x: number,
): Promise<Locator> {
  const y = await timelineLaneCenterY(page, lane);
  await page.mouse.click(x, y, {
    button: 'right',
  });
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function openTimelineDialogAtHead(
  page: Page,
  lane: TimelineLane,
): Promise<Locator> {
  const bounds = await page
    .locator('.time-axis-region > .edit-head-line')
    .boundingBox();
  if (bounds === null) throw new Error('編集ヘッドの線がありません。');
  let x = bounds.x + bounds.width / 2;
  const y = await timelineLaneCenterY(page, lane);
  const splitterRightEdge = await page.evaluate(
    ({ x: clientX, y: clientY }) => {
      const splitter = document
        .elementFromPoint(clientX, clientY)
        ?.closest('.layout-splitter');
      return splitter?.getBoundingClientRect().right ?? null;
    },
    { x, y },
  );
  if (splitterRightEdge !== null) x = splitterRightEdge + 1;
  return openTimelineDialogAt(page, lane, x);
}
