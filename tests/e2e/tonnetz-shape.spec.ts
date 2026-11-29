import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { centerOf } from './layout-geometry';
import { reloadAndStartNew } from './autosave-recovery';

async function openShape(page: Page) {
  await page.getByText('設定', { exact: true }).click();
  await page
    .getByRole('button', { name: 'トネッツ図の設定…', exact: true })
    .click();
  const dialog = page.getByRole('dialog', {
    name: 'トネッツ図の設定',
    exact: true,
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

async function textLeft(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    return range.getBoundingClientRect().left;
  });
}

async function dragKeyboardPreview(page: Page, step: number): Promise<void> {
  const key = page
    .locator(
      `[data-testid="keyboard-area"] .keyboard-key-center[data-step="${step}"]`,
    )
    .first();
  const start = await centerOf(key);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y, { steps: 3 });
  await expect(page.locator('.piano-preview')).toBeVisible();
}

test('toggles pitch-class rings and restores the saved setting after reload', async ({
  page,
}) => {
  await page.goto('/');
  const key = page.locator('.keyboard-key-center[data-step="0"]');
  const point = await centerOf(key);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.piano-note')).toHaveCount(1);

  const dialog = await openShape(page);
  const pitchClassGlow = dialog.getByRole('checkbox', {
    name: 'サブ発光を表示',
  });
  await expect(pitchClassGlow).toBeChecked();
  const activeGlow = page
    .locator(
      '.tonnetz-node[data-step="0"][data-glow] .tonnetz-node-active-glow',
    )
    .first();
  await expect(activeGlow).toBeVisible();
  await expect(
    page.locator('.tonnetz-node[data-sub-glow="true"]').first(),
  ).toBeVisible();
  const savedPitchClassGlow = () =>
    page.evaluate(
      () =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
          .tonnetzDisplay?.pitchClassGlow,
    );

  await pitchClassGlow.uncheck();
  await expect(page.locator('.tonnetz-node[data-sub-glow="true"]')).toHaveCount(
    0,
  );
  await expect(
    page.locator('.tonnetz-node[data-preview-sub-glow="true"]'),
  ).toHaveCount(0);
  await expect(activeGlow).toBeVisible();
  await expect.poll(savedPitchClassGlow).toBe(false);

  await pitchClassGlow.check();
  await expect(
    page.locator('.tonnetz-node[data-sub-glow="true"]').first(),
  ).toBeVisible();
  await expect(activeGlow).toBeVisible();
  await expect.poll(savedPitchClassGlow).toBe(true);

  await pitchClassGlow.uncheck();
  await expect(page.locator('.tonnetz-node[data-sub-glow="true"]')).toHaveCount(
    0,
  );
  await expect.poll(savedPitchClassGlow).toBe(false);
  await page.reload();
  const restoredDialog = await openShape(page);
  const restoredCheckbox = restoredDialog.getByRole('checkbox', {
    name: 'サブ発光を表示',
  });
  await expect(restoredCheckbox).not.toBeChecked();
});

test('changes ring width for active and preview rings and saves it with sibling settings', async ({
  page,
}) => {
  await page.goto('/');
  const key = page.locator('.keyboard-key-center[data-step="0"]');
  const point = await centerOf(key);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.piano-note')).toHaveCount(1);

  const activeRing = page
    .locator(
      '.tonnetz-node[data-sub-glow="true"] .tonnetz-node-sub-glow-outline',
    )
    .first();
  const dialog = await openShape(page);
  const width = dialog.getByRole('spinbutton', { name: 'リングの太さ' });
  const widthSlider = dialog.getByRole('slider', {
    name: 'リングの太さ（スライダー）',
  });
  await expect(width).toHaveValue('0.1');
  await expect(widthSlider).toHaveAttribute('min', '0.02');
  await expect(widthSlider).toHaveAttribute('max', '0.5');
  await expect(widthSlider).toHaveAttribute('step', '0.01');
  const pitchClassGlow = dialog.getByRole('checkbox', {
    name: 'サブ発光を表示',
  });
  await pitchClassGlow.uncheck();
  await expect(activeRing).toHaveCount(0);
  await expect(width).toBeEnabled();
  await width.fill('0.25');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzDisplay,
      ),
    )
    .toMatchObject({ pitchClassGlow: false, ringWidthRatio: 0.25 });

  await pitchClassGlow.check();
  const ringWidth = (locator: Locator) =>
    locator.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).strokeWidth),
    );
  await expect.poll(() => ringWidth(activeRing)).toBe(7);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzDisplay,
      ),
    )
    .toMatchObject({ pitchClassGlow: true, ringWidthRatio: 0.25 });
  await dialog.getByRole('button', { name: '閉じる' }).click();

  await dragKeyboardPreview(page, 4);
  const previewRing = page
    .locator(
      '.tonnetz-node[data-preview-sub-glow="true"] .tonnetz-node-preview-sub-glow-outline',
    )
    .first();
  await expect(previewRing).toBeVisible();
  await expect.poll(() => ringWidth(previewRing)).toBe(7);
  await page.mouse.up();

  await reloadAndStartNew(page);
  const restored = await openShape(page);
  await expect(
    restored.getByRole('spinbutton', { name: 'リングの太さ' }),
  ).toHaveValue('0.25');
  await expect(
    restored.getByRole('checkbox', { name: 'サブ発光を表示' }),
  ).toBeChecked();
});

test('changes label sizing immediately and restores both values after reload', async ({
  page,
}) => {
  await page.goto('/');
  const labels = page.locator('.tonnetz-node-label');
  await expect(labels.first()).toBeVisible();
  const initialFontSize = await labels
    .first()
    .evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    );

  const dialog = await openShape(page);
  const ratio = dialog.getByRole('spinbutton', { name: '文字サイズ' });
  const minimum = dialog.getByRole('spinbutton', { name: '文字の最小サイズ' });
  await expect(ratio).toHaveValue('0.464');
  await expect(minimum).toHaveValue('9');
  await expect(
    dialog.getByRole('slider', { name: '文字サイズ（スライダー）' }),
  ).toHaveAttribute('step', '0.05');
  await expect(
    dialog.getByRole('slider', { name: '文字の最小サイズ（スライダー）' }),
  ).toHaveAttribute('step', '1');

  await ratio.fill('0.8');
  await expect
    .poll(() =>
      labels
        .first()
        .evaluate((element) =>
          Number.parseFloat(getComputedStyle(element).fontSize),
        ),
    )
    .toBeGreaterThan(initialFontSize);
  await minimum.fill('30');
  await expect(labels).toHaveCount(0);
  await minimum.fill('0');
  await expect(labels.first()).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzDisplay,
      ),
    )
    .toMatchObject({ labelFontRatio: 0.8, labelMinFontPx: 0 });

  await page.reload();
  const restored = await openShape(page);
  await expect(
    restored.getByRole('spinbutton', { name: '文字サイズ' }),
  ).toHaveValue('0.8');
  await expect(
    restored.getByRole('spinbutton', { name: '文字の最小サイズ' }),
  ).toHaveValue('0');
  await expect(page.locator('.tonnetz-node-label').first()).toBeVisible();
});

test('resets node display preferences and preserves shape, deformation, and spelling', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openShape(page);
  const reset = dialog.getByRole('button', {
    name: 'ノードの表示を既定に戻す',
    exact: true,
  });
  await expect(reset).toBeDisabled();

  const nodeSize = dialog.getByRole('spinbutton', { name: 'ノードの大きさ' });
  const pitchClassGlow = dialog.getByRole('checkbox', {
    name: 'サブ発光を表示',
  });
  const ringWidth = dialog.getByRole('spinbutton', { name: 'リングの太さ' });
  const labelFontRatio = dialog.getByRole('spinbutton', {
    name: '文字サイズ',
  });
  const labelMinFontPx = dialog.getByRole('spinbutton', {
    name: '文字の最小サイズ',
  });

  await nodeSize.fill('1.2');
  await pitchClassGlow.uncheck();
  await ringWidth.fill('0.25');
  await labelFontRatio.fill('0.8');
  await labelMinFontPx.fill('15');
  await dialog.getByLabel('トネッツ図のプリセット').selectOption('janko');
  await dialog.getByRole('checkbox', { name: '左右反転' }).check();
  await dialog
    .getByRole('checkbox', { name: 'トネッツ図の上で異名同音を区別' })
    .check();
  await expect(reset).toBeEnabled();

  const savedSettings = () =>
    page.evaluate(() =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}'),
    );
  await expect.poll(savedSettings).toMatchObject({
    tonnetzDisplay: {
      nodeSize: 1.2,
      pitchClassGlow: false,
      ringWidthRatio: 0.25,
      labelFontRatio: 0.8,
      labelMinFontPx: 15,
    },
    tonnetzDeformation: { mirrored: true },
    layout: { tonnetzSpelledLabels: true },
  });
  const beforeReset = await savedSettings();
  const expectResetState = async (target: Locator) => {
    await expect(
      target.getByRole('spinbutton', { name: 'ノードの大きさ' }),
    ).toHaveValue('0.7');
    await expect(
      target.getByRole('checkbox', { name: 'サブ発光を表示' }),
    ).toBeChecked();
    await expect(
      target.getByRole('spinbutton', { name: 'リングの太さ' }),
    ).toHaveValue('0.1');
    await expect(
      target.getByRole('spinbutton', { name: '文字サイズ' }),
    ).toHaveValue('0.464');
    await expect(
      target.getByRole('spinbutton', { name: '文字の最小サイズ' }),
    ).toHaveValue('9');
    await expect(
      target.getByRole('button', { name: 'ノードの表示を既定に戻す' }),
    ).toBeDisabled();
    await expect(target.getByLabel('トネッツ図のプリセット')).toHaveValue(
      'janko',
    );
    await expect(
      target.getByRole('checkbox', { name: '左右反転' }),
    ).toBeChecked();
    await expect(
      target.getByRole('checkbox', {
        name: 'トネッツ図の上で異名同音を区別',
      }),
    ).toBeChecked();
  };
  await reset.scrollIntoViewIfNeeded();
  await reset.click();

  await expectResetState(dialog);

  const expectedSettings = {
    ...beforeReset,
    tonnetzDisplay: {
      nodeSize: 0.7,
      pitchClassGlow: true,
      ringWidthRatio: 0.1,
      labelFontRatio: 13 / 28,
      labelMinFontPx: 9,
    },
  };
  await expect.poll(savedSettings).toEqual(expectedSettings);

  await page.reload();
  const restored = await openShape(page);
  await expectResetState(restored);
  await expect.poll(savedSettings).toEqual(expectedSettings);
});

test('changes geometry immediately, preserves row alignment and restores settings after reload', async ({
  page,
}) => {
  await page.goto('/');
  const node = page.locator(
    '.tonnetz-node[data-pitch="5,-3"] .tonnetz-node-base',
  );
  const origin = page.locator(
    '.tonnetz-node[data-pitch="0,0"] .tonnetz-node-base',
  );
  const originalX = Number(await node.getAttribute('cx'));
  const y = await node.getAttribute('cy');
  const dialog = await openShape(page);
  const preset = dialog.getByLabel('トネッツ図のプリセット');
  for (const id of [
    'orthogonal',
    'triangular',
    'wicki-hayden',
    'wicki-hayden-vertical',
    'janko',
  ]) {
    await preset.selectOption(id);
    await expect(preset).toHaveValue(id);
  }
  await expect(preset.locator('option')).toHaveText([
    'カスタム',
    '直交トネッツ',
    '正三角形のトネッツ',
    'Wicki–Hayden',
    'Wicki–Hayden（オクターブ垂直）',
    'Jankó',
  ]);
  await preset.selectOption('triangular');
  await expect(node).not.toHaveAttribute('cx', String(originalX));
  await expect(node).toHaveAttribute('cy', y!);
  await preset.selectOption('orthogonal');
  const nodeSize = dialog.getByRole('spinbutton', { name: 'ノードの大きさ' });
  const originalRadius = Number(await origin.getAttribute('r'));
  await nodeSize.fill('1.4');
  await expect(preset).toHaveValue('orthogonal');
  await expect
    .poll(() => origin.getAttribute('r'))
    .toBe(String(originalRadius * 2));
  await preset.selectOption('triangular');
  await expect(preset).toHaveValue('triangular');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzDisplay.nodeSize,
      ),
    )
    .toBe(1.4);
  await preset.selectOption('orthogonal');
  const nodeRadiusBeforeReload = await origin.getAttribute('r');
  const shapeBeforeMirror = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
        .tonnetzShape,
  );
  const normalOffset =
    Number(await node.getAttribute('cx')) -
    Number(await origin.getAttribute('cx'));
  const mirror = dialog.getByRole('checkbox', { name: '左右反転' });
  await mirror.scrollIntoViewIfNeeded();
  await mirror.check();
  await expect(preset).toHaveValue('orthogonal');
  await expect(
    dialog.getByRole('checkbox', { name: '左右反転' }),
  ).toBeChecked();
  const mirroredX = await node.getAttribute('cx');
  const mirroredOffset =
    Number(mirroredX) - Number(await origin.getAttribute('cx'));
  expect(mirroredOffset).toBeCloseTo(-normalOffset, 1);
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}'),
      ),
    )
    .toMatchObject({
      tonnetzShape: shapeBeforeMirror,
      tonnetzDeformation: { mirrored: true },
    });
  await expect(page).toHaveTitle('Untitled - Tonnetz Roll');
  await page.reload();
  await expect(node).toHaveAttribute('cx', mirroredX!);
  await expect(origin).toHaveAttribute('r', nodeRadiusBeforeReload!);
  const restored = await openShape(page);
  const restoredPreset = restored.getByLabel('トネッツ図のプリセット');
  await expect(restoredPreset).toHaveValue('orthogonal');
  await expect(
    restored.getByRole('spinbutton', { name: 'ノードの大きさ' }),
  ).toHaveValue('1.4');
  await expect(
    restored.getByRole('checkbox', { name: '左右反転' }),
  ).toBeChecked();
  await expect(node).toHaveAttribute('cx', mirroredX!);
  await restored.getByRole('checkbox', { name: '左右反転' }).uncheck();
  await expect(restoredPreset).toHaveValue('orthogonal');
  await expect(node).toHaveAttribute('cx', String(originalX));
  await restoredPreset.selectOption('janko');
  await expect(restoredPreset).toHaveValue('janko');
  await restored
    .getByRole('button', { name: '形と変形を既定に戻す', exact: true })
    .click();
  await expect(node).toHaveAttribute('cx', String(originalX));
  await restored.getByRole('button', { name: '閉じる' }).click();
  await expect(restored).toHaveCount(0);
});

test('keeps octaves vertical in the Wicki–Hayden variant and restores the preset', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openShape(page);
  const preset = dialog.getByLabel('トネッツ図のプリセット');
  await preset.selectOption('wicki-hayden-vertical');
  await expect(preset).toHaveValue('wicki-hayden-vertical');

  const origin = page.locator(
    '.tonnetz-node[data-pitch="0,0"] .tonnetz-node-base',
  );
  const octave = page.locator(
    '.tonnetz-node[data-pitch="1,0"] .tonnetz-node-base',
  );
  const second = page.locator(
    '.tonnetz-node[data-pitch="-3,2"] .tonnetz-node-base',
  );
  const fifth = page.locator(
    '.tonnetz-node[data-pitch="-1,1"] .tonnetz-node-base',
  );
  const verifyGeometry = async () => {
    await expect(origin).toBeVisible();
    await expect(octave).toBeVisible();
    const originX = Number(await origin.getAttribute('cx'));
    expect(Number(await octave.getAttribute('cx'))).toBeCloseTo(originX, 8);
    expect(Number(await octave.getAttribute('cy'))).toBeLessThan(
      Number(await origin.getAttribute('cy')),
    );
    const secondX = Number(await second.getAttribute('cx'));
    const fifthX = Number(await fifth.getAttribute('cx'));
    expect(fifthX).toBeGreaterThan(originX);
    expect(secondX - originX).toBeCloseTo(2 * (fifthX - originX), 8);
  };
  await verifyGeometry();
  await page.reload();
  await verifyGeometry();
  const restored = await openShape(page);
  await expect(restored.getByLabel('トネッツ図のプリセット')).toHaveValue(
    'wicki-hayden-vertical',
  );
  await expect(page).toHaveTitle('Untitled - Tonnetz Roll');
});

test('switches Tonnetz node labels to spelled pitch classes and restores the setting', async ({
  page,
}) => {
  await page.goto('/');
  const shape = await openShape(page);
  await shape.getByLabel('トネッツ図のプリセット').selectOption('wicki-hayden');
  const label = page.locator(
    '.tonnetz-node[data-pitch="4,-2"] .tonnetz-node-label',
  );
  await expect(label).toHaveText('A♯');

  const spellingCheck = shape.getByRole('checkbox', {
    name: 'トネッツ図の上で異名同音を区別',
    exact: true,
  });
  await expect(spellingCheck).not.toBeChecked();
  await spellingCheck.click();
  await expect(label).toHaveText('B♭');

  await expect(spellingCheck).toBeChecked();
  await expect(page).toHaveTitle('Untitled - Tonnetz Roll');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .layout?.tonnetzSpelledLabels,
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(label).toHaveText('B♭');

  const restored = await openShape(page);
  const restoredCheck = restored.getByRole('checkbox', {
    name: 'トネッツ図の上で異名同音を区別',
    exact: true,
  });
  await expect(restoredCheck).toBeChecked();
  await restoredCheck.click();
  await expect(label).toHaveText('A♯');
});

test('stores the spelling range, hides it while labels are spelled, and restores it', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openShape(page);
  const slider = dialog.getByRole('slider', { name: '異名同音の綴り' });
  await expect(slider).toHaveAttribute('min', '-6');
  await expect(slider).toHaveAttribute('max', '-1');
  await expect(slider).toHaveAttribute('step', '1');
  await expect(slider).toHaveValue('-1');

  await slider.focus();
  await slider.press('Home');
  await expect(slider).toHaveValue('-6');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .layout?.tonnetzFifthsStart,
      ),
    )
    .toBe(-6);
  await expect(page).toHaveTitle('Untitled - Tonnetz Roll');

  const checkbox = dialog.getByRole('checkbox', {
    name: 'トネッツ図の上で異名同音を区別',
  });
  await checkbox.check();
  await expect(slider).toHaveCount(0);
  await expect(dialog.locator('.tonnetz-spelling-slider')).toHaveCount(0);
  await expect(dialog.getByText('♭を優先', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText('♯を優先', { exact: true })).toHaveCount(0);
  await page.reload();

  const restored = await openShape(page);
  await expect(
    restored.getByRole('slider', { name: '異名同音の綴り' }),
  ).toHaveCount(0);
  await expect(restored.locator('.tonnetz-spelling-slider')).toHaveCount(0);
  await expect(restored.getByText('♭を優先', { exact: true })).toHaveCount(0);
  await expect(restored.getByText('♯を優先', { exact: true })).toHaveCount(0);
  await restored
    .getByRole('checkbox', { name: 'トネッツ図の上で異名同音を区別' })
    .uncheck();
  const restoredSlider = restored.getByRole('slider', {
    name: '異名同音の綴り',
  });
  await expect(restoredSlider).toBeVisible();
  await expect(restoredSlider).toHaveValue('-6');
  await expect(restored.getByText('♭を優先', { exact: true })).toBeVisible();
  await expect(restored.getByText('♯を優先', { exact: true })).toBeVisible();
});

test('moves the sharp spellings across the five-note chain one step at a time', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openShape(page);
  const slider = dialog.getByRole('slider', { name: '異名同音の綴り' });
  const chainSteps = [6, 1, 8, 3, 10];
  const expectedByStart = [
    ['G♭', 'D♭', 'A♭', 'E♭', 'B♭'],
    ['F♯', 'D♭', 'A♭', 'E♭', 'B♭'],
    ['F♯', 'C♯', 'A♭', 'E♭', 'B♭'],
    ['F♯', 'C♯', 'G♯', 'E♭', 'B♭'],
    ['F♯', 'C♯', 'G♯', 'D♯', 'B♭'],
    ['F♯', 'C♯', 'G♯', 'D♯', 'A♯'],
  ];
  await slider.focus();
  await slider.press('Home');

  for (let index = 0; index < expectedByStart.length; index += 1) {
    await expect(slider).toHaveValue(String(-6 + index));
    await Promise.all(
      chainSteps.map((step, labelIndex) =>
        expect(
          page
            .locator(`.tonnetz-node[data-step="${step}"] .tonnetz-node-label`)
            .first(),
        ).toHaveText(expectedByStart[index]![labelIndex]!),
      ),
    );
    if (index < expectedByStart.length - 1) {
      await slider.press('ArrowRight');
    }
  }
});

test('keeps existing note coordinates while keyboard input uses the selected shape', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => ({
        createWritable: async () => ({
          write: async (bytes: Uint8Array) => {
            document.documentElement.dataset.savedProject =
              new TextDecoder().decode(bytes);
          },
          close: async () => undefined,
        }),
      }),
    });
  });
  await page.goto('/');
  const key = page.locator('.keyboard-key-center[data-step="4"]');
  const point = await centerOf(key);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  const dialog = await openShape(page);
  await dialog.getByLabel('トネッツ図のプリセット').selectOption('janko');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  const jankoKey = page.locator('.keyboard-key-center[data-step="-1"]');
  const jankoPoint = await centerOf(jankoKey);
  await page.mouse.click(jankoPoint.x, jankoPoint.y);
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await page.keyboard.press('Control+s');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-project',
    /formatVersion/,
  );
  const saved = JSON.parse(
    (await page.locator('html').getAttribute('data-saved-project'))!,
  );
  expect(
    saved.project.notes.map(
      (note: { pitch: { two: number; three: number } }) => note.pitch,
    ),
  ).toEqual([
    { two: 13, three: -8 },
    { two: 11, three: -7 },
  ]);
});

test('applies shear and stretch live while keeping the preset and keyboard pitch stable', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => ({
        createWritable: async () => ({
          write: async (bytes: Uint8Array) => {
            document.documentElement.dataset.savedProject =
              new TextDecoder().decode(bytes);
          },
          close: async () => undefined,
        }),
      }),
    });
  });
  await page.goto('/');
  const dialog = await openShape(page);
  const preset = dialog.getByLabel('トネッツ図のプリセット');
  await expect(preset).toHaveValue('orthogonal');
  const stepSevenNode = page
    .locator('.tonnetz-node[data-step="7"] .tonnetz-node-base')
    .first();
  const originalX = await stepSevenNode.getAttribute('cx');
  const shear = dialog.getByRole('spinbutton', { name: 'シアー' });
  await shear.fill('1');
  await expect(shear).toBeFocused();
  await expect(preset).toHaveValue('orthogonal');
  await expect(stepSevenNode).not.toHaveAttribute('cx', originalX!);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzDeformation?.shear,
      ),
    )
    .toBe(1);

  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="7"]',
  );
  const clickStepSeven = async () => {
    await expect(key).toBeVisible();
    const point = await centerOf(key);
    await page.mouse.click(point.x, point.y);
  };
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await clickStepSeven();
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await page.keyboard.press('Control+s');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-project',
    /formatVersion/,
  );
  const shearedProject = JSON.parse(
    (await page.locator('html').getAttribute('data-saved-project'))!,
  ) as {
    project: {
      notes: readonly { pitch: Readonly<{ two: number; three: number }> }[];
    };
  };
  expect(shearedProject.project.notes.map(({ pitch }) => pitch)).toEqual([
    { two: 18, three: -11 },
  ]);

  await page.keyboard.press('Control+z');
  await expect(page.locator('.piano-note')).toHaveCount(0);

  const stretchDialog = await openShape(page);
  await expect(
    stretchDialog.getByRole('spinbutton', { name: 'シアー' }),
  ).toHaveValue('1');
  const stretch = stretchDialog.getByRole('spinbutton', { name: '横の伸縮' });
  await stretch.fill('2');
  await expect(stretch).toBeFocused();
  await expect(stretchDialog.getByLabel('トネッツ図のプリセット')).toHaveValue(
    'orthogonal',
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzDeformation?.stretch,
      ),
    )
    .toBe(2);
  await stretchDialog.getByRole('button', { name: '閉じる' }).click();
  await clickStepSeven();
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await page.keyboard.press('Control+s');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-project',
    /formatVersion/,
  );
  const stretchedProject = JSON.parse(
    (await page.locator('html').getAttribute('data-saved-project'))!,
  ) as {
    project: {
      notes: readonly { pitch: Readonly<{ two: number; three: number }> }[];
    };
  };
  expect(stretchedProject.project.notes.map(({ pitch }) => pitch)).toEqual([
    { two: 18, three: -11 },
  ]);

  const resetDialog = await openShape(page);
  await resetDialog
    .getByRole('button', { name: '変形を既定に戻す', exact: true })
    .click();
  await expect(resetDialog.getByLabel('トネッツ図のプリセット')).toHaveValue(
    'orthogonal',
  );
  await expect(
    resetDialog.getByRole('spinbutton', { name: 'シアー' }),
  ).toHaveValue('0');
  await expect(
    resetDialog.getByRole('spinbutton', { name: '横の伸縮' }),
  ).toHaveValue('1');
  await expect(stepSevenNode).toHaveAttribute('cx', originalX!);
  await resetDialog.getByRole('button', { name: '閉じる' }).click();
  await expect(page.locator('.piano-note')).toHaveCount(1);
});

test('edits a custom axis position live, changes new keyboard pitches, and restores the shape', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => ({
        createWritable: async () => ({
          write: async (bytes: Uint8Array) => {
            document.documentElement.dataset.savedProject =
              new TextDecoder().decode(bytes);
          },
          close: async () => undefined,
        }),
      }),
    });
  });
  await page.goto('/');
  const node = page.locator(
    '.tonnetz-node[data-pitch="13,-8"] .tonnetz-node-base',
  );
  const beforeX = Number(await node.getAttribute('cx'));
  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="9"]',
  );
  await expect(key).toBeVisible();
  const keyPoint = await centerOf(key);
  await page.mouse.click(keyPoint.x, keyPoint.y);
  await expect(page.locator('.piano-note')).toHaveCount(1);

  const dialog = await openShape(page);
  const preset = dialog.getByLabel('トネッツ図のプリセット');
  await preset.selectOption('custom');
  await expect(
    dialog.getByRole('button', { name: '直交に配置' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await expect(
    dialog.getByRole('button', { name: '正三角形に配置' }),
  ).toHaveAttribute('aria-pressed', 'false');
  const axisLength = dialog.getByRole('spinbutton', {
    name: '軸2の横の位置',
  });
  await expect(axisLength).toHaveValue('-3');
  await axisLength.fill('-2');
  await expect(axisLength).toBeFocused();
  await expect(preset).toHaveValue('custom');
  await expect(node).not.toHaveAttribute('cx', String(beforeX));
  const afterX = Number(await node.getAttribute('cx'));
  expect(afterX - beforeX).toBeCloseTo(16, 1);

  await dialog.getByRole('button', { name: '閉じる' }).click();
  const head = page.locator('.head-overlay .edit-head-line');
  const oldHeadX = Number(await head.getAttribute('x1'));
  const timeAxis = await page.getByTestId('time-axis-area').boundingBox();
  if (timeAxis === null) throw new Error('時間軸を取得できません。');
  await page.mouse.click(
    timeAxis.x + timeAxis.width * 0.65,
    timeAxis.y + timeAxis.height / 2,
  );
  await expect
    .poll(async () => Number(await head.getAttribute('x1')))
    .not.toBe(oldHeadX);
  const updatedKeyPoint = await centerOf(key);
  await page.mouse.click(updatedKeyPoint.x, updatedKeyPoint.y);
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await page.keyboard.press('Control+s');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-project',
    /formatVersion/,
  );
  const saved = JSON.parse(
    (await page.locator('html').getAttribute('data-saved-project'))!,
  ) as {
    project: {
      notes: readonly { pitch: Readonly<{ two: number; three: number }> }[];
    };
  };
  expect(saved.project.notes.map(({ pitch }) => pitch)).toEqual([
    { two: 15, three: -9 },
    { two: 34, three: -21 },
  ]);

  const customShape = {
    axes: [
      {
        interval: { two: 5, three: -3 },
        horizontalPosition: 4,
        drawEdge: true,
      },
      {
        interval: { two: 13, three: -8 },
        horizontalPosition: -2,
        drawEdge: true,
      },
    ],
    extraEdges: [{ two: 18, three: -11 }],
  };
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(customShape);
  await page.reload();
  const restored = await openShape(page);
  await expect(restored.getByLabel('トネッツ図のプリセット')).toHaveValue(
    'custom',
  );
  await expect(
    restored.getByRole('spinbutton', { name: '軸2の横の位置' }),
  ).toHaveValue('-2');
});

test('disables reset buttons at defaults and aligns the custom shape checkboxes', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const dialog = await openShape(page);
  const deformationReset = dialog.getByRole('button', {
    name: '変形を既定に戻す',
    exact: true,
  });
  const allReset = dialog.getByRole('button', {
    name: '形と変形を既定に戻す',
    exact: true,
  });
  await expect(deformationReset).toBeDisabled();
  await expect(allReset).toBeDisabled();

  const settingsOrder = await dialog.evaluate((element) => {
    const children = [...element.children];
    return {
      shape: children.findIndex(
        (child) => child.querySelector('h3')?.textContent === '変形前の形',
      ),
      deformation: children.findIndex((child) =>
        child.classList.contains('tonnetz-deformation-section'),
      ),
      reset: children.findIndex((child) =>
        child.classList.contains('tonnetz-shape-reset'),
      ),
      spelling: children.findIndex((child) =>
        child.classList.contains('tonnetz-spelling-settings'),
      ),
    };
  });
  expect(settingsOrder.shape).toBeGreaterThanOrEqual(0);
  expect(settingsOrder.shape).toBeLessThan(settingsOrder.deformation);
  expect(settingsOrder.deformation).toBeLessThan(settingsOrder.reset);
  expect(settingsOrder.reset).toBeLessThan(settingsOrder.spelling);
  const resetBounds = await allReset.boundingBox();
  const spellingBounds = await dialog
    .locator('.tonnetz-spelling-settings')
    .boundingBox();
  if (resetBounds === null || spellingBounds === null)
    throw new Error('形のリセットと音名設定の位置を取得できません。');
  expect(spellingBounds.y).toBeGreaterThanOrEqual(
    resetBounds.y + resetBounds.height,
  );

  await dialog.getByRole('checkbox', { name: '左右反転' }).check();
  await expect(deformationReset).toBeEnabled();
  await expect(allReset).toBeEnabled();
  await deformationReset.click();
  await expect(deformationReset).toBeDisabled();
  await expect(allReset).toBeDisabled();

  await dialog.getByLabel('トネッツ図のプリセット').selectOption('custom');
  const axisPosition = dialog.getByRole('spinbutton', {
    name: '軸1の横の位置',
  });
  await axisPosition.fill('5');
  await expect(deformationReset).toBeDisabled();
  await expect(allReset).toBeEnabled();

  const mirror = dialog.getByRole('checkbox', { name: '左右反転' });
  const drawEdge = dialog.getByRole('checkbox', {
    name: '軸1を辺として描く',
  });
  const mirrorBounds = await mirror.boundingBox();
  const drawEdgeBounds = await drawEdge.boundingBox();
  if (mirrorBounds === null || drawEdgeBounds === null)
    throw new Error('チェックボックスの配置を取得できません。');
  expect(Math.abs(mirrorBounds.x - drawEdgeBounds.x)).toBeLessThanOrEqual(1);

  const textCenter = (element: Element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const bounds = range.getBoundingClientRect();
    return bounds.y + bounds.height / 2;
  };
  const mirrorNameCenter = await dialog
    .getByText('左右反転', { exact: true })
    .evaluate(textCenter);
  const drawEdgeNameCenter = await dialog
    .getByText('辺として描く', { exact: true })
    .first()
    .evaluate(textCenter);
  expect(
    Math.abs(mirrorNameCenter - (mirrorBounds.y + mirrorBounds.height / 2)),
  ).toBeLessThanOrEqual(1);
  expect(
    Math.abs(
      drawEdgeNameCenter - (drawEdgeBounds.y + drawEdgeBounds.height / 2),
    ),
  ).toBeLessThanOrEqual(1);

  await dialog.evaluate((element) => {
    element.scrollTop = 170;
  });
  await expect(dialog.getByLabel('軸1を辺として描く')).toBeInViewport();
  await expect(dialog.getByLabel('軸2を辺として描く')).toBeInViewport();
  await expect(mirror).toBeInViewport();
  await expect(deformationReset).toBeInViewport();
  await expect(allReset).toBeInViewport();
  await page.screenshot({
    path: 'test-results/tonnetz-shape-custom-controls-1280x800.png',
  });
});

test('edits interval names and exponents, then adds the first available edge', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => ({
        createWritable: async () => ({
          write: async (bytes: Uint8Array) => {
            document.documentElement.dataset.savedProject =
              new TextDecoder().decode(bytes);
          },
          close: async () => undefined,
        }),
      }),
    });
  });
  await page.goto('/');
  const initialShape = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
        .tonnetzShape,
  );
  const dialog = await openShape(page);
  await dialog.getByLabel('トネッツ図のプリセット').selectOption('custom');
  const nodePositionsBefore = await page
    .locator('.tonnetz-node')
    .evaluateAll((elements) =>
      elements.slice(0, 5).map((element) => {
        const bounds = element.getBoundingClientRect();
        return { x: bounds.x, y: bounds.y };
      }),
    );
  await dialog.getByLabel('軸2の音程').selectOption('3:0');
  await expect(
    dialog.getByLabel('軸2の音程').locator('option[value="3:0"]'),
  ).toHaveText('長3度（81/64、4ステップ）');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape.axes[1],
      ),
    )
    .toEqual({
      interval: { two: -6, three: 4 },
      horizontalPosition: 22,
      drawEdge: true,
    });
  await expect
    .poll(() =>
      page.locator('.tonnetz-node').evaluateAll((elements) =>
        elements.slice(0, 5).map((element) => {
          const bounds = element.getBoundingClientRect();
          return { x: bounds.x, y: bounds.y };
        }),
      ),
    )
    .toEqual(nodePositionsBefore);
  await dialog.getByRole('button', { name: '直交に配置' }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(
          localStorage.getItem('tonnetz-roll.settings') ?? '{}',
        ).tonnetzShape.axes.map(
          (axis: { horizontalPosition: number }) => axis.horizontalPosition,
        ),
      ),
    )
    .toEqual([4, -3]);

  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="4"]',
  );
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect(key).toBeVisible();
  const point = await centerOf(key);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await page.keyboard.press('Control+s');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-project',
    /formatVersion/,
  );
  const firstSaved = JSON.parse(
    (await page.locator('html').getAttribute('data-saved-project'))!,
  ) as {
    project: {
      notes: readonly { pitch: Readonly<{ two: number; three: number }> }[];
    };
  };
  expect(firstSaved.project.notes.map(({ pitch }) => pitch)).toEqual([
    { two: -6, three: 4 },
  ]);

  const exponentDialog = await openShape(page);
  await exponentDialog
    .getByRole('button', { name: '形と変形を既定に戻す', exact: true })
    .click();
  await exponentDialog
    .getByLabel('トネッツ図のプリセット')
    .selectOption('custom');
  await exponentDialog
    .getByLabel('軸2の音程')
    .selectOption({ label: 'その他' });
  const twoExponent = exponentDialog.getByRole('spinbutton', {
    name: '軸2の2の指数',
  });
  const threeExponent = exponentDialog.getByRole('spinbutton', {
    name: '軸2の3の指数',
  });
  await expect(twoExponent).toHaveValue('13');
  await expect(threeExponent).toHaveValue('-8');
  await twoExponent.fill('-6');
  await expect(exponentDialog.locator('.tonnetz-shape-issue')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape.axes[1].interval,
      ),
    )
    .toEqual({ two: -6, three: -8 });
  await threeExponent.fill('4');
  await expect(twoExponent).toHaveValue('-6');
  await expect(threeExponent).toHaveValue('4');
  await expect(
    exponentDialog.getByText('81/64、4ステップ', { exact: true }),
  ).toBeVisible();
  await expect(exponentDialog.locator('.tonnetz-shape-issue')).toHaveCount(0);
  await expect(exponentDialog.getByLabel('軸2の音程')).toHaveValue('other');
  await expect(twoExponent).toBeVisible();
  await expect(threeExponent).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape.axes[1].interval,
      ),
    )
    .toEqual({ two: -6, three: 4 });
  await exponentDialog.getByRole('button', { name: '直交に配置' }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        JSON.parse(
          localStorage.getItem('tonnetz-roll.settings') ?? '{}',
        ).tonnetzShape.axes.map(
          (axis: { horizontalPosition: number }) => axis.horizontalPosition,
        ),
      ),
    )
    .toEqual([4, -3]);
  await exponentDialog.getByRole('button', { name: '閉じる' }).click();
  await page.getByRole('button', { name: '次の小節へ' }).click();
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await page.keyboard.press('Control+s');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-project',
    /formatVersion/,
  );
  const secondSaved = JSON.parse(
    (await page.locator('html').getAttribute('data-saved-project'))!,
  ) as {
    project: {
      notes: readonly { pitch: Readonly<{ two: number; three: number }> }[];
    };
  };
  expect(secondSaved.project.notes.map(({ pitch }) => pitch)).toEqual([
    { two: -6, three: 4 },
    { two: -6, three: 4 },
  ]);

  const namedIntervalDialog = await openShape(page);
  await namedIntervalDialog.getByLabel('軸2の音程').selectOption('3:0');
  await expect(namedIntervalDialog.getByLabel('軸2の2の指数')).toHaveCount(0);
  await expect(namedIntervalDialog.getByLabel('軸2の3の指数')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape.axes[1].interval,
      ),
    )
    .toEqual({ two: -6, three: 4 });
  await namedIntervalDialog.getByRole('button', { name: '閉じる' }).click();

  const edgeDialog = await openShape(page);
  await edgeDialog.getByLabel('トネッツ図のプリセット').selectOption('custom');
  const axisOneDrawEdge = edgeDialog.getByLabel('軸1を辺として描く');
  await axisOneDrawEdge.uncheck();
  await expect(page.locator('.tonnetz-edge--2')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape.axes[0].drawEdge,
      ),
    )
    .toBe(false);
  await axisOneDrawEdge.check();
  await expect(page.locator('.tonnetz-edge--2').first()).toBeVisible();
  await edgeDialog.getByRole('button', { name: '辺を追加' }).click();
  await expect(page.locator('.tonnetz-edge--3').first()).toBeVisible();
  await expect(edgeDialog.getByLabel('追加の辺2の音程')).toHaveValue('5:0');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape.extraEdges.length,
      ),
    )
    .toBe(2);
  await edgeDialog.getByLabel('追加の辺2を削除').click();
  await expect(page.locator('.tonnetz-edge--3')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape.extraEdges.length,
      ),
    )
    .toBe(1);
  await edgeDialog.getByRole('button', { name: '辺を追加' }).click();
  await expect(page.locator('.tonnetz-edge--3').first()).toBeVisible();
  await edgeDialog.getByRole('button', { name: '辺を追加' }).click();
  await edgeDialog.getByRole('button', { name: '辺を追加' }).click();
  await expect(edgeDialog.getByLabel('追加の辺4の音程')).toHaveValue('2:-1');
  await expect(edgeDialog.getByLabel('追加の辺3の音程')).toHaveValue('2:0');
  await edgeDialog.getByLabel('軸2の音程').selectOption('4:-1');

  const shapeBeforeReload = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
        .tonnetzShape,
  );
  expect(shapeBeforeReload).not.toEqual(initialShape);
  expect(shapeBeforeReload.axes[1].interval).toEqual({ two: 13, three: -8 });
  expect(shapeBeforeReload.axes[0].drawEdge).toBe(true);
  expect(shapeBeforeReload.axes[1].drawEdge).toBe(true);
  expect(shapeBeforeReload.extraEdges).toEqual([
    { two: 18, three: -11 },
    { two: -1, three: 1 },
    { two: -3, three: 2 },
    { two: 8, three: -5 },
  ]);

  await page.reload();
  const restored = await openShape(page);
  await expect(restored.getByLabel('トネッツ図のプリセット')).toHaveValue(
    'custom',
  );
  await expect(restored.getByLabel('軸2の音程')).toHaveValue('4:-1');
  await expect(
    restored.getByLabel('軸2の音程').locator('option[value="4:-1"]'),
  ).toHaveText('減4度（8192/6561、4ステップ）');
  await expect(restored.getByLabel('追加の辺2の音程')).toHaveValue('5:0');
  await expect(restored.getByLabel('軸1を辺として描く')).toBeChecked();
  await expect(restored.getByLabel('軸2を辺として描く')).toBeChecked();
  await restored.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.screenshot({
    path: 'test-results/shape-dialog-top-1280x800.png',
  });
  await restored.getByLabel('軸2の音程').selectOption('other');
  await expect(restored.getByLabel('軸2の2の指数')).toHaveValue('13');
  await expect(restored.getByLabel('軸2の3の指数')).toHaveValue('-8');
  await page.screenshot({
    path: 'test-results/shape-dialog-axis2-other-1280x800.png',
  });
  await restored.getByLabel('軸2の音程').selectOption('4:-1');

  const edgeSection = restored
    .locator('.tonnetz-shape-custom .tonnetz-shape-section')
    .nth(1);
  const dialogBounds = await restored.boundingBox();
  const edgeSectionBounds = await edgeSection.boundingBox();
  if (dialogBounds === null || edgeSectionBounds === null)
    throw new Error('追加の辺の配置を取得できません。');
  await restored.evaluate(
    (element, scrollBy) => {
      element.scrollTop += scrollBy;
    },
    edgeSectionBounds.y - dialogBounds.y - 20,
  );
  await expect(restored.getByLabel('追加の辺1の音程')).toBeInViewport();
  await expect(restored.getByLabel('追加の辺4の音程')).toBeInViewport();
  await expect(
    restored.getByLabel('ノードの大きさ（スライダー）'),
  ).toBeInViewport();
  await expect(
    restored
      .locator('.tonnetz-deformation-section')
      .getByRole('heading', { name: '変形' }),
  ).toBeInViewport();
  await page.screenshot({
    path: 'test-results/shape-dialog-extra-edges-1280x800.png',
  });

  const extraEdgesBeforeMiddleDelete = shapeBeforeReload.extraEdges;
  await restored.getByLabel('追加の辺2を削除').click();
  await expect(restored.getByLabel('追加の辺2の音程')).toHaveValue('2:0');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape.extraEdges,
      ),
    )
    .toEqual([
      extraEdgesBeforeMiddleDelete[0],
      extraEdgesBeforeMiddleDelete[2],
      extraEdgesBeforeMiddleDelete[3],
    ]);
});

test('arranges the custom axes as an equilateral triangle', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const dialog = await openShape(page);
  await dialog.getByLabel('トネッツ図のプリセット').selectOption('custom');
  const orthogonal = dialog.getByRole('button', { name: '直交に配置' });
  const triangular = dialog.getByRole('button', { name: '正三角形に配置' });
  await expect(orthogonal).toHaveAttribute('aria-pressed', 'true');
  await expect(triangular).toHaveAttribute('aria-pressed', 'false');
  const position = dialog.getByRole('spinbutton', { name: '軸1の横の位置' });
  const positionSlider = dialog.getByRole('slider', {
    name: '軸1の横の位置（スライダー）',
  });
  const node = page.locator(
    '.tonnetz-node[data-pitch="5,-3"] .tonnetz-node-base',
  );
  const originalNodeX = Number(await node.getAttribute('cx'));
  await position.fill('4.5');
  await expect(position).toBeFocused();
  await expect(positionSlider).toHaveValue('4.5');
  await expect
    .poll(async () => Number(await node.getAttribute('cx')))
    .not.toBe(originalNodeX);
  await positionSlider.focus();
  await positionSlider.press('ArrowRight');
  await expect(position).toHaveValue('4.55');
  await expect(orthogonal).toHaveAttribute('aria-pressed', 'false');
  await expect(triangular).toHaveAttribute('aria-pressed', 'false');
  await triangular.click();
  await expect(triangular).toHaveAttribute('aria-pressed', 'true');
  await expect(orthogonal).toHaveAttribute('aria-pressed', 'false');
  await expect(position).toHaveValue('2.887');
  const arrangedShape = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
        .tonnetzShape,
  );
  await position.focus();
  await position.evaluate((input) => input.blur());
  await expect(position).toHaveValue('2.887');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(arrangedShape);
  await expect(triangular).toHaveAttribute('aria-pressed', 'true');
  await triangular.evaluate((button) => button.blur());
  const headColor = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--color-head)';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  const pressedColor = await triangular.evaluate(
    (element) => getComputedStyle(element).color,
  );
  const pressedBorder = await triangular.evaluate(
    (element) => getComputedStyle(element).borderColor,
  );
  const unpressedBorder = await orthogonal.evaluate(
    (element) => getComputedStyle(element).borderColor,
  );
  expect(pressedColor).toBe(headColor);
  expect(pressedBorder).not.toBe(unpressedBorder);

  const axes = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
        .tonnetzShape.axes as readonly { horizontalPosition: number }[],
  );
  expect(axes[0]?.horizontalPosition).toBeCloseTo(5 / Math.sqrt(3), 12);
  expect(axes[1]?.horizontalPosition).toBeCloseTo(-2 / Math.sqrt(3), 12);
});

test('shows Jankó edge intervals by name', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const dialog = await openShape(page);
  const preset = dialog.getByLabel('トネッツ図のプリセット');
  await preset.selectOption('janko');
  await preset.selectOption('custom');
  await expect(dialog.getByLabel('追加の辺1の音程')).toHaveValue('1:1');
  await expect(
    dialog.getByLabel('追加の辺1の音程').locator('option[value="1:1"]'),
  ).toHaveText('増1度（2187/2048、1ステップ）');
});

test('keeps invalid interval geometry in the dialog draft until it is usable', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openShape(page);
  const savedShape = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
        .tonnetzShape,
  );
  await dialog.getByLabel('トネッツ図のプリセット').selectOption('custom');
  await dialog.getByLabel('軸1の音程').selectOption('4:-1');
  const issue = dialog.locator('.tonnetz-shape-issue');
  await expect(issue).toHaveText(
    '反映していません: 2つの軸の音程が同じ向きです。',
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(savedShape);
  await dialog.getByLabel('軸1の音程').selectOption('3:0');
  await expect(issue).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape.axes[0],
      ),
    )
    .toEqual({
      interval: { two: -6, three: 4 },
      horizontalPosition: 22,
      drawEdge: true,
    });
});

test('accepts repeated edges, draws one copy, and warns on the extra row', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const dialog = await openShape(page);
  const originalEdgeCount = await page.locator('.tonnetz-edge').count();
  await dialog.getByLabel('トネッツ図のプリセット').selectOption('custom');
  await dialog.getByRole('button', { name: '辺を追加' }).click();
  const warning = dialog.getByText('すでに描かれています', { exact: true });
  await expect(warning).toHaveCount(0);
  const edgeOne = dialog.locator('.tonnetz-shape-edge-row').nth(0);
  const edgeTwo = dialog.locator('.tonnetz-shape-edge-row').nth(1);
  const edgeOneInterval = await edgeOne
    .getByLabel('追加の辺1の音程')
    .boundingBox();
  const edgeOneRemove = await edgeOne
    .getByRole('button', { name: '追加の辺1を削除' })
    .boundingBox();
  const edgeTwoInterval = await edgeTwo
    .getByLabel('追加の辺2の音程')
    .boundingBox();
  const edgeTwoRemove = await edgeTwo
    .getByRole('button', { name: '追加の辺2を削除' })
    .boundingBox();
  const axisOneDrawEdge = await dialog
    .locator('.tonnetz-shape-axis .tonnetz-shape-component')
    .nth(0)
    .boundingBox();
  const axisTwoInterval = await dialog.getByLabel('軸2の音程').boundingBox();
  if (
    edgeOneInterval === null ||
    edgeOneRemove === null ||
    edgeTwoInterval === null ||
    edgeTwoRemove === null ||
    axisOneDrawEdge === null ||
    axisTwoInterval === null
  )
    throw new Error('辺と軸の配置を取得できません。');
  const edgeGap =
    Math.min(edgeTwoInterval.y, edgeTwoRemove.y) -
    Math.max(
      edgeOneInterval.y + edgeOneInterval.height,
      edgeOneRemove.y + edgeOneRemove.height,
    );
  const axisGap =
    axisTwoInterval.y - (axisOneDrawEdge.y + axisOneDrawEdge.height);
  expect(Math.abs(edgeGap - axisGap)).toBeLessThanOrEqual(2);

  await dialog.getByLabel('追加の辺2の音程').selectOption('3:-1');
  await expect(dialog.locator('.tonnetz-shape-issue')).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape.extraEdges,
      ),
    )
    .toEqual([
      { two: 18, three: -11 },
      { two: 5, three: -3 },
    ]);
  await expect(warning).toBeVisible();
  await expect(
    dialog
      .locator('.tonnetz-shape-edge-row')
      .nth(0)
      .getByText('すでに描かれています', { exact: true }),
  ).toHaveCount(0);
  const intervalBounds = await edgeTwo
    .getByLabel('追加の辺2の音程')
    .boundingBox();
  const removeBounds = await edgeTwo
    .getByRole('button', { name: '追加の辺2を削除' })
    .boundingBox();
  const warningBounds = await warning.boundingBox();
  if (
    intervalBounds === null ||
    removeBounds === null ||
    warningBounds === null
  )
    throw new Error('同じ辺の警告の配置を取得できません。');
  const edgeControlsBottom = Math.max(
    intervalBounds.y + intervalBounds.height,
    removeBounds.y + removeBounds.height,
  );
  expect(warningBounds.y - edgeControlsBottom).toBeGreaterThanOrEqual(2);
  expect(warningBounds.y - edgeControlsBottom).toBeLessThanOrEqual(6);
  expect(
    await warning.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    ),
  ).toBeGreaterThanOrEqual(12);
  await expect(page.locator('.tonnetz-edge')).toHaveCount(originalEdgeCount);
  const dialogBounds = await dialog.boundingBox();
  const edgeHeadingBounds = await dialog
    .getByRole('heading', { name: '追加の辺' })
    .boundingBox();
  if (dialogBounds === null || edgeHeadingBounds === null)
    throw new Error('追加の辺の節を取得できません。');
  await dialog.evaluate(
    (element, scrollBy) => {
      element.scrollTop += scrollBy;
    },
    edgeHeadingBounds.y - dialogBounds.y - 20,
  );
  await expect(
    dialog.getByRole('heading', { name: '追加の辺' }),
  ).toBeInViewport();
  await expect(
    dialog.getByRole('heading', { name: '変形', exact: true }),
  ).toBeInViewport();
  await expect(warning).toBeVisible();
  await page.screenshot({
    path: 'test-results/tonnetz-shape-repeated-edge-1280x800.png',
  });

  await dialog.getByLabel('軸1を辺として描く').uncheck();
  await expect(warning).toHaveCount(0);
  await expect(page.locator('.tonnetz-edge')).toHaveCount(originalEdgeCount);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toMatchObject({
      axes: [{ drawEdge: false }, { drawEdge: true }],
      extraEdges: [
        { two: 18, three: -11 },
        { two: 5, three: -3 },
      ],
    });
});

test('keeps the nonmodal panel beside the diagram at a narrow width and supports Escape and outside dismissal', async ({
  page,
}) => {
  await page.setViewportSize({ width: 960, height: 720 });
  await page.goto('/');
  const dialog = await openShape(page);
  const panel = await dialog.boundingBox();
  const diagram = await page.getByTestId('tonnetz-area').boundingBox();
  if (panel === null || diagram === null)
    throw new Error('形のパネルと図がありません。');
  expect(panel.x).toBeGreaterThanOrEqual(diagram.x + diagram.width);
  expect(panel.x + panel.width).toBeLessThanOrEqual(960);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await openShape(page);
  const key = await centerOf(
    page.locator('.keyboard-key-center[data-step="0"]'),
  );
  await page.mouse.click(key.x, key.y);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.piano-note')).toHaveCount(1);
});

test('keeps the custom shape editor inside the viewport and allows scrolling to reset', async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const dialog = await openShape(page);
  const preset = dialog.getByLabel('トネッツ図のプリセット');
  await preset.selectOption('custom');
  await page.screenshot({
    path: testInfo.outputPath('tonnetz-shape.png'),
    fullPage: true,
  });
  const axisIntervalSelect = dialog.getByLabel('軸1の音程');
  await expect(dialog.getByLabel('追加の辺1の音程')).toBeVisible();
  await expect(axisIntervalSelect.locator('option[value="4:0"]')).toHaveText(
    '完全4度（4/3、5ステップ）',
  );
  await expect(axisIntervalSelect.locator('option[value="3:-1"]')).toHaveText(
    '短3度（32/27、3ステップ）',
  );
  await axisIntervalSelect.selectOption('other');
  const numericField = dialog.getByRole('spinbutton', {
    name: '軸1の2の指数',
  });
  await expect(numericField).toBeVisible();
  await expect(
    dialog.getByText('32/27、3ステップ', { exact: true }),
  ).toBeVisible();

  const positionValue = dialog.getByRole('spinbutton', {
    name: '軸1の横の位置',
  });
  const referenceColors = await positionValue.evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor,
      color: style.color,
    };
  });
  for (const control of [preset, axisIntervalSelect, numericField]) {
    const colors = await control.evaluate((element) => {
      const style = getComputedStyle(element);
      return {
        backgroundColor: style.backgroundColor,
        borderColor: style.borderColor,
        color: style.color,
      };
    });
    expect(colors).toEqual(referenceColors);
  }

  const alignedLabelsAndControls = [
    [
      dialog
        .locator('.tonnetz-shape-major-section > .tonnetz-shape-item-name')
        .first(),
      preset,
    ],
    [
      dialog.locator('.tonnetz-shape-axis > .tonnetz-shape-item-name').first(),
      axisIntervalSelect,
    ],
    [
      dialog.locator('.tonnetz-shape-axis > .tonnetz-shape-item-name').nth(1),
      dialog.getByLabel('軸1の横の位置（スライダー）'),
    ],
    [
      dialog
        .locator('.tonnetz-shape-edge-row > .tonnetz-shape-item-name')
        .first(),
      dialog.getByLabel('追加の辺1の音程'),
    ],
    [
      dialog.getByText('ノードの大きさ', { exact: true }),
      dialog.getByLabel('ノードの大きさ（スライダー）'),
    ],
    [
      dialog.getByText('左右反転', { exact: true }),
      dialog.getByRole('checkbox', { name: '左右反転' }),
    ],
    [
      dialog.getByText('横の伸縮', { exact: true }),
      dialog.getByLabel('横の伸縮（スライダー）'),
    ],
  ] as const;
  for (const [label, control] of alignedLabelsAndControls) {
    const labelBounds = await label.boundingBox();
    const controlBounds = await control.boundingBox();
    if (labelBounds === null || controlBounds === null)
      throw new Error('項目名と部品の配置を取得できません。');
    const labelCenter = labelBounds.y + labelBounds.height / 2;
    const controlCenter = controlBounds.y + controlBounds.height / 2;
    expect(
      Math.abs(labelCenter - controlCenter),
      `項目名「${await label.textContent()}」と部品の中心がずれています。`,
    ).toBeLessThanOrEqual(2);
  }

  const axisHeadingBounds = await dialog
    .locator('.tonnetz-shape-custom .tonnetz-shape-section')
    .first()
    .getByRole('heading', { name: '軸' })
    .boundingBox();
  const presetBounds = await dialog
    .locator('.tonnetz-shape-major-section > .tonnetz-shape-item-name')
    .first()
    .boundingBox();
  const addEdgeButtonBounds = await dialog
    .getByRole('button', { name: '辺を追加' })
    .boundingBox();
  const arrangementButtonBounds = await dialog
    .getByRole('button', { name: '正三角形に配置' })
    .boundingBox();
  const extraEdgesHeadingBounds = await dialog
    .locator('.tonnetz-shape-custom .tonnetz-shape-section')
    .nth(1)
    .getByRole('heading', { name: '追加の辺' })
    .boundingBox();
  const nodeHeadingBounds = await dialog
    .getByRole('heading', { name: 'ノードの表示' })
    .boundingBox();
  if (
    axisHeadingBounds === null ||
    presetBounds === null ||
    addEdgeButtonBounds === null ||
    arrangementButtonBounds === null ||
    extraEdgesHeadingBounds === null ||
    nodeHeadingBounds === null
  )
    throw new Error('節の余白を取得できません。');
  const presetToAxisGap =
    axisHeadingBounds.y - (presetBounds.y + presetBounds.height);
  const arrangementToEdgesGap =
    extraEdgesHeadingBounds.y -
    (arrangementButtonBounds.y + arrangementButtonBounds.height);
  expect(Math.abs(presetToAxisGap - arrangementToEdgesGap)).toBeLessThanOrEqual(
    2,
  );
  const deformationHeadingOrderBounds = await dialog
    .getByRole('heading', { name: '変形', exact: true })
    .boundingBox();
  if (deformationHeadingOrderBounds === null)
    throw new Error('変形の見出しを取得できません。');
  expect(nodeHeadingBounds.y).toBeGreaterThan(
    deformationHeadingOrderBounds.y + deformationHeadingOrderBounds.height,
  );

  const shapeHeading = dialog.getByRole('heading', { name: '変形前の形' });
  const deformationHeading = dialog.getByRole('heading', {
    name: '変形',
    exact: true,
  });
  const axisHeading = dialog.getByRole('heading', { name: '軸' });
  const axisHeadingSize = await axisHeading.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).fontSize),
  );
  for (const heading of [shapeHeading, deformationHeading]) {
    const size = await heading.evaluate((element) =>
      Number.parseFloat(getComputedStyle(element).fontSize),
    );
    expect(size).toBeGreaterThan(axisHeadingSize);
  }
  expect(await textLeft(axisHeading)).toBeGreaterThan(
    await textLeft(shapeHeading),
  );
  const presetName = dialog
    .locator('.tonnetz-shape-major-section > .tonnetz-shape-item-name')
    .first();
  const axisName = dialog
    .locator('.tonnetz-shape-axis > .tonnetz-shape-item-name')
    .first();
  const axisPositionName = dialog
    .locator('.tonnetz-shape-axis > .tonnetz-shape-item-name')
    .nth(1);
  expect(await textLeft(presetName)).toBeLessThan(await textLeft(axisName));
  expect(await textLeft(axisName)).toBeLessThan(
    await textLeft(axisPositionName),
  );
  await expect(dialog.getByText('プリセット', { exact: true })).toBeVisible();
  await expect(dialog.getByText('形', { exact: true })).toHaveCount(0);
  await expect(dialog.getByText('横の位置は、')).toHaveCount(0);

  const alignedControls = [
    axisIntervalSelect,
    dialog.getByLabel('軸1の横の位置（スライダー）'),
    dialog.getByLabel('ノードの大きさ（スライダー）'),
    dialog.getByLabel('横の伸縮（スライダー）'),
  ];
  const alignedBounds = await Promise.all(
    alignedControls.map((control) => control.boundingBox()),
  );
  if (alignedBounds.some((bounds) => bounds === null))
    throw new Error('部品の配置を取得できません。');
  const leftEdges = alignedBounds.map((bounds) => bounds!.x);
  expect(Math.max(...leftEdges) - Math.min(...leftEdges)).toBeLessThanOrEqual(
    1,
  );

  const sliderRows = [
    [
      dialog.getByLabel('軸1の横の位置（スライダー）'),
      dialog.getByRole('spinbutton', { name: '軸1の横の位置' }),
    ],
    [
      dialog.getByLabel('ノードの大きさ（スライダー）'),
      dialog.getByRole('spinbutton', { name: 'ノードの大きさ' }),
    ],
    [
      dialog.getByLabel('横の伸縮（スライダー）'),
      dialog.getByRole('spinbutton', { name: '横の伸縮' }),
    ],
    [
      dialog.getByLabel('シアー（スライダー）'),
      dialog.getByRole('spinbutton', { name: 'シアー' }),
    ],
  ] as const;
  for (const [slider, number] of sliderRows) {
    const sliderBounds = await slider.boundingBox();
    const numberBounds = await number.boundingBox();
    if (sliderBounds === null || numberBounds === null)
      throw new Error('スライダーと数値欄を取得できません。');
    const sliderCenter = sliderBounds.y + sliderBounds.height / 2;
    const numberCenter = numberBounds.y + numberBounds.height / 2;
    expect(Math.abs(sliderCenter - numberCenter)).toBeLessThanOrEqual(1);
  }

  const positionSliderBounds = await dialog
    .getByLabel('軸1の横の位置（スライダー）')
    .boundingBox();
  const drawEdgeBounds = await dialog
    .locator('.tonnetz-shape-axis .tonnetz-shape-component')
    .first()
    .boundingBox();
  if (positionSliderBounds === null || drawEdgeBounds === null)
    throw new Error('横の位置と辺の設定を取得できません。');
  expect(drawEdgeBounds.y).toBeGreaterThan(
    positionSliderBounds.y + positionSliderBounds.height,
  );

  const fontSizes = await dialog
    .locator('*')
    .evaluateAll((elements) =>
      elements
        .filter(
          (element) =>
            element.textContent?.trim() &&
            !element.closest('.visually-hidden') &&
            getComputedStyle(element).visibility !== 'hidden' &&
            getComputedStyle(element).display !== 'none',
        )
        .map((element) =>
          Number.parseFloat(getComputedStyle(element).fontSize),
        ),
    );
  expect(fontSizes.length).toBeGreaterThan(0);
  expect(Math.min(...fontSizes)).toBeGreaterThanOrEqual(12);
  await expect(
    dialog.getByRole('heading', { name: 'ノードの表示' }),
  ).toBeVisible();
  await expect(
    dialog.getByLabel('ノードの大きさ（スライダー）'),
  ).toHaveAttribute('max', '2');

  const bounds = await dialog.boundingBox();
  if (bounds === null) throw new Error('形のパネルがありません。');
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(1280);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(800);
  await expect(
    dialog.getByRole('button', { name: '直交に配置' }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({
    path: 'test-results/tonnetz-shape-top-1280x800.png',
  });
  const deformationSection = dialog.locator('.tonnetz-deformation-section');
  await deformationSection.scrollIntoViewIfNeeded();
  await expect(
    deformationSection.getByRole('button', {
      name: '変形を既定に戻す',
      exact: true,
    }),
  ).toBeInViewport();
  await expect(
    dialog.getByRole('heading', { name: '追加の辺' }),
  ).toBeInViewport();
  const nodeDisplayHeading = dialog.getByRole('heading', {
    name: 'ノードの表示',
  });
  await nodeDisplayHeading.scrollIntoViewIfNeeded();
  await expect(nodeDisplayHeading).toBeInViewport();
  const nodeSizeHelpBounds = await dialog
    .getByText('最も近いノードの間隔に対する直径', { exact: true })
    .boundingBox();
  const deformationHeadingBounds = await dialog
    .getByRole('heading', { name: '変形', exact: true })
    .boundingBox();
  if (nodeSizeHelpBounds === null || deformationHeadingBounds === null)
    throw new Error('節の余白を取得できません。');
  expect(nodeSizeHelpBounds.y).toBeGreaterThan(
    deformationHeadingBounds.y + deformationHeadingBounds.height,
  );
  const resetBounds = await dialog
    .getByRole('button', { name: '形と変形を既定に戻す', exact: true })
    .boundingBox();
  const nodeDisplayHeadingBounds = await dialog
    .getByRole('heading', { name: 'ノードの表示' })
    .boundingBox();
  if (resetBounds === null || nodeDisplayHeadingBounds === null)
    throw new Error('既定のボタンと表示見出しを取得できません。');
  expect(
    nodeDisplayHeadingBounds.y - (resetBounds.y + resetBounds.height),
  ).toBeGreaterThan(presetToAxisGap);
  await page.screenshot({
    path: 'test-results/tonnetz-shape-lower-1280x800.png',
  });
  const reset = dialog.getByRole('button', {
    name: '形と変形を既定に戻す',
    exact: true,
  });
  await reset.scrollIntoViewIfNeeded();
  const headerBounds = await dialog
    .locator('.tonnetz-shape-header')
    .boundingBox();
  if (headerBounds === null)
    throw new Error('形のパネルの見出しがありません。');
  expect(headerBounds.y).toBeGreaterThanOrEqual(bounds.y);
  expect(headerBounds.y + headerBounds.height).toBeLessThanOrEqual(
    bounds.y + bounds.height,
  );
  await dialog.getByRole('spinbutton', { name: 'ノードの大きさ' }).fill('1.5');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzDisplay.nodeSize,
      ),
    )
    .toBe(1.5);
  await expect(reset).toBeDisabled();
  await preset.selectOption('triangular');
  await expect(reset).toBeEnabled();
  await reset.click();
  await expect(preset).toHaveValue('orthogonal');
  await expect(
    dialog.getByRole('spinbutton', { name: 'ノードの大きさ' }),
  ).toHaveValue('1.5');
});
test('resets the previous stored shape format and shows a settings notice', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'tonnetz-roll.settings',
      JSON.stringify({
        version: 1,
        tonnetzShape: {
          preset: 'triangular',
          shear: 0.5,
          mirrored: true,
        },
      }),
    );
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText(
    '保存した設定のトネッツ図の形に未知の項目があり、無視しました。',
  );
  const dialog = await openShape(page);
  await expect(dialog.getByLabel('トネッツ図のプリセット')).toHaveValue(
    'orthogonal',
  );
  await expect(
    dialog.getByLabel('トネッツ図のプリセット').locator('option:checked'),
  ).toHaveText('直交トネッツ');
});
