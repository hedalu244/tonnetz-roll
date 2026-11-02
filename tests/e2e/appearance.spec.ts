import { expect, test } from '@playwright/test';
import { colorHueDifference } from './color-hue';

async function openAppearance(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: '配色' }).click();
  return page.getByRole('dialog', { name: '配色' });
}

async function nodeFill(
  page: import('@playwright/test').Page,
  midi: number,
): Promise<string> {
  return page
    .locator(
      `.tonnetz-node[data-midi="${midi}"]:not([data-glow]) .tonnetz-node-base`,
    )
    .first()
    .evaluate((element) => getComputedStyle(element).fill);
}

test('applies and restores the light theme', async ({ page }) => {
  await page.goto('/');
  const originalBackground = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue('--color-background')
      .trim(),
  );

  const dialog = await openAppearance(page);
  await dialog.getByLabel('テーマ').selectOption('light');
  const lightBackground = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue('--color-background')
      .trim(),
  );
  expect(lightBackground).not.toBe(originalBackground);
  await expect
    .poll(async () =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"themePreset":"light"');

  await page.reload();
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() =>
        getComputedStyle(document.documentElement)
          .getPropertyValue('--color-background')
          .trim(),
      ),
    )
    .toBe(lightBackground);
});

test('applies and restores fifths pitch class colors', async ({ page }) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog
    .getByLabel('ピッチクラス色のプリセット')
    .selectOption('fifths-hues');
  await dialog.getByRole('button', { name: '適用', exact: true }).click();

  const cFill = await nodeFill(page, 60);
  const gFill = await nodeFill(page, 67);
  expect(colorHueDifference(cFill, gFill)).toBeGreaterThan(1);
  await expect
    .poll(async () =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('pitchClassColors');
  await page.reload();

  await expect(page.locator('.tonnetz-node').first()).toBeVisible();
  expect(await nodeFill(page, 60)).toBe(cFill);
  expect(await nodeFill(page, 67)).toBe(gFill);
});

test('edits C lightness and restores an out of range value', async ({
  page,
}) => {
  await page.goto('/');
  const key = page.locator('.keyboard-key[data-midi="60"] .keyboard-key-shape');
  const node = page
    .locator('.tonnetz-node[data-midi="60"] .tonnetz-node-base')
    .first();
  const originalKeyFill = await key.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const originalNodeFill = await node.evaluate(
    (element) => getComputedStyle(element).fill,
  );

  const dialog = await openAppearance(page);
  const lightness = dialog.getByRole('spinbutton', { name: 'C の L' });
  await lightness.fill('0.55');
  await lightness.press('Enter');
  await expect
    .poll(() => key.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(originalKeyFill);
  await expect
    .poll(() => node.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(originalNodeFill);

  const changedKeyFill = await key.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const changedNodeFill = await node.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  await lightness.fill('1.5');
  await lightness.press('Enter');
  await expect(lightness).toHaveValue('0.55');
  expect(await key.evaluate((element) => getComputedStyle(element).fill)).toBe(
    changedKeyFill,
  );
  expect(await node.evaluate((element) => getComputedStyle(element).fill)).toBe(
    changedNodeFill,
  );
});

test('dims notes across a scale change only while enabled', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 720 });
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog.getByLabel('ノート・発光のスケール外を暗くする').check();
  await dialog.getByRole('button', { name: '閉じる' }).click();

  await page.getByRole('button', { name: '次の小節へ' }).click();
  await page.getByLabel('調', { exact: true }).selectOption('1:major');
  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  const mark = page.locator('[data-kind="scale"][data-tick="3840"]');
  const markBounds = await mark.boundingBox();
  const row = await page.locator('.piano-row[data-midi="65"]').boundingBox();
  if (markBounds === null || row === null)
    throw new Error('調号または音高の位置を取得できません。');

  const startX = markBounds.x - 80;
  const endX = markBounds.x + 100;
  const y = row.y + row.height / 2;
  await page.mouse.move(startX, y);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(endX, y, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Alt');

  const segments = page.locator('.piano-note-segment');
  await expect(segments).toHaveCount(2);
  const enabledFills = await segments.evaluateAll((elements) =>
    elements.map((element) => getComputedStyle(element).fill),
  );
  expect(enabledFills[0]).not.toBe(enabledFills[1]);

  const updatedDialog = await openAppearance(page);
  await updatedDialog
    .getByLabel('ノート・発光のスケール外を暗くする')
    .uncheck();
  await expect
    .poll(() =>
      segments.evaluateAll((elements) =>
        elements.map((element) => getComputedStyle(element).fill),
      ),
    )
    .toEqual([enabledFills[0], enabledFills[0]]);
});

test('opens the OKLCH picker, keeps numeric chroma above the slider default, and returns focus on Escape', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const chroma = dialog.getByRole('spinbutton', { name: 'C の C' });
  await chroma.fill('0.55');
  await chroma.press('Enter');
  const swatch = dialog.getByRole('button', { name: 'C の色を選ぶ' });
  await swatch.click();
  const picker = dialog.getByRole('dialog', { name: 'C の色選択' });
  const slider = picker.getByRole('slider', { name: 'C の C スライダー' });
  await expect(slider).toHaveAttribute('max', '0.55');
  await expect(slider).toHaveValue('0.55');
  await slider.press('ArrowLeft');
  await expect(slider).toHaveValue('0.545');
  await expect(chroma).toHaveValue('0.545');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"c":0.545');
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(swatch).toBeFocused();
  await expect(chroma).toHaveValue('0.545');
  await page.reload();
  const restoredDialog = await openAppearance(page);
  await expect(
    restoredDialog.getByRole('spinbutton', { name: 'C の C' }),
  ).toHaveValue('0.545');
  const restoredSwatch = restoredDialog.getByRole('button', {
    name: 'C の色を選ぶ',
  });
  const restoredPicker = restoredDialog.getByRole('dialog', {
    name: 'C の色選択',
  });
  await restoredSwatch.click();
  await expect(restoredPicker).toBeVisible();
  await restoredSwatch.click();
  await expect(restoredPicker).toHaveCount(0);

  const finalPitchSwatch = restoredDialog.getByRole('button', {
    name: 'B の色を選ぶ',
  });
  await finalPitchSwatch.click();
  const finalPicker = restoredDialog.getByRole('dialog', {
    name: 'B の色選択',
  });
  const pickerBounds = await finalPicker.boundingBox();
  const viewport = page.viewportSize();
  if (pickerBounds === null || viewport === null)
    throw new Error('ピッカーの表示位置を取得できません。');
  expect(pickerBounds.x).toBeGreaterThanOrEqual(0);
  expect(pickerBounds.y).toBeGreaterThanOrEqual(0);
  expect(pickerBounds.x + pickerBounds.width).toBeLessThanOrEqual(
    viewport.width,
  );
  expect(pickerBounds.y + pickerBounds.height).toBeLessThanOrEqual(
    viewport.height,
  );
});

test('applies an overall note appearance preset while preserving the selected theme', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog.getByLabel('テーマ').selectOption('light');
  await dialog.getByLabel('音の配色全体').selectOption('classic');
  await dialog.getByRole('button', { name: '音の配色全体を適用' }).click();
  await expect(dialog.getByLabel('テーマ')).toHaveValue('light');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"themePreset":"light"');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"backgroundTintOpacity":0.12');
});

test('connects appearance switches, modulation, background tint, and preset reapplication', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="61"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ノートの入力位置を取得できません。');
  await page.mouse.click(roll.x + 100, row.y + row.height / 2);
  const note = page.locator('.piano-note[data-midi="61"]');
  await expect(note).toHaveCount(1);
  await page.getByRole('button', { name: '曲の先頭へ' }).click();

  const dialog = await openAppearance(page);
  await dialog.getByLabel('音の配色全体').selectOption('pitch-lightness');
  await expect(dialog.getByLabel('ノートと発光の色')).toHaveValue('track');
  await dialog.getByRole('button', { name: '音の配色全体を適用' }).click();
  await expect(dialog.getByLabel('ノートと発光の色')).toHaveValue(
    'pitch-class',
  );

  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-shape[data-midi="61"]',
  );
  const node = page
    .locator('.tonnetz-node[data-midi="61"] .tonnetz-node-base')
    .first();
  const noteShape = note.locator('.piano-note-shape');
  await dialog.getByLabel('鍵盤・トネッツのスケール外を暗くする').uncheck();
  await dialog.getByLabel('ノート・発光のスケール外を暗くする').uncheck();
  const undimmedKeyFill = await key.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const undimmedNodeFill = await node.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const undimmedNoteFill = await noteShape.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  await dialog.getByLabel('鍵盤・トネッツのスケール外を暗くする').check();
  await expect
    .poll(() => key.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(undimmedKeyFill);
  expect(
    await noteShape.evaluate((element) => getComputedStyle(element).fill),
  ).toBe(undimmedNoteFill);
  expect(
    await node.evaluate((element) => getComputedStyle(element).fill),
  ).not.toBe(undimmedNodeFill);

  await dialog.getByLabel('ノート・発光のスケール外を暗くする').check();
  await expect
    .poll(() => noteShape.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(undimmedNoteFill);
  expect(
    await key.evaluate((element) => getComputedStyle(element).fill),
  ).not.toBe(undimmedKeyFill);

  const beforeIdleModulation = await key.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const idleScale = dialog.getByRole('spinbutton', {
    name: '通常時の明るさ係数',
  });
  await idleScale.fill('0.8');
  await idleScale.press('Enter');
  await expect
    .poll(() => key.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(beforeIdleModulation);

  const tint = page.locator('.piano-row-tint[data-midi="61"]').first();
  const backgroundStrength = dialog.getByRole('spinbutton', {
    name: '背景の着色強度',
  });
  await backgroundStrength.fill('0');
  await backgroundStrength.press('Enter');
  const noTint = await tint.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  await backgroundStrength.fill('0.5');
  await backgroundStrength.press('Enter');
  await expect
    .poll(() => tint.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(noTint);

  await backgroundStrength.fill('0.12');
  await backgroundStrength.press('Enter');
  await idleScale.fill('0.65');
  await idleScale.press('Enter');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  const cKey = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-shape[data-midi="60"]',
  );
  const cKeyCenter = await page
    .locator(
      '[data-testid="keyboard-area"] .keyboard-key-center[data-midi="60"]',
    )
    .boundingBox();
  if (cKeyCenter === null) throw new Error('鍵盤の座標を取得できません。');
  await page.mouse.click(
    cKeyCenter.x + cKeyCenter.width / 2,
    cKeyCenter.y + cKeyCenter.height / 2,
  );
  const cNode = page
    .locator('.tonnetz-node[data-midi="60"] .tonnetz-node-base')
    .first();
  await expect(
    page.locator('.tonnetz-node[data-midi="60"][data-glow="selected"]').first(),
  ).toBeVisible();
  const originalCKeyFill = await cKey.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const originalCGlowFill = await cNode.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const originalKeyLightness = await cKey.evaluate((element) => {
    const match = getComputedStyle(element).fill.match(/oklch\(([\d.]+)/);
    if (match?.[1] === undefined)
      throw new Error('色の明るさを読み取れません。');
    return Number(match[1]);
  });
  const originalGlowLightness = await cNode.evaluate((element) => {
    const match = getComputedStyle(element).fill.match(/oklch\(([\d.]+)/);
    if (match?.[1] === undefined)
      throw new Error('発光の明るさを読み取れません。');
    return Number(match[1]);
  });
  expect(originalGlowLightness).toBeGreaterThan(originalKeyLightness);

  const presetDialog = await openAppearance(page);
  const cLightness = presetDialog.getByRole('spinbutton', { name: 'C の L' });
  await cLightness.fill('0.5');
  await cLightness.press('Enter');
  await expect
    .poll(() => cKey.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(originalCKeyFill);
  await presetDialog
    .getByRole('button', { name: '音の配色全体を適用' })
    .click();
  await expect
    .poll(() => cKey.evaluate((element) => getComputedStyle(element).fill))
    .toBe(originalCKeyFill);
  await expect
    .poll(() => cNode.evaluate((element) => getComputedStyle(element).fill))
    .toBe(originalCGlowFill);
});

test('does not start playback when Space is pressed inside the appearance dialog', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog.getByRole('button', { name: '適用', exact: true }).focus();
  await page.keyboard.press('Space');

  await expect(page.getByRole('button', { name: '再生' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});
