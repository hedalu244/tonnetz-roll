import type { Page } from '@playwright/test';

export async function openFile(
  page: Page,
  name: string,
  bytes: Uint8Array,
): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      value: undefined,
      configurable: true,
    });
  });
  await page.getByText('ファイル', { exact: true }).click();
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /^開く/ }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name,
    mimeType: /\.(mid|midi)$/i.test(name) ? 'audio/midi' : 'application/json',
    buffer: Buffer.from(bytes),
  });
}
