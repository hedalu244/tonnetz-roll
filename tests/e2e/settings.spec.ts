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

test('opens keymap settings and assigns Escape after explicit capture', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  await expect(dialog).toBeVisible();
  const row = dialog.locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: '追加' }).click();
  await dialog.getByRole('button', { name: '取得開始' }).click();
  await page.keyboard.press('Escape');
  await expect(dialog.getByText('候補:')).toBeVisible();
  await dialog.getByRole('button', { name: '確定' }).click();
  await expect(
    dialog.getByRole('alertdialog', { name: 'キーの競合' }),
  ).toBeVisible();
  await dialog
    .getByRole('button', { name: '競合するキーを解除して適用' })
    .click();
  await expect(row.getByText('割り当てなし')).toHaveCount(0);
  await expect(row.locator('kbd').last()).toContainText('Escape');
  await dialog.getByRole('button', { name: '閉じる' }).last().click();
  await page.reload();
  await page.getByTestId('keymap-open').click();
  await expect(
    page.locator('[data-command="toggle-snap"] kbd').last(),
  ).toContainText('Escape');
});

test('adds, replaces, and removes a keymap binding', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: '追加' }).click();
  await dialog.getByRole('button', { name: '取得開始' }).click();
  await page.keyboard.press('z');
  await dialog.getByRole('button', { name: '確定' }).click();
  await expect(row.locator('kbd').last()).toHaveText('z');
  const snap = page.getByRole('button', { name: /^スナップ:/ });
  const wasOn = (await snap.getAttribute('aria-pressed')) === 'true';
  await page.getByRole('img', { name: 'Tonnetz Roll エディタ' }).focus();
  await page.keyboard.press('z');
  await expect(snap).toHaveAttribute('aria-pressed', String(!wasOn));

  await row.getByRole('button', { name: 'zを置換' }).click();
  await dialog.getByRole('button', { name: '取得開始' }).click();
  await page.keyboard.press('x');
  await dialog.getByRole('button', { name: '確定' }).click();
  await expect(row.locator('kbd').last()).toHaveText('x');
  await expect(row.locator('kbd')).toHaveCount(2);

  await row.getByRole('button', { name: 'スナップ切替のxを削除' }).click();
  await expect(row.locator('kbd')).toHaveCount(1);
});

test('replaces only the selected binding among multiple bindings', async ({
  page,
}) => {
  await setKeymap(page, {
    'toggle-snap': [
      { key: 'x', ctrl: false, shift: false, alt: false, meta: false },
      { key: 'y', ctrl: false, shift: false, alt: false, meta: false },
    ],
  });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: 'スナップ切替のyを置換' }).click();
  await dialog.getByRole('button', { name: '取得開始' }).click();
  await page.keyboard.press('z');
  await dialog.getByRole('button', { name: '確定' }).click();
  await expect(row.locator('kbd')).toHaveText(['x', 'z']);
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

test('restores one command and the whole keymap without overwriting unrelated bindings', async ({
  page,
}) => {
  await setKeymap(page, {
    'toggle-snap': [
      { key: 'x', ctrl: false, shift: false, alt: false, meta: false },
    ],
    'toggle-loop': [
      { key: 'z', ctrl: false, shift: false, alt: false, meta: false },
    ],
    cancel: [],
  });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  await expect(dialog.locator('[data-command]')).toHaveCount(43);
  await expect(
    dialog.locator('[data-command="move-selection-to-edit-track"]'),
  ).toContainText('割り当てなし');
  await dialog
    .locator('[data-command="toggle-snap"]')
    .getByRole('button', { name: '既定に戻す' })
    .click();
  await expect(
    dialog.locator('[data-command="toggle-snap"] kbd'),
  ).toContainText('n');
  await dialog.getByRole('button', { name: 'すべて既定に戻す' }).click();
  await expect(
    dialog.locator('[data-command="toggle-loop"] kbd').first(),
  ).toContainText('l');
});

test('restoring a command reports every conflict and can be cancelled or resolved', async ({
  page,
}) => {
  await setKeymap(page, {
    'save-project': [],
    'toggle-snap': [
      { key: 'x', ctrl: false, shift: false, alt: false, meta: false },
    ],
    'save-project-as': [
      { key: 's', ctrl: true, shift: false, alt: false, meta: false },
      { key: 't', ctrl: true, shift: false, alt: false, meta: false },
    ],
    'open-project': [
      { key: 's', ctrl: false, shift: false, alt: false, meta: true },
      { key: 'o', ctrl: true, shift: false, alt: false, meta: false },
    ],
  });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const restore = dialog.locator('[data-command="save-project"]');
  await restore.getByRole('button', { name: '既定に戻す' }).click();
  const conflict = dialog.getByRole('alertdialog');
  await expect(conflict).toContainText('Ctrl+s');
  await expect(conflict).toContainText('Meta+s');
  await expect(conflict).toContainText('名前を付けて保存');
  await expect(conflict).toContainText('プロジェクトを開く');
  await conflict.getByRole('button', { name: '戻る' }).click();
  await expect(restore.locator('kbd')).toHaveCount(0);
  await restore.getByRole('button', { name: '既定に戻す' }).click();
  await dialog
    .getByRole('alertdialog')
    .getByRole('button', { name: '競合するキーを解除して適用' })
    .click();
  await expect(restore.locator('kbd')).toHaveCount(2);
  await expect(
    dialog.locator('[data-command="save-project-as"] kbd'),
  ).toHaveText(['Ctrl+t']);
  await expect(dialog.locator('[data-command="open-project"] kbd')).toHaveText([
    'Ctrl+o',
  ]);
  await expect(dialog.locator('[data-command="toggle-snap"] kbd')).toHaveText(
    'x',
  );
});

test('keyboard starts capture without capturing its activation key and captures Escape', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: '追加' }).click();
  const start = dialog.getByRole('button', { name: '取得開始' });
  await start.focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('キーを押してください')).toBeVisible();
  await expect(dialog.getByText('候補を確認してください')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog.getByText('候補を確認してください')).toBeVisible();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '確定' }).click();
  await dialog
    .getByRole('alertdialog')
    .getByRole('button', { name: '競合するキーを解除して適用' })
    .click();
  await expect(row.locator('kbd').last()).toHaveText('Escape');

  await row.getByRole('button', { name: '追加' }).click();
  await dialog.getByRole('button', { name: '取得開始' }).click();
  await page.keyboard.press('Shift+Escape');
  await expect(dialog.getByText('候補を確認してください')).toBeVisible();
  await expect(dialog.locator('.keymap-capture kbd')).toHaveText(
    'Shift+Escape',
  );
  await dialog.getByRole('button', { name: 'やり直す', exact: true }).click();
  await page.keyboard.press('Enter');
  await expect(dialog.locator('.keymap-capture kbd')).toHaveText('Enter');
});

test('capture supports Tab and Space and ignores keyboard cancellation', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: '追加' }).click();
  await dialog.getByRole('button', { name: '取得開始' }).click();
  await page.keyboard.press('Tab');
  await expect(dialog.getByText('候補を確認してください')).toBeVisible();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'やり直す', exact: true }).click();
  await page.keyboard.press('Space');
  await expect(dialog.getByText('候補を確認してください')).toBeVisible();
  await expect(dialog).toBeVisible();
});

test('capture cancellation requires a mouse click and focus loss resumes capture', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  await dialog
    .locator('[data-command="toggle-snap"]')
    .getByRole('button', { name: '追加' })
    .click();
  await dialog.getByRole('button', { name: '取得開始' }).click();
  await dialog.getByRole('button', { name: 'キャンセル', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('キーを押してください')).toBeVisible();
  await dialog.getByRole('button', { name: 'キー取得中' }).focus();
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(dialog.getByText('キー取得を再開しています')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(dialog.getByText('キーを押してください')).toBeVisible();
  await dialog.getByRole('button', { name: 'キャンセル', exact: true }).click();
  await expect(dialog.getByText('キー取得を開始してください')).toHaveCount(0);
});

test('consumes a held candidate key through confirmation and dialog close', async ({
  page,
}) => {
  await setKeymap(page, { 'seek-next-grid': [] });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="seek-next-grid"]');
  await row.getByRole('button', { name: '追加' }).click();
  await dialog.getByRole('button', { name: '取得開始' }).click();
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'x',
        code: 'KeyX',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(dialog.getByText('候補を確認してください')).toBeVisible();
  await dialog.getByRole('button', { name: '確定' }).click();
  await dialog
    .getByRole('button', { name: '閉じる', exact: true })
    .last()
    .click();
  const editor = page.getByRole('img', { name: 'Tonnetz Roll エディタ' });
  await editor.focus();
  const head = page.locator('.head-status output');
  const beforeRepeat = await head.textContent();
  const repeatPrevented = await page.evaluate(() => {
    const event = new KeyboardEvent('keydown', {
      key: 'x',
      code: 'KeyX',
      bubbles: true,
      cancelable: true,
      repeat: true,
    });
    document.activeElement?.dispatchEvent(event);
    return event.defaultPrevented;
  });
  expect(repeatPrevented).toBe(true);
  await expect(dialog).not.toBeVisible();
  await expect(head).toHaveText(beforeRepeat ?? '');
  await editor.evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent('keyup', {
        key: 'x',
        code: 'KeyX',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.keyboard.press('x');
  await expect(head).not.toHaveText(beforeRepeat ?? '');
});
