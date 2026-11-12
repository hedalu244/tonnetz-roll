import { expect } from '@playwright/test';
import type { Locator } from '@playwright/test';

export async function expectWarningColor(locator: Locator): Promise<void> {
  const colors = await locator.evaluate((element) => {
    const dialog = element.closest('dialog');
    if (!dialog) throw new Error('競合の文を含むダイアログがありません。');
    const marker = document.createElement('span');
    marker.style.color = 'var(--color-warning)';
    dialog.append(marker);
    const warning = getComputedStyle(marker).color;
    marker.remove();
    return { actual: getComputedStyle(element).color, warning };
  });
  expect(colors.actual).toBe(colors.warning);
}
