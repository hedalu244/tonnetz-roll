import { expect, test } from '@playwright/test';

async function setKeymap(
  page: import('@playwright/test').Page,
  keymap: Record<
    string,
    readonly Readonly<{
      key: string;
      ctrl: boolean;
      shift: boolean;
      alt: boolean;
      meta: boolean;
    }>[]
  >,
) {
  await page.addInitScript((storedKeymap) => {
    localStorage.setItem(
      'tonnetz-roll.settings',
      JSON.stringify({ version: 0, keymap: storedKeymap }),
    );
  }, keymap);
}

test('restores the editing head preference and grid after reload', async ({
  page,
}) => {
  await page.goto('/');
  const headControl = page.getByTitle('ノートを入力した後の編集ヘッドの位置');
  await headControl.click();
  await page.getByLabel('スナップ間隔').selectOption('0.5');

  await expect
    .poll(async () =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('drag-end');
  const storedSettings = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  expect(JSON.parse(storedSettings ?? 'null')).toMatchObject({ version: 0 });
  await page.reload();

  await expect(headControl).toContainText('終点に移動');
  await expect(page.getByLabel('スナップ間隔')).toHaveValue('0.5');
});

test('uses editor focus for assigned Tab and preserves native Tab elsewhere', async ({
  page,
}) => {
  await setKeymap(page, {
    'toggle-snap': [
      { key: 'Tab', ctrl: false, shift: false, alt: false, meta: false },
    ],
  });
  await page.goto('/');
  const snap = page.getByRole('button', { name: /^スナップ:/ });
  await expect(snap).toContainText('ON');

  await page.keyboard.press('Tab');
  await expect(page.locator(':focus')).not.toHaveClass(/editor-svg/);
  await expect(snap).toContainText('ON');

  const editor = page.getByRole('img', { name: 'Tonnetz Roll エディタ' });
  await editor.click({ position: { x: 20, y: 20 } });
  await expect(editor).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(snap).toContainText('OFF');
  await expect(editor).toBeFocused();
});

test('ignores shortcut input in fields and suppresses repeat without repeating actions', async ({
  page,
}) => {
  await setKeymap(page, {
    'toggle-snap': [
      { key: 'x', ctrl: false, shift: false, alt: false, meta: false },
    ],
  });
  await page.goto('/');
  const snap = page.getByRole('button', { name: /^スナップ:/ });
  await page.getByRole('spinbutton', { name: 'テンポ' }).focus();
  await page.keyboard.press('x');
  await expect(snap).toContainText('ON');

  const editor = page.getByRole('img', { name: 'Tonnetz Roll エディタ' });
  await editor.focus();
  await expect(editor).toBeFocused();
  const repeatWasPrevented = await page.evaluate(() => {
    const event = new KeyboardEvent('keydown', {
      key: 'x',
      bubbles: true,
      cancelable: true,
      repeat: true,
    });
    document.activeElement?.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(repeatWasPrevented).toBe(true);
  await expect(snap).toContainText('ON');
});

test('keeps button activation native when Enter and Space are shortcuts', async ({
  page,
}) => {
  const chord = (key: string) => ({
    key,
    ctrl: false,
    shift: false,
    alt: false,
    meta: false,
  });
  await setKeymap(page, {
    'toggle-playback': [],
    'toggle-snap': [chord('Enter'), chord('Space')],
  });
  await page.goto('/');
  const snap = page.getByRole('button', { name: /^スナップ:/ });
  const loop = page.getByRole('button', { name: 'ループ' });
  await loop.focus();
  await page.keyboard.press('Enter');
  await expect(loop).toHaveAttribute('aria-pressed', 'true');
  await expect(snap).toContainText('ON');
  await page.keyboard.press('Space');
  await expect(loop).toHaveAttribute('aria-pressed', 'false');
  await expect(snap).toContainText('ON');

  const editor = page.getByRole('img', { name: 'Tonnetz Roll エディタ' });
  await editor.focus();
  await expect(editor).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(snap).toContainText('OFF');
  await expect(loop).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('Space');
  await expect(snap).toContainText('ON');
});

test('ignores composing and AltGraph events and accepts repeatable shortcut repeats', async ({
  page,
}) => {
  await setKeymap(page, {
    'toggle-snap': [
      { key: 'x', ctrl: false, shift: false, alt: false, meta: false },
    ],
    'seek-next-grid': [
      { key: 'y', ctrl: false, shift: false, alt: false, meta: false },
    ],
  });
  await page.goto('/');
  const editor = page.getByRole('img', { name: 'Tonnetz Roll エディタ' });
  await editor.focus();
  const dispatchBlockedEvent = async (
    kind: 'composing' | 'altGraph' | 'handled',
  ) =>
    page.evaluate((eventKind) => {
      const event = new KeyboardEvent('keydown', {
        key: 'x',
        bubbles: true,
        cancelable: true,
        isComposing: eventKind === 'composing',
      });
      Object.defineProperty(event, 'getModifierState', {
        value: (modifier: string) =>
          modifier === 'AltGraph' && eventKind === 'altGraph',
      });
      if (eventKind === 'handled') event.preventDefault();
      document.activeElement?.dispatchEvent(event);
      return event.defaultPrevented;
    }, kind);
  const snap = page.getByRole('button', { name: /^スナップ:/ });
  expect(await dispatchBlockedEvent('composing')).toBe(false);
  await expect(snap).toContainText('ON');
  expect(await dispatchBlockedEvent('altGraph')).toBe(false);
  await expect(snap).toContainText('ON');
  expect(await dispatchBlockedEvent('handled')).toBe(true);
  await expect(snap).toContainText('ON');

  const head = page.locator('.head-status output');
  const before = await head.textContent();
  const repeatAdvancedHead = await page.evaluate(() => {
    const event = new KeyboardEvent('keydown', {
      key: 'y',
      bubbles: true,
      cancelable: true,
      repeat: true,
    });
    document.activeElement?.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(repeatAdvancedHead).toBe(true);
  await expect(head).not.toHaveText(before ?? '');
});
