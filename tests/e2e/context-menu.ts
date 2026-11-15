import { expect } from '@playwright/test';
import type { Page } from '@playwright/test';

type RecordingWindow = Window & { contextMenuPrevented?: boolean[] };

export async function recordContextMenus(page: Page): Promise<void> {
  await page.evaluate(() => {
    const target = window as RecordingWindow;
    if (target.contextMenuPrevented === undefined)
      window.addEventListener(
        'contextmenu',
        (event) => {
          setTimeout(() => {
            target.contextMenuPrevented?.push(event.defaultPrevented);
          }, 0);
        },
        true,
      );
    target.contextMenuPrevented = [];
  });
}

export async function recordedContextMenus(
  page: Page,
): Promise<readonly boolean[]> {
  const recorded = () =>
    page.evaluate(() => [
      ...((window as RecordingWindow).contextMenuPrevented ?? []),
    ]);
  await expect.poll(async () => (await recorded()).length).toBeGreaterThan(0);
  return recorded();
}
