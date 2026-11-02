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

async function openRawAppearance(page: import('@playwright/test').Page) {
  await page.getByRole('button', { name: '配色' }).click();
  return page.getByRole('dialog', { name: '配色', exact: true });
}

async function openAppearance(page: import('@playwright/test').Page) {
  const dialog = await openRawAppearance(page);
  await dialog.getByLabel('音の配色').selectOption('custom');
  return dialog;
}

async function openPitchPresetDialog(
  dialog: import('@playwright/test').Locator,
) {
  await dialog.getByRole('button', { name: 'プリセットから配色' }).click();
  return dialog.getByRole('dialog', { name: 'プリセットから配色' });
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

async function setSliderValue(
  field: import('@playwright/test').Locator,
  value: number,
) {
  await field.evaluate((element, nextValue) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    if (!setter) throw new Error('range入力の値を設定できません。');
    setter.call(element, String(nextValue));
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await expect(field).toHaveValue(String(value));
}

test('applies and restores the light theme', async ({ page }) => {
  await page.goto('/');
  const original = await page.evaluate(() =>
    getComputedStyle(document.documentElement)
      .getPropertyValue('--color-background')
      .trim(),
  );
  const dialog = await openAppearance(page);
  await dialog.getByLabel('テーマ', { exact: true }).selectOption('light');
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

test('explains theme, sound, and analysis color scopes at the top level', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openRawAppearance(page);
  const heading = dialog.getByRole('heading', { name: '配色', level: 2 });
  const overview = dialog.getByText(
    'テーマは画面の色と既定トラック色、音の配色は5対象の色源と調整方針、分析用ピッチクラスは独立した12色です。',
    { exact: true },
  );
  await expect(heading).toBeVisible();
  await expect(overview).toBeVisible();
  const order = await heading.evaluate(
    (element, text) => {
      const target = Array.from(document.querySelectorAll('p')).find(
        (paragraph) => paragraph.textContent === text,
      );
      return Boolean(
        target &&
        element.compareDocumentPosition(target) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      );
    },
    await overview.textContent(),
  );
  expect(order).toBe(true);
  const sound = dialog.locator('.appearance-profile-section');
  await expect(sound.getByRole('heading', { name: '音の配色' })).toBeVisible();
  await expect(sound.getByRole('heading', { name: '表示対象' })).toHaveCount(0);
  await expect(sound.getByText(/テーマは画面の色と既定トラック色/)).toHaveCount(
    0,
  );
  await expect(
    dialog.getByRole('heading', { name: '分析用ピッチクラス' }),
  ).toBeVisible();
  const pitchSection = dialog.locator('.appearance-pitch-section');
  await expect(pitchSection.locator('.appearance-pitch-classes')).toBeVisible();
  const afterGrid = await pitchSection.evaluate((section) => {
    const grid = section.querySelector('.appearance-pitch-classes');
    const button = section.querySelector('button');
    return Boolean(
      grid &&
      button &&
      grid.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });
  expect(afterGrid).toBe(true);
});

test('applies fifths pitch-class colors to the keyboard and restores them', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await target(dialog, '鍵盤')
    .getByLabel('鍵盤の色源')
    .selectOption('pitch-class');
  const presetDialog = await openPitchPresetDialog(dialog);
  await presetDialog.getByLabel('色の生成方式').selectOption('fifths-hues');
  await presetDialog.getByRole('button', { name: '適用', exact: true }).click();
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
  const presetDialog = await openPitchPresetDialog(dialog);
  await presetDialog.getByLabel('色の生成方式').selectOption('fifths-hues');
  await presetDialog.getByRole('button', { name: '適用', exact: true }).click();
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
  await notes.getByLabel('ノートのスケール外の色を調整').check();
  await notes.getByText('スケール外の色の調整', { exact: true }).click();
  await setSliderValue(
    notes.getByRole('slider', {
      name: 'ノート スケール外の調整 明度倍率',
    }),
    0.45,
  );
  const keyboard = target(dialog, '鍵盤');
  const keyboardOutside = keyboard.getByLabel('鍵盤のスケール外の色を調整');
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
  await updatedNotes.getByLabel('ノートのスケール外の色を調整').uncheck();
  await updatedNotes
    .locator('.appearance-adjustment-toggle')
    .nth(1)
    .locator('details')
    .evaluate((details) => {
      (details as HTMLDetailsElement).open = true;
    });
  const disabledOutside = updatedNotes.getByRole('slider', {
    name: 'ノート スケール外の調整 明度倍率',
  });
  await expect(disabledOutside).toBeDisabled();
  await expect(disabledOutside).toHaveValue('0.45');
  await expect
    .poll(() =>
      segments.evaluateAll((elements) =>
        elements.map((element) => getComputedStyle(element).fill),
      ),
    )
    .toEqual([dimmed[0], dimmed[0]]);
  expect(
    await target(updated, '鍵盤')
      .getByLabel('鍵盤のスケール外の色を調整')
      .isChecked(),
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
  await setSliderValue(
    notes.getByRole('slider', { name: 'ノートの不透明度' }),
    0.4,
  );
  await setSliderValue(
    notes.getByRole('slider', { name: 'プレビューの不透明度' }),
    0.2,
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

test('audio profiles preserve independent pitch colors across edits and reload', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openRawAppearance(page);
  const cSwatch = dialog.getByRole('button', { name: 'C の色を選ぶ' });
  await cSwatch.click();
  const cPicker = dialog.getByRole('dialog', { name: 'C の色選択' });
  await fillAndCommit(
    cPicker.getByRole('spinbutton', { name: 'C の L 数値' }),
    '0.55',
  );
  await page.keyboard.press('Escape');
  const beforeProfile = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
        .appearance.pitchClassColors,
  );
  const profile = dialog.getByLabel('音の配色');
  await profile.selectOption('pitch-class');
  await expect(profile).toHaveValue('pitch-class');
  const afterProfile = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
        .appearance.pitchClassColors,
  );
  expect(afterProfile).toEqual(beforeProfile);

  const bSwatch = dialog.getByRole('button', { name: 'B の色を選ぶ' });
  await bSwatch.click();
  const bPicker = dialog.getByRole('dialog', { name: 'B の色選択' });
  await fillAndCommit(
    bPicker.getByRole('spinbutton', { name: 'B の L 数値' }),
    '0.61',
  );
  await expect(profile).toHaveValue('pitch-class');
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  const restored = await openRawAppearance(page);
  await expect(restored.getByLabel('音の配色')).toHaveValue('pitch-class');
  const persistedPalette = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
        .appearance.pitchClassColors,
  );
  expect(persistedPalette[0].l).toBe(0.55);
  expect(persistedPalette[11].l).toBe(0.61);
});

test('adjustment sliders remain accessible, immediate, and disabled without losing their values', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const keyboard = target(dialog, '鍵盤');
  await keyboard.getByText('色の調整', { exact: true }).click();
  const enabled = keyboard.getByLabel('鍵盤の色を調整');
  const lightness = keyboard.getByRole('slider', {
    name: '鍵盤 色の調整 明度倍率',
  });
  await expect(lightness).toHaveAttribute('min', '0');
  await expect(lightness).toHaveAttribute('max', '2');
  const before = Number(await lightness.inputValue());
  await lightness.focus();
  await lightness.press('ArrowRight');
  const changed = before + 0.01;
  await expect(lightness).toHaveValue(changed.toFixed(2));
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain(`"lightnessScale":${changed}`);
  await expect(
    page.getByRole('button', { name: 'Undo', exact: true }),
  ).toBeDisabled();

  await enabled.uncheck();
  await expect(lightness).toBeDisabled();
  await expect(lightness).toHaveValue(changed.toFixed(2));
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"modulationEnabled":false');
  const disabledStyle = await lightness.evaluate(
    (input) => getComputedStyle(input.closest('label')!).opacity,
  );
  expect(Number(disabledStyle)).toBeLessThan(1);
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  const restored = await openAppearance(page);
  const restoredKeyboard = target(restored, '鍵盤');
  await restoredKeyboard.getByText('色の調整', { exact: true }).click();
  const restoredSlider = restoredKeyboard.getByRole('slider', {
    name: '鍵盤 色の調整 明度倍率',
  });
  await expect(restoredKeyboard.getByLabel('鍵盤の色を調整')).not.toBeChecked();
  await expect(restoredSlider).toBeDisabled();
  await expect(restoredSlider).toHaveValue(changed.toFixed(2));
  await restoredKeyboard.getByLabel('鍵盤の色を調整').check();
  await expect(restoredSlider).toBeEnabled();
  await expect(restoredSlider).toHaveValue(changed.toFixed(2));
});

test('color swatches align within the pitch grid and the dialog fits a 320px viewport', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog.getByLabel('音の配色').selectOption('custom');
  const grid = dialog.locator('.appearance-pitch-classes');
  const alignment = await grid.evaluate((element) => {
    const fields = Array.from(element.children) as HTMLElement[];
    const count =
      getComputedStyle(element).gridTemplateColumns.split(' ').length;
    return {
      count,
      cells: fields.map((field) => {
        const label = field.querySelector('.appearance-color-name');
        const swatch = field.querySelector('.appearance-color-swatch');
        if (!label || !swatch) throw new Error('色名または見本がありません。');
        const labelBounds = label.getBoundingClientRect();
        const swatchBounds = swatch.getBoundingClientRect();
        return {
          labelTextAlign: getComputedStyle(label).textAlign,
          labelRight: labelBounds.right,
          swatchX: swatchBounds.x,
          swatchWidth: swatchBounds.width,
        };
      }),
    };
  });
  expect(alignment.count).toBe(3);
  expect(alignment.cells.every((cell) => cell.labelTextAlign === 'right')).toBe(
    true,
  );
  expect(alignment.cells.every((cell) => cell.swatchWidth === 28)).toBe(true);
  for (let column = 0; column < alignment.count; column++) {
    const rows = alignment.cells.filter(
      (_, index) => index % alignment.count === column,
    );
    expect(new Set(rows.map(({ swatchX }) => swatchX)).size).toBe(1);
  }
  const keyboard = target(dialog, '鍵盤');
  for (const summaryName of [
    '色の調整',
    'スケール外の色の調整',
    '鍵盤の詳細設定',
  ]) {
    const summary = keyboard.getByText(summaryName, { exact: true });
    const cardBefore = await keyboard.boundingBox();
    const before = await summary.boundingBox();
    if (before === null || cardBefore === null)
      throw new Error('配色の詳細位置を取得できません。');
    await summary.click();
    const cardAfter = await keyboard.boundingBox();
    const after = await summary.boundingBox();
    if (after === null || cardAfter === null)
      throw new Error('配色の詳細位置を取得できません。');
    expect(after.x - cardAfter.x).toBeCloseTo(before.x - cardBefore.x, 1);
    expect(after.y - cardAfter.y).toBeCloseTo(before.y - cardBefore.y, 1);
    const openDimensions = await dialog.evaluate((element) => ({
      width: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    expect(openDimensions.scrollWidth).toBeLessThanOrEqual(
      openDimensions.width,
    );
    await summary.click();
  }
  const dimensions = await dialog.evaluate((element) => ({
    width: element.clientWidth,
    scrollWidth: element.scrollWidth,
  }));
  expect(dimensions.scrollWidth).toBeLessThanOrEqual(dimensions.width);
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
  await page.setViewportSize({ width: 320, height: 300 });
  await expect
    .poll(async () => {
      const bounds = await picker.boundingBox();
      return (
        bounds !== null &&
        bounds.x >= 0 &&
        bounds.y >= 0 &&
        bounds.x + bounds.width <= 320 &&
        bounds.y + bounds.height <= 300
      );
    })
    .toBe(true);
  await page.keyboard.press('Escape');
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
  const presetDialog = await openPitchPresetDialog(dialog);
  const baseColor = presetDialog.getByRole('button', {
    name: '基準色 の色を選ぶ',
  });
  await baseColor.click();
  const picker = presetDialog.getByRole('dialog', {
    name: '基準色 の色選択',
  });
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: '基準色 の L 数値' }),
    '0.52',
  );
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: '基準色 の C 数値' }),
    '0.3',
  );
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: '基準色 の H 数値' }),
    '35',
  );
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(presetDialog).toBeVisible();
  await presetDialog.getByLabel('色の生成方式').selectOption('fifths-hues');
  await presetDialog.getByRole('button', { name: '適用', exact: true }).click();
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

test('pitch preset drafts cancel without changing colors and reset on each open', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openRawAppearance(page);
  const before = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  const opener = dialog.getByRole('button', { name: 'プリセットから配色' });
  const preset = await openPitchPresetDialog(dialog);
  const firstMode = await preset.getByLabel('色の生成方式').inputValue();
  await preset.getByLabel('色の生成方式').selectOption('dim7-triad');
  const swatch = preset.getByRole('button', { name: '基準色 の色を選ぶ' });
  await swatch.click();
  const picker = preset.getByRole('dialog', { name: '基準色 の色選択' });
  const lightness = picker.getByRole('spinbutton', {
    name: '基準色 の L 数値',
  });
  await fillAndCommit(lightness, '0.52');
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(preset).toBeVisible();
  await preset.getByRole('button', { name: 'キャンセル', exact: true }).click();
  await expect(preset).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(opener).toBeFocused();
  expect(
    await page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
  ).toBe(before);
  await expect(dialog.getByLabel('音の配色')).toHaveValue('scale');
  await expect(
    page.getByRole('button', { name: 'Undo', exact: true }),
  ).toBeDisabled();

  const reopened = await openPitchPresetDialog(dialog);
  await expect(reopened.getByLabel('色の生成方式')).toHaveValue(firstMode);
  await reopened.getByRole('button', { name: '基準色 の色を選ぶ' }).click();
  const reopenedPicker = reopened.getByRole('dialog', {
    name: '基準色 の色選択',
  });
  await expect(
    reopenedPicker.getByRole('spinbutton', { name: '基準色 の L 数値' }),
  ).toHaveValue('0.75');
  await expect(
    reopenedPicker.getByRole('spinbutton', { name: '基準色 の C 数値' }),
  ).toHaveValue('0.14');
  await expect(
    reopenedPicker.getByRole('spinbutton', { name: '基準色 の H 数値' }),
  ).toHaveValue('30');
  await page.keyboard.press('Escape');
  await reopened.getByRole('button', { name: '閉じる', exact: true }).click();
  await expect(reopened).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('pitch preset Escape closes picker, preset dialog, and parent in order', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openRawAppearance(page);
  const before = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  const opener = dialog.getByRole('button', { name: 'プリセットから配色' });
  const preset = await openPitchPresetDialog(dialog);
  await expect(preset.getByLabel('色の生成方式')).toBeFocused();
  await preset.getByRole('button', { name: '基準色 の色を選ぶ' }).click();
  const picker = preset.getByRole('dialog', { name: '基準色 の色選択' });
  await expect(picker).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(picker).toHaveCount(0);
  await expect(preset).toBeVisible();
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(preset).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(opener).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(
    await page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
  ).toBe(before);
  await expect(
    page.getByRole('button', { name: 'Undo', exact: true }),
  ).toBeDisabled();
});

test('closing the parent dialog externally also closes its preset and picker', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openRawAppearance(page);
  const preset = await openPitchPresetDialog(dialog);
  await preset.getByRole('button', { name: '基準色 の色を選ぶ' }).click();
  const picker = preset.getByRole('dialog', { name: '基準色 の色選択' });
  await expect(picker).toBeVisible();
  await dialog.evaluate((element) => (element as HTMLDialogElement).close());
  await expect(dialog).toHaveCount(0);
  await expect(preset).toHaveCount(0);
  await expect(picker).toHaveCount(0);
  const reopened = await openRawAppearance(page);
  await expect(
    reopened.getByRole('dialog', { name: 'プリセットから配色' }),
  ).toHaveCount(0);
});

test('applying a preset commits a numeric draft on blur and changes only analysis colors', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog.getByLabel('音の配色').selectOption('pitch-class');
  await dialog.getByLabel('音の配色').selectOption('custom');
  const before = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
        .appearance,
  );
  const preset = await openPitchPresetDialog(dialog);
  await preset.getByLabel('色の生成方式').selectOption('chromatic-hues');
  await preset.getByRole('button', { name: '基準色 の色を選ぶ' }).click();
  const picker = preset.getByRole('dialog', { name: '基準色 の色選択' });
  const lightness = picker.getByRole('spinbutton', {
    name: '基準色 の L 数値',
  });
  await lightness.fill('0.61');
  await preset.getByRole('button', { name: '適用', exact: true }).click();
  await expect(picker).toHaveCount(0);
  await expect(preset).toHaveCount(0);
  await expect(dialog).toBeVisible();
  const after = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
        .appearance,
  );
  expect(after.pitchClassColors[0].l).toBe(0.61);
  expect(after.keyboard).toEqual(before.keyboard);
  expect(after.tonnetz).toEqual(before.tonnetz);
  expect(after.notes).toEqual(before.notes);
  expect(after.glow).toEqual(before.glow);
  await expect(dialog.getByLabel('音の配色')).toHaveValue('custom');
});

test('the shared color picker edits alpha on a theme token', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog.getByLabel('テーマ', { exact: true }).selectOption('custom');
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
  await expect(page.locator('.tonnetz-node[data-midi="60"]')).toHaveAttribute(
    'data-glow',
    'selected',
  );
  await page.mouse.move(1550, 12);
  const dialog = await openAppearance(page);
  const glow = target(dialog, '共通発光');
  await glow.getByText('共通発光の詳細設定', { exact: true }).click();
  await setSliderValue(
    glow.getByRole('slider', { name: '共通発光 面 選択中の不透明度' }),
    0.35,
  );
  await setSliderValue(
    glow.getByRole('slider', { name: '共通発光 背景 選択中の不透明度' }),
    0.12,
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
  await setSliderValue(
    glow.getByRole('slider', { name: '共通発光 面 発光中の不透明度' }),
    0,
  );
  await setSliderValue(
    glow.getByRole('slider', { name: '共通発光 面 選択中の不透明度' }),
    0,
  );
  await expect(page.locator('.tonnetz-node[data-midi="60"]')).toHaveAttribute(
    'data-glow',
    'selected',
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
  await keyboard.getByText('色の調整', { exact: true }).click();
  const lightness = keyboard.getByRole('slider', {
    name: '鍵盤 色の調整 明度倍率',
  });
  const offset = keyboard.getByRole('slider', {
    name: '鍵盤 色の調整 明度加算',
  });
  const chroma = keyboard.getByRole('slider', {
    name: '鍵盤 色の調整 彩度倍率',
  });
  const oldOffset = await offset.inputValue();
  const oldChroma = await chroma.inputValue();
  await setSliderValue(lightness, 0.8);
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
  await target(restored, '鍵盤').getByText('色の調整', { exact: true }).click();
  await expect(
    target(restored, '鍵盤').getByRole('slider', {
      name: '鍵盤 色の調整 明度倍率',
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
  const surface = glow.getByRole('slider', {
    name: '共通発光 面 発光中の不透明度',
  });
  const background = glow.getByRole('slider', {
    name: '共通発光 背景 発光中の不透明度',
  });
  await setSliderValue(surface, 0.35);
  await setSliderValue(background, 0.12);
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

test('glow settings keep opacity groups together before velocity controls', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const glow = target(dialog, '共通発光');
  await glow.getByText('共通発光の詳細設定', { exact: true }).click();
  const labels = await glow
    .locator('.appearance-detail-content input[type="range"]')
    .evaluateAll((inputs) =>
      inputs.map((input) =>
        (input as HTMLInputElement).getAttribute('aria-label'),
      ),
    );
  expect(labels).toEqual([
    '共通発光の不透明度',
    '共通発光 面 プレビューの不透明度',
    '共通発光 面 発光中の不透明度',
    '共通発光 面 選択中の不透明度',
    '共通発光 背景 プレビューの不透明度',
    '共通発光 背景 発光中の不透明度',
    '共通発光 背景 選択中の不透明度',
    '発光の最低明度比',
  ]);
  const controls = await glow
    .locator('.appearance-detail-content')
    .evaluate((content) =>
      Array.from(content.querySelectorAll('select, input[type="range"]')).map(
        (element) =>
          element instanceof HTMLInputElement
            ? element.getAttribute('aria-label')
            : element.getAttribute('aria-label'),
      ),
    );
  expect(controls.indexOf('発光のベロシティ')).toBeGreaterThan(
    controls.indexOf('共通発光 背景 選択中の不透明度'),
  );
  expect(controls.indexOf('発光の最低明度比')).toBeGreaterThan(
    controls.indexOf('発光のベロシティ'),
  );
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
  await dialog.getByLabel('テーマ', { exact: true }).selectOption('light');
  await dialog.getByLabel('音の配色').selectOption('pitch-class');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.screenshot({
    path: testInfo.outputPath('p3a-04-review/appearance-analysis-profile.png'),
    fullPage: true,
  });
  dialog = await openAppearance(page);
  await expect(dialog.getByLabel('テーマ', { exact: true })).toHaveValue(
    'light',
  );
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
  await dialog.getByLabel('音の配色').selectOption('custom');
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
  await dialog.getByLabel('音の配色').selectOption('track-glow');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"notes":{"source":"track"');
  await dialog.getByLabel('音の配色').selectOption('custom');
  await expect(target(dialog, 'ノート').getByLabel('ノートの色源')).toHaveValue(
    'track',
  );
  await expect(
    target(dialog, '共通発光').getByLabel('共通発光の色源'),
  ).toHaveValue('track');
});

test('appearance profile selection applies immediately and custom mode exposes its scope', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openRawAppearance(page);
  const profile = dialog.getByLabel('音の配色');
  await expect(profile).toHaveValue('scale');
  await profile.selectOption('pitch-class');
  await expect(profile).toHaveValue('pitch-class');
  await expect(target(dialog, '鍵盤')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"keyboard":{"source":"pitch-class"');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  const resumed = await openRawAppearance(page);
  await expect(resumed.getByLabel('音の配色')).toHaveValue('pitch-class');
  await expect(target(resumed, '鍵盤')).toHaveCount(0);
  await resumed.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  const restoredPreset = await openRawAppearance(page);
  await expect(restoredPreset.getByLabel('音の配色')).toHaveValue(
    'pitch-class',
  );
  await expect(target(restoredPreset, '鍵盤')).toHaveCount(0);
  await restoredPreset.getByLabel('音の配色').selectOption('custom');
  await expect(target(restoredPreset, '鍵盤')).toBeVisible();
  await expect(
    target(restoredPreset, '鍵盤').getByLabel('鍵盤の色源'),
  ).toHaveValue('pitch-class');
  await target(restoredPreset, '鍵盤')
    .getByLabel('鍵盤の色源')
    .selectOption('solid');
  await expect(restoredPreset.getByLabel('音の配色')).toHaveValue('custom');
  await restoredPreset.getByRole('button', { name: '閉じる' }).click();
  const restored = await openRawAppearance(page);
  await expect(restored.getByLabel('音の配色')).toHaveValue('custom');
});

test('theme custom mode opens theme colors without changing the sound profile', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '配色' }).click();
  const dialog = page.getByRole('dialog', { name: '配色', exact: true });
  const profile = dialog.getByLabel('音の配色');
  const theme = dialog.getByLabel('テーマ', { exact: true });
  await expect(profile).toHaveValue('scale');
  await theme.selectOption('custom');
  await expect(
    dialog.getByRole('heading', { name: 'テーマの色とトラックパレット' }),
  ).toBeVisible();
  const color = dialog.getByRole('button', {
    name: '背景 の色を選ぶ',
    exact: true,
  });
  await color.click();
  const picker = dialog.getByRole('dialog', { name: '背景 の色選択' });
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: '背景 の L 数値' }),
    '0.52',
  );
  await expect(profile).toHaveValue('scale');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  await page.getByRole('button', { name: '配色' }).click();
  const restored = page.getByRole('dialog', { name: '配色', exact: true });
  await expect(restored.getByLabel('テーマ', { exact: true })).toHaveValue(
    'custom',
  );
  await expect(
    restored.getByRole('heading', {
      name: 'テーマの色とトラックパレット',
    }),
  ).toBeVisible();
  await restored.getByLabel('テーマ', { exact: true }).selectOption('dark');
  await expect(restored.getByLabel('テーマ', { exact: true })).toHaveValue(
    'dark',
  );
  await expect(
    restored.getByRole('heading', {
      name: 'テーマの色とトラックパレット',
    }),
  ).toHaveCount(0);
  await expect(restored.getByLabel('音の配色')).toHaveValue('scale');
});

test('does not start playback when Space is pressed inside the appearance dialog', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  await dialog.getByLabel('音の配色').focus();
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: '再生' })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});
