import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { colorHueDifference } from './color-hue';
import { restoreVelocityLane } from './areas';
import { openAppearanceDialog } from './toolbar';
import { openFile } from './files';
import {
  openTimelineDialogAtHead,
  TICKS_PER_FOUR_FOUR_BAR,
} from './timeline-dialog';
import { centerOf } from './layout-geometry';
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

async function openRawAppearance(page: import('@playwright/test').Page) {
  return openAppearanceDialog(page);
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

async function readSoundSource(
  page: Page,
  targetName: 'keyboard' | 'tonnetz' | 'background' | 'notes' | 'glow',
): Promise<string> {
  return page.evaluate((target) => {
    const settings = JSON.parse(
      localStorage.getItem('tonnetz-roll.settings') ?? '{}',
    ) as Readonly<{
      appearance: Readonly<
        Record<
          'keyboard' | 'tonnetz' | 'background' | 'notes' | 'glow',
          Readonly<{ soundSource: string }>
        >
      >;
    }>;
    return settings.appearance[target].soundSource;
  }, targetName);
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
    'テーマは画面・パーツの固有色と既定トラック色、音の配色は基調色と音の色の混ぜ方、分析用12色は共通パレットです。',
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
    .getByLabel('鍵盤の音の色', { exact: true })
    .selectOption('pitch-class');
  const presetDialog = await openPitchPresetDialog(dialog);
  await presetDialog.getByLabel('色の生成方式').selectOption('fifths-hues');
  await presetDialog.getByRole('button', { name: '適用', exact: true }).click();
  const cFill = await page
    .locator('.keyboard-key-shape[data-step="0"]')
    .evaluate((element) => getComputedStyle(element).fill);
  const gFill = await page
    .locator('.keyboard-key-shape[data-step="7"]')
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
      .locator('.keyboard-key-shape[data-step="0"]')
      .evaluate((element) => getComputedStyle(element).fill),
  ).toBe(cFill);
  expect(
    await page
      .locator('.keyboard-key-shape[data-step="7"]')
      .evaluate((element) => getComputedStyle(element).fill),
  ).toBe(gFill);
});

test('a pitch-class source change affects only the selected surface', async ({
  page,
}) => {
  await page.goto('/');
  const keyboard = page.locator('.keyboard-key-shape[data-step="0"]');
  const node = page
    .locator('.tonnetz-node[data-step="0"] .tonnetz-node-base')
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
  const tonnetz = target(dialog, 'トネッツ');
  await setSliderValue(
    tonnetz.getByRole('slider', {
      name: 'トネッツの音の色の強度（スライダー）',
    }),
    1,
  );
  await tonnetz
    .getByLabel('トネッツの音の色', { exact: true })
    .selectOption('pitch-class');
  await expect
    .poll(() => node.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(nodeBefore);
  expect(
    await keyboard.evaluate((element) => getComputedStyle(element).fill),
  ).toBe(keyboardBefore);
  await expect.poll(() => readSoundSource(page, 'tonnetz')).toBe('pitch-class');
});

test('note modulation dims out-of-scale segments and stays independent from the keyboard', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 720 });
  await page.goto('/');
  const dialog = await openAppearance(page);
  const notes = target(dialog, 'ノート');
  await notes.getByLabel('ノートのスケール外を表示').check();
  await notes.getByText('ノートの詳細設定', { exact: true }).click();
  await setSliderValue(
    notes.getByRole('slider', {
      name: 'ノート スケール外の調整 明度倍率（スライダー）',
    }),
    0.45,
  );
  const keyboard = target(dialog, '鍵盤');
  const keyboardOutside = keyboard.getByLabel('鍵盤のスケール外を表示');
  const keyboardState = await keyboardOutside.isChecked();
  await dialog.getByRole('button', { name: '閉じる' }).click();

  await page.getByRole('button', { name: '次の小節へ' }).click();
  await openTimelineDialogAtHead(page, 'scale');
  const scaleDialog = page.getByRole('dialog', { name: /調の変化点を追加/ });
  await scaleDialog.getByLabel('調', { exact: true }).selectOption({
    label: 'Gメジャー',
  });
  await scaleDialog.getByRole('button', { name: '追加' }).click();
  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  const mark = page.locator(
    `[data-testid="time-axis-mark"][data-kind="scale"][data-tick="${TICKS_PER_FOUR_FOUR_BAR}"]`,
  );
  const markBounds = await mark.boundingBox();
  const row = await page.locator('.piano-row[data-step="5"]').boundingBox();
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
  await updatedNotes.getByLabel('ノートのスケール外を表示').uncheck();
  await updatedNotes
    .locator('details.appearance-detail-settings')
    .evaluate((details) => {
      (details as HTMLDetailsElement).open = true;
    });
  const disabledOutside = updatedNotes.getByRole('slider', {
    name: 'ノート スケール外の調整 明度倍率（スライダー）',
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
      .getByLabel('鍵盤のスケール外を表示')
      .isChecked(),
  ).toBe(keyboardState);
});

test('black-key display is independent per surface and persists across reloads', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 720 });
  await page.goto('/');
  const dialog = await openAppearance(page);
  const keyboard = target(dialog, '鍵盤');
  const tonnetz = target(dialog, 'トネッツ');
  await keyboard
    .getByLabel('鍵盤の基調色', { exact: true })
    .selectOption('custom');
  await tonnetz
    .getByLabel('トネッツの基調色', { exact: true })
    .selectOption('custom');
  const keyboardToggle = keyboard.getByLabel('鍵盤の黒鍵を表示');
  const tonnetzToggle = tonnetz.getByLabel('トネッツの黒鍵を表示');
  await expect(keyboardToggle).toBeChecked();
  await expect(tonnetzToggle).toBeChecked();

  await keyboardToggle.uncheck();
  await expect(
    keyboard.getByLabel('鍵盤の黒鍵・スケール内のカスタム基調色 の色を選ぶ'),
  ).toHaveCount(0);
  await expect(
    keyboard.getByLabel('鍵盤の黒鍵・スケール外のカスタム基調色 の色を選ぶ'),
  ).toHaveCount(0);
  await expect(
    tonnetz.getByLabel('トネッツの黒鍵・スケール内のカスタム基調色 の色を選ぶ'),
  ).toBeEnabled();
  await keyboard.getByText('鍵盤の詳細設定', { exact: true }).click();
  const keyboardMultiplier = keyboard.getByRole('slider', {
    name: '鍵盤 黒鍵の調整 明度倍率（スライダー）',
  });
  await expect(keyboardMultiplier).toBeDisabled();
  await expect(tonnetzToggle).toBeChecked();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"blackKey":{"enabled":false');
  await dialog.getByRole('button', { name: '閉じる' }).click();

  await page.reload();
  const restored = await openAppearance(page);
  await expect(
    target(restored, '鍵盤').getByLabel('鍵盤の黒鍵を表示'),
  ).not.toBeChecked();
  await expect(
    target(restored, 'トネッツ').getByLabel('トネッツの黒鍵を表示'),
  ).toBeChecked();
  await expect(
    target(restored, '背景').locator('input[aria-label*="黒鍵"]'),
  ).toHaveCount(0);
});

test('keyboard black outside swatch changes and display fallbacks select matching colors', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 720 });
  await page.goto('/');
  const c = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key--white[data-step="0"] .keyboard-key-shape',
  );
  const cSharp = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key--black[data-step="1"] .keyboard-key-shape',
  );
  const dialog = await openAppearance(page);
  const keyboard = target(dialog, '鍵盤');
  await keyboard
    .getByLabel('鍵盤の基調色', { exact: true })
    .selectOption('custom');
  const cBefore = await c.evaluate((element) => getComputedStyle(element).fill);
  const cSharpBefore = await cSharp.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  await keyboard
    .getByRole('button', {
      name: '鍵盤の黒鍵・スケール外のカスタム基調色 の色を選ぶ',
    })
    .click();
  const picker = dialog.getByRole('dialog', {
    name: '鍵盤の黒鍵・スケール外のカスタム基調色 の色選択',
  });
  await fillAndCommit(
    picker.getByRole('spinbutton', {
      name: '鍵盤の黒鍵・スケール外のカスタム基調色 の L',
    }),
    '0.22',
  );
  await page.keyboard.press('Escape');
  await expect
    .poll(() => cSharp.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(cSharpBefore);
  expect(await c.evaluate((element) => getComputedStyle(element).fill)).toBe(
    cBefore,
  );

  await keyboard.getByLabel('鍵盤の黒鍵を表示').uncheck();
  await expect
    .poll(() => cSharp.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(cSharpBefore);
  const blackFallback = await cSharp.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  expect(blackFallback).toContain('0.69');
  await keyboard.getByLabel('鍵盤のスケール外を表示').uncheck();
  await expect
    .poll(
      async () =>
        (await cSharp.evaluate((element) => getComputedStyle(element).fill)) ===
        (await c.evaluate((element) => getComputedStyle(element).fill)),
    )
    .toBe(true);
  const tonnetz = target(dialog, 'トネッツ');
  const node = page
    .locator(
      '[data-testid="tonnetz-area"] .tonnetz-node[data-step="1"] .tonnetz-node-base',
    )
    .first();
  const nodeBefore = await node.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  await tonnetz.getByLabel('トネッツの黒鍵を表示').uncheck();
  await expect
    .poll(() => node.evaluate((element) => getComputedStyle(element).fill))
    .not.toBe(nodeBefore);
});

test('note opacity applies once to ordinary notes, previews, and velocity stems', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ノート入力の位置を取得できません。');
  await page.mouse.click(roll.x + 60, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await restoreVelocityLane(page);
  const dialog = await openAppearance(page);
  const notes = target(dialog, 'ノート');
  await notes.getByText('ノートの詳細設定', { exact: true }).click();
  await setSliderValue(
    notes.getByRole('slider', { name: 'ノートの不透明度（スライダー）' }),
    0.4,
  );
  await setSliderValue(
    notes.getByRole('slider', {
      name: 'プレビューの不透明度（スライダー）',
    }),
    0.2,
  );
  await dialog.getByRole('button', { name: '閉じる' }).click();

  const note = page.locator('.piano-note').first();
  const noteRects = note.locator('rect');
  await expect(noteRects.first()).toHaveCSS('fill-opacity', '0.4');
  const stem = page.getByTestId('velocity-stem').first();
  await expect(stem).toHaveCSS('opacity', '0.4');

  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="-12"]',
  );
  const keyCenter = await centerOf(key);
  await page.mouse.move(keyCenter.x, keyCenter.y);
  await page.mouse.down();
  await page.mouse.move(keyCenter.x + 40, keyCenter.y, { steps: 3 });
  const preview = page.locator('.piano-preview-shape').first();
  await expect(preview).toBeVisible();
  await expect(preview).toHaveCSS('fill-opacity', '0.08');
  await page.mouse.up();
});

test('the shared color picker edits a pitch-class color and restores invalid input', async ({
  page,
}) => {
  await page.goto('/');
  const keyboard = page.locator('.keyboard-key-shape[data-step="0"]');
  const original = await keyboard.evaluate(
    (element) => getComputedStyle(element).fill,
  );
  const dialog = await openAppearance(page);
  await target(dialog, '鍵盤')
    .getByLabel('鍵盤の音の色', { exact: true })
    .selectOption('pitch-class');
  const swatch = dialog.getByRole('button', { name: 'C の色を選ぶ' });
  await swatch.click();
  const picker = dialog.getByRole('dialog', { name: 'C の色選択' });
  const lightness = picker.getByRole('spinbutton', { name: 'C の L' });
  await lightness.fill('0.55');
  await expect(lightness).toBeFocused();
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

test('the appearance adjustment number updates its slider and saved value while editing', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const keyboard = target(dialog, '鍵盤');
  await keyboard.getByText('鍵盤の詳細設定', { exact: true }).click();
  const opacity = keyboard.getByRole('spinbutton', {
    name: '鍵盤の不透明度',
  });
  const slider = keyboard.getByRole('slider', {
    name: '鍵盤の不透明度（スライダー）',
  });
  await opacity.fill('0.42');
  await expect(opacity).toBeFocused();
  await expect(slider).toHaveValue('0.42');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .appearance.keyboard.opacity,
      ),
    )
    .toBe(0.42);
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
    cPicker.getByRole('spinbutton', { name: 'C の L' }),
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
    bPicker.getByRole('spinbutton', { name: 'B の L' }),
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

test('base and sound intensity sliders are immediate, independent, persistent, and allow zero', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const keyboard = target(dialog, '鍵盤');
  const intensity = keyboard.getByRole('slider', {
    name: '鍵盤の基調色の強度（スライダー）',
  });
  await expect(intensity).toHaveAttribute('min', '0');
  await expect(intensity).toHaveAttribute('max', '1');
  await setSliderValue(intensity, 0.73);
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"baseIntensity":0.73');
  await expect(
    page.getByRole('button', { name: '元に戻す', exact: true }),
  ).toBeDisabled();

  const notes = target(dialog, 'ノート');
  await setSliderValue(
    notes.getByRole('slider', {
      name: 'ノートの基調色の強度（スライダー）',
    }),
    0.41,
  );
  await expect(intensity).toHaveValue('0.73');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"baseIntensity":0.41');
  await setSliderValue(intensity, 0);
  await expect(intensity).toHaveValue('0');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  const restored = await openAppearance(page);
  const restoredKeyboard = target(restored, '鍵盤');
  const restoredSlider = restoredKeyboard.getByRole('slider', {
    name: '鍵盤の基調色の強度（スライダー）',
  });
  await expect(restoredSlider).toHaveValue('0');
  await expect(
    target(restored, 'ノート').getByRole('slider', {
      name: 'ノートの基調色の強度（スライダー）',
    }),
  ).toHaveValue('0.41');
});

test('reducing intensity approaches each theme background and theme changes retain intensity', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const keyboard = target(dialog, '鍵盤');
  await keyboard
    .getByLabel('鍵盤の音の色', { exact: true })
    .selectOption('pitch-class');
  const soundIntensity = keyboard.getByRole('slider', {
    name: '鍵盤の音の色の強度（スライダー）',
  });
  await setSliderValue(soundIntensity, 0);
  await expect(soundIntensity).toHaveValue('0');
  const intensity = keyboard.getByRole('slider', {
    name: '鍵盤の基調色の強度（スライダー）',
  });
  const key = page.locator('.keyboard-key-shape[data-step="0"]');
  const distanceAt = async (
    slider: import('@playwright/test').Locator,
    value: number,
  ) => {
    await setSliderValue(slider, value);
    return key.evaluate((element) => {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('色を読み取れません。');
      const rgb = (color: string) => {
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = color;
        context.fillRect(0, 0, 1, 1);
        return Array.from(context.getImageData(0, 0, 1, 1).data.slice(0, 3));
      };
      const fill = rgb(getComputedStyle(element).fill);
      const background = rgb(
        getComputedStyle(document.documentElement).getPropertyValue(
          '--color-background',
        ),
      );
      return Math.hypot(
        ...fill.map((channel, index) => channel - background[index]!),
      );
    });
  };

  await setSliderValue(intensity, 0.4);
  await dialog.getByLabel('テーマ', { exact: true }).selectOption('light');
  await expect(intensity).toHaveValue('0.4');
  const lightFullDistance = await distanceAt(intensity, 1);
  const lightBaseDistance = await distanceAt(intensity, 0);
  expect(lightBaseDistance).toBeLessThan(lightFullDistance);

  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  const darkDialog = await openAppearance(page);
  await darkDialog.getByLabel('テーマ', { exact: true }).selectOption('dark');
  const darkIntensity = target(darkDialog, '鍵盤').getByRole('slider', {
    name: '鍵盤の基調色の強度（スライダー）',
  });
  await expect(darkIntensity).toHaveValue('0');
  const darkFullDistance = await distanceAt(darkIntensity, 1);
  const darkBaseDistance = await distanceAt(darkIntensity, 0);
  expect(darkBaseDistance).toBeLessThan(darkFullDistance);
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
  for (const summaryName of ['鍵盤の詳細設定']) {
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
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const dialog = await openAppearance(page);
  const swatch = dialog.getByRole('button', { name: 'C の色を選ぶ' });
  await swatch.click();
  const picker = dialog.getByRole('dialog', { name: 'C の色選択' });
  const chroma = picker.getByRole('spinbutton', { name: 'C の C' });
  await fillAndCommit(chroma, '0.55');
  const colorSliderLefts = await picker
    .locator('input[type="range"]')
    .evaluateAll((inputs) =>
      inputs.slice(0, 3).map((input) => input.getBoundingClientRect().left),
    );
  expect(colorSliderLefts).toHaveLength(3);
  expect(
    Math.max(...colorSliderLefts) - Math.min(...colorSliderLefts),
  ).toBeLessThanOrEqual(1);
  const hue = picker.getByRole('spinbutton', { name: 'C の H' });
  await hue.fill('-30');
  await hue.press('Enter');
  await expect(picker).toBeVisible();
  await expect(hue).toHaveValue('330');
  const slider = picker.getByRole('slider', { name: 'C の C（スライダー）' });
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
    name: 'C の C',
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
    picker.getByRole('spinbutton', { name: '基準色 の L' }),
    '0.52',
  );
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: '基準色 の C' }),
    '0.3',
  );
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: '基準色 の H' }),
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
    name: '基準色 の L',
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
    page.getByRole('button', { name: '元に戻す', exact: true }),
  ).toBeDisabled();

  const reopened = await openPitchPresetDialog(dialog);
  await expect(reopened.getByLabel('色の生成方式')).toHaveValue(firstMode);
  await reopened.getByRole('button', { name: '基準色 の色を選ぶ' }).click();
  const reopenedPicker = reopened.getByRole('dialog', {
    name: '基準色 の色選択',
  });
  await expect(
    reopenedPicker.getByRole('spinbutton', { name: '基準色 の L' }),
  ).toHaveValue('0.75');
  await expect(
    reopenedPicker.getByRole('spinbutton', { name: '基準色 の C' }),
  ).toHaveValue('0.18');
  await expect(
    reopenedPicker.getByRole('spinbutton', { name: '基準色 の H' }),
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
    page.getByRole('button', { name: '元に戻す', exact: true }),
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
    name: '基準色 の L',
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

test('the shared color picker edits alpha on theme background and target base colors', async ({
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
    picker.getByRole('spinbutton', { name: '背景 の α' }),
    '0.7',
  );
  await expect(
    picker.getByRole('slider', { name: '背景 の α（スライダー）' }),
  ).toHaveValue('0.7');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"alpha":0.7');
  await page.keyboard.press('Escape');
  await dialog.getByLabel('音の配色').selectOption('custom');
  await target(dialog, '鍵盤')
    .getByLabel('鍵盤の基調色', { exact: true })
    .selectOption('custom');
  await dialog
    .getByRole('button', {
      name: '鍵盤の白鍵・スケール内のカスタム基調色 の色を選ぶ',
    })
    .click();
  const basePicker = dialog.getByRole('dialog', {
    name: '鍵盤の白鍵・スケール内のカスタム基調色 の色選択',
  });
  await fillAndCommit(
    basePicker.getByRole('spinbutton', {
      name: '鍵盤の白鍵・スケール内のカスタム基調色 の L',
    }),
    '0.22',
  );
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"customBaseColor"');
});

test('glow surface and background opacity render separately without changing the shared fill', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: '音高を拡大' }).click();
  await page.getByRole('button', { name: '音高を拡大' }).click();
  const keyboardCenter = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="0"]',
  );
  const center = await centerOf(keyboardCenter);
  await page.mouse.click(center.x, center.y);
  await expect(page.locator('.tonnetz-node[data-pitch="0,0"]')).toHaveAttribute(
    'data-glow',
    'selected',
  );
  await page.mouse.move(1550, 12);
  const dialog = await openAppearance(page);
  const glow = target(dialog, '共通発光');
  await glow.getByText('共通発光の詳細設定', { exact: true }).click();
  await setSliderValue(
    glow.getByRole('slider', {
      name: '共通発光 面 選択中の不透明度（スライダー）',
    }),
    0.35,
  );
  await setSliderValue(
    glow.getByRole('slider', {
      name: '共通発光 背景 選択中の不透明度（スライダー）',
    }),
    0.12,
  );
  const nodeGlow = page
    .locator('.tonnetz-node[data-pitch="0,0"] .tonnetz-node-active-glow')
    .first();
  const keyboardBand = page
    .locator('[data-band-area="keyboard"][data-band-step="0"]')
    .first();
  const backgroundBand = page
    .locator('[data-band-area="roll"][data-band-step="0"]')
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
    .locator('.tonnetz-node[data-pitch="0,0"] .tonnetz-node-base')
    .first();
  const label = page
    .locator('.tonnetz-node[data-pitch="0,0"] .tonnetz-node-label')
    .first();
  const baseFill = await baseNode.evaluate(
    (shape) => getComputedStyle(shape).fill,
  );
  const normalLabel = await label.evaluate(
    (shape) => getComputedStyle(shape).fill,
  );
  await glow
    .getByLabel('共通発光の基調色', { exact: true })
    .selectOption('custom');
  await glow
    .getByRole('button', { name: '共通発光のカスタム基調色 の色を選ぶ' })
    .click();
  const picker = dialog.getByRole('dialog', {
    name: '共通発光のカスタム基調色 の色選択',
  });
  await fillAndCommit(
    picker.getByRole('spinbutton', {
      name: '共通発光のカスタム基調色 の L',
    }),
    '0.1',
  );
  await page.keyboard.press('Escape');
  await setSliderValue(
    glow.getByRole('slider', {
      name: '共通発光 面 発光中の不透明度（スライダー）',
    }),
    0,
  );
  await setSliderValue(
    glow.getByRole('slider', {
      name: '共通発光 面 選択中の不透明度（スライダー）',
    }),
    0,
  );
  await expect(page.locator('.tonnetz-node[data-step="0"]')).toHaveAttribute(
    'data-glow',
    'selected',
  );
  await expect(nodeGlow).toHaveCSS('fill-opacity', '0');
  await expect(baseNode).toHaveCSS('fill', baseFill);
  await expect(label).toHaveCSS('fill', normalLabel);
});

test('note selection mix ratio changes selected note bodies without changing glow or other notes', async ({
  page,
}) => {
  await page.goto('/');
  await openFile(page, 'review.mid', reviewMidi());
  await expect(page.locator('.piano-note')).toHaveCount(2);
  const selectedNote = page.locator('.piano-note[data-step="0"]');
  const selectedShape = selectedNote.locator('.piano-note-shape');
  const selectedCenter = await centerOf(selectedShape);
  await page.mouse.click(selectedCenter.x, selectedCenter.y);
  await expect(selectedNote).toHaveAttribute('data-selected', 'true');

  const ordinaryShape = page.locator(
    '.piano-note[data-step="4"] .piano-note-shape',
  );
  const ordinaryFill = await ordinaryShape.evaluate(
    (shape) => getComputedStyle(shape).fill,
  );
  const sharedGlow = page
    .locator(
      '.tonnetz-node[data-step="0"][data-glow] .tonnetz-node-active-glow',
    )
    .first();
  const glowFill = await sharedGlow.evaluate(
    (shape) => getComputedStyle(shape).fill,
  );
  const dialog = await openAppearance(page);
  const notes = target(dialog, 'ノート');
  await notes.getByText('ノートの詳細設定', { exact: true }).click();
  const ratio = notes.getByRole('slider', {
    name: 'ノート 選択色の混色率（スライダー）',
  });
  await expect(ratio).toHaveAttribute('min', '0');
  await expect(ratio).toHaveAttribute('max', '1');
  await expect(
    target(dialog, '共通発光').getByRole('slider', {
      name: 'ノート 選択色の混色率（スライダー）',
    }),
  ).toHaveCount(0);

  const fills: string[] = [];
  for (const value of [0, 0.4, 1]) {
    await setSliderValue(ratio, value);
    fills.push(
      await selectedShape.evaluate((shape) => getComputedStyle(shape).fill),
    );
    await expect(ordinaryShape).toHaveCSS('fill', ordinaryFill);
    await expect(sharedGlow).toHaveCSS('fill', glowFill);
    await expect(selectedShape).toHaveCSS('stroke-dasharray', 'none');
  }
  expect(new Set(fills).size).toBe(3);
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"selectionMixRatio":1');
  await expect(
    page.getByRole('button', { name: '元に戻す', exact: true }),
  ).toBeDisabled();
  await dialog.getByRole('button', { name: '閉じる' }).click();

  const theme = await openRawAppearance(page);
  await theme.getByLabel('テーマ', { exact: true }).selectOption('light');
  await expect(page).toHaveTitle(/Tonnetz Roll$/);
  await theme.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  const restored = await openAppearance(page);
  const restoredNotes = target(restored, 'ノート');
  await restoredNotes.getByText('ノートの詳細設定', { exact: true }).click();
  await expect(
    restoredNotes.getByRole('slider', {
      name: 'ノート 選択色の混色率（スライダー）',
    }),
  ).toHaveValue('1');
  await expect(restored.getByLabel('テーマ', { exact: true })).toHaveValue(
    'light',
  );
  await expect(
    page.getByRole('button', { name: '元に戻す', exact: true }),
  ).toBeDisabled();
});

test('both intensities are retained when changing the sound color source', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const keyboard = target(dialog, '鍵盤');
  await keyboard
    .getByLabel('鍵盤の音の色', { exact: true })
    .selectOption('pitch-class');
  const intensity = keyboard.getByRole('slider', {
    name: '鍵盤の基調色の強度（スライダー）',
  });
  const soundIntensity = keyboard.getByRole('slider', {
    name: '鍵盤の音の色の強度（スライダー）',
  });
  const before = await page
    .locator('.keyboard-key-shape[data-step="0"]')
    .evaluate((element) => getComputedStyle(element).fill);
  await setSliderValue(intensity, 0.8);
  await setSliderValue(soundIntensity, 0.35);
  await expect(intensity).toHaveValue('0.8');
  const after = await page
    .locator('.keyboard-key-shape[data-step="0"]')
    .evaluate((element) => getComputedStyle(element).fill);
  expect(after).not.toBe(before);
  await page.screenshot({
    path: testInfo.outputPath('appearance-independent-controls.png'),
    fullPage: true,
  });
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"baseIntensity":0.8');
  await page.reload();
  const restored = await openAppearance(page);
  const restoredKeyboard = target(restored, '鍵盤');
  await restoredKeyboard
    .getByLabel('鍵盤の音の色', { exact: true })
    .selectOption('none');
  await restoredKeyboard
    .getByLabel('鍵盤の音の色', { exact: true })
    .selectOption('pitch-class');
  await expect(
    restoredKeyboard.getByRole('slider', {
      name: '鍵盤の基調色の強度（スライダー）',
    }),
  ).toHaveValue('0.8');
  await expect(
    restoredKeyboard.getByRole('slider', {
      name: '鍵盤の音の色の強度（スライダー）',
    }),
  ).toHaveValue('0.35');
});

test('glow keeps one fill with separate surface and background opacity values', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearance(page);
  const glow = target(dialog, '共通発光');
  await glow.getByText('共通発光の詳細設定', { exact: true }).click();
  const surface = glow.getByRole('slider', {
    name: '共通発光 面 発光中の不透明度（スライダー）',
  });
  const background = glow.getByRole('slider', {
    name: '共通発光 背景 発光中の不透明度（スライダー）',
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
    '共通発光の不透明度（スライダー）',
    '共通発光 スケール外の調整 明度倍率（スライダー）',
    '共通発光 スケール外の調整 彩度倍率（スライダー）',
    '共通発光 面 プレビューの不透明度（スライダー）',
    '共通発光 面 発光中の不透明度（スライダー）',
    '共通発光 面 選択中の不透明度（スライダー）',
    '共通発光 背景 プレビューの不透明度（スライダー）',
    '共通発光 背景 発光中の不透明度（スライダー）',
    '共通発光 背景 選択中の不透明度（スライダー）',
  ]);
  await expect(
    glow.getByRole('checkbox', {
      name: '共通発光の基調色をベロシティで弱める',
    }),
  ).toBeVisible();
  await expect(
    glow.getByRole('checkbox', {
      name: '共通発光の音の色をベロシティで弱める',
    }),
  ).toBeVisible();
});

test('profiles apply together while preserving the selected theme', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await openFile(page, 'review.mid', reviewMidi());
  await expect(page.locator('.piano-note')).toHaveCount(2);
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
  await expect(
    target(dialog, '鍵盤').getByLabel('鍵盤の音の色', { exact: true }),
  ).toHaveValue('none');
  await expect(
    target(dialog, 'ノート').getByLabel('ノートの音の色', { exact: true }),
  ).toHaveValue('pitch-class');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"themePreset":"light"');
  await expect
    .poll(() => readSoundSource(page, 'background'))
    .toBe('pitch-class');
  await dialog.getByLabel('音の配色').selectOption('custom');
  await target(dialog, 'トネッツ')
    .getByLabel('トネッツの音の色', { exact: true })
    .selectOption('none');
  await target(dialog, 'ノート')
    .getByLabel('ノートの音の色', { exact: true })
    .selectOption('none');
  await target(dialog, '共通発光')
    .getByLabel('共通発光の音の色', { exact: true })
    .selectOption('track');
  await expect(
    target(dialog, '鍵盤').getByLabel('鍵盤の音の色', { exact: true }),
  ).toHaveValue('none');
  await expect(
    target(dialog, 'トネッツ').getByLabel('トネッツの音の色', { exact: true }),
  ).toHaveValue('none');
  await expect(
    target(dialog, 'ノート').getByLabel('ノートの音の色', { exact: true }),
  ).toHaveValue('none');
  await expect(
    target(dialog, '共通発光').getByLabel('共通発光の音の色', { exact: true }),
  ).toHaveValue('track');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.screenshot({
    path: testInfo.outputPath(
      'p3a-04-review/appearance-independent-sources.png',
    ),
    fullPage: true,
  });
});

test('appearance profile selection applies immediately and custom mode exposes its scope', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openRawAppearance(page);
  const profile = dialog.getByLabel('音の配色');
  await expect(profile).toHaveValue('scale');
  await expect(profile.locator('option')).toHaveText([
    'カスタム',
    'スケールを表示',
    'ピッチクラスを表示',
  ]);
  await profile.selectOption('pitch-class');
  await expect(profile).toHaveValue('pitch-class');
  await expect(target(dialog, '鍵盤')).toHaveCount(0);
  await expect.poll(() => readSoundSource(page, 'keyboard')).toBe('none');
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
    target(restoredPreset, '鍵盤').getByLabel('鍵盤の音の色', { exact: true }),
  ).toHaveValue('none');
  await target(restoredPreset, '鍵盤')
    .getByLabel('鍵盤の音の色', { exact: true })
    .selectOption('pitch-class');
  await expect(restoredPreset.getByLabel('音の配色')).toHaveValue('custom');
  await restoredPreset.getByRole('button', { name: '閉じる' }).click();
  const restored = await openRawAppearance(page);
  await expect(restored.getByLabel('音の配色')).toHaveValue('custom');
});

test('theme custom mode opens theme colors without changing the sound profile', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openAppearanceDialog(page);
  const profile = dialog.getByLabel('音の配色');
  const theme = dialog.getByLabel('テーマ', { exact: true });
  await expect(profile).toHaveValue('scale');
  await theme.selectOption('custom');
  await expect(
    dialog.getByRole('heading', { name: 'テーマの設定' }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: '録音 の色を選ぶ', exact: true }),
  ).toBeVisible();
  const color = dialog.getByRole('button', {
    name: '背景 の色を選ぶ',
    exact: true,
  });
  await color.click();
  const picker = dialog.getByRole('dialog', { name: '背景 の色選択' });
  await fillAndCommit(
    picker.getByRole('spinbutton', { name: '背景 の L' }),
    '0.52',
  );
  await expect(profile).toHaveValue('scale');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  const restored = await openAppearanceDialog(page);
  await expect(restored.getByLabel('テーマ', { exact: true })).toHaveValue(
    'custom',
  );
  await expect(
    restored.getByRole('heading', {
      name: 'テーマの設定',
    }),
  ).toBeVisible();
  await restored.getByLabel('テーマ', { exact: true }).selectOption('dark');
  await expect(restored.getByLabel('テーマ', { exact: true })).toHaveValue(
    'dark',
  );
  await expect(
    restored.getByRole('heading', {
      name: 'テーマの設定',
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
  const play = page.getByRole('button', { name: '再生' });
  await expect(play).toBeVisible();
  await expect(play).not.toHaveAttribute('aria-pressed');
});
