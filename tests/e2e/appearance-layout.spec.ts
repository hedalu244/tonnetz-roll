import { expect, test } from '@playwright/test';
import { openAppearanceDialog } from './toolbar';
import { openOperationSettings } from './operation-settings';

test('shares button states and preserves the color swatch', async ({
  page,
}) => {
  await page.goto('/');
  const loop = page.getByRole('button', { name: 'ループ', exact: true });
  await loop.hover();
  await loop.click();
  await expect(loop).toHaveAttribute('aria-pressed', 'true');
  const pressedState = await loop.evaluate((button) => {
    const style = getComputedStyle(button);
    return {
      borderColor: style.borderColor,
      background: style.backgroundColor,
      outline: style.outlineStyle,
      focusVisible: button.matches(':focus-visible'),
    };
  });
  const themeState = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--color-head)';
    probe.style.backgroundColor = 'var(--color-surface)';
    document.body.append(probe);
    const style = getComputedStyle(probe);
    const state = { head: style.color, surface: style.backgroundColor };
    probe.remove();
    return state;
  });
  expect(pressedState.borderColor).toBe(themeState.head);
  expect(pressedState.background).toBe(themeState.surface);
  expect(pressedState.outline).toBe('none');
  expect(pressedState.focusVisible).toBe(false);

  const keymap = await openOperationSettings(page, 'キー割当');
  const action = keymap
    .locator('[data-command="toggle-snap"] .key-binding-actions button')
    .first();

  await action.hover();
  const hoverStyle = await action.evaluate((button) => {
    const style = getComputedStyle(button);
    return {
      outlineStyle: style.outlineStyle,
      background: style.backgroundColor,
      borderRadius: style.borderRadius,
    };
  });
  expect(hoverStyle.outlineStyle).toBe('none');
  expect(hoverStyle.borderRadius).toBe('4px');
  const commonAppearance = await action.evaluate((button) => {
    const style = getComputedStyle(button);
    return {
      color: style.color,
      borderColor: style.borderColor,
      fontFamily: style.fontFamily,
      cursor: style.cursor,
    };
  });
  const surfaceColor = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'var(--color-surface)';
    document.body.append(probe);
    const color = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return color;
  });
  expect(hoverStyle.background).toBe(surfaceColor);
  await page.screenshot({ path: 'test-results/6f-key-bindings-hover.png' });

  const closeKeymap = keymap.getByRole('button', { name: '閉じる' }).last();
  const keyBindingsTab = keymap.getByRole('tab', { name: 'キー割当' });
  await closeKeymap.focus();
  await expect(closeKeymap).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(keyBindingsTab).toBeFocused();
  const focusedStyle = await keyBindingsTab.evaluate((button) => {
    const style = getComputedStyle(button);
    return {
      focusVisible: button.matches(':focus-visible'),
      outlineWidth: style.outlineWidth,
      outlineColor: style.outlineColor,
    };
  });
  const focusColor = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--color-selection-outline)';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  expect(focusedStyle.focusVisible).toBe(true);
  expect(focusedStyle.outlineWidth).toBe('2px');
  expect(focusedStyle.outlineColor).toBe(focusColor);

  await closeKeymap.hover();
  await closeKeymap.click();
  await expect(keymap).toBeHidden();

  const appearance = await openAppearanceDialog(page);
  await appearance.getByLabel('音の配色').selectOption('custom');
  const swatch = appearance.getByRole('button', {
    name: '鍵盤の白鍵・スケール内のテーマ固有色 の色を選ぶ',
  });
  const swatchBackground = await swatch.evaluate(
    (button) => getComputedStyle(button).backgroundColor,
  );
  expect(swatchBackground).not.toBe('rgba(0, 0, 0, 0)');
  await swatch.hover();
  expect(
    await swatch.evaluate((button) => getComputedStyle(button).backgroundColor),
  ).toBe(swatchBackground);
  const appearanceButton = appearance.getByRole('button', { name: '閉じる' });
  const appearanceButtonStyle = await appearanceButton.evaluate((button) => {
    const style = getComputedStyle(button);
    return {
      color: style.color,
      borderColor: style.borderColor,
      borderRadius: style.borderRadius,
      fontFamily: style.fontFamily,
      cursor: style.cursor,
    };
  });
  expect(appearanceButtonStyle).toMatchObject({
    ...commonAppearance,
    borderRadius: '4px',
  });
  const trackButtonStyle = await page
    .locator(
      '.track-panel .track-row-controls button:not(:disabled):visible:not([aria-pressed="true"])',
    )
    .first()
    .evaluate((button) => {
      const style = getComputedStyle(button);
      return {
        color: style.color,
        borderColor: style.borderColor,
        borderRadius: style.borderRadius,
        fontFamily: style.fontFamily,
        cursor: style.cursor,
      };
    });
  expect(trackButtonStyle).toMatchObject({
    ...commonAppearance,
    borderRadius: '4px',
  });
  await page.screenshot({ path: 'test-results/6f-appearance-swatch.png' });
});

test('base color source and tuple swatches fit narrow layouts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  const dialog = await openAppearanceDialog(page);
  await dialog.getByLabel('音の配色').selectOption('custom');

  const targetNames = ['鍵盤', 'トネッツ', '背景', 'ノート', '共通発光'];
  for (const targetName of targetNames) {
    const card = dialog.getByRole('group', { name: targetName, exact: true });
    if (targetName === '鍵盤' || targetName === 'トネッツ')
      await expect(
        card.getByRole('button', {
          name: `${targetName}の白鍵・スケール内のテーマ固有色 の色を選ぶ`,
        }),
      ).toBeVisible();
    else if (targetName === '背景')
      await expect(
        card.getByRole('button', {
          name: '背景のスケール内のテーマ固有色 の色を選ぶ',
        }),
      ).toBeVisible();
    else
      await expect(
        card.getByRole('button', {
          name: `${targetName}のテーマ固有色 の色を選ぶ`,
        }),
      ).toBeVisible();
  }

  for (const width of [320, 480, 768, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    for (const targetName of targetNames) {
      const card = dialog.getByRole('group', {
        name: targetName,
        exact: true,
      });
      const geometry = await card.evaluate((element) => {
        const select = element.querySelector('.appearance-select-field select');
        const grid = element.querySelector(
          '.appearance-base-color-grid, .appearance-note-color-row',
        );
        const parentDialog = element.closest('dialog');
        if (!select || !grid || !parentDialog)
          throw new Error('色源または色見本がありません。');
        const selectBounds = select.getBoundingClientRect();
        const gridBounds = grid.getBoundingClientRect();
        return {
          gridLeft: gridBounds.left,
          gridTop: gridBounds.top,
          selectBottom: selectBounds.bottom,
          dialogWidth: parentDialog.scrollWidth,
          dialogClientWidth: parentDialog.clientWidth,
        };
      });
      expect(geometry.gridLeft).toBeGreaterThanOrEqual(0);
      expect(geometry.gridTop).toBeGreaterThanOrEqual(
        geometry.selectBottom - 1,
      );
      expect(geometry.dialogWidth).toBeLessThanOrEqual(
        geometry.dialogClientWidth,
      );
    }
  }
});

test('base-color swatch grids align and remain visible in narrow layouts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  const dialog = await openAppearanceDialog(page);
  await dialog.getByLabel('音の配色').selectOption('custom');
  const targetNames = ['鍵盤', 'トネッツ', '背景', 'ノート', '共通発光'];

  for (const targetName of targetNames) {
    const card = dialog.getByRole('group', { name: targetName, exact: true });
    const intensitySliderLefts = await card
      .locator('.appearance-mix-strength input[type="range"]')
      .evaluateAll((inputs) =>
        inputs.map((input) => input.getBoundingClientRect().left),
      );
    expect(intensitySliderLefts).toHaveLength(2);
    expect(
      Math.max(...intensitySliderLefts) - Math.min(...intensitySliderLefts),
    ).toBeLessThanOrEqual(1);
    for (const kind of ['基調色', '音の色']) {
      const intensity = card.getByRole('slider', {
        name: `${targetName}の${kind}の強度（スライダー）`,
      });
      await expect(intensity).toHaveAttribute('min', '0');
      await expect(intensity).toHaveAttribute('max', '1');
      await expect(intensity).toBeVisible();
    }

    if (targetName !== '鍵盤' && targetName !== 'トネッツ') continue;
    const grid = card.locator('.appearance-base-color-grid[data-columns="3"]');
    const swatchCenters = await grid
      .locator('.appearance-color-editor')
      .evaluateAll((items) =>
        items.map((item) => {
          const rect = item.getBoundingClientRect();
          return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
        }),
      );
    expect(swatchCenters).toHaveLength(4);
    expect(Math.abs(swatchCenters[0]!.x - swatchCenters[2]!.x)).toBeLessThan(1);
    expect(Math.abs(swatchCenters[1]!.x - swatchCenters[3]!.x)).toBeLessThan(1);
    expect(Math.abs(swatchCenters[0]!.y - swatchCenters[1]!.y)).toBeLessThan(1);
    expect(Math.abs(swatchCenters[2]!.y - swatchCenters[3]!.y)).toBeLessThan(1);
    const outsideCheckbox = card.getByLabel(`${targetName}のスケール外を表示`);
    const outsideSwatch = card.getByLabel(
      `${targetName}の白鍵・スケール外のテーマ固有色 の色を選ぶ`,
    );
    const checkboxBounds = await outsideCheckbox.boundingBox();
    const checkboxCellBounds = await outsideCheckbox
      .locator('..')
      .boundingBox();
    const swatchBounds = await outsideSwatch.boundingBox();
    expect(checkboxBounds).not.toBeNull();
    expect(checkboxCellBounds).not.toBeNull();
    expect(swatchBounds).not.toBeNull();
    expect(
      Math.abs(
        checkboxCellBounds!.x +
          checkboxCellBounds!.width / 2 -
          (swatchBounds!.x + swatchBounds!.width / 2),
      ),
    ).toBeLessThanOrEqual(1);
    const gridTopInCard = () =>
      grid.evaluate((element) => {
        const card = element.closest('fieldset');
        if (!(card instanceof HTMLElement))
          throw new Error('配色カード内の見本位置を取得できません。');
        return (
          element.getBoundingClientRect().top - card.getBoundingClientRect().top
        );
      });
    const before = await gridTopInCard();
    await card.getByText(`${targetName}の詳細設定`, { exact: true }).click();
    const after = await gridTopInCard();
    expect(Math.abs(before - after)).toBeLessThanOrEqual(1);
    const dimensions = await dialog.evaluate((element) => ({
      width: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width);
  }
});
