import { expect, test } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import {
  inspectMouseBindings,
  type MousePreferences,
  type PointerBinding,
} from '../../src/application/config';

const defaults = createDefaultAppConfig();

async function installSettings(
  page: import('@playwright/test').Page,
  mouse: MousePreferences = defaults.mouse,
  keymap = defaults.keymap,
): Promise<void> {
  await page.addInitScript(
    ({ savedMouse, savedKeymap }) => {
      localStorage.setItem(
        'tonnetz-roll.settings',
        JSON.stringify({ version: 0, mouse: savedMouse, keymap: savedKeymap }),
      );
    },
    { savedMouse: mouse, savedKeymap: keymap },
  );
}

test('opens two pages, applies click length, and returns focus on close', async ({
  page,
}) => {
  await page.goto('/');
  const opener = page.getByTestId('mouse-settings-open');
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const tabs = dialog.getByRole('tablist', { name: 'マウス操作のページ' });
  const bindingsTab = tabs.getByRole('tab', { name: '割当' });
  const editingTab = tabs.getByRole('tab', { name: '編集動作' });
  const navigationTab = tabs.getByRole('tab', { name: '視点操作' });

  await expect(bindingsTab).toHaveAttribute('aria-selected', 'true');
  await editingTab.click();
  await expect(editingTab).toHaveAttribute('aria-selected', 'true');
  await expect(dialog.getByRole('heading', { name: '入力' })).toBeVisible();
  await navigationTab.focus();
  await page.keyboard.press('Enter');
  await expect(navigationTab).toHaveAttribute('aria-selected', 'true');
  await expect(
    dialog.getByRole('heading', { name: '向きと感度' }),
  ).toBeVisible();
  await editingTab.focus();
  await page.keyboard.press('Enter');

  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('fixed');
  const numerator = dialog.getByLabel('固定音価の分子', { exact: true });
  const denominator = dialog.getByLabel('固定音価の分母', { exact: true });
  await expect(numerator).toBeVisible();
  await expect(denominator).toBeVisible();
  await expect(
    dialog.getByLabel('長さを覚える操作', { exact: true }),
  ).toHaveCount(0);
  await numerator.fill('1');
  await numerator.press('Enter');
  await denominator.fill('2');
  await denominator.press('Enter');
  await numerator.fill('1.5');
  await numerator.press('Enter');
  await expect(numerator).toHaveValue('1');
  await numerator.fill('9007199254740992');
  await numerator.press('Enter');
  await expect(numerator).toHaveValue('1');
  await denominator.fill('0');
  await denominator.press('Enter');
  await expect(denominator).toHaveValue('2');
  await navigationTab.click();
  await editingTab.click();
  await expect(numerator).toHaveValue('1');
  await expect(denominator).toHaveValue('2');
  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('grid');
  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('fixed');
  await expect(numerator).toHaveValue('1');
  await expect(denominator).toHaveValue('2');
  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('remember');
  await dialog
    .getByLabel('長さを覚える操作', { exact: true })
    .selectOption('selection');
  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('fixed');
  await expect(numerator).toHaveValue('1');
  await expect(denominator).toHaveValue('2');
  await dialog.getByRole('button', { name: '固定音価を既定に戻す' }).click();
  await expect(numerator).toHaveValue('1');
  await expect(denominator).toHaveValue('4');
  await denominator.fill('2');
  await denominator.press('Enter');
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        localStorage.getItem('tonnetz-roll.settings'),
      );
      return JSON.parse(stored ?? 'null').mouse.editing.clickLength;
    })
    .toEqual({ kind: 'fixed', beats: { numerator: 1, denominator: 2 } });
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();

  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  await expect(page.locator('.editor-svg')).toBeVisible();
  await expect(page.locator('.piano-row[data-midi="48"]')).toBeVisible();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const svg = await page.locator('.editor-svg').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || svg === null || row === null)
    throw new Error('ノート入力の位置を取得できません。');
  const snapXs = await page
    .locator('.roll-grid-line--grid')
    .evaluateAll((lines) =>
      lines
        .map((line) => Number(line.getAttribute('x1')))
        .filter(Number.isFinite)
        .sort((left, right) => left - right),
    );
  const startX = snapXs.find((x) => x >= roll.x - svg.x + 24);
  const nextX =
    startX === undefined ? undefined : snapXs.find((x) => x > startX);
  if (startX === undefined || nextX === undefined)
    throw new Error('グリッド位置を取得できません。');
  await page.mouse.click(svg.x + startX + 1, row.y + row.height / 2);
  const note = page.locator('.piano-note[data-midi="48"] .piano-note-shape');
  await expect(note).toHaveCount(1);
  await expect
    .poll(async () => Number(await note.getAttribute('width')))
    .toBeCloseTo((nextX - startX) * 2, 5);

  await page.reload();
  await page.getByTestId('mouse-settings-open').click();
  const reloadedDialog = page.getByRole('dialog', { name: 'マウス操作' });
  await reloadedDialog.getByRole('tab', { name: '編集動作' }).click();
  await expect(
    reloadedDialog.getByLabel('クリックの長さ', { exact: true }),
  ).toHaveValue('fixed');
  await expect(reloadedDialog.getByLabel('固定音価の分子')).toHaveValue('1');
  await expect(reloadedDialog.getByLabel('固定音価の分母')).toHaveValue('2');

  await page.keyboard.press('Escape');
  await expect(reloadedDialog).not.toBeVisible();
  await expect(opener).toBeFocused();
});

test('does not open during a pointer gesture', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  await expect(page.locator('.piano-row[data-midi="48"]')).toBeVisible();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ノート入力の位置を取得できません。');
  const opener = page.getByTestId('mouse-settings-open');
  await page.mouse.move(roll.x + 80, row.y + row.height / 2);
  await page.mouse.down();
  await expect(page.locator('.piano-preview')).toBeVisible();
  await opener.evaluate((button) =>
    button.dispatchEvent(new MouseEvent('click', { bubbles: true })),
  );
  await expect(page.getByRole('dialog', { name: 'マウス操作' })).toHaveCount(0);
  await page.mouse.up();
});

test('commits numbers on Enter or blur, rejects invalid numbers, and restores leaves', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  const edgeWidth = dialog.getByLabel('端の当たり幅 (px)', { exact: true });
  const defaultEdgeWidth = defaults.mouse.editing.noteEdgeHandlePx;
  await edgeWidth.fill('18');
  await edgeWidth.press('Enter');
  await expect(edgeWidth).toHaveValue('18');

  await edgeWidth.fill('-1');
  await edgeWidth.press('Enter');
  await expect(edgeWidth).toHaveValue('18');

  await edgeWidth.fill('20');
  await dialog.getByLabel('選択の判定', { exact: true }).focus();
  await expect(edgeWidth).toHaveValue('20');
  await dialog
    .getByRole('button', { name: '端の当たり幅 (px)を既定に戻す' })
    .click();
  await expect(edgeWidth).toHaveValue(String(defaultEdgeWidth));

  await dialog.getByRole('tab', { name: '視点操作' }).click();
  const gain = dialog.getByLabel('ホイールのパン・時間の感度', {
    exact: true,
  });
  await gain.fill('2.5');
  await gain.press('Enter');
  await expect(gain).toHaveValue('2.5');
  const reverse = dialog.getByLabel('ホイールのパン・時間を反転', {
    exact: true,
  });
  await reverse.check();
  await expect(reverse).toBeChecked();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        localStorage.getItem('tonnetz-roll.settings'),
      );
      return JSON.parse(stored ?? 'null').mouse.navigation.scroll.time;
    })
    .toMatchObject({ gain: 2.5, reverse: true });

  await page.reload();
  await page.getByTestId('mouse-settings-open').click();
  const restored = page.getByRole('dialog', { name: 'マウス操作' });
  await restored.getByRole('tab', { name: '編集動作' }).click();
  await expect(
    restored.getByLabel('クリックの長さ', { exact: true }),
  ).toHaveValue(defaults.mouse.editing.clickLength.kind);
  await expect(
    restored.getByLabel('端の当たり幅 (px)', { exact: true }),
  ).toHaveValue(String(defaultEdgeWidth));
  await restored.getByRole('tab', { name: '視点操作' }).click();
  await expect(
    restored.getByLabel('ホイールのパン・時間の感度', { exact: true }),
  ).toHaveValue('2.5');
  await expect(
    restored.getByLabel('ホイールのパン・時間を反転', { exact: true }),
  ).toBeChecked();
});

test('restores all mouse settings only after confirmation and keeps the keymap', async ({
  page,
}) => {
  const customMouse: MousePreferences = {
    ...defaults.mouse,
    editing: {
      ...defaults.mouse.editing,
      inputPitch: 'end',
      clickLength: {
        kind: 'fixed',
        beats: { numerator: 3, denominator: 7 },
      },
    },
    navigation: {
      ...defaults.mouse.navigation,
      scroll: {
        ...defaults.mouse.navigation.scroll,
        time: { ...defaults.mouse.navigation.scroll.time, reverse: true },
      },
    },
  };
  const customKeymap = {
    ...defaults.keymap,
    'toggle-snap': [
      { key: 'z', ctrl: false, shift: false, alt: false, meta: false },
    ],
  };
  await installSettings(page, customMouse, customKeymap);
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  await expect(
    dialog.getByLabel('直接入力の音高', { exact: true }),
  ).toHaveValue('end');
  await expect(dialog.getByLabel('固定音価の分子')).toHaveValue('3');
  await expect(dialog.getByLabel('固定音価の分母')).toHaveValue('7');

  const restore = dialog.getByRole('button', {
    name: 'マウス操作をすべて既定に戻す',
  });
  await restore.click();
  const confirmation = page.getByRole('dialog', {
    name: 'マウス操作をすべて既定に戻しますか？',
  });
  await expect(
    confirmation.getByRole('button', { name: 'キャンセル' }),
  ).toBeFocused();
  await confirmation.getByRole('button', { name: 'キャンセル' }).click();
  await expect(
    dialog.getByLabel('直接入力の音高', { exact: true }),
  ).toHaveValue('end');
  await expect(dialog.getByLabel('固定音価の分子')).toHaveValue('3');
  await expect(dialog.getByLabel('固定音価の分母')).toHaveValue('7');
  await expect(restore).toBeFocused();

  await restore.click();
  await page
    .getByRole('dialog', { name: 'マウス操作をすべて既定に戻しますか？' })
    .getByRole('button', { name: 'すべて既定に戻す' })
    .click();
  await expect(
    dialog.getByLabel('直接入力の音高', { exact: true }),
  ).toHaveValue(defaults.mouse.editing.inputPitch);
  const clickLength = dialog.getByLabel('クリックの長さ', { exact: true });
  await expect(clickLength).toHaveValue('grid');
  await clickLength.selectOption('fixed');
  await expect(dialog.getByLabel('固定音価の分子')).toHaveValue('1');
  await expect(dialog.getByLabel('固定音価の分母')).toHaveValue('4');
  await clickLength.selectOption('remember');
  await expect(
    dialog.getByLabel('長さを覚える操作', { exact: true }),
  ).toHaveValue('input');
  await expect(restore).toBeFocused();
  await page.reload();
  await page.getByTestId('keymap-open').click();
  await expect(
    page
      .getByRole('dialog', { name: 'キーマップ設定' })
      .locator('[data-command="toggle-snap"] kbd'),
  ).toHaveText('Z');
});

test('fits both pages at 1280px and 720px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  const selectStyle = await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        color: style.color,
        backgroundColor: style.backgroundColor,
        borderColor: style.borderColor,
        borderRadius: style.borderRadius,
        height: style.height,
        padding: style.padding,
      };
    });
  const numberStyle = await dialog
    .getByLabel('端の当たり幅 (px)', { exact: true })
    .evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        color: style.color,
        backgroundColor: style.backgroundColor,
        borderColor: style.borderColor,
        borderRadius: style.borderRadius,
        height: style.height,
        padding: style.padding,
      };
    });
  expect(numberStyle).toEqual(selectStyle);
  await expect(dialog.locator('.mouse-settings-header')).toBeInViewport();
  await page.screenshot({
    path: 'test-results/mouse-settings-editing-1280.png',
  });
  await dialog.getByRole('tab', { name: '視点操作' }).click();
  await expect(dialog.locator('.mouse-settings-header')).toBeInViewport();
  await page.screenshot({
    path: 'test-results/mouse-settings-navigation-1280.png',
  });

  await page.setViewportSize({ width: 720, height: 900 });
  await dialog.evaluate((element) => {
    element.scrollTop = 0;
    const content = element.querySelector('.mouse-settings-content');
    if (content) content.scrollTop = 0;
  });
  await expect(dialog.locator('.mouse-settings-header')).toBeInViewport();
  await expect(dialog.getByRole('tab', { name: '視点操作' })).toBeInViewport();
  await expect
    .poll(() =>
      dialog.evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  await expect
    .poll(() =>
      dialog
        .locator('.mouse-settings-content')
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: 'test-results/mouse-settings-navigation-720.png',
  });
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  await dialog.evaluate((element) => {
    element.scrollTop = 0;
    const content = element.querySelector('.mouse-settings-content');
    if (content) content.scrollTop = 0;
  });
  await expect(dialog.locator('.mouse-settings-header')).toBeInViewport();
  await expect
    .poll(() =>
      dialog.evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  await expect
    .poll(() =>
      dialog
        .locator('.mouse-settings-content')
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  await page.screenshot({
    path: 'test-results/mouse-settings-editing-720.png',
  });
});

test('adds Alt-right-drag time pan and uses it after reload', async ({
  page,
}) => {
  await page.goto('/');
  const opener = page.getByTestId('mouse-settings-open');
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const add = dialog.getByRole('button', {
    name: 'ピアノロールの空白の割当を追加',
  });
  await add.click();
  const candidate = page.getByRole('dialog', { name: '割当の候補' });
  await candidate.getByLabel('入力の種類').selectOption('drag');
  await candidate.getByLabel('ボタン').selectOption('right');
  await candidate.getByRole('checkbox', { name: 'Alt' }).check();
  await candidate.getByLabel('操作').selectOption({ label: 'パン（時間）' });
  const addCandidate = candidate.getByRole('button', {
    name: '追加',
    exact: true,
  });
  await expect(addCandidate).toBeEnabled();
  await addCandidate.click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.context === 'roll-empty' &&
          binding.trigger.kind === 'drag' &&
          binding.trigger.button === 'right' &&
          binding.modifiers.includes('alt') &&
          binding.action.kind === 'pan' &&
          binding.action.axis === 'time',
      );
    })
    .toBe(true);
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect(opener).toBeFocused();

  await page.reload();
  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  await expect(page.locator('.piano-row[data-midi="48"]')).toBeVisible();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの位置を取得できません。');
  const notePoint = { x: roll.x + 64, y: row.y + row.height / 2 };
  await page.mouse.click(notePoint.x, notePoint.y);
  const note = page.locator('.piano-note-shape').first();
  await expect(note).toBeVisible();
  const before = await note.boundingBox();
  if (before === null) throw new Error('ノートの位置を取得できません。');

  const panPoint = { x: roll.x + 420, y: row.y + row.height / 2 };
  await page.mouse.move(panPoint.x, panPoint.y);
  await page.keyboard.down('Alt');
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(panPoint.x - 40, panPoint.y, { steps: 3 });
  await page.mouse.up({ button: 'right' });
  await page.keyboard.up('Alt');

  await expect
    .poll(async () => {
      const after = await note.boundingBox();
      return after === null ? null : Math.abs(after.x - before.x);
    })
    .toBeCloseTo(40, 0);
});

test('previews Ctrl and Ctrl+Meta conflicts and applies selected removals together', async ({
  page,
}) => {
  await page.goto('/');
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const add = dialog.getByRole('button', {
    name: 'ピアノロールの空白の割当を追加',
  });

  const openCandidate = async () => {
    await add.click();
    const candidate = page.getByRole('dialog', { name: '割当の候補' });
    await candidate.getByLabel('入力の種類').selectOption('drag');
    await candidate.getByLabel('ボタン').selectOption('left');
    await candidate.getByRole('checkbox', { name: 'Ctrl' }).check();
    await candidate.getByLabel('操作').selectOption({ label: 'パン（時間）' });
    return candidate;
  };

  const cancelled = await openCandidate();
  await expect(cancelled.getByText(/Ctrl を押したとき/).first()).toBeVisible();
  await expect(
    cancelled.getByText(/Ctrl\+Meta を押したとき/).first(),
  ).toBeVisible();
  const addCandidate = cancelled.getByRole('button', {
    name: '追加',
    exact: true,
  });
  await expect(addCandidate).toBeDisabled();
  await cancelled.getByRole('button', { name: 'キャンセル' }).click();
  await expect(add).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(initial);

  const committed = await openCandidate();
  const ctrlMarquee = committed.getByLabel(
    /この割当を削除する: ピアノロールの空白・左ドラッグ・Ctrl・矩形選択/,
  );
  const metaMarquee = committed.getByLabel(
    /この割当を削除する: ピアノロールの空白・左ドラッグ・Meta・矩形選択/,
  );
  await ctrlMarquee.first().check();
  await metaMarquee.first().check();
  await expect(
    committed.getByRole('button', { name: '追加', exact: true }),
  ).toBeEnabled();
  await committed.getByRole('button', { name: '追加', exact: true }).click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings;
    })
    .toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          context: 'roll-empty',
          trigger: { kind: 'drag', button: 'left' },
          modifiers: ['ctrl'],
          action: { kind: 'pan', axis: 'time' },
        }),
      ]),
    );
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
  );
  expect(
    saved.mouse.bindings.some(
      (binding: PointerBinding) =>
        binding.context === 'roll-empty' &&
        binding.trigger.kind === 'drag' &&
        binding.trigger.button === 'left' &&
        binding.modifiers.includes('ctrl') &&
        binding.action.kind === 'pan' &&
        binding.action.axis === 'time',
    ),
  ).toBe(true);
  expect(
    saved.mouse.bindings.some(
      (binding: PointerBinding) =>
        binding.context === 'roll-empty' &&
        binding.trigger.kind === 'drag' &&
        binding.trigger.button === 'left' &&
        binding.modifiers.includes('meta') &&
        binding.action.kind === 'marquee',
    ),
  ).toBe(false);
});

test('replaces, deletes, and restores only the selected location', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('button', {
      name: 'ピアノロールの空白 左クリック・なし・ノート入力を置換',
    })
    .click();
  const candidate = page.getByRole('dialog', { name: '割当の候補' });
  await candidate.getByLabel('操作').selectOption({ label: '選択解除' });
  const replaceCandidate = candidate.getByRole('button', {
    name: '置換',
    exact: true,
  });
  await expect(replaceCandidate).toBeEnabled();
  await replaceCandidate.click();
  await expect(
    dialog.getByRole('button', {
      name: 'ピアノロールの空白 左クリック・なし・選択解除を削除',
    }),
  ).toBeVisible();
  await dialog
    .getByRole('button', {
      name: 'ピアノロールの空白 左クリック・なし・選択解除を削除',
    })
    .click();
  await dialog
    .locator('.mouse-settings-section')
    .first()
    .getByRole('button', { name: '既定に戻す' })
    .click();

  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.filter(
        (binding: PointerBinding) => binding.context === 'roll-empty',
      );
    })
    .toEqual(
      defaults.mouse.bindings.filter(
        (binding) => binding.context === 'roll-empty',
      ),
    );
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
  );
  expect(
    stored.mouse.bindings.filter(
      (binding: PointerBinding) => binding.context === 'note-body',
    ),
  ).toEqual(
    defaults.mouse.bindings.filter(
      (binding) => binding.context === 'note-body',
    ),
  );
});

test('adds a Shift move-axis helper after showing and resolving its conflict', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const move = dialog
    .locator('.mouse-gesture-scope')
    .filter({ has: page.getByRole('heading', { name: '移動', exact: true }) });
  await move.getByRole('button', { name: '移動の補助割当を追加' }).click();
  const candidate = page.getByRole('dialog', { name: '割当の候補' });
  await expect(candidate).toBeVisible();
  await candidate.getByRole('checkbox', { name: 'Shift' }).check();
  await candidate.getByLabel('効果').selectOption({ label: '軸: 時間のみ' });
  await expect(candidate.getByText(/移動で Shift を押したとき/)).toBeVisible();
  await candidate
    .getByLabel(/この割当を削除する: 移動・Shift・軸: 動きの大きい軸/)
    .first()
    .check();
  await expect(
    candidate.getByRole('button', { name: '追加', exact: true }),
  ).toBeEnabled();
  await candidate.getByRole('button', { name: '追加', exact: true }).click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.gestureModifiers.filter(
        (binding: MousePreferences['gestureModifiers'][number]) =>
          binding.scope === 'move' && binding.modifiers.includes('shift'),
      );
    })
    .toEqual([
      {
        scope: 'move',
        modifiers: ['shift'],
        effect: { kind: 'axis', value: 'time' },
      },
    ]);
});

test('confirms a deletion that exposes a pointer conflict', async ({
  page,
}) => {
  const bindings: PointerBinding[] = defaults.mouse.bindings.flatMap(
    (binding) =>
      binding.context === 'roll-empty' &&
      binding.trigger.kind === 'drag' &&
      binding.trigger.button === 'left' &&
      binding.modifiers.length === 1 &&
      binding.modifiers[0] === 'ctrl'
        ? [{ ...binding, action: { kind: 'pan', axis: 'time' } }]
        : [binding],
  );
  bindings.push({
    context: 'roll-empty',
    trigger: { kind: 'drag', button: 'left' },
    modifiers: ['ctrl', 'meta'],
    action: { kind: 'none' },
  });
  expect(
    inspectMouseBindings(bindings, defaults.mouse.gestureModifiers).conflicts,
  ).toEqual([]);
  await installSettings(page, { ...defaults.mouse, bindings });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('button', {
      name: 'ピアノロールの空白 左ドラッグ・Ctrl+Meta・何もしないを削除',
    })
    .click();
  const confirmation = page.getByRole('dialog', { name: '削除の競合' });
  await expect(
    confirmation.getByText(/Ctrl\+Meta を押したとき/).first(),
  ).toBeVisible();
  await expect(
    confirmation.getByRole('button', { name: '削除', exact: true }),
  ).toBeDisabled();
  await confirmation
    .getByLabel(
      /この割当を削除する: ピアノロールの空白・左ドラッグ・Ctrl・パン（時間）/,
    )
    .first()
    .check();
  await expect(
    confirmation.getByRole('button', { name: '削除', exact: true }),
  ).toBeEnabled();
  await confirmation.getByRole('button', { name: '削除', exact: true }).click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.context === 'roll-empty' &&
          binding.trigger.kind === 'drag' &&
          binding.trigger.button === 'left' &&
          binding.modifiers.length === 2 &&
          binding.modifiers.includes('ctrl') &&
          binding.modifiers.includes('meta'),
      );
    })
    .toBe(false);
});

test('supports keyboard-only candidates and returns focus after Escape', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const add = dialog.getByRole('button', {
    name: 'ピアノロールの空白の割当を追加',
  });
  await add.focus();
  await page.keyboard.press('Enter');
  let candidate = page.getByRole('dialog', { name: '割当の候補' });
  await expect(candidate).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(candidate).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(add).toBeFocused();

  await page.keyboard.press('Enter');
  candidate = page.getByRole('dialog', { name: '割当の候補' });
  await expect(candidate).toBeVisible();
  const triggerKind = candidate.getByLabel('入力の種類');
  const button = candidate.getByLabel('ボタン');
  const ctrl = candidate.getByRole('checkbox', { name: 'Ctrl' });
  const shift = candidate.getByRole('checkbox', { name: 'Shift' });
  const alt = candidate.getByRole('checkbox', { name: 'Alt' });
  const meta = candidate.getByRole('checkbox', { name: 'Meta' });
  const action = candidate.getByLabel('操作');
  const addCandidate = candidate.getByRole('button', {
    name: '追加',
    exact: true,
  });
  await expect(triggerKind).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(ctrl).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(shift).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(alt).toBeFocused();
  await page.keyboard.press('Space');
  await expect(alt).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(meta).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(action).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(action).toHaveValue('{"kind":"none"}');
  await page.keyboard.press('Tab');
  await expect(addCandidate).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(candidate).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.context === 'roll-empty' &&
          binding.modifiers.includes('alt') &&
          binding.action.kind === 'none',
      );
    })
    .toBe(true);
});

test('captures assignment and candidate pages at 1280px and 720px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await page.screenshot({
    path: 'test-results/mouse-settings-bindings-1280.png',
  });
  await dialog
    .getByRole('button', { name: 'ピアノロールの空白の割当を追加' })
    .click();
  const candidate = page.getByRole('dialog', { name: '割当の候補' });
  await expect(candidate).toBeVisible();
  await page.screenshot({
    path: 'test-results/mouse-settings-candidate-1280.png',
  });

  await page.setViewportSize({ width: 720, height: 900 });
  await page.screenshot({
    path: 'test-results/mouse-settings-candidate-720.png',
  });
  await page.keyboard.press('Escape');
  await dialog.evaluate((element) => {
    element.scrollTop = 0;
    const content = element.querySelector('.mouse-settings-content');
    if (content) content.scrollTop = 0;
  });
  await page.screenshot({
    path: 'test-results/mouse-settings-bindings-720.png',
  });
});
