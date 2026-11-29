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
        const list = element.querySelector('.appearance-base-color-list');
        const parentDialog = element.closest('dialog');
        if (!select || !list || !parentDialog)
          throw new Error('色源または色見本がありません。');
        const selectBounds = select.getBoundingClientRect();
        const listBounds = list.getBoundingClientRect();
        return {
          gridLeft: listBounds.left,
          gridTop: listBounds.top,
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

test('base-color swatches and visibility checkboxes form a vertical list', async ({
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
  }

  const keyboard = dialog.getByRole('group', { name: '鍵盤', exact: true });
  const blackToggle = keyboard.getByLabel('鍵盤の黒鍵を表示');
  const outsideToggle = keyboard.getByLabel('鍵盤のスケール外を表示');
  await blackToggle.check();
  await outsideToggle.check();
  const keyboardSwatch = (position: string) =>
    keyboard.getByRole('button', {
      name: `鍵盤の${position}のテーマ固有色 の色を選ぶ`,
    });
  const keyboardRows = [
    keyboardSwatch('白鍵・スケール内').locator('..'),
    keyboard.getByLabel('鍵盤の黒鍵を表示').locator('..'),
    keyboardSwatch('黒鍵・スケール内').locator('..'),
    keyboard.getByLabel('鍵盤のスケール外を表示').locator('..'),
    keyboardSwatch('白鍵・スケール外').locator('..'),
    keyboardSwatch('黒鍵・スケール外').locator('..'),
  ];
  const keyboardSwatches = [
    ['白鍵・スケール内', keyboardSwatch('白鍵・スケール内')],
    ['黒鍵・スケール内', keyboardSwatch('黒鍵・スケール内')],
    ['白鍵・スケール外', keyboardSwatch('白鍵・スケール外')],
    ['黒鍵・スケール外', keyboardSwatch('黒鍵・スケール外')],
  ] as const;
  const storedColors = new Map<string, string>();
  for (const [position, field] of keyboardSwatches) {
    storedColors.set(
      position,
      await field.evaluate(
        (button) => getComputedStyle(button).backgroundColor,
      ),
    );
    await expect(keyboard.getByText(position, { exact: true })).toBeVisible();
  }
  const background = dialog.getByRole('group', { name: '背景', exact: true });
  await background.getByLabel('背景のスケール外を表示').check();
  const backgroundRows = [
    background
      .getByRole('button', {
        name: '背景のスケール内のテーマ固有色 の色を選ぶ',
      })
      .locator('..'),
    background.getByLabel('背景のスケール外を表示').locator('..'),
    background
      .getByRole('button', {
        name: '背景のスケール外のテーマ固有色 の色を選ぶ',
      })
      .locator('..'),
  ];
  const notes = dialog.getByRole('group', { name: 'ノート', exact: true });
  const noteRows = [
    notes
      .getByRole('button', { name: 'ノートのテーマ固有色 の色を選ぶ' })
      .locator('..'),
    notes.getByLabel('ノートのスケール外を表示').locator('..'),
  ];
  const commonGlow = dialog.getByRole('group', {
    name: '共通発光',
    exact: true,
  });
  const commonGlowRows = [
    commonGlow
      .getByRole('button', { name: '共通発光のテーマ固有色 の色を選ぶ' })
      .locator('..'),
    commonGlow.getByLabel('共通発光のスケール外を表示').locator('..'),
  ];

  for (const width of [320, 1600]) {
    await page.setViewportSize({ width, height: 720 });
    for (const [target, rows] of [
      [keyboard, keyboardRows],
      [background, backgroundRows],
      [notes, noteRows],
      [commonGlow, commonGlowRows],
    ] as const) {
      const cardBounds = await target.boundingBox();
      expect(cardBounds).not.toBeNull();
      const bounds = await Promise.all(rows.map((item) => item.boundingBox()));
      expect(bounds.every((item) => item !== null)).toBe(true);
      for (let index = 0; index < bounds.length; index += 1) {
        const current = bounds[index]!;
        expect(current.x).toBeGreaterThanOrEqual(cardBounds!.x);
        expect(current.x + current.width).toBeLessThanOrEqual(
          cardBounds!.x + cardBounds!.width,
        );
        if (index > 0) expect(current.y).toBeGreaterThan(bounds[index - 1]!.y);
      }
    }
  }

  await blackToggle.uncheck();
  await expect(keyboardSwatch('黒鍵・スケール内')).toHaveCount(0);
  await expect(keyboardSwatch('黒鍵・スケール外')).toHaveCount(0);
  await blackToggle.check();
  for (const [position, field] of [keyboardSwatches[1], keyboardSwatches[3]]) {
    await expect(field).toBeVisible();
    expect(
      await field.evaluate(
        (button) => getComputedStyle(button).backgroundColor,
      ),
    ).toBe(storedColors.get(position));
  }
  await outsideToggle.uncheck();
  await expect(keyboardSwatch('白鍵・スケール外')).toHaveCount(0);
  await expect(keyboardSwatch('黒鍵・スケール外')).toHaveCount(0);
  await outsideToggle.check();
  for (const [position, field] of keyboardSwatches.slice(2)) {
    await expect(field).toBeVisible();
    expect(
      await field.evaluate(
        (button) => getComputedStyle(button).backgroundColor,
      ),
    ).toBe(storedColors.get(position));
  }
});
