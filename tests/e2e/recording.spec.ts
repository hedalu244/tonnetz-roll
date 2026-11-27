import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';

type MidiBridge = Readonly<{ send(bytes: readonly number[]): void }>;

declare global {
  interface Window {
    __tonnetzMidi?: MidiBridge;
  }
}

async function installFakeMidi(page: Page) {
  await page.addInitScript(() => {
    const input = Object.assign(new EventTarget(), {
      id: 'fake-keyboard',
      name: 'Fake Keyboard',
      state: 'connected',
      open: async () => input,
      close: async () => input,
    }) as unknown as MIDIInput;
    const inputs = {
      get: (id: string) => (id === input.id ? input : undefined),
      forEach: (
        callback: (value: MIDIInput, key: string, parent: MIDIInputMap) => void,
      ) => {
        callback(input, input.id, inputs as unknown as MIDIInputMap);
      },
    };
    const access = Object.assign(new EventTarget(), {
      inputs,
    }) as unknown as MIDIAccess;
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () => access,
    });
    window.__tonnetzMidi = {
      send(bytes) {
        const event = new Event('midimessage');
        Object.defineProperties(event, {
          data: { value: new Uint8Array(bytes) },
        });
        input.dispatchEvent(event);
      },
    };
  });
}

test('records MIDI notes and undoes the take as one edit', async ({ page }) => {
  await installFakeMidi(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const record = page.getByRole('button', { name: '録音', exact: true });
  const toolbarRows = await page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('.record-button');
    if (button === null) return { before: 0, after: 0 };
    const rowCount = () =>
      new Set(
        Array.from(
          document.querySelectorAll<HTMLElement>('.toolbar-group'),
        ).map((group) => Math.round(group.getBoundingClientRect().top)),
      ).size;
    const display = button.style.display;
    button.style.display = 'none';
    const before = rowCount();
    button.style.display = display;
    return { before, after: rowCount() };
  });
  expect(toolbarRows.after).toBeLessThanOrEqual(toolbarRows.before);

  await record.click();
  await expect(page.getByRole('alert')).toContainText(
    'MIDI入力機器に接続してから録音してください。',
  );
  await expect(record).toHaveAttribute('aria-pressed', 'false');

  await page.getByText('機器を接続', { exact: true }).click();
  await page
    .getByRole('button', { name: 'Fake Keyboard', exact: true })
    .click();
  await expect(
    page.locator('.device-menu-summary').locator('..'),
  ).toHaveAttribute('aria-label', '入力: Fake Keyboard');

  const idleColor = await record.evaluate(
    (button) => getComputedStyle(button).color,
  );
  await record.click();
  await expect(record).toHaveAttribute('aria-pressed', 'true');
  const stop = page.getByRole('button', { name: '停止', exact: true });
  await expect(stop).toBeVisible();
  const recordingColor = await record.evaluate(
    (button) => getComputedStyle(button).color,
  );
  expect(recordingColor).not.toBe(idleColor);

  await page.evaluate(() => window.__tonnetzMidi?.send([0x90, 60, 100]));
  await expect(page.locator('.piano-preview-shape')).toBeVisible();
  await page.locator('.toolbar').screenshot({
    path: 'test-results/recording-toolbar.png',
  });
  await page.waitForTimeout(100);
  await page.evaluate(() => window.__tonnetzMidi?.send([0x80, 60, 0]));
  await expect(page.locator('.piano-note')).toHaveCount(1);

  await page.evaluate(() => window.__tonnetzMidi?.send([0x90, 64, 96]));
  await expect(page.locator('.piano-preview-shape')).toBeVisible();
  await page.waitForTimeout(100);
  await page.evaluate(() => window.__tonnetzMidi?.send([0x80, 64, 0]));
  await expect(page.locator('.piano-note')).toHaveCount(2);

  await record.click();
  await expect(record).toHaveAttribute('aria-pressed', 'false');
  await expect(stop).toBeVisible();
  await expect(page.locator('.piano-note--selected')).toHaveCount(2);
  await stop.click();
  await page.keyboard.press('Control+z');
  await expect(page.locator('.piano-note')).toHaveCount(0);
});

test('saves recording latency correction and restores it after reload', async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '音とMIDI機器', exact: true }).click();

  const dialog = page.getByRole('dialog', { name: '音とMIDI機器' });
  await dialog
    .getByRole('combobox', { name: '入力機器' })
    .selectOption({ label: 'Fake Keyboard' });
  const latency = dialog.getByRole('spinbutton', {
    name: '録音の遅延の補正',
  });
  await expect(dialog).toBeVisible();
  await latency.fill('120');
  await latency.press('Enter');
  await expect(latency).toHaveValue('120');
  await dialog.screenshot({ path: 'test-results/sound-dialog.png' });
  await dialog.getByRole('button', { name: '閉じる' }).click();

  await expect
    .poll(() =>
      page.evaluate(() => {
        const saved = localStorage.getItem('tonnetz-roll.settings');
        if (saved === null) return null;
        const settings = JSON.parse(saved) as {
          sound?: { recordingLatencyMs?: unknown };
        };
        return settings.sound?.recordingLatencyMs ?? null;
      }),
    )
    .toBe(120);

  await page.reload();
  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '音とMIDI機器', exact: true }).click();
  const reloadedDialog = page.getByRole('dialog', {
    name: '音とMIDI機器',
  });
  await reloadedDialog
    .getByRole('combobox', { name: '入力機器' })
    .selectOption({ label: 'Fake Keyboard' });
  await expect(
    reloadedDialog.getByRole('spinbutton', {
      name: '録音の遅延の補正',
    }),
  ).toHaveValue('120');
});
