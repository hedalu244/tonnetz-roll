import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { colorHueDifference } from './color-hue';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';

function reviewMidi(): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Melody'),
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.noteOff(960, 0, 60),
      ),
      smfTrack(
        smfEvent.trackName(0, 'Harmony'),
        smfEvent.noteOn(0, 1, 64, 88),
        smfEvent.noteOff(960, 1, 64),
      ),
    ],
    { format: 1, ppq: 480 },
  );
}

async function openReviewMidi(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      value: undefined,
      configurable: true,
    });
  });
  await page.getByText('ファイル', { exact: true }).click();
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'MIDI読み込み' }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: 'review.mid',
    mimeType: 'audio/midi',
    buffer: Buffer.from(reviewMidi()),
  });
  await expect(page.locator('.piano-note')).toHaveCount(2);
}

async function openAppearance(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: '配色' }).click();
  return page.getByRole('dialog', { name: '配色' });
}

function target(dialog: import('@playwright/test').Locator, name: string) {
  return dialog.locator('fieldset').filter({ hasText: name });
}

async function fillAndCommit(
  field: import('@playwright/test').Locator,
  value: string,
) {
  await field.fill(value);
  await field.press('Enter');
}

test('applies and restores the light theme', async ({ page }) => {
  await page.goto('/');
  const original = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue('--color-background')
      .trim(),
  );
  const dialog = await openAppearance(page);
  await dialog.getByLabel('テーマ').selectOption('light');
  const changed = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue('--color-background')
      .trim(),
  );
  expect(changed).not.toBe(original);
  await expect
    .poll(() =>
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
    .toBe(changed);
});

test('applies fifths pitch-class colors to the keyboard and restores them', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await target(dialog, '鍵盤')
    .getByLabel('鍵盤の色源')
    .selectOption('pitch-class');
  await dialog
    .getByLabel('ピッチクラス色のプリセット')
    .selectOption('fifths-hues');
  await dialog.getByRole('button', { name: '12色へ適用' }).click();
  const cFill = await page
    .locator('.keyboard-key-shape[data-midi="60"]')
    .evaluate((element) => getComputedStyle(element).fill);
  const gFill = await page
    .locator('.keyboard-key-shape[data-midi="67"]')
    .evaluate((element) => getComputedStyle(element).fill);
  expect(colorHueDifference(cFill, gFill)).toBeGreaterThan(1);
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('pitchClassColors');
  await page.reload();
  expect(
    await page
      .locator('.keyboard-key-shape[data-midi="60"]')
      .evaluate((element) => getComputedStyle(element).fill),
  ).toBe(cFill);
  expect(
    await page
      .locator('.keyboard-key-shape[data-midi="67"]')
      .evaluate((element) => getComputedStyle(element).fill),
  ).toBe(gFill);
});

test('a pitch-class source change affects only the selected surface', async ({
  page,
}) => {
  await page.goto('/');
  const keyboard = page.locator('.keyboard-key-shape[data-midi="60"]');
  const node = page
    .locator('.tonnetz-node[data-midi="60"] .tonnetz-node-base')
    .first();
  const keyboardBefore = await keyboard.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const nodeBefore = await node.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const dialog = await openAppearance(page);
  await dialog
    .getByLabel('ピッチクラス色のプリセット')
    .selectOption('fifths-hues');
  await dialog.getByRole('button', { name: '12色へ適用' }).click();
  await target(dialog, 'トネッツ')
    .getByLabel('トネッツの色源')
    .selectOption('pitch-class');
  await expect
    .poll(() => node.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(nodeBefore);
  expect(
    await keyboard.evaluate((element) => getComputedStyle(element).fill),
  ).toBe(keyboardBefore);
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"tonnetz":{"source":"pitch-class"');
});

test('note modulation dims out-of-scale segments and stays independent from the keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 720 });
  await page.goto('/');
  const dialog = await openAppearance(page);
  const notes = target(dialog, 'ノート');
  await notes.getByLabel('スケール外を調整').check();
  await notes.getByText('ノートの詳細設定', { exact: true }).click();
  await fillAndCommit(
    notes.getByRole('spinbutton', { name: 'ノート スケール外 明度倍率' }),
    '0.45',
  );
  const keyboard = target(dialog, '鍵盤');
  const keyboardOutside = keyboard.getByLabel('スケール外を調整');
  const keyboardState = await keyboardOutside.isChecked();
  await dialog.getByRole('button', { name: '閉じる' }).click();

  await page.getByRole('button', { name: '次の小節へ' }).click();
  await page.getByLabel('調', { exact: true }).selectOption('1:major');
  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  const mark = page.locator('[data-kind="scale"][data-tick="3840"]');
  const markBounds = await mark.boundingBox();
  const row = await page.locator('.piano-row[data-midi="65"]').boundingBox();
  if (markBounds === null || row === null)
    throw new Error('調号または音高の位置を取得できません。');
  await page.mouse.move(markBounds.x - 80, row.y + row.height / 2);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(markBounds.x + 100, row.y + row.height / 2, {
    steps: 5,
  });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  const segments = page.locator('.piano-note-segment');
  await expect(segments).toHaveCount(2);
  const dimmed = await segments.evaluateAll((elements) =>
    elements.map((element) => getComputedStyle(element).fill),
  );
  expect(dimmed[0]).not.toBe(dimmed[1]);

  const updated = await openAppearance(page);
  const updatedNotes = target(updated, 'ノート');
  await updatedNotes.getByLabel('スケール外を調整').uncheck();
  await expect
    .poll(() =>
      segments.evaluateAll((elements) =>
        elements.map((element) => getComputedStyle(element).fill),
      ),
    )
    .toEqual([dimmed[0], dimmed[0]]);
  expect(
    await target(updated, '鍵盤').getByLabel('スケール外を調整').isChecked(),
  ).toBe(keyboardState);
});

test('note opacity applies once to ordinary notes, previews, and velocity stems', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ノート入力の位置を取得できません。');
  await page.mouse.click(roll.x + 60, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  const velocityToggle = page.getByRole('button', { name: 'ベロシティ' });
  await velocityToggle.click();
  const dialog = await openAppearance(page);
  const notes = target(dialog, 'ノート');
  await notes.getByText('ノートの詳細設定', { exact: true }).click();
  await fillAndCommit(
    notes.getByRole('spinbutton', { name: 'ノートの不透明度' }),
    '0.4',
  );
  await fillAndCommit(
    notes.getByRole('spinbutton', { name: 'プレビューの不透明度' }),
    '0.2',
  );
  await dialog.getByRole('button', { name: '閉じる' }).click();

  const note = page.locator('.piano-note').first();
  const noteRects = note.locator('rect');
  await expect(noteRects.first()).toHaveCSS('fill-opacity', '0.4');
  const stem = page.getByTestId('velocity-stem').first();
  await expect(stem).toHaveCSS('opacity', '0.4');

  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-midi="48"]',
  );
  const keyBounds = await key.boundingBox();
  if (keyBounds === null) throw new Error('プレビュー位置を取得できません。');
  await page.mouse.move(
    keyBounds.x + keyBounds.width / 2,
    keyBounds.y + keyBounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    keyBounds.x + keyBounds.width / 2 + 40,
    keyBounds.y + keyBounds.height / 2,
    { steps: 3 },
  );
  const preview = page.locator('.piano-preview-shape').first();
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCSS('fill-opacity', '0.08');
  await page.mouse.up();
});

test('the shared color picker edits a pitch-class color and restores invalid input', async ({
  page,
}) => {
  await page.goto('/');
  const keyboard = page.locator('.keyboard-key-shape[data-midi="60"]');
  const original = await keyboard.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const dialog = await openAppearance(page);
  await target(dialog, '鍵盤')
    .getByLabel('鍵盤の色源')
    .selectOption('pitch-class');
  const swatch = dialog.getByRole('button', { name: 'C の色を選ぶ' });
  await swatch.click();
  const picker = dialog.getByRole('dialog', { name: 'C の色選択' });
  const lightness = picker.getByRole('spinbutton', { name: 'C の L 数値' });
  await fillAndCommit(lightness, '0.55');
  await expect
    .poll(() => keyboard.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(original);
  const edited = await keyboard.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  await fillAndCommit(lightness, '1.5');
  await expect(lightness).toHaveValue('0.55');
  expect(
    await keyboard.evaluate((element) => getComputedStyle(element).fill),
  ).toBe(edited);
});

test('Escape closes the shared picker and repeated swatch clicks toggle it', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const swatch = dialog.getByRole('button', { name: 'C の色を選ぶ' });
  await swatch.click();
  const picker = dialog.getByRole('dialog', { name: 'C の色選択' });
  await expect(swatch).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(swatch).toBeFocused();
  await swatch.click();
  await expect(picker).toBeVisible();
  await swatch.dispatchEvent('click');
  await expect(picker).toHaveCount(0);
});

test('the shared picker keeps a numeric chroma above the slider range', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const swatch = dialog.getByRole('button', { name: 'C の色を選ぶ' });
  await swatch.click();
  const picker = dialog.getByRole('dialog', { name: 'C の色選択' });
  const chroma = picker.getByRole('spinbutton', { name: 'C の C 数値' });
  await fillAndCommit(chroma, '0.55');
  const slider = picker.getByRole('slider', { name: 'C の C スライダー' });
  await expect(slider).toHaveAttribute('max', '0.55');
  await expect(slider).toHaveValue('0.55');
  await slider.press('ArrowLeft');
  await expect(slider).toHaveValue('0.545');
  await expect(chroma).toHaveValue('0.545');
  await page.screenshot({
    path: testInfo.outputPath('appearance-picker-numeric.png'),
    fullPage: true,
  });
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await page.reload();
  const restored = await openAppearance(page);
  const restoredSwatch = restored.getByRole('button', { name: 'C の色を選ぶ' });
  await restoredSwatch.click();
  const restoredPicker = restored.getByRole('dialog', { name: 'C の色選択' });
  const restoredChroma = restoredPicker.getByRole('spinbutton', {
    name: 'C の C 数値',
  });
  await expect(restoredChroma).toHaveValue('0.545');
  await restoredChroma.fill('0.6');
  const otherSwatch = restored.getByRole('button', { name: 'B の色を選ぶ' });
  await otherSwatch.click();
  await expect(restoredPicker).toHaveCount(0);
  const otherPicker = restored.getByRole('dialog', { name: 'B の色選択' });
  await expect(otherPicker).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"c":0.6');
  await page.keyboard.press('Escape');
  await expect(otherPicker).toHaveCount(0);
  await expect(restored).toBeVisible();
});

test('the pitch-class base color generates the selected palette', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const baseColor = dialog.getByRole('button', {
    name: 'プリセットの基準色 の色を選ぶ',
  });
  await baseColor.click();
  const picker = dialog.getByRole('dialog', {
    name: 'プリセットの基準色 の色選択',
  });
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: 'プリセットの基準色 の L 数値' }),
    '0.52',
  );
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: 'プリセットの基準色 の C 数値' }),
    '0.3',
  );
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: 'プリセットの基準色 の H 数値' }),
    '35',
  );
  await page.keyboard.press('Escape');
  await dialog
    .getByLabel('ピッチクラス色のプリセット')
    .selectOption('fifths-hues');
  await dialog.getByRole('button', { name: '12色へ適用' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"l":0.52,"c":0.3,"h":35,"alpha":1');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"h":245');
});

test('the shared color picker edits alpha on a theme token', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog
    .getByText('テーマの色とトラックパレット', { exact: true })
    .click();
  const swatch = dialog.getByRole('button', {
    name: '背景 の色を選ぶ',
    exact: true,
  });
  await swatch.click();
  const picker = dialog.getByRole('dialog', { name: '背景 の色選択' });
  await page.screenshot({
    path: testInfo.outputPath('appearance-theme-token-picker.png'),
    fullPage: true,
  });
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: '背景 の α 数値' }),
    '0.7',
  );
  await expect(
    picker.getByRole('slider', { name: '背景 の α スライダー' }),
  ).toHaveValue('0.7');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"alpha":0.7');
});

test('glow surface and background opacity render separately without changing the shared fill', async ({
  page,
}) => {
  await page.goto('/');
  const keyboardCenter = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-midi="60"]',
  );
  const bounds = await keyboardCenter.boundingBox();
  if (bounds === null) throw new Error('鍵盤の位置がありません。');
  await page.mouse.click(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.move(1550, 12);
  const dialog = await openAppearance(page);
  const glow = target(dialog, '共通発光');
  await glow.getByText('共通発光の詳細設定', { exact: true }).click();
  await fillAndCommit(
    glow.getByRole('spinbutton', { name: '共通発光 面 選択中の不透明度' }),
    '0.35',
  );
  await fillAndCommit(
    glow.getByRole('spinbutton', { name: '共通発光 背景 選択中の不透明度' }),
    '0.12',
  );
  const nodeGlow = page
    .locator('.tonnetz-node[data-midi="60"] .tonnetz-node-active-glow')
    .first();
  const keyboardBand = page
    .locator('[data-band-area="keyboard"][data-band-midi="60"]')
    .first();
  const backgroundBand = page
    .locator('[data-band-area="roll"][data-band-midi="60"]')
    .first();
  await expect(nodeGlow).toHaveCSS('fill-opacity', '0.35');
  await expect(keyboardBand).toHaveCSS('opacity', '0.35');
  await expect(backgroundBand).toHaveCSS('opacity', '0.12');
  const fills = await Promise.all(
    [nodeGlow, keyboardBand, backgroundBand].map((element) =>
      element.evaluate((shape) => getComputedStyle(shape).fill),
    ),
  );
  expect(fills[0]).toBe(fills[1]);
  expect(fills[1]).toBe(fills[2]);
  const baseNode = page
    .locator('.tonnetz-node[data-midi="60"] .tonnetz-node-base')
    .first();
  const label = page
    .locator('.tonnetz-node[data-midi="60"] .tonnetz-node-label')
    .first();
  const baseFill = await baseNode.evaluate(
    (shape) => getComputedStyle(shape).fill,
  );
  const normalLabel = await label.evaluate(
    (shape) => getComputedStyle(shape).fill,
  );
  await glow.getByLabel('共通発光の色源').selectOption('solid');
  await glow.getByRole('button', { name: '共通発光の単色 の色を選ぶ' }).click();
  const picker = dialog.getByRole('dialog', {
    name: '共通発光の単色 の色選択',
  });
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: '共通発光の単色 の L 数値' }),
    '0.1',
  );
  await page.keyboard.press('Escape');
  await fillAndCommit(
    glow.getByRole('spinbutton', { name: '共通発光 面 発光中の不透明度' }),
    '0',
  );
  await fillAndCommit(
    glow.getByRole('spinbutton', { name: '共通発光 面 選択中の不透明度' }),
    '0',
  );
  await expect(page.locator('.tonnetz-node[data-midi="60"]')).toHaveAttribute(
    'data-glow',
    'active',
  );
  await expect(nodeGlow).toHaveCSS('fill-opacity', '0');
  await expect(baseNode).toHaveCSS('fill', baseFill);
  await expect(label).toHaveCSS('fill', normalLabel);
});

test('partial color adjustments persist and retain sibling modulation values', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const keyboard = target(dialog, '鍵盤');
  await keyboard.getByText('鍵盤の詳細設定', { exact: true }).click();
  const lightness = keyboard.getByRole('spinbutton', {
    name: '鍵盤 通常 明度倍率',
  });
  const offset = keyboard.getByRole('spinbutton', {
    name: '鍵盤 通常 明度加算',
  });
  const chroma = keyboard.getByRole('spinbutton', {
    name: '鍵盤 通常 彩度倍率',
  });
  const oldOffset = await offset.inputValue();
  const oldChroma = await chroma.inputValue();
  await fillAndCommit(lightness, '0.8');
  await expect(lightness).toHaveValue('0.8');
  await expect(offset).toHaveValue(oldOffset);
  await expect(chroma).toHaveValue(oldChroma);
  await page.screenshot({
    path: testInfo.outputPath('appearance-independent-controls.png'),
    fullPage: true,
  });
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"lightnessScale":0.8');
  await page.reload();
  const restored = await openAppearance(page);
  await target(restored, '鍵盤')
    .getByText('鍵盤の詳細設定', { exact: true })
    .click();
  await expect(
    target(restored, '鍵盤').getByRole('spinbutton', {
      name: '鍵盤 通常 明度倍率',
    }),
  ).toHaveValue('0.8');
});

test('glow keeps one fill with separate surface and background opacity values', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const glow = target(dialog, '共通発光');
  await glow.getByText('共通発光の詳細設定', { exact: true }).click();
  const surface = glow.getByRole('spinbutton', {
    name: '共通発光 面 発光中の不透明度',
  });
  const background = glow.getByRole('spinbutton', {
    name: '共通発光 背景 発光中の不透明度',
  });
  await fillAndCommit(surface, '0.35');
  await fillAndCommit(background, '0.12');
  await expect(surface).toHaveValue('0.35');
  await expect(background).toHaveValue('0.12');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"surfaceOpacity":{"preview":0.45,"active":0.35');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"backgroundOpacity":{"preview":0.12,"active":0.12');
});

test('profiles apply together while preserving the selected theme', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await openReviewMidi(page);
  let dialog = await openAppearance(page);
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.screenshot({
    path: testInfo.outputPath('p3a-04-review/appearance-scale-profile.png'),
    fullPage: true,
  });
  dialog = await openAppearance(page);
  await dialog.getByLabel('テーマ').selectOption('light');
  await dialog.getByLabel('音の配色全体').selectOption('pitch-class');
  await dialog.getByRole('button', { name: '配色全体を適用' }).click();
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.screenshot({
    path: testInfo.outputPath('p3a-04-review/appearance-analysis-profile.png'),
    fullPage: true,
  });
  dialog = await openAppearance(page);
  await expect(dialog.getByLabel('テーマ')).toHaveValue('light');
  await expect(target(dialog, '鍵盤').getByLabel('鍵盤の色源')).toHaveValue(
    'pitch-class',
  );
  await expect(target(dialog, 'ノート').getByLabel('ノートの色源')).toHaveValue(
    'pitch-class',
  );
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"themePreset":"light"');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"background":{"source":"pitch-class"');
  await target(dialog, 'トネッツ')
    .getByLabel('トネッツの色源')
    .selectOption('solid');
  await target(dialog, 'ノート')
    .getByLabel('ノートの色源')
    .selectOption('solid');
  await target(dialog, '共通発光')
    .getByLabel('共通発光の色源')
    .selectOption('track');
  await expect(target(dialog, '鍵盤').getByLabel('鍵盤の色源')).toHaveValue(
    'pitch-class',
  );
  await expect(
    target(dialog, 'トネッツ').getByLabel('トネッツの色源'),
  ).toHaveValue('solid');
  await expect(target(dialog, 'ノート').getByLabel('ノートの色源')).toHaveValue(
    'solid',
  );
  await expect(
    target(dialog, '共通発光').getByLabel('共通発光の色源'),
  ).toHaveValue('track');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.screenshot({
    path: testInfo.outputPath(
      'p3a-04-review/appearance-independent-sources.png',
    ),
    fullPage: true,
  });
  dialog = await openAppearance(page);
  await dialog.getByLabel('音の配色全体').selectOption('track-glow');
  await dialog.getByRole('button', { name: '配色全体を適用' }).click();
  await expect(target(dialog, 'ノート').getByLabel('ノートの色源')).toHaveValue(
    'track',
  );
  await expect(
    target(dialog, '共通発光').getByLabel('共通発光の色源'),
  ).toHaveValue('track');
});

test('does not start playback when Space is pressed inside the appearance dialog', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog.getByRole('button', { name: '配色全体を適用' }).focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: '再生' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});
