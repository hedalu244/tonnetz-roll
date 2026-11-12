import { expect, test } from '@playwright/test';
import { expectWarningColor } from './warning-color';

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

test('restores keymap, palette, and general preferences after reload', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const keymap = page.getByRole('dialog', { name: 'キーマップ設定' });
  await keymap
    .locator('[data-command="toggle-snap"]')
    .getByRole('button', { name: '追加' })
    .click();
  await page.keyboard.press('z');
  await keymap
    .getByRole('dialog', { name: 'キー入力' })
    .getByRole('button', { name: '追加' })
    .click();
  await keymap.getByRole('button', { name: '閉じる' }).last().click();

  await page.getByRole('button', { name: '配色' }).click();
  const appearance = page.getByRole('dialog', { name: '配色', exact: true });
  await appearance.getByLabel('音の配色').selectOption('pitch-class');
  await appearance.getByRole('button', { name: '閉じる' }).click();

  await page.getByTitle('ノートを入力した後の編集ヘッドの位置').click();
  await page.getByLabel('スナップ間隔').selectOption('0.5');
  await expect
    .poll(async () =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('z');
  await page.reload();

  await page.getByTestId('keymap-open').click();
  await expect(
    page.locator('[data-command="toggle-snap"] kbd').last(),
  ).toHaveText('Z');
  await page
    .getByRole('dialog', { name: 'キーマップ設定' })
    .getByRole('button', { name: '閉じる' })
    .last()
    .click();
  await expect(
    page.getByTitle('ノートを入力した後の編集ヘッドの位置'),
  ).toContainText('終点に移動');
  await expect(page.getByLabel('スナップ間隔')).toHaveValue('0.5');
  await page.getByRole('button', { name: '配色' }).click();
  await expect(
    page
      .getByRole('dialog', { name: '配色', exact: true })
      .getByLabel('音の配色'),
  ).toHaveValue('pitch-class');
});

test('opens keymap settings and assigns Escape from immediate capture', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  await expect(dialog).toBeVisible();
  const row = dialog.locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: '追加' }).click();
  await page.keyboard.press('Escape');
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await expect(input.getByRole('status').locator('kbd')).toHaveText('Escape');
  await expect(row.getByText('割り当てなし')).toHaveCount(0);
  await input.getByRole('button', { name: '追加' }).click();
  await expect(row.locator('kbd').last()).toHaveText('Escape');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  await page.getByTestId('keymap-open').click();
  await expect(
    page.locator('[data-command="toggle-snap"] kbd').last(),
  ).toContainText('Escape');
});

test('replacement input starts empty, preserves the original chord, and restores focus after relabeling', async ({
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
  const row = page
    .getByRole('dialog', { name: 'キーマップ設定' })
    .locator('[data-command="toggle-snap"]');
  const replace = row.getByRole('button', { name: 'スナップ切替のYを置換' });
  await replace.click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await expect(
    input.getByRole('heading', { name: 'スナップ切替', exact: true }),
  ).toBeVisible();
  await expect(
    input.getByRole('status', {
      name: '入力候補: キーを入力してください',
    }),
  ).toBeVisible();
  await expect(input.locator('.keymap-original kbd')).toHaveText('Y');
  await expect(input.getByRole('button', { name: '置換' })).toBeDisabled();
  await page.keyboard.press('z');
  await expect(input.getByRole('status').locator('kbd')).toHaveText('Z');
  await expect(input.locator('.keymap-original kbd')).toHaveText('Y');
  await input.getByRole('button', { name: '置換' }).click();
  const replaced = row.getByRole('button', { name: 'スナップ切替のZを置換' });
  await expect(replaced).toBeFocused();
  await expect(row.locator('kbd')).toHaveText(['X', 'Z']);
  await replaced.click();
  await expect(input.locator('.keymap-original kbd')).toHaveText('Z');
  await expect(input.getByRole('button', { name: '置換' })).toBeDisabled();
  await page.keyboard.press('z');
  await expect(input.getByRole('status').locator('kbd')).toHaveText('Z');
  await input.getByRole('button', { name: '置換' }).click();
  await expect(replaced).toBeFocused();
  await expect(row.locator('kbd')).toHaveText(['X', 'Z']);
});

test('replacement focus follows its chord when duplicate removal shifts the row', async ({
  page,
}) => {
  await setKeymap(page, {
    'toggle-snap': ['x', 'y', 'z'].map((key) => ({
      key,
      ctrl: false,
      shift: false,
      alt: false,
      meta: false,
    })),
  });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const row = page
    .getByRole('dialog', { name: 'キーマップ設定' })
    .locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: 'スナップ切替のYを置換' }).click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await page.keyboard.press('x');
  await input.getByRole('button', { name: '置換' }).click();

  await expect(row.locator('kbd')).toHaveText(['X', 'Z']);
  await expect(
    row.getByRole('button', { name: 'スナップ切替のXを置換' }),
  ).toBeFocused();

  await row.getByRole('button', { name: 'スナップ切替のZを置換' }).click();
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'X',
        code: 'KeyX',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await input.getByRole('button', { name: '置換' }).click();
  await expect(row.locator('kbd')).toHaveText('X');
  await expect(
    row.getByRole('button', { name: 'スナップ切替のXを置換' }),
  ).toBeFocused();
});

test('addition starts unassigned and keeps one confirm and cancel control', async ({
  page,
}) => {
  await setKeymap(page, { 'move-selection-to-edit-track': [] });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const row = page
    .getByRole('dialog', { name: 'キーマップ設定' })
    .locator('[data-command="move-selection-to-edit-track"]');
  await row.getByRole('button', { name: '追加' }).click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await expect(
    input.getByRole('heading', {
      name: '編集対象トラックへ移動',
      exact: true,
    }),
  ).toBeVisible();
  await expect(
    input.getByRole('status', {
      name: '入力候補: キーを入力してください',
    }),
  ).toBeVisible();
  await expect(input.getByRole('button', { name: '追加' })).toBeDisabled();
  await expect(input.getByRole('button', { name: '追加' })).toHaveCount(1);
  await expect(input.getByRole('button', { name: 'キャンセル' })).toHaveCount(
    1,
  );
  await expect(input.locator('h2')).toHaveText('編集対象トラックへ移動');
  await expect(input.locator('p')).toHaveCount(0);
});

test('duplicate addition is announced and confirmation leaves the binding unchanged', async ({
  page,
}) => {
  await setKeymap(page, {
    'toggle-snap': [
      { key: 'x', ctrl: false, shift: false, alt: false, meta: false },
    ],
  });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const row = page
    .getByRole('dialog', { name: 'キーマップ設定' })
    .locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: '追加' }).click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await page.keyboard.press('x');
  await expect(
    input.getByText('このキーはすでに割り当てられています。'),
  ).toBeVisible();
  await expect(input.getByRole('button', { name: '追加' })).toBeEnabled();
  await input.getByRole('button', { name: '追加' }).click();
  await expect(row.locator('kbd')).toHaveText('X');
});

test('invalid input preserves a candidate and cancellation does not save it', async ({
  page,
}) => {
  await setKeymap(page, { 'toggle-snap': [] });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: '追加' }).click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  const savedBefore = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  await page.keyboard.press('x');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(savedBefore);
  await page.evaluate(() => {
    const dispatch = (
      key: string,
      options: { isComposing?: boolean; altGraph?: boolean; repeat?: boolean },
    ) => {
      const event = new KeyboardEvent('keydown', {
        key,
        bubbles: true,
        cancelable: true,
        isComposing: options.isComposing ?? false,
        repeat: options.repeat ?? false,
      });
      Object.defineProperty(event, 'getModifierState', {
        value: (modifier: string) =>
          modifier === 'AltGraph' && options.altGraph === true,
      });
      document.activeElement?.dispatchEvent(event);
    };
    dispatch('z', { isComposing: true });
    dispatch('z', { altGraph: true });
    dispatch('Shift', {});
    dispatch('Dead', {});
    dispatch('z', { repeat: true });
  });
  await expect(input.getByRole('status').locator('kbd')).toHaveText('X');
  await expect(input).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(savedBefore);
  await input.getByRole('button', { name: 'キャンセル' }).click();
  await expect(row.locator('kbd')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(savedBefore);
});

test('input modal blocks background pointer actions and returns focus to the toolbar', async ({
  page,
}) => {
  await page.goto('/');
  const toolbarButton = page.getByTestId('keymap-open');
  await toolbarButton.click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const parentClose = dialog.getByRole('button', { name: '閉じる' }).last();
  await dialog
    .locator('[data-command="toggle-snap"]')
    .getByRole('button', { name: '追加' })
    .click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  expect(await input.evaluate((element) => element.matches(':modal'))).toBe(
    true,
  );
  const background = await parentClose.boundingBox();
  if (!background) throw new Error('一覧の閉じるボタンが表示されていません');
  await page.mouse.click(
    background.x + background.width / 2,
    background.y + background.height / 2,
  );
  await expect(input).toBeVisible();
  await expect(dialog).toBeVisible();
  await input.getByRole('button', { name: 'キャンセル' }).click();
  await dialog.getByRole('button', { name: '閉じる' }).last().click();
  await expect(toolbarButton).toBeFocused();
});

test('input cancellation leaves active playback running', async ({ page }) => {
  await page.goto('/');
  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-midi="60"]',
  );
  const bounds = await key.boundingBox();
  if (!bounds) throw new Error('鍵盤の座標を取得できません');
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width / 2 + 300,
    bounds.y + bounds.height / 2,
    { steps: 8 },
  );
  await page.mouse.up();
  await expect(page.locator('.piano-note[data-midi="60"]')).toHaveCount(1);
  const loop = page.getByRole('button', { name: 'ループ', exact: true });
  await loop.click();
  await expect(loop).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '再生', exact: true }).click();
  const stop = page.getByRole('button', { name: '停止', exact: true });
  await expect(stop).toBeVisible();
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  await dialog
    .locator('[data-command="toggle-snap"]')
    .getByRole('button', { name: '追加' })
    .click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await page.keyboard.press('Space');
  await expect(input.getByRole('status').locator('kbd')).toHaveText('Space');
  await expect(stop).toBeVisible();
  await input.getByRole('button', { name: 'キャンセル' }).click();
  await expect(stop).toBeVisible();
  await dialog.getByRole('button', { name: '閉じる' }).last().click();
  await stop.click();
});

test('adds, replaces, and removes a keymap binding', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: '追加' }).click();
  await page.keyboard.press('z');
  await page
    .getByRole('dialog', { name: 'キー入力' })
    .getByRole('button', { name: '追加' })
    .click();
  await expect(row.locator('kbd').last()).toHaveText('Z');
  const snap = page.getByRole('button', { name: /^スナップ:/ });
  const wasOn = (await snap.getAttribute('aria-pressed')) === 'true';
  const editor = page.getByRole('img', { name: 'Tonnetz Roll エディタ' });
  await editor.focus();
  await page.keyboard.press('z');
  await expect(snap).toHaveAttribute('aria-pressed', String(wasOn));
  await dialog.getByRole('button', { name: '閉じる' }).last().click();
  await editor.focus();
  await page.keyboard.press('z');
  await expect(snap).toHaveAttribute('aria-pressed', String(!wasOn));

  await page.getByTestId('keymap-open').click();
  await row.getByRole('button', { name: 'Zを置換' }).click();
  await page.keyboard.press('x');
  await page
    .getByRole('dialog', { name: 'キー入力' })
    .getByRole('button', { name: '置換' })
    .click();
  await expect(row.locator('kbd').last()).toHaveText('X');
  await expect(row.locator('kbd')).toHaveCount(2);

  await row.getByRole('button', { name: 'スナップ切替のXを削除' }).click();
  await expect(row.locator('kbd')).toHaveCount(1);
});

test('captures and runs a shifted symbol binding', async ({ page }) => {
  await setKeymap(page, { 'toggle-snap': [] });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: '追加' }).click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: '!',
        code: 'Digit1',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(input.getByRole('status').locator('kbd')).toHaveText('Shift+!');
  await page
    .getByRole('dialog', { name: 'キー入力' })
    .getByRole('button', { name: '追加' })
    .click();
  await expect(row.locator('kbd').last()).toHaveText('Shift+!');
  await dialog.getByRole('button', { name: '閉じる' }).last().click();

  const editor = page.getByRole('img', { name: 'Tonnetz Roll エディタ' });
  const snap = page.getByRole('button', { name: /^スナップ:/ });
  const before = await snap.getAttribute('aria-pressed');
  await editor.focus();
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: '!',
        code: 'Digit1',
        shiftKey: true,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(snap).toHaveAttribute('aria-pressed', String(before !== 'true'));
});

test('Escape closes local dialogs after the cancel shortcut is unassigned', async ({
  page,
}) => {
  await setKeymap(page, { cancel: [] });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const keymap = page.getByRole('dialog', { name: 'キーマップ設定' });
  await page.keyboard.press('Escape');
  await expect(keymap).not.toBeVisible();

  await page.getByRole('button', { name: '配色' }).click();
  const appearance = page.getByRole('dialog', { name: '配色', exact: true });
  await appearance.getByLabel('テーマ', { exact: true }).selectOption('custom');
  await appearance
    .getByRole('button', { name: '背景 の色を選ぶ', exact: true })
    .click();
  const picker = appearance.getByRole('dialog', { name: '背景 の色選択' });
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).not.toBeVisible();
  await expect(appearance).toBeVisible();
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
  await row.getByRole('button', { name: 'スナップ切替のYを置換' }).click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await expect(input).toBeVisible();
  await expect(input.getByRole('status', { name: /入力候補/ })).toBeFocused();
  await page.keyboard.press('z');
  await input.getByRole('button', { name: '置換' }).click();
  await expect(row.locator('kbd')).toHaveText(['X', 'Z']);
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
  await page.getByRole('button', { name: '配色' }).click();
  const appearance = page.getByRole('dialog', { name: '配色', exact: true });
  await appearance.getByLabel('音の配色').selectOption('pitch-class');
  await appearance.getByRole('button', { name: '閉じる' }).click();
  await page.getByTitle('ノートを入力した後の編集ヘッドの位置').click();
  await page.getByLabel('スナップ間隔').selectOption('0.5');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const settings = JSON.parse(
          localStorage.getItem('tonnetz-roll.settings') ?? 'null',
        ) as {
          preferences: {
            headAfterInsert: string;
            grid: { noteQuarters: number };
          };
          appearance: { notes: { soundSource: string } };
        };
        return [
          settings.preferences.headAfterInsert,
          settings.preferences.grid.noteQuarters,
          settings.appearance.notes.soundSource,
        ];
      }),
    )
    .toEqual(['drag-end', 0.5, 'pitch-class']);
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  await expect(dialog.locator('[data-command]')).toHaveCount(43);
  await expect(
    dialog.locator('[data-command="move-selection-to-edit-track"]'),
  ).toContainText('割り当てなし');
  const moveSelection = dialog.locator(
    '[data-command="move-selection-to-edit-track"]',
  );
  await moveSelection.getByRole('button', { name: '追加' }).click();
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'F12',
        code: 'F12',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page
    .getByRole('dialog', { name: 'キー入力' })
    .getByRole('button', { name: '追加' })
    .click();
  await expect(moveSelection.locator('kbd')).toHaveText('F12');
  await dialog
    .locator('[data-command="toggle-snap"]')
    .getByRole('button', { name: '既定に戻す' })
    .click();
  await expect(
    dialog.locator('[data-command="toggle-snap"] kbd'),
  ).toContainText('N');
  const settingsBeforeRestore = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  const unrelatedSettingsBeforeRestore = await page.evaluate(() => {
    const settings = JSON.parse(
      localStorage.getItem('tonnetz-roll.settings') ?? '{}',
    ) as Record<string, unknown>;
    delete settings.keymap;
    return JSON.stringify(settings);
  });
  await dialog.getByRole('button', { name: 'すべて既定に戻す' }).click();
  const confirmation = page.getByRole('dialog', {
    name: 'すべてのキー割り当てを既定に戻しますか？',
  });
  await expect(confirmation).toBeVisible();
  await expect(confirmation.getByRole('button')).toHaveCount(2);
  await expect(
    confirmation.getByRole('button', { name: 'キャンセル' }),
  ).toBeFocused();
  await expect(
    dialog.locator('[data-command="toggle-loop"] kbd').first(),
  ).toHaveText('Z');
  await expect(confirmation).toContainText('カスタム割り当ては失われます');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(settingsBeforeRestore);
  const dialogBounds = await dialog.boundingBox();
  if (!dialogBounds) throw new Error('キーマップ一覧が表示されていません');
  await page.mouse.click(dialogBounds.x + 12, dialogBounds.y + 12);
  await expect(confirmation).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(settingsBeforeRestore);
  await page.keyboard.press('Escape');
  await expect(confirmation).not.toBeVisible();
  await expect(
    dialog.locator('[data-command="toggle-loop"] kbd').first(),
  ).toHaveText('Z');
  await expect(
    dialog.getByRole('button', { name: 'すべて既定に戻す' }),
  ).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(settingsBeforeRestore);
  await dialog.getByRole('button', { name: 'すべて既定に戻す' }).click();
  await page
    .getByRole('dialog', {
      name: 'すべてのキー割り当てを既定に戻しますか？',
    })
    .getByRole('button', { name: 'キャンセル' })
    .click();
  const unrelatedSettingsAfterRestore = await page.evaluate(() => {
    const settings = JSON.parse(
      localStorage.getItem('tonnetz-roll.settings') ?? '{}',
    ) as Record<string, unknown>;
    delete settings.keymap;
    return JSON.stringify(settings);
  });
  expect(unrelatedSettingsAfterRestore).toBe(unrelatedSettingsBeforeRestore);
  await expect(
    dialog.locator('[data-command="toggle-loop"] kbd').first(),
  ).toHaveText('Z');
  await dialog.getByRole('button', { name: 'すべて既定に戻す' }).click();
  const finalConfirmation = page.getByRole('dialog', {
    name: 'すべてのキー割り当てを既定に戻しますか？',
  });
  await expect(
    finalConfirmation.getByRole('button', { name: 'キャンセル' }),
  ).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(
    finalConfirmation.getByRole('button', { name: 'すべて既定に戻す' }),
  ).toBeFocused();
  await page.keyboard.press('Space');
  await expect(
    dialog.locator('[data-command="toggle-loop"] kbd').first(),
  ).toHaveText('L');
  await expect
    .poll(() =>
      page.evaluate(() => {
        const settings = JSON.parse(
          localStorage.getItem('tonnetz-roll.settings') ?? 'null',
        ) as {
          keymap: Record<
            string,
            readonly Readonly<{
              key: string;
              ctrl: boolean;
              shift: boolean;
              alt: boolean;
              meta: boolean;
            }>[]
          >;
        };
        return settings.keymap['toggle-loop'];
      }),
    )
    .toEqual([
      { key: 'l', ctrl: false, shift: false, alt: false, meta: false },
    ]);
  const unrelatedSettingsAfterApproval = await page.evaluate(() => {
    const settings = JSON.parse(
      localStorage.getItem('tonnetz-roll.settings') ?? '{}',
    ) as Record<string, unknown>;
    delete settings.keymap;
    return JSON.stringify(settings);
  });
  expect(unrelatedSettingsAfterApproval).toBe(unrelatedSettingsBeforeRestore);
});

test('keymap bindings stay distinct, readable, and operable at desktop and narrow widths', async ({
  page,
}) => {
  await setKeymap(page, {
    'toggle-snap': [
      { key: 'x', ctrl: false, shift: false, alt: false, meta: false },
      { key: 'Escape', ctrl: true, shift: true, alt: true, meta: true },
    ],
    'move-selection-to-edit-track': [
      { key: 'z', ctrl: true, shift: true, alt: true, meta: true },
    ],
  });
  for (const width of [1280, 720]) {
    await page.setViewportSize({ width, height: 720 });
    await page.goto('/');
    await page.getByTestId('keymap-open').click();
    const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
    const bindings = dialog.locator(
      '[data-command="toggle-snap"] .keymap-binding',
    );
    const longRow = dialog.locator(
      '[data-command="move-selection-to-edit-track"]',
    );
    await expect(bindings).toHaveCount(2);
    await dialog
      .locator('[data-command="toggle-snap"]')
      .evaluate((element) => element.scrollIntoView({ block: 'start' }));
    const layout = await dialog.evaluate((element) => {
      const rect = (target: Element) => {
        const box = target.getBoundingClientRect();
        return { x: box.x, right: box.right, y: box.y, bottom: box.bottom };
      };
      const textRect = (target: Element) => {
        const range = document.createRange();
        range.selectNodeContents(target);
        const box = range.getBoundingClientRect();
        return { x: box.x, right: box.right, y: box.y, bottom: box.bottom };
      };
      const rows = [
        element.querySelector('[data-command="toggle-snap"]')!,
        element.querySelector('[data-command="move-selection-to-edit-track"]')!,
      ];
      const shortBinding = rows[0]!.querySelector('.keymap-binding')!;
      const longBinding = rows[1]!.querySelector('.keymap-binding')!;
      const buttons = rows.map((row) =>
        Array.from(row.querySelectorAll('.keymap-binding button')),
      );
      const bindingsToCheck = [shortBinding, longBinding];
      const keys = bindingsToCheck.map((binding) =>
        rect(binding.querySelector('kbd')!),
      );
      const replace = buttons.map((items) => rect(items[0]!));
      const shortAssignments = Array.from(
        rows[0]!.querySelectorAll('.keymap-binding'),
      ).map(rect);
      const groups = rows.map((row) =>
        rect(row.querySelector('.keymap-bindings')!),
      );
      return {
        labels: rows.map((row) => textRect(row.querySelector('strong')!)),
        bindings: bindingsToCheck.map(rect),
        shortAssignments,
        groups,
        keys,
        replace,
        remove: buttons.map((items) => rect(items[1]!)),
        actions: rows.map((row) => rect(row.querySelector('.keymap-actions')!)),
        listWidth: element.clientWidth,
        listScrollWidth: element.scrollWidth,
        appearance: bindingsToCheck.map((binding) => ({
          fontSize: getComputedStyle(binding.querySelector('kbd')!).fontSize,
          bodyFontSize: getComputedStyle(element).fontSize,
          background: getComputedStyle(binding).backgroundColor,
          radius: getComputedStyle(binding).borderRadius,
        })),
      };
    });
    expect(layout.shortAssignments[1]!.y).toBeGreaterThanOrEqual(
      layout.shortAssignments[0]!.bottom,
    );
    expect(layout.bindings[1]!.y).toBeGreaterThanOrEqual(
      layout.bindings[0]!.bottom,
    );
    if (width > 760) {
      expect(layout.keys[0]!.x).toBeGreaterThanOrEqual(layout.labels[0]!.right);
    } else {
      expect(layout.keys[0]!.y).toBeGreaterThan(layout.labels[0]!.bottom);
    }
    expect(
      Math.abs(layout.replace[0]!.x - layout.replace[1]!.x),
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(layout.remove[0]!.x - layout.remove[1]!.x),
    ).toBeLessThanOrEqual(1);
    expect(layout.replace[0]!.x).toBeGreaterThan(layout.keys[1]!.right);
    if (width > 760) {
      expect(layout.actions[0]!.x).toBeGreaterThan(layout.remove[0]!.right);
      expect(layout.actions[0]!.x - layout.groups[0]!.right).toBeGreaterThan(
        layout.replace[0]!.x - layout.keys[1]!.right,
      );
    } else {
      expect(layout.actions[0]!.y).toBeGreaterThan(layout.groups[0]!.bottom);
      expect(layout.actions[0]!.y - layout.groups[0]!.bottom).toBeGreaterThan(
        layout.shortAssignments[1]!.y - layout.shortAssignments[0]!.bottom,
      );
    }
    expect(layout.listScrollWidth).toBeLessThanOrEqual(layout.listWidth);
    expect(
      Number.parseFloat(layout.appearance[0]!.fontSize),
    ).toBeGreaterThanOrEqual(
      Number.parseFloat(layout.appearance[0]!.bodyFontSize),
    );
    expect(layout.appearance[0]!.background).toBe('rgba(0, 0, 0, 0)');
    expect(layout.appearance[0]!.radius).toBe('0px');
    await expect(bindings.nth(1)).toContainText('Ctrl+Alt+Shift+Meta+Escape');
    await expect(longRow.locator('kbd')).toContainText('Ctrl+Alt+Shift+Meta+Z');
    await expect(
      bindings.nth(1).getByRole('button', { name: /置換/ }),
    ).toBeEnabled();
    await expect(
      bindings.nth(1).getByRole('button', { name: /削除/ }),
    ).toBeEnabled();
    await page.screenshot({
      path: `test-results/keymap-6e-${width}.png`,
      fullPage: false,
    });
    await dialog
      .locator('[data-command="toggle-snap"]')
      .getByRole('button', { name: '追加' })
      .click();
    const input = page.getByRole('dialog', { name: 'キー入力' });
    await page.screenshot({
      path: `test-results/keymap-6d-add-empty-${width}x720.png`,
      fullPage: false,
    });
    await page.keyboard.press('Control+s');
    await expect(input.getByText(/次の割り当てと競合します/)).toBeVisible();
    await expectWarningColor(input.locator('.keymap-conflict-message'));
    await expect(input.getByRole('button', { name: '追加' })).toBeEnabled();
    const inputMetrics = await input.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const bodyFont = Number.parseFloat(
        getComputedStyle(element.querySelector('p')!).fontSize,
      );
      const keyFont = Number.parseFloat(
        getComputedStyle(element.querySelector('kbd')!).fontSize,
      );
      return {
        centerX: rect.left + rect.width / 2,
        centerY: rect.top + rect.height / 2,
        bodyFont,
        keyFont,
      };
    });
    expect(inputMetrics.centerX).toBeCloseTo(width / 2, 0);
    expect(inputMetrics.centerY).toBeCloseTo(360, 0);
    expect(inputMetrics.keyFont).toBeGreaterThanOrEqual(inputMetrics.bodyFont);
    await page.screenshot({
      path: `test-results/keymap-6d-add-candidate-${width}x720.png`,
      fullPage: false,
    });
    await input.getByRole('button', { name: 'キャンセル' }).click();
    const replace = bindings.nth(0).getByRole('button', { name: /置換/ });
    await replace.click();
    const replacement = page.getByRole('dialog', { name: 'キー入力' });
    await expect(
      replacement.getByRole('button', { name: '置換' }),
    ).toBeDisabled();
    await page.screenshot({
      path: `test-results/keymap-6d-replace-empty-${width}x720.png`,
      fullPage: false,
    });
    await page.keyboard.press('q');
    await expect(
      replacement.getByRole('status', { name: /入力候補/ }).locator('kbd'),
    ).toHaveText('Q');
    await expect(replacement.locator('.keymap-original kbd')).toHaveCount(1);
    await page.screenshot({
      path: `test-results/keymap-6d-replace-candidate-${width}x720.png`,
      fullPage: false,
    });
    await replacement.getByRole('button', { name: 'キャンセル' }).click();
    await dialog.getByRole('button', { name: 'すべて既定に戻す' }).click();
    const confirmation = page.getByRole('dialog', {
      name: 'すべてのキー割り当てを既定に戻しますか？',
    });
    await expect(
      confirmation.getByRole('button', { name: 'キャンセル' }),
    ).toBeFocused();
    await page.screenshot({
      path: `test-results/keymap-6b-${width}-restore.png`,
      fullPage: false,
    });
    await confirmation.getByRole('button', { name: 'キャンセル' }).click();
    await dialog.getByRole('button', { name: '閉じる' }).last().click();
  }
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
  const conflict = page.getByRole('dialog', { name: '既定キーの競合' });
  await expect(conflict).toContainText('Ctrl+S');
  await expect(conflict).toContainText('Meta+S');
  await expect(conflict).toContainText('名前を付けて保存');
  await expect(conflict).toContainText('プロジェクトを開く');
  await expectWarningColor(conflict.locator('.keymap-conflict-message'));
  await page.keyboard.press('Escape');
  await expect(conflict).not.toBeVisible();
  await expect(
    restore.getByRole('button', { name: '既定に戻す' }),
  ).toBeFocused();
  await expect(restore.locator('kbd')).toHaveCount(0);
  await restore.getByRole('button', { name: '既定に戻す' }).click();
  await dialog
    .getByRole('dialog', { name: '既定キーの競合' })
    .getByRole('button', { name: '確定' })
    .click();
  await expect(
    restore.getByRole('button', { name: '既定に戻す' }),
  ).toBeFocused();
  await expect(restore.locator('kbd')).toHaveCount(2);
  await expect(
    dialog.locator('[data-command="save-project-as"] kbd'),
  ).toHaveText(['Ctrl+T']);
  await expect(dialog.locator('[data-command="open-project"] kbd')).toHaveText([
    'Ctrl+O',
  ]);
  await expect(dialog.locator('[data-command="toggle-snap"] kbd')).toHaveText(
    'X',
  );
});

test('input modal immediately captures and updates the candidate', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: '追加' }).click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await expect(input).toBeVisible();
  await expect(input.getByRole('status', { name: /入力候補/ })).toBeFocused();
  const confirm = input.getByRole('button', { name: '追加' });
  await expect(confirm).toBeDisabled();
  await expect(confirm).toHaveCSS('opacity', '0.65');
  const disabledBeforeHover = await confirm.evaluate((button) => {
    const style = getComputedStyle(button);
    return {
      color: style.color,
      background: style.backgroundColor,
      border: style.borderColor,
      outline: style.outlineStyle,
    };
  });
  await confirm.hover({ force: true });
  await expect(confirm).toHaveCSS('opacity', '0.65');
  const disabledAfterHover = await confirm.evaluate((button) => {
    const style = getComputedStyle(button);
    return {
      color: style.color,
      background: style.backgroundColor,
      border: style.borderColor,
      outline: style.outlineStyle,
    };
  });
  expect(disabledAfterHover).toEqual(disabledBeforeHover);
  const disabledThemeStyle = await confirm.evaluate((button) => {
    const style = getComputedStyle(button);
    const probe = document.createElement('span');
    probe.style.color = 'var(--color-muted-text)';
    probe.style.backgroundColor = 'var(--color-surface)';
    document.body.append(probe);
    const theme = getComputedStyle(probe);
    const muted = theme.color;
    const surface = theme.backgroundColor;
    probe.remove();
    return {
      color: style.color,
      muted,
      background: style.backgroundColor,
      surface,
    };
  });
  expect(disabledThemeStyle.color).toBe(disabledThemeStyle.muted);
  expect(disabledThemeStyle.background).toBe(disabledThemeStyle.surface);
  await expect(
    dialog
      .locator('[data-command="toggle-snap"] .keymap-actions button')
      .first(),
  ).toBeDisabled();
  await page.keyboard.press('x');
  await expect(input.getByRole('status').locator('kbd')).toHaveText('X');
  await page.keyboard.press('Escape');
  await expect(input.getByText(/次の割り当てと競合します/)).toBeVisible();
  await page.keyboard.press('Shift+Escape');
  await expect(input.getByRole('status').locator('kbd')).toHaveText(
    'Shift+Escape',
  );
  await expect(input.getByText(/次の割り当てと競合します/)).toHaveCount(0);
  await input.getByRole('button', { name: '追加' }).click();
  await expect(row.locator('kbd').last()).toHaveText('Shift+Escape');
});

test('keyboard activation opens input without capturing Enter or Space', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const row = page
    .getByRole('dialog', { name: 'キーマップ設定' })
    .locator('[data-command="toggle-snap"]');
  const add = row.getByRole('button', { name: '追加' });
  const input = page.getByRole('dialog', { name: 'キー入力' });

  await add.focus();
  await page.keyboard.press('Enter');
  await expect(input).toBeVisible();
  await expect(input.getByRole('status').locator('kbd')).toHaveCount(0);
  await input.getByRole('button', { name: 'キャンセル' }).click();

  await add.focus();
  await page.keyboard.press('Space');
  await expect(input).toBeVisible();
  await expect(input.getByRole('status').locator('kbd')).toHaveCount(0);
});

test('keyboard start waits for activation keyup before collecting', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const row = page
    .getByRole('dialog', { name: 'キーマップ設定' })
    .locator('[data-command="toggle-snap"]');
  const add = row.getByRole('button', { name: '追加' });
  const input = page.getByRole('dialog', { name: 'キー入力' });

  await add.focus();
  await page.keyboard.down('Enter');
  await expect(input.getByText('開始キーを離してください')).toBeVisible();
  await page.keyboard.down('x');
  await page.keyboard.up('x');
  await expect(input.getByRole('status').locator('kbd')).toHaveCount(0);
  await page.keyboard.up('Enter');
  await page.keyboard.press('z');
  await expect(input.getByRole('status').locator('kbd')).toHaveText('Z');
  await input.getByRole('button', { name: 'キャンセル' }).click();

  await add.focus();
  await page.keyboard.down('Space');
  await expect(input.getByText('開始キーを離してください')).toBeVisible();
  await page.keyboard.down('x');
  await page.keyboard.up('x');
  await expect(input.getByRole('status').locator('kbd')).toHaveCount(0);
  await page.keyboard.up('Space');
  await page.keyboard.press('y');
  await expect(input.getByRole('status').locator('kbd')).toHaveText('Y');
});

test('waits for keyboard activation release and resumes after a lost keyup', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const row = page
    .getByRole('dialog', { name: 'キーマップ設定' })
    .locator('[data-command="toggle-snap"]');
  const add = row.getByRole('button', { name: '追加' });
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await add.focus();
  await page.keyboard.down('Enter');
  await expect(input).toBeVisible();
  await expect(input.getByText('開始キーを離してください')).toBeVisible();
  await page.keyboard.down('x');
  await page.keyboard.up('x');
  await expect(input.getByRole('status').locator('kbd')).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await page.keyboard.press('z');
  await expect(input.getByRole('status').locator('kbd')).toHaveText('Z');
});

test('capture supports Tab and Space and ignores keyboard cancellation', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="toggle-snap"]');
  await row.getByRole('button', { name: '追加' }).click();
  await page.keyboard.press('Tab');
  await expect(
    page.getByRole('dialog', { name: 'キー入力' }).locator('kbd'),
  ).toHaveText('Tab');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Space');
  await expect(
    page.getByRole('dialog', { name: 'キー入力' }).locator('kbd'),
  ).toHaveText('Space');
  await expect(dialog).toBeVisible();
});

test('capture ignores composing, AltGraph, modifier-only, and dead keys', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="move-selection-to-edit-track"]');
  await expect(row.locator('kbd')).toHaveCount(0);
  await row.getByRole('button', { name: '追加' }).click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  const candidate = input.getByRole('status').locator('kbd');
  const dispatchIgnoredKey = async (
    key: string,
    options: { isComposing?: boolean; altGraph?: boolean; shiftKey?: boolean },
  ) =>
    page.evaluate(
      ({ eventKey, eventOptions }) => {
        const event = new KeyboardEvent('keydown', {
          key: eventKey,
          bubbles: true,
          cancelable: true,
          isComposing: eventOptions.isComposing ?? false,
          shiftKey: eventOptions.shiftKey ?? false,
        });
        Object.defineProperty(event, 'getModifierState', {
          value: (modifier: string) =>
            modifier === 'AltGraph' && eventOptions.altGraph === true,
        });
        document.activeElement?.dispatchEvent(event);
      },
      { eventKey: key, eventOptions: options },
    );

  await dispatchIgnoredKey('x', { isComposing: true });
  await expect(candidate).toHaveCount(0);
  await dispatchIgnoredKey('x', { altGraph: true });
  await expect(candidate).toHaveCount(0);
  await dispatchIgnoredKey('Shift', { shiftKey: true });
  await expect(candidate).toHaveCount(0);
  await dispatchIgnoredKey('Dead', {});
  await expect(candidate).toHaveCount(0);

  await page.keyboard.press('z');
  await expect(candidate).toHaveText('Z');
  await input.getByRole('button', { name: '追加' }).click();
  await expect(row.locator('kbd')).toHaveText('Z');
});

test('all buttons keep capturing keys and mouse cancellation restores focus', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  await dialog
    .locator('[data-command="toggle-snap"]')
    .getByRole('button', { name: '追加' })
    .click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  const cancel = input.getByRole('button', { name: 'キャンセル' });
  await cancel.focus();
  await page.keyboard.press('Enter');
  await expect(input.getByRole('status').locator('kbd')).toHaveText('Enter');
  await cancel.focus();
  await page.keyboard.press('Space');
  await expect(input.getByRole('status').locator('kbd')).toHaveText('Space');
  const confirm = input.getByRole('button', { name: '追加' });
  await confirm.focus();
  await page.keyboard.press('Enter');
  await expect(input.getByRole('status').locator('kbd')).toHaveText('Enter');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(input.getByText('キー入力を一時停止しています')).toBeVisible();
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(input.getByRole('status', { name: /入力候補/ })).toBeVisible();
  await cancel.click();
  await expect(input).not.toBeVisible();
  await expect(
    dialog
      .locator('[data-command="toggle-snap"] .keymap-actions button')
      .first(),
  ).toBeFocused();
});

test('composing and AltGraph activation keys cannot confirm or cancel input', async ({
  page,
}) => {
  await setKeymap(page, { 'move-selection-to-edit-track': [] });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const row = dialog.locator('[data-command="move-selection-to-edit-track"]');
  await row.getByRole('button', { name: '追加' }).click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await page.keyboard.press('x');
  await expect(input.getByRole('status').locator('kbd')).toHaveText('X');
  const dispatchBlockedActivation = async (
    key: string,
    options: { composing?: boolean; altGraph?: boolean },
  ) =>
    page.evaluate(
      ({ eventKey, eventOptions }) => {
        const event = new KeyboardEvent('keydown', {
          key: eventKey,
          code: eventKey === ' ' ? 'Space' : eventKey,
          bubbles: true,
          cancelable: true,
          isComposing: eventOptions.composing ?? false,
        });
        Object.defineProperty(event, 'getModifierState', {
          value: (modifier: string) =>
            modifier === 'AltGraph' && eventOptions.altGraph === true,
        });
        document.activeElement?.dispatchEvent(event);
        return event.defaultPrevented;
      },
      { eventKey: key, eventOptions: options },
    );

  await input.getByRole('button', { name: '追加' }).focus();
  expect(await dispatchBlockedActivation('Enter', { composing: true })).toBe(
    true,
  );
  await expect(input.getByRole('status').locator('kbd')).toHaveText('X');
  await expect(input).toBeVisible();
  await input.getByRole('button', { name: 'キャンセル' }).focus();
  expect(await dispatchBlockedActivation(' ', { altGraph: true })).toBe(true);
  await expect(input.getByRole('status').locator('kbd')).toHaveText('X');
  await expect(input).toBeVisible();
  await input.getByRole('button', { name: 'キャンセル' }).click();
  await expect(row.locator('kbd')).toHaveCount(0);
});

test('input cancellation preserves keymap list scroll position', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  const list = dialog.locator('.keymap-list');
  const row = dialog.locator('[data-command="move-selection-to-edit-track"]');
  await row.scrollIntoViewIfNeeded();
  await list.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  const opener = row.getByRole('button', { name: '追加' });
  await opener.scrollIntoViewIfNeeded();
  const before = await list.evaluate((element) => element.scrollTop);
  const openerIsVisible = await opener.evaluate((button) => {
    const buttonRect = button.getBoundingClientRect();
    const listRect = button.closest('.keymap-list')!.getBoundingClientRect();
    return (
      buttonRect.top >= listRect.top && buttonRect.bottom <= listRect.bottom
    );
  });
  expect(openerIsVisible).toBe(true);
  await opener.click();
  await page
    .getByRole('dialog', { name: 'キー入力' })
    .getByRole('button', { name: 'キャンセル' })
    .click();
  await expect(list).toHaveJSProperty('scrollTop', before);
});

test('a fresh key press after focus loss is not consumed as a held key', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  await dialog
    .locator('[data-command="toggle-snap"]')
    .getByRole('button', { name: '追加' })
    .click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await expect(input.getByRole('status', { name: /入力候補/ })).toBeVisible();
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'x',
        code: 'KeyX',
        bubbles: true,
        cancelable: true,
        repeat: true,
      }),
    );
  });
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await expect(input.getByRole('status', { name: /入力候補/ })).toBeVisible();
  await page.evaluate(() => {
    const event = new KeyboardEvent('keydown', {
      key: 'x',
      code: 'KeyX',
      bubbles: true,
      cancelable: true,
    });
    document.activeElement?.dispatchEvent(event);
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keyup', {
        key: 'x',
        code: 'KeyX',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(input.getByRole('status').locator('kbd')).toHaveText('X');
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
  await expect(
    page.getByRole('dialog', { name: 'キー入力' }).locator('kbd'),
  ).toHaveText('X');
  await page
    .getByRole('dialog', { name: 'キー入力' })
    .getByRole('button', { name: '追加' })
    .click();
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

test('consumes a held candidate key through cancellation and dialog close', async ({
  page,
}) => {
  await setKeymap(page, {
    'seek-next-grid': [
      { key: 'x', ctrl: false, shift: false, alt: false, meta: false },
    ],
  });
  await page.goto('/');
  await page.getByTestId('keymap-open').click();
  const dialog = page.getByRole('dialog', { name: 'キーマップ設定' });
  await dialog
    .locator('[data-command="seek-next-grid"]')
    .getByRole('button', { name: '追加' })
    .click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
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
  await expect(input.getByRole('status').locator('kbd')).toHaveText('X');
  await input.getByRole('button', { name: 'キャンセル' }).click();
  await dialog.getByRole('button', { name: '閉じる' }).last().click();

  const editor = page.getByRole('img', { name: 'Tonnetz Roll エディタ' });
  await editor.focus();
  const head = page.locator('.head-status output');
  const beforeRepeat = await head.textContent();
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'x',
        code: 'KeyX',
        bubbles: true,
        cancelable: true,
        repeat: true,
      }),
    );
  });
  await expect(head).toHaveText(beforeRepeat ?? '');
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keyup', {
        key: 'x',
        code: 'KeyX',
        bubbles: true,
        cancelable: true,
      }),
    );
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'x',
        code: 'KeyX',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(head).not.toHaveText(beforeRepeat ?? '');
});
