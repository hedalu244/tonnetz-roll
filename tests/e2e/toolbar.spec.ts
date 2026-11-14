import { expect, test } from '@playwright/test';

test('toolbar groups appear in order and align at desktop width', async ({
  page,
}) => {
  await page.goto('/');
  const groups = page.locator('.toolbar-group');
  for (const width of [1280, 960]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(groups).toHaveCount(6);
    await expect
      .poll(() =>
        groups.evaluateAll((elements) =>
          elements.map((group) => group.getAttribute('aria-label')),
        ),
      )
      .toEqual([
        'メニュー',
        '編集',
        '再生',
        '入力',
        'ズーム',
        'テンポ・拍子・調',
      ]);
    const misaligned = await groups.evaluateAll((elements) =>
      elements.flatMap((group) => {
        const children = [...group.children].filter(
          (child) => child.getClientRects().length > 0,
        );
        const yPositions = children.map(
          (child) => child.getBoundingClientRect().y,
        );
        if (yPositions.length < 2) return [];
        return Math.max(...yPositions) - Math.min(...yPositions) > 1
          ? [group.getAttribute('aria-label')]
          : [];
      }),
    );
    expect(misaligned, `${width}px toolbar`).toEqual([]);
  }
});

test('input clusters stay together when the input group wraps', async ({
  page,
}) => {
  await page.setViewportSize({ width: 700, height: 900 });
  await page.goto('/');
  await page.getByLabel('グリッドの種類').selectOption('swing');
  const inputGroup = page.getByRole('group', { name: '入力' });
  const clusterRows = await inputGroup
    .locator('.toolbar-cluster')
    .evaluateAll((clusters) =>
      clusters.map((cluster) => {
        const children = [...cluster.children].filter(
          (child) => child.getClientRects().length > 0,
        );
        const childCenterY = children.map((child) => {
          const rect = child.getBoundingClientRect();
          return rect.y + rect.height / 2;
        });
        return {
          clusterY: cluster.getBoundingClientRect().y,
          childCenterY,
        };
      }),
    );
  expect(clusterRows).toHaveLength(3);
  expect(
    new Set(clusterRows.map(({ clusterY }) => clusterY)).size,
  ).toBeGreaterThan(1);
  for (const { childCenterY } of clusterRows) {
    expect(
      Math.max(...childCenterY) - Math.min(...childCenterY),
    ).toBeLessThanOrEqual(1);
  }
});

test('edit head status sits next to the after-insert control', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const input = page.getByRole('group', { name: '入力' });
  const cluster = input.locator('.toolbar-cluster').first();
  const status = await cluster.locator('.head-status').boundingBox();
  const afterInsert = await cluster
    .getByRole('button', { name: /^入力後の編集ヘッド:/ })
    .boundingBox();
  if (status === null || afterInsert === null)
    throw new Error('入力コントロールの位置を取得できません。');
  expect(afterInsert.y).toBe(status.y);
  expect(status.x).toBeLessThan(afterInsert.x);
});

test('menus close outside and Escape returns focus to the summary', async ({
  page,
}) => {
  await page.goto('/');
  const fileMenu = page.getByText('ファイル', { exact: true });
  await fileMenu.click();
  await expect(page.locator('.menu[open]')).toHaveCount(1);
  await page.getByTestId('piano-roll-area').click();
  await expect(page.locator('.menu[open]')).toHaveCount(0);

  await fileMenu.click();
  await expect(page.locator('.menu[open]')).toHaveCount(1);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => requestAnimationFrame(() => resolve())),
  );
  await page.keyboard.press('Escape');
  await expect(page.locator('.menu[open]')).toHaveCount(0);
  await expect(fileMenu).toBeFocused();
});

test('playback controls follow sequence order and toggle to Stop', async ({
  page,
}) => {
  await page.goto('/');
  const playback = page.getByRole('group', { name: '再生' });
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('再生用のノート入力位置を取得できません。');
  await page.mouse.click(roll.x + 60, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  const names = [
    '曲の先頭へ',
    '前の小節へ',
    '再生',
    '次の小節へ',
    '曲の末尾へ',
  ];
  const xPositions = await Promise.all(
    names.map(async (name) => {
      const box = await playback
        .getByRole('button', { name, exact: true })
        .boundingBox();
      if (box === null) throw new Error(`${name} の位置を取得できません。`);
      return box.x;
    }),
  );
  expect(xPositions).toEqual(
    [...xPositions].sort((left, right) => left - right),
  );

  const play = playback.getByRole('button', { name: '再生', exact: true });
  const playBox = await play.boundingBox();
  if (playBox === null) throw new Error('再生ボタンの位置を取得できません。');
  const loop = playback.getByRole('button', { name: 'ループ', exact: true });
  await loop.click();
  await expect(loop).toHaveAttribute('aria-pressed', 'true');
  await play.click();
  const stop = playback.getByRole('button', { name: '停止', exact: true });
  await expect(stop).toBeVisible();
  await expect(stop).not.toHaveAttribute('aria-pressed', 'true');
  const stopBox = await stop.boundingBox();
  if (stopBox === null) throw new Error('停止ボタンの位置を取得できません。');
  expect(stopBox.x).toBe(playBox.x);
  await stop.click();
});

test('view menu check items expose their checked state and icon', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByText('表示', { exact: true }).click();
  const tonnetz = page.getByRole('button', {
    name: 'トネッツ図',
    exact: true,
  });
  await expect(tonnetz).toHaveAttribute('aria-pressed', 'true');
  await expect(tonnetz.locator('.menu-item-icon .icon')).toHaveCount(1);
  await tonnetz.click();
  await page.getByText('表示', { exact: true }).click();
  const uncheckedTonnetz = page.getByRole('button', {
    name: 'トネッツ図',
    exact: true,
  });
  await expect(uncheckedTonnetz).toHaveAttribute('aria-pressed', 'false');
  await expect(uncheckedTonnetz.locator('.menu-item-icon .icon')).toHaveCount(
    0,
  );
});

test('file and view menu items stay on one line', async ({ page }) => {
  await page.goto('/');
  for (const label of ['ファイル', '表示']) {
    await page.getByText(label, { exact: true }).click();
    const heights = await page
      .locator('.menu[open] .menu-item')
      .evaluateAll((items) =>
        items.map((item) => item.getBoundingClientRect().height),
      );
    expect(heights.length).toBeGreaterThan(0);
    expect(new Set(heights)).toEqual(new Set([28]));
    await page.keyboard.press('Escape');
  }
});

test('swing value changes do not move the slider', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('グリッドの種類').selectOption('swing');
  const slider = page.getByRole('slider', { name: 'スウィング' });
  await slider.focus();
  await slider.press('Home');
  for (let value = 0; value < 9; value += 1) await slider.press('ArrowRight');
  await expect(page.locator('.swing-control output')).toHaveText('9%');
  const before = await slider.boundingBox();
  if (before === null) throw new Error('スライダーの位置を取得できません。');
  await slider.press('ArrowRight');
  await expect(page.locator('.swing-control output')).toHaveText('10%');
  const after = await slider.boundingBox();
  if (after === null) throw new Error('スライダーの位置を取得できません。');
  expect(after.x).toBe(before.x);
});

test('file menu shows the default save shortcut', async ({ page }) => {
  await page.goto('/');
  await page.getByText('ファイル', { exact: true }).click();
  await expect(
    page.getByRole('button', { name: '保存 Ctrl+S', exact: true }),
  ).toBeVisible();
});

test('file menu shortcuts share a right-aligned column', async ({ page }) => {
  await page.goto('/');
  await page.getByText('ファイル', { exact: true }).click();
  const shortcutRightEdges = await page
    .locator('.menu-item-shortcut')
    .evaluateAll((items) =>
      items.map((item) => item.getBoundingClientRect().right),
    );
  expect(shortcutRightEdges).toHaveLength(3);
  expect(new Set(shortcutRightEdges).size).toBe(1);
});
