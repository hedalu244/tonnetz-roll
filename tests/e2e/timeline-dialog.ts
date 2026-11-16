import { expect } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { createDefaultProject } from '../../src/composition/defaults';
import { boundsOf, centerOf } from './layout-geometry';
import type { Bounds } from './layout-geometry';

export type TimelineLane = 'tempo' | 'meter' | 'scale';
export const TICKS_PER_QUARTER = createDefaultProject().ppq;
export const TICKS_PER_FOUR_FOUR_BAR = 4 * TICKS_PER_QUARTER;

function timelineLane(page: Page, lane: TimelineLane): Locator {
  return page.locator(`.time-axis-background[data-row="${lane}"]`);
}

export async function timelineLaneBounds(
  page: Page,
  lane: TimelineLane,
): Promise<Bounds> {
  return boundsOf(timelineLane(page, lane));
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
  const bounds = await timelineLaneBounds(page, lane);
  await page.mouse.click(x, bounds.y + bounds.height / 2, {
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

export async function openTimelineDialogAtMark(
  page: Page,
  lane: TimelineLane,
  mark: Locator,
): Promise<Locator> {
  const markLane = await mark.getAttribute('data-kind');
  if (markLane !== lane) throw new Error('時間軸の印の種類が不正です。');
  const { x } = await centerOf(mark);
  return openTimelineDialogAt(page, lane, x);
}
