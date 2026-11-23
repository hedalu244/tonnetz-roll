import { expect, test } from '@playwright/test';

type MidiBridge = Readonly<{ send(bytes: readonly number[]): void }>;

declare global {
  interface Window {
    __tonnetzMidi?: MidiBridge;
  }
}

test('connects a fake MIDI keyboard and creates a note on key release', async ({
  page,
}) => {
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
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();
  await page.getByText('機器を接続', { exact: true }).click();
  await page
    .getByRole('button', { name: 'Fake Keyboard', exact: true })
    .click();
  const midiMenu = page.locator('.device-menu-summary').locator('..');
  await expect(midiMenu).toHaveAttribute('aria-label', '入力: Fake Keyboard');

  await page.evaluate(() => window.__tonnetzMidi?.send([0x90, 60, 100]));
  await page.evaluate(() => window.__tonnetzMidi?.send([0x80, 60, 0]));

  await expect(page.locator('.piano-note[data-step="0"]')).toHaveCount(1);
});
