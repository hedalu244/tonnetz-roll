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
    name: '鍵盤のテーマ固有色 の色を選ぶ',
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

test('base color source and its swatch stay on one row', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.goto('/');
  const dialog = await openAppearanceDialog(page);
  await dialog.getByLabel('音の配色').selectOption('custom');

  const targetNames = ['鍵盤', 'トネッツ', '背景', 'ノート', '共通発光'];
  for (const targetName of targetNames) {
    const card = dialog.getByRole('group', { name: targetName, exact: true });
    const swatch = card.getByRole('button', {
      name: `${targetName}のテーマ固有色 の色を選ぶ`,
    });
    await expect(swatch).toBeVisible();
  }

  for (const width of [320, 480, 768, 1280]) {
    await page.setViewportSize({ width, height: 720 });
    for (const targetName of targetNames) {
      const card = dialog.getByRole('group', {
        name: targetName,
        exact: true,
      });
      const geometry = await card.evaluate((element) => {
        const source = element.querySelector('.appearance-target-main-row');
        const select = source?.querySelector('select');
        const color = element.querySelector('.appearance-target-color');
        const editor = element.querySelector('.appearance-color-editor');
        const name = element.querySelector('.appearance-color-name');
        const parentDialog = element.closest('dialog');
        if (!source || !select || !color || !editor || !name || !parentDialog)
          throw new Error('色源、色見本、色名がありません。');
        const sourceBounds = source.getBoundingClientRect();
        const selectBounds = select.getBoundingClientRect();
        const colorBounds = color.getBoundingClientRect();
        return {
          selectRight: selectBounds.right,
          colorLeft: colorBounds.left,
          colorRight: colorBounds.right,
          selectTop: selectBounds.top,
          colorTop: colorBounds.top,
          sourceBottom: sourceBounds.bottom,
          colorBottom: colorBounds.bottom,
          editorColumns: getComputedStyle(editor).gridTemplateColumns,
          nameDisplay: getComputedStyle(name).display,
          dialogWidth: parentDialog.scrollWidth,
          dialogClientWidth: parentDialog.clientWidth,
        };
      });
      expect(geometry.colorLeft).toBeGreaterThanOrEqual(
        geometry.selectRight - 1,
      );
      expect(geometry.colorTop).toBeGreaterThanOrEqual(geometry.selectTop - 1);
      expect(geometry.colorTop).toBeLessThanOrEqual(geometry.selectTop + 1);
      expect(geometry.colorBottom).toBeLessThanOrEqual(
        geometry.sourceBottom + 1,
      );
      expect(geometry.editorColumns.split(' ')).toHaveLength(1);
      expect(geometry.nameDisplay).toBe('none');
      expect(geometry.dialogWidth).toBeLessThanOrEqual(
        geometry.dialogClientWidth,
      );
    }
  }
});

test('both intensity sliders and outside-scale disclosure fit their rows', async ({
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

    const pair = card.locator('.appearance-adjustment-pair').first();
    const checkbox = pair.getByRole('checkbox', {
      name: `${targetName}のスケール外の色を調整`,
    });
    const details = pair.locator('details');
    const summary = details.locator('summary');
    await expect(summary).toHaveText('スケール外の色を調整');
    await expect(pair.locator('> .appearance-checkbox-field')).toHaveText('');
    await expect(details).not.toHaveAttribute('open', '');
    const before = await summary.boundingBox();
    const wasChecked = await checkbox.isChecked();
    expect(before).not.toBeNull();
    const cardTopBefore = await card.evaluate(
      (element) => element.getBoundingClientRect().top,
    );
    const summaryOffsetBefore = before!.y - cardTopBefore;
    const summaryCenter = before!.y + before!.height / 2;
    const checkboxBounds = await checkbox.boundingBox();
    expect(checkboxBounds).not.toBeNull();
    const checkboxCenter = checkboxBounds!.y + checkboxBounds!.height / 2;
    expect(Math.abs(summaryCenter - checkboxCenter)).toBeLessThanOrEqual(1);

    await checkbox.click();
    await expect(details).not.toHaveAttribute('open', '');
    await expect(checkbox).toHaveJSProperty('checked', !wasChecked);
    await summary.click();
    await expect(details).toHaveAttribute('open', '');
    if (targetName === 'ノート') {
      const detailSettings = card.locator('details.appearance-detail-settings');
      await detailSettings.locator('summary').click();
      const detailSliderLefts = await detailSettings
        .locator('input[type="range"]')
        .evaluateAll((inputs) =>
          inputs.map((input) => input.getBoundingClientRect().left),
        );
      expect(detailSliderLefts).toHaveLength(3);
      expect(
        Math.max(...detailSliderLefts) - Math.min(...detailSliderLefts),
      ).toBeLessThanOrEqual(1);
      await detailSettings.locator('summary').click();
    }
    const contentBounds = await details
      .locator('.appearance-adjustment-content')
      .boundingBox();
    const rangeBounds = await details
      .locator('.slider-number-field')
      .evaluateAll((elements) =>
        elements.map((element) => {
          const bounds = element.getBoundingClientRect();
          return { left: bounds.left, right: bounds.right };
        }),
      );
    const dialogBounds = await dialog.boundingBox();
    const dialogDimensions = await dialog.evaluate((element) => ({
      width: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    expect(contentBounds).not.toBeNull();
    expect(dialogBounds).not.toBeNull();
    const expandedSummaryBounds = await summary.boundingBox();
    const cardTopAfter = await card.evaluate(
      (element) => element.getBoundingClientRect().top,
    );
    const expandedCheckboxBounds = await checkbox.boundingBox();
    expect(expandedSummaryBounds).not.toBeNull();
    expect(
      Math.abs(expandedSummaryBounds!.y - cardTopAfter - summaryOffsetBefore),
    ).toBeLessThanOrEqual(1);
    expect(expandedCheckboxBounds).not.toBeNull();
    expect(
      Math.abs(
        expandedSummaryBounds!.y +
          expandedSummaryBounds!.height / 2 -
          (expandedCheckboxBounds!.y + expandedCheckboxBounds!.height / 2),
      ),
    ).toBeLessThanOrEqual(1);
    expect(contentBounds!.x + contentBounds!.width).toBeLessThanOrEqual(
      dialogBounds!.x + dialogBounds!.width + 1,
    );
    for (const bounds of rangeBounds) {
      expect(bounds.left).toBeGreaterThanOrEqual(dialogBounds!.x - 1);
      expect(bounds.right).toBeLessThanOrEqual(
        dialogBounds!.x + dialogBounds!.width + 1,
      );
    }
    expect(dialogDimensions.scrollWidth).toBeLessThanOrEqual(
      dialogDimensions.width,
    );
    await summary.click();
    await expect(details).not.toHaveAttribute('open', '');
  }
});
