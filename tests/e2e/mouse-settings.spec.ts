import { expect, test } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import type { MousePreferences } from '../../src/application/config';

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
  const editingTab = tabs.getByRole('tab', { name: '編集動作' });
  const navigationTab = tabs.getByRole('tab', { name: '視点操作' });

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
  await expect(dialog.getByLabel('固定音価', { exact: true })).toBeVisible();
  await expect(
    dialog.getByLabel('長さを覚える操作', { exact: true }),
  ).toHaveCount(0);
  await dialog.getByLabel('固定音価', { exact: true }).selectOption('0.5');
  await dialog
    .getByLabel('固定音価の種類', { exact: true })
    .selectOption('straight');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();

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
  expect(Number(await note.getAttribute('width'))).toBeCloseTo(
    (nextX - startX) * 2,
    5,
  );

  await page.getByTestId('mouse-settings-open').click();
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();
});

test('does not open during a pointer gesture', async ({ page }) => {
  await page.goto('/');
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
  await expect(
    restored.getByLabel('クリックの長さ', { exact: true }),
  ).toHaveValue(String(defaults.mouse.editing.clickLength));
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
    editing: { ...defaults.mouse.editing, inputPitch: 'end' },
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
  await expect(
    dialog.getByLabel('直接入力の音高', { exact: true }),
  ).toHaveValue('end');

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
  await expect(restore).toBeFocused();

  await restore.click();
  await page
    .getByRole('dialog', { name: 'マウス操作をすべて既定に戻しますか？' })
    .getByRole('button', { name: 'すべて既定に戻す' })
    .click();
  await expect(
    dialog.getByLabel('直接入力の音高', { exact: true }),
  ).toHaveValue(defaults.mouse.editing.inputPitch);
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
