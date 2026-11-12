import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import {
  inspectMouseBindings,
  type MousePreferences,
  type PointerBinding,
  resolvePointerBinding,
} from '../../src/application/config';
import { withoutPointerContext } from '../fixtures/mouse-bindings';
import { deepFreeze } from '../fixtures/project';
import {
  choosePointerInput,
  captureInputButton,
  captureKeys,
  expectSavedMousePreferencesAccepted,
} from './mouse-preferences';
import { expectWarningColor } from './warning-color';

const defaults = createDefaultAppConfig();
const SURFACE_TABLE = 'ピアノロール・鍵盤・トネッツ図の開始割当';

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

async function selectLightTheme(
  page: import('@playwright/test').Page,
): Promise<void> {
  await page.getByRole('button', { name: '配色' }).click();
  const appearance = page.getByRole('dialog', { name: '配色', exact: true });
  await appearance.getByLabel('テーマ', { exact: true }).selectOption('light');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"themePreset":"light"');
  await appearance.getByRole('button', { name: '閉じる' }).click();
}

async function captureConflictDialog(
  page: import('@playwright/test').Page,
  dialog: Locator,
  name: string,
  theme: 'dark' | 'light',
): Promise<void> {
  for (const width of [1280, 480]) {
    await page.setViewportSize({ width, height: width === 480 ? 1100 : 900 });
    await expect(dialog).toBeVisible();
    expect(
      await dialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    ).toBe(true);
    await dialog.screenshot({
      path: `test-results/${name}-${width}-${theme}.png`,
    });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
}

test('opens two pages, applies click length, and returns focus on close', async ({
  page,
}) => {
  await page.goto('/');
  const opener = page.getByTestId('mouse-settings-open');
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const tabs = dialog.getByRole('tablist', { name: 'マウス操作のページ' });
  const bindingsTab = tabs.getByRole('tab', { name: '割当' });
  const editingTab = tabs.getByRole('tab', { name: '編集動作' });
  const navigationTab = tabs.getByRole('tab', { name: '視点操作' });

  await expect(bindingsTab).toHaveAttribute('aria-selected', 'true');
  await editingTab.click();
  await expect(editingTab).toHaveAttribute('aria-selected', 'true');
  await expect(
    dialog.getByRole('heading', { name: 'ノートの入力' }),
  ).toBeVisible();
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
  const numerator = dialog.getByLabel('固定音価の分子', { exact: true });
  const denominator = dialog.getByLabel('固定音価の分母', { exact: true });
  await expect(numerator).toBeVisible();
  await expect(denominator).toBeVisible();
  await expect(
    dialog.getByLabel('長さを覚える操作', { exact: true }),
  ).toHaveCount(0);
  await numerator.fill('1');
  await numerator.press('Enter');
  await denominator.fill('2');
  await denominator.press('Enter');
  await numerator.fill('1.5');
  await numerator.press('Enter');
  await expect(numerator).toHaveValue('1');
  await numerator.fill('9007199254740992');
  await numerator.press('Enter');
  await expect(numerator).toHaveValue('1');
  await denominator.fill('0');
  await denominator.press('Enter');
  await expect(denominator).toHaveValue('2');
  await navigationTab.click();
  await editingTab.click();
  await expect(numerator).toHaveValue('1');
  await expect(denominator).toHaveValue('2');
  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('grid');
  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('fixed');
  await expect(numerator).toHaveValue('1');
  await expect(denominator).toHaveValue('2');
  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('remember');
  await dialog
    .getByLabel('長さを覚える操作', { exact: true })
    .selectOption('selection');
  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('fixed');
  await expect(numerator).toHaveValue('1');
  await expect(denominator).toHaveValue('2');
  await dialog.getByRole('button', { name: '固定音価を既定に戻す' }).click();
  await expect(numerator).toHaveValue('1');
  await expect(denominator).toHaveValue('4');
  await denominator.fill('2');
  await denominator.press('Enter');
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        localStorage.getItem('tonnetz-roll.settings'),
      );
      return JSON.parse(stored ?? 'null').mouse.editing.clickLength;
    })
    .toEqual({ kind: 'fixed', beats: { numerator: 1, denominator: 2 } });
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect(dialog).not.toBeVisible();
  await expect(opener).toBeFocused();

  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  await expect(page.locator('.editor-svg')).toBeVisible();
  await expect(page.locator('.piano-row[data-midi="48"]')).toBeVisible();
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
  await expect
    .poll(async () => Number(await note.getAttribute('width')))
    .toBeCloseTo((nextX - startX) * 2, 5);

  await page.reload();
  await page.getByTestId('mouse-settings-open').click();
  const reloadedDialog = page.getByRole('dialog', { name: 'マウス操作' });
  await reloadedDialog.getByRole('tab', { name: '編集動作' }).click();
  await expect(
    reloadedDialog.getByLabel('クリックの長さ', { exact: true }),
  ).toHaveValue('fixed');
  await expect(reloadedDialog.getByLabel('固定音価の分子')).toHaveValue('1');
  await expect(reloadedDialog.getByLabel('固定音価の分母')).toHaveValue('2');

  await page.keyboard.press('Escape');
  await expect(reloadedDialog).not.toBeVisible();
  await expect(opener).toBeFocused();
});

test('draws compact selection and overlap examples with note colors', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const svg = await page.locator('.editor-svg').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  if (roll === null || svg === null || row === null)
    throw new Error('C4のノート入力位置を取得できません。');
  const snapXs = await page
    .locator('.roll-grid-line--grid')
    .evaluateAll((lines) =>
      lines
        .map((line) => Number(line.getAttribute('x1')))
        .filter(Number.isFinite)
        .sort((left, right) => left - right),
    );
  const visibleSnapXs = snapXs.filter((x) => x >= roll.x - svg.x + 24);
  const firstX = visibleSnapXs[0];
  const secondX = visibleSnapXs[4];
  if (firstX === undefined || secondX === undefined)
    throw new Error('C4のノート入力に使うグリッド線がありません。');
  await page.mouse.click(svg.x + firstX + 1, row.y + row.height / 2);
  await page.mouse.click(svg.x + secondX + 1, row.y + row.height / 2);

  const noteGroups = page.locator('.piano-note[data-midi="60"]');
  await expect(noteGroups).toHaveCount(2);
  const secondNote = await noteGroups.nth(1).boundingBox();
  if (secondNote === null) throw new Error('C4ノートの位置がありません。');
  await page.mouse.click(
    secondNote.x + secondNote.width / 2,
    secondNote.y + secondNote.height / 2,
  );
  await expect
    .poll(() =>
      noteGroups.evaluateAll((notes) =>
        notes.map((note) => note.getAttribute('data-selected')),
      ),
    )
    .toEqual(['false', 'true']);

  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  const selection = dialog.getByLabel('選択の判定');
  const selectionDiagram = dialog.locator('.mouse-selection-diagram');
  const expectedSelection = {
    intersect: ['true', 'true', 'true'],
    contain: ['true', 'false', 'false'],
    onset: ['true', 'false', 'true'],
  } as const;
  const expectedDescriptions = {
    intersect: '一部が重なる: 矩形に触れる3つのノートをすべて選択',
    contain: '全体が収まる: 矩形に収まるノートだけを選択',
    onset: 'ノートON: 矩形の中から始まる2つのノートを選択',
  } as const;
  for (const mode of ['intersect', 'contain', 'onset'] as const) {
    await selection.selectOption(mode);
    await expect(selectionDiagram).toHaveCount(1);
    await expect
      .poll(() =>
        selectionDiagram
          .locator('[data-note-name]')
          .evaluateAll((notes) =>
            notes.map((note) => note.getAttribute('data-selected')),
          ),
      )
      .toEqual(expectedSelection[mode]);
    await expect(selectionDiagram.locator('svg')).toHaveAttribute(
      'aria-label',
      expectedDescriptions[mode],
    );
  }
  await selection.selectOption('contain');
  const selectionDiagramBounds = await selectionDiagram.boundingBox();
  if (selectionDiagramBounds === null)
    throw new Error('選択図の位置を取得できません。');
  expect(selectionDiagramBounds.height).toBeLessThanOrEqual(56);

  const computedNoteStyle = async (note: import('@playwright/test').Locator) =>
    note.locator('.piano-note-shape').evaluate((shape) => {
      const style = getComputedStyle(shape);
      return {
        fill: style.fill,
        fillOpacity: style.fillOpacity,
        stroke: style.stroke,
        strokeWidth: style.strokeWidth,
      };
    });
  const actualNormal = page.locator(
    '.piano-note[data-midi="60"][data-selected="false"]',
  );
  const actualSelected = page.locator(
    '.piano-note[data-midi="60"][data-selected="true"]',
  );
  const diagramNormal = selectionDiagram.locator('[data-note-name="B"]');
  const diagramSelected = selectionDiagram.locator('[data-note-name="A"]');
  await expect(actualNormal).toHaveCount(1);
  await expect(actualSelected).toHaveCount(1);
  expect(await computedNoteStyle(actualNormal)).toEqual(
    await computedNoteStyle(diagramNormal),
  );
  expect(await computedNoteStyle(actualSelected)).toEqual(
    await computedNoteStyle(diagramSelected),
  );

  const previousDiagramFill = (await computedNoteStyle(diagramNormal)).fill;
  await selectionDiagram.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: 'test-results/mouse-settings-diagrams-1280.png',
  });

  await page.keyboard.press('Escape');
  const editTrack = page.locator('.track-row--edit-target');
  const colorButton = editTrack.getByRole('button', { name: /色を選ぶ/ });
  await colorButton.click();
  const picker = page.getByRole('dialog', { name: /色選択/ });
  const hue = picker.locator('input[aria-label$=" の H 数値"]');
  const currentHue = Number(await hue.inputValue());
  const nextHue = (currentHue + 90) % 360;
  await hue.fill(String(nextHue));
  await hue.press('Enter');
  await page.keyboard.press('Escape');
  await expect(picker).not.toBeVisible();

  await page.getByTestId('mouse-settings-open').click();
  const updatedDialog = page.getByRole('dialog', { name: 'マウス操作' });
  await updatedDialog.getByRole('tab', { name: '編集動作' }).click();
  await updatedDialog.getByLabel('選択の判定').selectOption('contain');
  const updatedDiagramNormal = updatedDialog
    .locator('.mouse-selection-diagram')
    .locator('[data-note-name="B"]');
  await expect
    .poll(async () => (await computedNoteStyle(updatedDiagramNormal)).fill)
    .not.toBe(previousDiagramFill);
  expect(await computedNoteStyle(actualNormal)).toEqual(
    await computedNoteStyle(updatedDiagramNormal),
  );
  const overlap = updatedDialog.getByLabel('重なりの補正');
  const overlapCases = updatedDialog.locator('.mouse-overlap-example');
  await expect(overlapCases).toHaveCount(2);
  await expect(updatedDialog.locator('.mouse-overlap-legend-item')).toHaveCount(
    2,
  );

  for (const mode of [
    'preserve',
    'truncate-earlier',
    'replace-existing',
  ] as const) {
    await overlap.selectOption(mode);
    for (const exampleId of ['back', 'front'] as const) {
      const example = updatedDialog.locator(
        `.mouse-overlap-example[data-example="${exampleId}"]`,
      );
      const beforeExisting = example.locator(
        '[data-phase="before"][data-role="existing"]',
      );
      const beforeEdited = example.locator(
        '[data-phase="before"][data-role="edited"]',
      );
      const afterExisting = example.locator(
        '[data-phase="after"][data-role="existing"]',
      );
      const afterEdited = example.locator(
        '[data-phase="after"][data-role="edited"]',
      );
      await expect(beforeExisting).toHaveCount(1);
      await expect(beforeEdited).toHaveCount(1);
      await expect(afterEdited).toHaveCount(1);
      await expect(afterExisting).toHaveCount(
        mode === 'replace-existing' ? 0 : 1,
      );

      const rect = async (note: import('@playwright/test').Locator) =>
        note.locator('rect').evaluate((shape) => ({
          x: Number(shape.getAttribute('x')),
          width: Number(shape.getAttribute('width')),
        }));
      const beforeEditedRect = await rect(beforeEdited);
      const afterEditedRect = await rect(afterEdited);
      if (mode === 'preserve') {
        expect(afterEditedRect.width).toBeCloseTo(beforeEditedRect.width, 10);
        expect(afterEditedRect.x - beforeEditedRect.x).toBeCloseTo(127, 10);
        const afterExistingRect = await rect(afterExisting);
        const beforeExistingRect = await rect(beforeExisting);
        expect(afterExistingRect.width).toBeCloseTo(
          beforeExistingRect.width,
          10,
        );
        expect(afterExistingRect.x - beforeExistingRect.x).toBeCloseTo(127, 10);
      } else if (mode === 'truncate-earlier') {
        const existingRect = await rect(afterExisting);
        if (exampleId === 'back')
          expect(existingRect.x + existingRect.width).toBeLessThanOrEqual(
            afterEditedRect.x,
          );
        else
          expect(afterEditedRect.x + afterEditedRect.width).toBeLessThanOrEqual(
            existingRect.x,
          );
      } else {
        expect(afterEditedRect.width).toBeCloseTo(beforeEditedRect.width, 10);
        expect(afterEditedRect.x - beforeEditedRect.x).toBeCloseTo(127, 10);
      }
    }
  }

  await overlap.selectOption('truncate-earlier');
  await page.setViewportSize({ width: 720, height: 900 });
  await expect
    .poll(() =>
      updatedDialog.evaluate(
        (element) => element.scrollWidth <= element.clientWidth,
      ),
    )
    .toBe(true);
  await updatedDialog
    .locator('.mouse-overlap-diagrams')
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: 'test-results/mouse-settings-diagrams-720.png',
  });
});

test('does not open during a pointer gesture', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  await expect(page.locator('.piano-row[data-midi="48"]')).toBeVisible();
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
  await dialog.getByRole('tab', { name: '編集動作' }).click();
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
  await restored.getByRole('tab', { name: '編集動作' }).click();
  await expect(
    restored.getByLabel('クリックの長さ', { exact: true }),
  ).toHaveValue(defaults.mouse.editing.clickLength.kind);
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
  await restored
    .getByLabel('ホイールのパン・音高の感度', { exact: true })
    .fill('2.25');
  await restored
    .getByLabel('ホイールのパン・音高の感度', { exact: true })
    .press('Enter');
  await restored
    .getByRole('button', { name: '感度と向きを既定に戻す' })
    .click();
  for (const [label, value] of [
    ['ホイールのパン・時間の感度', defaults.mouse.navigation.scroll.time.gain],
    ['ホイールのパン・音高の感度', defaults.mouse.navigation.scroll.pitch.gain],
    [
      'ホイールのパン・トネッツ横の感度',
      defaults.mouse.navigation.scroll.tonnetz.gain,
    ],
    ['ドラッグのパン・時間の感度', defaults.mouse.navigation.pan.time.gain],
    ['ドラッグのパン・音高の感度', defaults.mouse.navigation.pan.pitch.gain],
    [
      'ドラッグのパン・トネッツ横の感度',
      defaults.mouse.navigation.pan.tonnetz.gain,
    ],
    [
      'ホイールのズーム・時間の感度',
      defaults.mouse.navigation.wheelZoom.time.gain,
    ],
    [
      'ホイールのズーム・音高の感度',
      defaults.mouse.navigation.wheelZoom.pitch.gain,
    ],
    [
      'ドラッグのズーム・時間の感度',
      defaults.mouse.navigation.dragZoom.time.gain,
    ],
    [
      'ドラッグのズーム・音高の感度',
      defaults.mouse.navigation.dragZoom.pitch.gain,
    ],
  ] as const) {
    await expect(restored.getByLabel(label, { exact: true })).toHaveValue(
      String(value),
    );
  }
  await expect(
    restored.getByRole('button', { name: '感度と向きを既定に戻す' }),
  ).toBeDisabled();
});

test('restores automatic scrolling as one group and changes velocity child label', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  const velocityMode = dialog.getByLabel('新規入力のベロシティ', {
    exact: true,
  });
  await expect(dialog.getByText('値', { exact: true })).toBeVisible();
  await velocityMode.selectOption('remember');
  await expect(
    dialog.getByText('記憶がないときの値', { exact: true }),
  ).toBeVisible();

  await dialog.getByRole('tab', { name: '視点操作' }).click();
  const autoScrollSection = dialog.locator('.mouse-settings-section').nth(2);
  await expect(
    autoScrollSection.locator('.mouse-setting-label').first(),
  ).toHaveText('対象');
  await expect(
    autoScrollSection.locator('.mouse-setting-row--child'),
  ).toHaveCount(0);
  const restore = dialog.getByRole('button', {
    name: '自動スクロールを既定に戻す',
  });
  expect(
    await autoScrollSection
      .locator('.mouse-settings-rows')
      .evaluate((rows) =>
        rows.lastElementChild?.classList.contains('mouse-setting-reset'),
      ),
  ).toBe(true);
  await expect(restore).toBeDisabled();
  const targets = [
    'ノートの移動',
    'ノートのリサイズ',
    '矩形選択',
    '時間範囲選択',
    'ノートの直接入力',
  ] as const;
  for (const target of targets) {
    const checkbox = dialog.getByLabel(target, { exact: true });
    if (await checkbox.isChecked()) await checkbox.uncheck();
    else await checkbox.check();
  }
  const margin = dialog.getByLabel('端の幅 (px)', { exact: true });
  const speed = dialog.getByLabel('最大速度 (px/フレーム)', { exact: true });
  const defaultsAutoScroll = defaults.mouse.navigation.autoScroll;
  await margin.fill(String(defaultsAutoScroll.marginPx + 1));
  await margin.press('Enter');
  await speed.fill(String(defaultsAutoScroll.maxSpeedPxPerFrame + 1));
  await speed.press('Enter');
  await expect(restore).toBeEnabled();
  await restore.click();
  for (const [target, key] of [
    ['ノートの移動', 'move'],
    ['ノートのリサイズ', 'resize'],
    ['矩形選択', 'marquee'],
    ['時間範囲選択', 'timeRange'],
    ['ノートの直接入力', 'input'],
  ] as const) {
    await expect(dialog.getByLabel(target, { exact: true })).toHaveJSProperty(
      'checked',
      defaultsAutoScroll[key],
    );
  }
  await expect(margin).toHaveValue(String(defaultsAutoScroll.marginPx));
  await expect(speed).toHaveValue(
    String(defaultsAutoScroll.maxSpeedPxPerFrame),
  );
  await expect(restore).toBeDisabled();
  await expect(
    dialog.getByRole('button', { name: '端の幅 (px)を既定に戻す' }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole('button', {
      name: '最大速度 (px/フレーム)を既定に戻す',
    }),
  ).toHaveCount(0);
});

test('restores all mouse settings only after confirmation and keeps the keymap', async ({
  page,
}) => {
  const customMouse: MousePreferences = {
    ...defaults.mouse,
    editing: {
      ...defaults.mouse.editing,
      inputPitch: 'end',
      clickLength: {
        kind: 'fixed',
        beats: { numerator: 3, denominator: 7 },
      },
    },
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
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  await expect(
    dialog.getByLabel('直接入力の音高', { exact: true }),
  ).toHaveValue('end');
  await expect(dialog.getByLabel('固定音価の分子')).toHaveValue('3');
  await expect(dialog.getByLabel('固定音価の分母')).toHaveValue('7');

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
  await expect(dialog.getByLabel('固定音価の分子')).toHaveValue('3');
  await expect(dialog.getByLabel('固定音価の分母')).toHaveValue('7');
  await expect(restore).toBeFocused();

  await restore.click();
  await page
    .getByRole('dialog', { name: 'マウス操作をすべて既定に戻しますか？' })
    .getByRole('button', { name: 'すべて既定に戻す' })
    .click();
  await expect(
    dialog.getByLabel('直接入力の音高', { exact: true }),
  ).toHaveValue(defaults.mouse.editing.inputPitch);
  const clickLength = dialog.getByLabel('クリックの長さ', { exact: true });
  await expect(clickLength).toHaveValue('grid');
  await clickLength.selectOption('fixed');
  await expect(dialog.getByLabel('固定音価の分子')).toHaveValue('1');
  await expect(dialog.getByLabel('固定音価の分母')).toHaveValue('4');
  await clickLength.selectOption('remember');
  await expect(
    dialog.getByLabel('長さを覚える操作', { exact: true }),
  ).toHaveValue('input');
  await expect(restore).toBeFocused();
  await page.reload();
  await page.getByTestId('keymap-open').click();
  await expect(
    page
      .getByRole('dialog', { name: 'キーマップ設定' })
      .locator('[data-command="toggle-snap"] kbd'),
  ).toHaveText('Z');
});

test('fits both pages at 1280px, 720px, and 480px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  const editingPanel = dialog.getByRole('tabpanel');
  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('fixed');
  await dialog
    .getByLabel('新規入力のベロシティ', { exact: true })
    .selectOption('remember');
  await expect(
    dialog
      .locator('.mouse-setting-row--child .mouse-setting-label')
      .filter({ hasText: '固定音価' }),
  ).toHaveText('固定音価');
  await expect(
    dialog.getByText('記憶がないときの値', { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', {
      name: '直接入力の音高を既定に戻す',
    }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole('button', { name: '左端のリサイズを既定に戻す' }),
  ).toHaveCount(0);

  const editingGeometry = await editingPanel
    .locator('.mouse-setting-row')
    .evaluateAll((rows) =>
      rows.map((row) => ({
        labelLeft:
          row.querySelector('.mouse-setting-label')?.getBoundingClientRect()
            .left ?? Number.NaN,
        controlLeft:
          row.querySelector('.mouse-setting-control')?.getBoundingClientRect()
            .left ?? Number.NaN,
      })),
    );
  expect(editingGeometry.length).toBeGreaterThan(10);
  const firstLabelLeft = editingGeometry[0]?.labelLeft;
  const firstControlLeft = editingGeometry[0]?.controlLeft;
  expect(firstLabelLeft).toBeDefined();
  expect(firstControlLeft).toBeDefined();
  for (const row of editingGeometry) {
    expect(row.labelLeft).toBeCloseTo(firstLabelLeft ?? Number.NaN, 0);
    expect(row.controlLeft).toBeCloseTo(firstControlLeft ?? Number.NaN, 0);
  }

  const fixedGroup = editingPanel.locator('.mouse-setting-group').first();
  const fixedRows = fixedGroup.locator('.mouse-setting-row');
  const fixedLayout = await fixedGroup.evaluate((group) => {
    const parent = group.querySelector('.mouse-setting-row');
    const child = group.querySelector('.mouse-setting-row--child');
    const sibling = group.nextElementSibling;
    if (!parent || !child || !sibling) return null;
    const textRect = (element: Element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect();
    };
    const parentLabel = textRect(parent.querySelector('.mouse-setting-label')!);
    const childLabel = textRect(child.querySelector('.mouse-setting-label')!);
    const parentControl = parent
      .querySelector('.mouse-setting-control')!
      .getBoundingClientRect();
    const childControl = child
      .querySelector('.mouse-setting-control')!
      .getBoundingClientRect();
    const parentRect = parent.getBoundingClientRect();
    const childRect = child.getBoundingClientRect();
    const siblingRect = sibling.getBoundingClientRect();
    return {
      labelIndent: childLabel.left - parentLabel.left,
      controlOffset: childControl.left - parentControl.left,
      parentChildGap: childRect.top - parentRect.bottom,
      groupSiblingGap: siblingRect.top - group.getBoundingClientRect().bottom,
      borderWidth: getComputedStyle(child).borderWidth,
    };
  });
  expect(await fixedRows.count()).toBe(2);
  expect(fixedLayout).not.toBeNull();
  expect(fixedLayout?.labelIndent).toBeGreaterThanOrEqual(24);
  expect(fixedLayout?.controlOffset).toBeCloseTo(0, 0);
  expect(fixedLayout?.parentChildGap).toBeLessThan(
    fixedLayout?.groupSiblingGap ?? 0,
  );
  expect(fixedLayout?.borderWidth).toBe('0px');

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
    path: 'test-results/mouse-editing-1280.png',
  });
  await dialog.getByRole('tab', { name: '視点操作' }).click();
  const navigationPanel = dialog.getByRole('tabpanel');
  const axisRows = navigationPanel.locator('.mouse-axis-table tbody tr');
  const axisTable = navigationPanel.locator('.mouse-axis-table');
  await expect(axisRows).toHaveCount(4);
  const tableWidth = await axisTable.evaluate(
    (table) => table.getBoundingClientRect().width,
  );
  const contentWidth = await dialog
    .locator('.mouse-settings-content')
    .evaluate((element) => element.clientWidth);
  expect(tableWidth).toBeLessThan(contentWidth * 0.75);
  const axisColumns = await axisRows.evaluateAll((rows) =>
    rows.map((row) =>
      Array.from(row.querySelectorAll('th, td')).map(
        (cell) => cell.getBoundingClientRect().left,
      ),
    ),
  );
  const firstAxisRow = axisColumns[0];
  expect(firstAxisRow).toBeDefined();
  for (const row of axisColumns) {
    expect(row.length).toBe(4);
    expect(row[1]).toBeCloseTo(firstAxisRow?.[1] ?? Number.NaN, 0);
    expect(row[2]).toBeCloseTo(firstAxisRow?.[2] ?? Number.NaN, 0);
    expect(row[3]).toBeCloseTo(firstAxisRow?.[3] ?? Number.NaN, 0);
  }
  await expect(
    axisRows.nth(2).locator('td').nth(2).locator('input'),
  ).toHaveCount(0);
  await expect(
    axisRows.nth(3).locator('td').nth(2).locator('input'),
  ).toHaveCount(0);
  await expect(dialog.locator('.mouse-settings-header')).toBeInViewport();
  await page.screenshot({
    path: 'test-results/mouse-navigation-1280.png',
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
  const navigationGeometryAt720 = await navigationPanel
    .locator('.mouse-setting-row')
    .evaluateAll((rows) =>
      rows.map((row) => ({
        labelLeft:
          row.querySelector('.mouse-setting-label')?.getBoundingClientRect()
            .left ?? Number.NaN,
        controlLeft:
          row.querySelector('.mouse-setting-control')?.getBoundingClientRect()
            .left ?? Number.NaN,
      })),
    );
  const navigationControlLeftAt720 = navigationGeometryAt720[0]?.controlLeft;
  expect(navigationControlLeftAt720).toBeDefined();
  for (const row of navigationGeometryAt720) {
    expect(row.controlLeft).toBeCloseTo(
      navigationControlLeftAt720 ?? Number.NaN,
      0,
    );
    expect(row.controlLeft - row.labelLeft).toBeGreaterThan(200);
  }
  const tableWidthAt720 = await axisTable.evaluate(
    (table) => table.getBoundingClientRect().width,
  );
  const sensitivityControlLeftAt720 = await axisTable
    .locator('tbody tr:first-child input[type="number"]')
    .first()
    .evaluate((field) => field.getBoundingClientRect().left);
  const settingControlLeftAt720 = await navigationPanel
    .locator('.mouse-setting-row .mouse-setting-control')
    .first()
    .evaluate((control) => control.getBoundingClientRect().left);
  expect(sensitivityControlLeftAt720).toBeCloseTo(settingControlLeftAt720, 0);
  const contentWidthAt720 = await dialog
    .locator('.mouse-settings-content')
    .evaluate((element) => element.clientWidth);
  expect(tableWidthAt720).toBeLessThan(contentWidthAt720);
  expect(
    await axisTable.evaluate((table) => table.scrollWidth <= table.clientWidth),
  ).toBe(true);
  await page.screenshot({
    path: 'test-results/mouse-navigation-720.png',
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
  const editingGeometryAt720 = await dialog
    .getByRole('tabpanel')
    .locator('.mouse-setting-row')
    .evaluateAll((rows) =>
      rows.map((row) => ({
        labelLeft:
          row.querySelector('.mouse-setting-label')?.getBoundingClientRect()
            .left ?? Number.NaN,
        controlLeft:
          row.querySelector('.mouse-setting-control')?.getBoundingClientRect()
            .left ?? Number.NaN,
      })),
    );
  const editingControlLeftAt720 = editingGeometryAt720[0]?.controlLeft;
  expect(editingControlLeftAt720).toBeDefined();
  for (const row of editingGeometryAt720) {
    expect(row.controlLeft).toBeCloseTo(
      editingControlLeftAt720 ?? Number.NaN,
      0,
    );
    expect(row.controlLeft - row.labelLeft).toBeGreaterThan(200);
  }
  const fixedLayoutAt720 = await dialog
    .getByRole('tabpanel')
    .locator('.mouse-setting-group')
    .first()
    .evaluate((group) => {
      const parent = group.querySelector('.mouse-setting-row');
      const child = group.querySelector('.mouse-setting-row--child');
      if (!parent || !child) return null;
      const textRect = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect();
      };
      return {
        labelIndent:
          textRect(child.querySelector('.mouse-setting-label')!).left -
          textRect(parent.querySelector('.mouse-setting-label')!).left,
        controlOffset:
          child.querySelector('.mouse-setting-control')!.getBoundingClientRect()
            .left -
          parent
            .querySelector('.mouse-setting-control')!
            .getBoundingClientRect().left,
      };
    });
  expect(fixedLayoutAt720?.labelIndent).toBeGreaterThanOrEqual(24);
  expect(fixedLayoutAt720?.controlOffset).toBeCloseTo(0, 0);
  await page.screenshot({
    path: 'test-results/mouse-editing-720.png',
  });

  await page.setViewportSize({ width: 480, height: 900 });
  await dialog.evaluate((element) => {
    element.scrollTop = 0;
    const content = element.querySelector('.mouse-settings-content');
    if (content) content.scrollTop = 0;
  });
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
  const stackedRows = await dialog
    .getByRole('tabpanel')
    .locator('.mouse-setting-row')
    .evaluateAll((rows) =>
      rows.map((row) => {
        const label = row.querySelector('.mouse-setting-label')!;
        const range = document.createRange();
        range.selectNodeContents(label);
        return {
          labelBottom: range.getBoundingClientRect().bottom,
          controlTop: row
            .querySelector('.mouse-setting-control')!
            .getBoundingClientRect().top,
        };
      }),
    );
  expect(stackedRows.length).toBeGreaterThan(10);
  for (const row of stackedRows)
    expect(row.controlTop).toBeGreaterThan(row.labelBottom);

  await dialog.getByRole('tab', { name: '視点操作' }).click();
  await dialog.evaluate((element) => {
    element.scrollTop = 0;
    const content = element.querySelector('.mouse-settings-content');
    if (content) content.scrollTop = 0;
  });
  await expect
    .poll(() =>
      dialog
        .locator('.mouse-settings-content')
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  expect(
    await axisTable.evaluate((table) => table.scrollWidth <= table.clientWidth),
  ).toBe(true);
});

test('keeps mouse settings text at least 12px and fits the assignment page', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const tableButton = dialog
    .locator('.mouse-binding-table .mouse-binding-row-actions button')
    .first();
  const pressButtons = dialog.locator('.mouse-binding-press-group button');
  const buttonSize = async (button: Locator) =>
    button.evaluate((element) => {
      const style = getComputedStyle(element);
      const bounds = element.getBoundingClientRect();
      return {
        fontSize: style.fontSize,
        padding: style.padding,
        width: bounds.width,
        height: bounds.height,
      };
    });
  await expect(pressButtons).toHaveCount(3);
  const tableButtonSize = await buttonSize(tableButton);
  for (const pressButton of await pressButtons.all())
    expect(await buttonSize(pressButton)).toEqual(tableButtonSize);

  const expectBindingCellsFit = async () => {
    const overflowingCells = await dialog
      .locator('.mouse-binding-table')
      .evaluateAll((tables) =>
        tables.flatMap((table) =>
          Array.from(
            table.querySelectorAll<HTMLElement>(
              'th[scope="rowgroup"], .mouse-binding-input-cell',
            ),
          )
            .filter((cell) => cell.scrollWidth > cell.clientWidth)
            .map((cell) => ({
              className: cell.getAttribute('class') ?? '',
              text: cell.textContent?.trim() ?? '',
              scrollWidth: cell.scrollWidth,
              clientWidth: cell.clientWidth,
            })),
        ),
      );
    expect(overflowingCells).toEqual([]);
  };

  const expectReadableText = async (container: Locator) => {
    const smallText = await container.evaluate((element) =>
      Array.from(element.querySelectorAll('*'))
        .filter((descendant) => {
          const style = getComputedStyle(descendant);
          const bounds = descendant.getBoundingClientRect();
          return (
            descendant.textContent?.trim() !== '' &&
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            bounds.width > 0 &&
            bounds.height > 0 &&
            !descendant.closest('.visually-hidden')
          );
        })
        .map((descendant) => ({
          element: descendant.tagName.toLowerCase(),
          className:
            typeof descendant.className === 'string'
              ? descendant.className
              : (descendant.getAttribute('class') ?? ''),
          text: descendant.textContent?.trim().slice(0, 48) ?? '',
          fontSize: Number.parseFloat(getComputedStyle(descendant).fontSize),
        }))
        .filter(({ fontSize }) => fontSize < 12),
    );
    expect(smallText).toEqual([]);
  };

  await expectReadableText(dialog);
  await expectBindingCellsFit();
  for (const width of [720, 480]) {
    await page.setViewportSize({ width, height: 900 });
    await expectBindingCellsFit();
    await expect
      .poll(() =>
        dialog.evaluate(
          (element) => element.scrollWidth <= element.clientWidth,
        ),
      )
      .toBe(true);
    await expect
      .poll(() =>
        dialog
          .locator('.mouse-settings-content')
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
      )
      .toBe(true);
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  for (const tab of ['編集動作', '視点操作']) {
    await dialog.getByRole('tab', { name: tab }).click();
    await expectReadableText(dialog);
  }

  await dialog.getByRole('tab', { name: '割当' }).click();
  await dialog
    .getByRole('button', { name: 'ノート入力の左クリックを編集' })
    .click();
  await expectReadableText(page.getByRole('dialog', { name: 'ノート入力' }));
});

test('shows, edits, and adds exact start bindings', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const surface = dialog.getByRole('table', { name: SURFACE_TABLE });
  await expect(
    surface.getByRole('button', {
      name: 'ノート削除の左ダブルクリック（完全一致）を編集',
    }),
  ).toBeVisible();
  await expect(
    surface.getByRole('button', {
      name: '左端リサイズの左ドラッグ（完全一致）を編集',
    }),
  ).toBeVisible();
  await expect(
    surface.getByRole('button', {
      name: '右端リサイズの左ドラッグ（完全一致）を編集',
    }),
  ).toBeVisible();

  await surface
    .getByRole('button', {
      name: 'ノート削除の左ダブルクリック（完全一致）を編集',
    })
    .click();
  const editor = page.getByRole('dialog', { name: 'ノート削除' });
  const exact = editor.getByRole('checkbox', { name: '完全一致' });
  await expect(exact).toBeChecked();
  await expect(editor.locator('#mouse-binding-exact-description')).toHaveText(
    '割当に含まれないキーを押していると働きません。この操作の補助割当のキーは使えます。',
  );
  await expect(exact).toHaveAttribute(
    'aria-describedby',
    'mouse-binding-exact-description',
  );
  await editor.screenshot({ path: 'test-results/mouse-dialog.png' });
  const inputField = editor.locator('.mouse-binding-input-field');
  const inputFieldBounds = await inputField.boundingBox();
  const exactBounds = await exact.boundingBox();
  const exactFieldBounds = await editor
    .locator('.mouse-binding-exact-field')
    .boundingBox();
  const inputHeight = await inputField
    .getByRole('group', { name: '入力', exact: true })
    .evaluate((element) => element.getBoundingClientRect().height);
  const formGap = await editor
    .locator('.mouse-binding-form')
    .evaluate((form) => Number.parseFloat(getComputedStyle(form).rowGap));
  if (
    inputFieldBounds === null ||
    exactBounds === null ||
    exactFieldBounds === null
  )
    throw new Error('完全一致欄の位置を取得できません。');
  expect(inputHeight).toBe(31);
  await expect(editor.getByLabel('ボタン', { exact: true })).toHaveCount(0);
  await expect(editor.getByRole('button', { name: 'キーを外す' })).toHaveCount(
    0,
  );
  expect(exactBounds.x).toBe(inputFieldBounds.x);
  expect(
    exactFieldBounds.y - (inputFieldBounds.y + inputFieldBounds.height),
  ).toBeCloseTo(formGap, 0);

  await exact.uncheck();
  await expect(exact).not.toBeChecked();
  await expect(
    editor
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('左ダブルクリック');
  await expect(
    editor.getByRole('button', { name: '変更', exact: true }),
  ).toBeEnabled();
  await editor.getByRole('button', { name: '変更', exact: true }).click();

  await expect(
    surface.getByRole('button', {
      name: 'ノート削除の左ダブルクリックを編集',
    }),
  ).toBeVisible();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      const binding = stored?.mouse?.bindings.find(
        (candidate: PointerBinding) =>
          candidate.contexts.includes('note-body') &&
          candidate.trigger.kind === 'double-click' &&
          candidate.trigger.button === 'left' &&
          candidate.action.kind === 'delete-note',
      );
      return binding ? Object.hasOwn(binding, 'exact') : null;
    })
    .toBe(false);

  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  const add = page.getByRole('dialog', { name: '操作を追加' });
  await add.getByLabel('操作').selectOption({ label: 'ノート入力' });
  const addExact = add.getByRole('checkbox', { name: '完全一致' });
  await expect(addExact).not.toBeChecked();
  await addExact.check();
  await add.getByRole('checkbox', { name: 'ピアノロールの空白' }).check();
  await captureInputButton(page, add, 'left');
  await expect(
    add
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('左クリック（完全一致）');
  await add.getByRole('button', { name: '追加', exact: true }).click();
  await expect(
    surface.getByRole('button', {
      name: 'ノート入力の左クリック（完全一致）を編集',
    }),
  ).toBeVisible();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.some(
        (candidate: PointerBinding) =>
          candidate.contexts.length === 1 &&
          candidate.contexts[0] === 'roll-empty' &&
          candidate.trigger.kind === 'click' &&
          candidate.trigger.button === 'left' &&
          candidate.action.kind === 'input-note' &&
          candidate.exact === true,
      );
    })
    .toBe(true);
});

test('integrates only rows with the same exact setting', async ({ page }) => {
  const bindings = defaults.mouse.bindings.filter(
    (binding) =>
      binding.action.kind !== 'input-note' || binding.trigger.kind !== 'click',
  );
  const inputClick: PointerBinding = {
    contexts: ['roll-empty'],
    trigger: { kind: 'click', button: 'left' },
    modifiers: [],
    action: { kind: 'input-note' },
  };
  await installSettings(page, {
    ...defaults.mouse,
    bindings: [
      ...bindings,
      inputClick,
      { ...inputClick, exact: true },
      { ...inputClick, exact: true },
    ],
  });
  await page.goto('/');
  await expectSavedMousePreferencesAccepted(page);
  await page.getByTestId('mouse-settings-open').click();
  const surface = page
    .getByRole('dialog', { name: 'マウス操作' })
    .getByRole('table', { name: SURFACE_TABLE });
  await expect(
    surface.getByRole('button', {
      name: 'ノート入力の左クリックを上の行と統合',
    }),
  ).toHaveCount(0);
  await expect(
    surface.getByRole('button', {
      name: 'ノート入力の左クリック（完全一致）を上の行と統合',
    }),
  ).toHaveCount(1);
});

test('updates the duplicate notice when only exact changes', async ({
  page,
}) => {
  const bindings = defaults.mouse.bindings.filter(
    (binding) =>
      binding.action.kind !== 'input-note' || binding.trigger.kind !== 'click',
  );
  const inputClick: PointerBinding = {
    contexts: ['roll-empty'],
    trigger: { kind: 'click', button: 'left' },
    modifiers: [],
    action: { kind: 'input-note' },
  };
  await installSettings(page, {
    ...defaults.mouse,
    bindings: [...bindings, inputClick, { ...inputClick, exact: true }],
  });
  await page.goto('/');
  await expectSavedMousePreferencesAccepted(page);
  await page.getByTestId('mouse-settings-open').click();
  const surface = page
    .getByRole('dialog', { name: 'マウス操作' })
    .getByRole('table', { name: SURFACE_TABLE });
  await surface
    .getByRole('button', {
      name: 'ノート入力の左クリック（完全一致）を編集',
    })
    .click();
  const editor = page.getByRole('dialog', { name: 'ノート入力' });
  const exact = editor.getByRole('checkbox', { name: '完全一致' });
  const duplicate = editor.getByText(
    '同じ入力と操作の行がほかにあります。別の行として保存します。',
    { exact: true },
  );
  await expect(exact).toBeChecked();
  await expect(duplicate).toHaveCount(0);
  await exact.uncheck();
  await expect(duplicate).toBeVisible();
  await expect(
    editor
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('左クリック');
  await expect(
    editor.getByRole('button', { name: '変更', exact: true }),
  ).toBeEnabled();
  await exact.check();
  await expect(duplicate).toHaveCount(0);
  await editor.getByRole('button', { name: 'キャンセル' }).click();
});

test('lists start bindings by operation and edits their input and places together', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const surface = dialog.getByRole('table', { name: SURFACE_TABLE });
  const tracks = dialog.getByRole('table', { name: 'トラック一覧の開始割当' });
  await expect(
    dialog.getByRole('table', { name: '編集面の開始割当' }),
  ).toHaveCount(0);
  const inputNote = surface.locator('tbody').filter({ hasText: 'ノート入力' });
  await expect(inputNote.locator('tr')).toHaveCount(2);
  await expect(inputNote.locator('tr').nth(0)).toContainText('左クリック');
  await expect(inputNote.locator('tr').nth(1)).toContainText('左ドラッグ');
  await expect(surface).not.toContainText('編集対象トラックを選択');
  await expect(tracks.locator('tbody tr')).toHaveCount(7);
  await expect(
    dialog.locator('.mouse-binding-table input[type="checkbox"]'),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole('button', { name: '開始割当を既定に戻す' }),
  ).toBeDisabled();
  await dialog.screenshot({
    path: 'test-results/assignment-page-top-1280.png',
  });
  await inputNote
    .getByRole('button', { name: 'ノート入力の入力を追加' })
    .click();
  const inputNoteAdd = page.getByRole('dialog', { name: 'ノート入力' });
  await expect(
    inputNoteAdd.locator('.mouse-binding-table--selector input:checked'),
  ).toHaveCount(0);
  await expect(
    inputNoteAdd.getByRole('button', { name: '追加', exact: true }),
  ).toBeDisabled();
  await inputNoteAdd.getByRole('button', { name: 'キャンセル' }).click();
  const editLeft = inputNote.getByRole('button', {
    name: 'ノート入力の左クリックを編集',
  });
  await editLeft.click();
  const editor = page.getByRole('dialog', { name: 'ノート入力' });
  const replacementOrder = await editor
    .locator('.mouse-binding-form')
    .evaluate((form) => {
      const children = Array.from(form.children);
      const input = form
        .querySelector('.mouse-binding-choice-fieldset')
        ?.closest('.mouse-setting-row');
      const exact = form
        .querySelector('.mouse-binding-exact-field')
        ?.closest('.mouse-setting-row');
      const places = form.querySelector('.mouse-binding-selector-tables');
      if (!input || !exact || !places)
        throw new Error('編集フォームの欄を取得できません。');
      return [input, exact, places].map((element) => children.indexOf(element));
    });
  expect(replacementOrder.every((index) => index >= 0)).toBe(true);
  expect(replacementOrder[0]).toBeLessThan(replacementOrder[1]!);
  expect(replacementOrder[1]).toBeLessThan(replacementOrder[2]!);
  const selectionTable = editor.getByRole('table', {
    name: SURFACE_TABLE,
  });
  await expect(
    selectionTable.locator('tbody[data-action="original"] th[scope="row"]'),
  ).toHaveText('元');
  await expect(
    selectionTable.locator(
      'tbody[data-action="original"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('左クリック');
  await expect(
    selectionTable.locator('tbody[data-action="candidate"] th[scope="row"]'),
  ).toHaveText('変更後');
  await expect(
    selectionTable.locator(
      'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('左クリック');
  await expect(
    selectionTable.locator(
      'tbody[data-action="original"] td[data-context="roll-empty"]',
    ),
  ).toHaveAttribute('data-state', 'used');
  await expect(
    selectionTable.locator(
      'tbody[data-action="candidate"] td[data-context="roll-empty"]',
    ),
  ).toHaveAttribute('data-state', 'used');
  await expect(
    selectionTable.locator(
      'tbody[data-action="candidate"] td[data-context="time-axis"]',
    ),
  ).toHaveAttribute('data-state', 'unavailable');
  await expect(
    selectionTable.locator(
      'tbody[data-action="candidate"] td[data-context="time-axis"] input',
    ),
  ).toBeDisabled();
  await expect(editor.locator('.mouse-binding-original')).toHaveCount(0);
  await expect(editor.locator('.mouse-binding-candidate-row')).toHaveCount(0);
  await expect(
    editor.getByRole('checkbox', { name: 'ピアノロールの空白' }),
  ).toBeChecked();
  await expect(
    editor.getByRole('checkbox', { name: 'トネッツのノード' }),
  ).toBeChecked();
  await expect(editor.getByLabel('操作')).toHaveCount(0);
  await expect(
    editor.getByRole('radio', { name: 'クリック', exact: true }),
  ).toBeChecked();
  await expect(
    editor.getByRole('group', { name: '入力', exact: true }),
  ).toHaveText('左ボタン');
  await choosePointerInput(editor, 'ダブルクリック');
  await captureInputButton(page, editor, 'middle', ['Alt']);
  await expect(
    selectionTable.locator('tbody[data-action="candidate"] th[scope="row"]'),
  ).toHaveText('変更後');
  await expect(
    selectionTable.locator(
      'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('Alt+中ダブルクリック');
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  const edited = dialog.getByRole('button', {
    name: 'ノート入力のAlt+中ダブルクリックを編集',
  });
  await expect(edited).toBeFocused();
  await expect(
    dialog.getByRole('button', { name: 'ノート入力の左ドラッグを削除' }),
  ).toBeVisible();
  await dialog
    .getByRole('button', {
      name: 'ノート入力のAlt+中ダブルクリックを削除',
    })
    .click();
  const move = dialog.getByRole('table', {
    name: 'ノートの操作の補助割当',
  });
  await move
    .getByRole('button', { name: '軸: 動きの大きい軸のShiftを編集' })
    .click();
  const replaceGesture = page.getByRole('dialog', {
    name: '軸: 動きの大きい軸',
  });
  await captureKeys(page, replaceGesture, ['Control']);
  await replaceGesture
    .getByRole('button', { name: '変更', exact: true })
    .click();
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('remember');
  await dialog.getByRole('tab', { name: '割当' }).click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return {
        modifier: stored?.mouse?.gestureModifiers.find(
          (binding: MousePreferences['gestureModifiers'][number]) =>
            binding.scopes.includes('move') &&
            binding.effect.kind === 'axis' &&
            binding.effect.value === 'dominant',
        )?.modifiers,
        clickLength: stored?.mouse?.editing?.clickLength,
      };
    })
    .toEqual({
      modifier: ['ctrl'],
      clickLength: { kind: 'remember', from: 'input' },
    });
  const beforeRestore = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  await dialog.getByRole('button', { name: '開始割当を既定に戻す' }).click();
  const restore = page.getByRole('dialog', { name: '開始割当を既定に戻す' });
  await expect(
    restore.getByRole('button', { name: 'キャンセル' }),
  ).toBeFocused();
  await expect(restore).toContainText(
    '場所と操作中の取消を含む、すべての開始割当を既定に戻します。補助割当・編集動作・視点操作は変わりません。',
  );
  await restore.getByRole('button', { name: 'キャンセル' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(beforeRestore);
  await expect(
    dialog.getByRole('button', { name: '開始割当を既定に戻す' }),
  ).toBeEnabled();
  await dialog.getByRole('button', { name: '開始割当を既定に戻す' }).click();
  await page
    .getByRole('dialog', { name: '開始割当を既定に戻す' })
    .getByRole('button', { name: '戻す' })
    .click();

  await expect(
    dialog.getByRole('button', { name: '開始割当を既定に戻す' }),
  ).toBeDisabled();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return {
        bindings: stored?.mouse?.bindings,
        modifier: stored?.mouse?.gestureModifiers.find(
          (binding: MousePreferences['gestureModifiers'][number]) =>
            binding.scopes.includes('move') &&
            binding.effect.kind === 'axis' &&
            binding.effect.value === 'dominant',
        )?.modifiers,
        clickLength: stored?.mouse?.editing?.clickLength,
      };
    })
    .toEqual({
      bindings: defaults.mouse.bindings,
      modifier: ['ctrl'],
      clickLength: { kind: 'remember', from: 'input' },
    });
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
  );
  const expectedGestureModifiers = defaults.mouse.gestureModifiers.map(
    (binding) =>
      binding.scopes.includes('move') &&
      binding.effect.kind === 'axis' &&
      binding.effect.value === 'dominant'
        ? { ...binding, modifiers: ['ctrl'] as const }
        : binding,
  );
  expect(stored.mouse.gestureModifiers).toHaveLength(
    expectedGestureModifiers.length,
  );
  for (const expected of expectedGestureModifiers)
    expect(stored.mouse.gestureModifiers).toContainEqual(expected);
});

test('closes unchanged duplicate additions and replacements without saving', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  const add = dialog.getByRole('button', {
    name: 'ノート入力の入力を追加',
  });
  await add.click();
  let candidate = page.getByRole('dialog', { name: 'ノート入力' });
  await expect(
    candidate.getByRole('group', { name: '入力', exact: true }),
  ).toHaveText('ここでボタンを押してください');
  await expect(
    candidate.getByText(
      '同じ入力と操作の行がほかにあります。別の行として保存します。',
      { exact: true },
    ),
  ).toHaveCount(0);
  await captureInputButton(page, candidate, 'left');
  await candidate.getByRole('checkbox', { name: 'ピアノロールの空白' }).check();
  await candidate.getByRole('checkbox', { name: '鍵盤' }).check();
  await candidate.getByRole('checkbox', { name: 'トネッツのノード' }).check();
  await expect(
    candidate
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('左クリック');
  const addConfirm = candidate.getByRole('button', {
    name: '追加',
    exact: true,
  });
  await expect(addConfirm).toBeEnabled();
  await addConfirm.click();
  await expect(candidate).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(initial);

  const edit = dialog.getByRole('button', {
    name: 'ノート入力の左クリックを編集',
  });
  await edit.click();
  candidate = page.getByRole('dialog', { name: 'ノート入力' });
  await expect(
    candidate
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('左クリック');
  const editConfirm = candidate.getByRole('button', {
    name: '変更',
    exact: true,
  });
  await expect(editConfirm).toBeEnabled();
  await editConfirm.click();
  await expect(candidate).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(initial);
});

test('keeps selected places while an input change has no allowed places', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  const candidate = page.getByRole('dialog', { name: '操作を追加' });
  const action = candidate.getByLabel('操作');
  await action.selectOption({ label: 'ノート入力' });
  const rollEmpty = candidate.getByRole('checkbox', {
    name: 'ピアノロールの空白',
    exact: true,
  });
  await rollEmpty.check();
  await action.selectOption({ label: '矩形選択' });
  await expect(
    candidate.getByRole('group', { name: '入力の種類' }),
  ).toHaveCount(0);
  await expect(rollEmpty).toBeChecked();
  await expect(
    candidate.getByRole('button', { name: '追加', exact: true }),
  ).toBeDisabled();
  await candidate.getByRole('button', { name: 'キャンセル' }).click();
});

test('lists allowed pointer inputs as ordered radio choices', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const add = dialog.getByRole('button', {
    name: '開始割当に操作を追加',
  });
  await add.click();
  const candidate = page.getByRole('dialog', { name: '操作を追加' });
  const action = candidate.getByLabel('操作');
  await expect(action).toHaveValue('');
  const inputType = candidate.getByRole('group', { name: '入力の種類' });
  await expect(inputType).toHaveCount(0);

  const choices = inputType.locator('label');
  await action.selectOption({ label: 'ノート入力' });
  await expect(choices).toHaveText(['クリック', 'ダブルクリック', 'ドラッグ']);
  await expect(
    candidate.locator(
      '.mouse-binding-form > .mouse-setting-row .mouse-setting-label',
    ),
  ).toHaveText(['操作', '入力の種類', '入力', '完全一致']);
  const addFormOrder = await candidate
    .locator('.mouse-binding-form')
    .evaluate((form) => {
      const children = Array.from(form.children);
      const operation = form
        .querySelector('[aria-label="操作"]')
        ?.closest('.mouse-setting-row');
      const inputType = form
        .querySelector('.mouse-binding-choice-fieldset')
        ?.closest('.mouse-setting-row');
      const places = form.querySelector('.mouse-binding-selector-tables');
      if (!operation || !inputType || !places)
        throw new Error('追加フォームの欄を取得できません。');
      return [operation, inputType, places].map((element) =>
        children.indexOf(element),
      );
    });
  expect(addFormOrder.every((index) => index >= 0)).toBe(true);
  expect(addFormOrder[0]).toBeLessThan(addFormOrder[1]!);
  expect(addFormOrder[1]).toBeLessThan(addFormOrder[2]!);

  await action.selectOption({ label: 'パン（時間）' });
  await expect(choices).toHaveText([
    'ドラッグ',
    'ホイール縦',
    'ホイール横',
    'ホイール縦か横',
  ]);
  await action.selectOption({ label: 'パン（時間と音高）' });
  await expect(choices).toHaveText(['ドラッグ', 'ホイール縦横']);
  await action.selectOption({ label: 'ズーム（時間）' });
  await expect(choices).toHaveText([
    'ドラッグ（横）',
    'ドラッグ（縦）',
    'ホイール縦',
    'ホイール横',
    'ホイール縦か横',
  ]);
  await action.selectOption({ label: 'ベロシティを変更' });
  await expect(choices).toHaveText([
    'ホイール縦',
    'ホイール横',
    'ホイール縦か横',
  ]);
  await action.selectOption({ label: '元に戻す' });
  await expect(choices).toHaveText(['クリック', 'ダブルクリック']);
  await action.selectOption({ label: 'ノート移動' });
  await expect(inputType).toHaveCount(0);
  await action.selectOption({ label: 'メニュー' });
  await expect(inputType).toHaveCount(0);

  await action.selectOption({ label: '矩形選択' });
  await expect(inputType).toHaveCount(0);
  await expect(
    candidate.getByRole('checkbox', { name: 'ピアノロールの空白' }),
  ).not.toBeChecked();
  await expect(
    candidate.getByRole('checkbox', { name: 'ノート本体' }),
  ).not.toBeChecked();
  await expect(
    candidate.getByRole('checkbox', { name: 'ノートの左端' }),
  ).not.toBeChecked();
  await expect(
    candidate.getByRole('button', { name: '追加', exact: true }),
  ).toBeDisabled();
  await expect(
    candidate
      .getByRole('status')
      .filter({ hasText: '場所を1つ以上選んでください。' }),
  ).toBeVisible();
  await candidate.getByRole('checkbox', { name: 'ピアノロールの空白' }).check();
  await expect(
    candidate.getByRole('button', { name: '追加', exact: true }),
  ).toBeDisabled();
  await captureInputButton(page, candidate, 'left');
  const conflict = candidate.locator('.mouse-binding-conflict');
  await expect(conflict).toHaveCount(1);
  await expect(conflict.first()).toContainText('ノート入力');
  await expect(conflict.first()).toContainText('左ドラッグ');
  await expect(conflict.first()).toContainText('ピアノロールの空白');
  await expect(
    candidate.getByRole('button', { name: '追加', exact: true }),
  ).toHaveCount(0);
  await expect(
    candidate.getByRole('button', {
      name: '競合先を外して追加',
      exact: true,
    }),
  ).toBeEnabled();
  await candidate.getByRole('button', { name: 'キャンセル' }).click();

  await add.click();
  const commandCandidate = page.getByRole('dialog', { name: '操作を追加' });
  await commandCandidate.getByLabel('操作').selectOption({ label: '元に戻す' });
  await expect(
    commandCandidate
      .getByRole('group', { name: '入力の種類' })
      .locator('label'),
  ).toHaveText(['クリック', 'ダブルクリック']);
});

test('groups zoom inputs and replaces a drag direction within the operation', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  const bindings = withoutPointerContext(defaults.mouse.bindings, 'time-axis');
  bindings.push(
    {
      contexts: ['time-axis'],
      trigger: { kind: 'wheel', source: 'y' },
      modifiers: [],
      action: { kind: 'zoom', axis: 'time' },
    },
    {
      contexts: ['time-axis'],
      trigger: { kind: 'drag', button: 'middle' },
      modifiers: ['ctrl', 'alt'],
      action: { kind: 'zoom', axis: 'time', inputAxis: 'x' },
    },
  );
  expect(
    inspectMouseBindings(bindings, defaults.mouse.gestureModifiers).conflicts,
  ).toEqual([]);
  await installSettings(page, { ...defaults.mouse, bindings });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const zoom = dialog
    .getByRole('table', { name: SURFACE_TABLE })
    .locator('tbody')
    .filter({ has: page.getByText('ズーム（時間）', { exact: true }) });
  const zoomInputs = zoom.locator(
    'tr .mouse-binding-input-cell > span:first-child',
  );
  await expect(zoomInputs).toHaveText([
    'Ctrl+Alt+中ドラッグ（横）',
    'ホイール縦',
    'Ctrl+ホイール縦',
  ]);
  const replace = zoom.getByRole('button', {
    name: 'ズーム（時間）のCtrl+Alt+中ドラッグ（横）を編集',
  });
  await replace.click();
  const candidate = page.getByRole('dialog', { name: 'ズーム（時間）' });
  await expect(candidate.getByLabel('操作')).toHaveCount(0);
  const selectionTable = candidate.getByRole('table', {
    name: SURFACE_TABLE,
  });
  await expect(
    selectionTable.locator(
      'tbody[data-action="original"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('Ctrl+Alt+中ドラッグ（横）');
  await expect(candidate.locator('.mouse-binding-original')).toHaveCount(0);
  await expect(
    candidate.getByRole('radio', { name: 'ドラッグ（横）', exact: true }),
  ).toBeChecked();
  await candidate.screenshot({
    path: 'test-results/start-zoom-time-edit-1280.png',
  });
  await choosePointerInput(candidate, 'ドラッグ（縦）');
  await expect(
    selectionTable.locator(
      'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('Ctrl+Alt+中ドラッグ（縦）');
  await candidate.getByRole('button', { name: '変更', exact: true }).click();
  await expect(
    zoom.getByRole('button', {
      name: 'ズーム（時間）のCtrl+Alt+中ドラッグ（縦）を編集',
    }),
  ).toBeFocused();
  const updatedDragRow = zoom
    .locator('tr')
    .filter({ hasText: 'Ctrl+Alt+中ドラッグ（縦）' });
  await expect(
    updatedDragRow.locator('.mouse-binding-input-cell > span').first(),
  ).toHaveText('Ctrl+Alt+中ドラッグ（縦）');
  await expect(zoomInputs).toHaveText([
    'Ctrl+Alt+中ドラッグ（縦）',
    'ホイール縦',
    'Ctrl+ホイール縦',
  ]);
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings.filter((binding: PointerBinding) =>
        binding.contexts.includes('time-axis'),
      );
    })
    .toEqual([
      {
        contexts: ['time-axis'],
        trigger: { kind: 'wheel', source: 'y' },
        modifiers: [],
        action: { kind: 'zoom', axis: 'time' },
      },
      {
        contexts: ['time-axis'],
        trigger: { kind: 'drag', button: 'middle' },
        modifiers: ['ctrl', 'alt'],
        action: { kind: 'zoom', axis: 'time', inputAxis: 'y' },
      },
    ]);
});

test('adds Alt-right-drag time pan and uses it after reload', async ({
  page,
}) => {
  await page.goto('/');
  const opener = page.getByTestId('mouse-settings-open');
  await opener.click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const add = dialog.getByRole('button', {
    name: '開始割当に操作を追加',
  });
  await add.click();
  const candidate = page.getByRole('dialog', { name: '操作を追加' });
  await candidate.getByLabel('操作').selectOption({ label: 'パン（時間）' });
  await expect(
    candidate.getByRole('radio', { name: 'ドラッグ', exact: true }),
  ).toBeChecked();
  await captureInputButton(page, candidate, 'right', ['Alt']);
  await candidate.getByRole('checkbox', { name: 'ピアノロールの空白' }).check();
  await expect(
    candidate
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('Alt+右ドラッグ');
  await candidate.getByRole('button', { name: '追加', exact: true }).click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.contexts.includes('roll-empty') &&
          binding.trigger.kind === 'drag' &&
          binding.trigger.button === 'right' &&
          binding.modifiers.includes('alt') &&
          binding.action.kind === 'pan' &&
          binding.action.axis === 'time',
      );
    })
    .toBe(true);
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect(opener).toBeFocused();

  await page.reload();
  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  await expect(page.locator('.piano-row[data-midi="48"]')).toBeVisible();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの位置を取得できません。');
  const notePoint = { x: roll.x + 64, y: row.y + row.height / 2 };
  await page.mouse.click(notePoint.x, notePoint.y);
  const note = page.locator('.piano-note-shape').first();
  await expect(note).toBeVisible();
  const before = await note.boundingBox();
  if (before === null) throw new Error('ノートの位置を取得できません。');

  const panPoint = { x: roll.x + 420, y: row.y + row.height / 2 };
  await page.mouse.move(panPoint.x, panPoint.y);
  await page.keyboard.down('Alt');
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(panPoint.x - 40, panPoint.y, { steps: 3 });
  await page.mouse.up({ button: 'right' });
  await page.keyboard.up('Alt');

  await expect
    .poll(async () => {
      const after = await note.boundingBox();
      return after === null ? null : Math.abs(after.x - before.x);
    })
    .toBeCloseTo(40, 0);
});

test('previews conflicts and removes their opponents with a pointer candidate', async ({
  page,
}) => {
  await page.goto('/');
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const add = dialog.getByRole('button', {
    name: '開始割当に操作を追加',
  });
  const openCandidate = async () => {
    await add.click();
    const candidate = page.getByRole('dialog', { name: '操作を追加' });
    await candidate.getByLabel('操作').selectOption({ label: 'パン（時間）' });
    await captureInputButton(page, candidate, 'left', ['Control']);
    await candidate
      .getByRole('checkbox', { name: 'ピアノロールの空白' })
      .check();
    return candidate;
  };

  const cancelled = await openCandidate();
  const cancelledConflicts = cancelled.locator('.mouse-binding-conflicts');
  const cancelledRows = cancelledConflicts.locator('.mouse-binding-conflict');
  await expect(cancelledRows).toHaveCount(1);
  await expect(
    cancelledRows.first().locator('.mouse-binding-conflict-name'),
  ).toHaveText('矩形選択のCtrl+左ドラッグ（ピアノロールの空白）');
  await expect(cancelledConflicts).not.toContainText('を押したとき');
  await expect(
    cancelled
      .getByRole('table', { name: SURFACE_TABLE })
      .locator('tbody[data-action="candidate"] td[data-context="roll-empty"]'),
  ).toHaveAttribute('data-conflict', 'true');
  await expect(
    cancelled.getByRole('button', { name: '追加', exact: true }),
  ).toHaveCount(0);
  const addCandidate = cancelled.getByRole('button', {
    name: '競合先を外して追加',
    exact: true,
  });
  await expect(addCandidate).toBeEnabled();
  await cancelled.getByRole('button', { name: 'キャンセル' }).click();
  await expect(add).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(initial);

  const committed = await openCandidate();
  await expect(committed.locator('.mouse-binding-conflict')).toHaveCount(1);
  await expect(
    committed.getByRole('button', { name: '競合先を外して追加', exact: true }),
  ).toBeEnabled();
  await committed
    .getByRole('button', { name: '競合先を外して追加', exact: true })
    .click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.contexts.includes('roll-empty') &&
          binding.trigger.kind === 'drag' &&
          binding.trigger.button === 'left' &&
          binding.modifiers.length === 1 &&
          binding.modifiers.includes('ctrl') &&
          binding.action.kind === 'pan' &&
          binding.action.axis === 'time',
      );
    })
    .toBe(true);
  const saved = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
  );
  expect(
    saved.mouse.bindings.some(
      (binding: PointerBinding) =>
        binding.contexts.includes('roll-empty') &&
        binding.trigger.kind === 'drag' &&
        binding.trigger.button === 'left' &&
        binding.modifiers.length === 1 &&
        binding.modifiers.includes('ctrl') &&
        binding.action.kind === 'pan' &&
        binding.action.axis === 'time',
    ),
  ).toBe(true);
  expect(
    saved.mouse.bindings.some(
      (binding: PointerBinding) =>
        binding.contexts.includes('roll-empty') &&
        binding.trigger.kind === 'drag' &&
        binding.trigger.button === 'left' &&
        binding.modifiers.length === 1 &&
        binding.modifiers.includes('ctrl') &&
        binding.action.kind === 'marquee',
    ),
  ).toBe(false);
  expect(
    saved.mouse.bindings.some(
      (binding: PointerBinding) =>
        binding.contexts.includes('roll-empty') &&
        binding.trigger.kind === 'drag' &&
        binding.trigger.button === 'left' &&
        binding.modifiers.length === 1 &&
        binding.modifiers.includes('meta') &&
        binding.action.kind === 'marquee',
    ),
  ).toBe(true);
});

test('removes every conflicting location from the selected existing assignment', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  const candidate = page.getByRole('dialog', { name: '操作を追加' });
  await candidate.getByLabel('操作').selectOption({ label: '選択（置換）' });
  await expect(
    candidate.getByRole('radio', { name: 'クリック', exact: true }),
  ).toBeChecked();
  await captureInputButton(page, candidate, 'left');
  await expect(
    candidate.getByRole('group', { name: '入力', exact: true }),
  ).toHaveText('左ボタン');
  await candidate.getByRole('checkbox', { name: '鍵盤' }).check();
  const conflict = candidate.locator('.mouse-binding-conflict');
  await expect(conflict).toHaveCount(1);
  await expect(
    conflict.first().locator('.mouse-binding-conflict-name'),
  ).toHaveText('ノート入力の左クリック（鍵盤）');
  const add = candidate.getByRole('button', {
    name: '競合先を外して追加',
    exact: true,
  });
  await expect(add).toBeEnabled();
  await add.click();

  await expect
    .poll(async () => {
      const savedValue = await page.evaluate(() =>
        localStorage.getItem('tonnetz-roll.settings'),
      );
      if (!savedValue) return null;
      const saved = JSON.parse(savedValue) as { mouse: MousePreferences };
      return saved.mouse.bindings.find(
        (binding) =>
          binding.action.kind === 'input-note' &&
          binding.trigger.kind === 'click' &&
          binding.trigger.button === 'left' &&
          binding.modifiers.length === 0,
      )?.contexts;
    })
    .toEqual(['roll-empty', 'tonnetz-node']);

  const savedValue = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  if (!savedValue) throw new Error('保存設定を読み取れません。');
  const saved = JSON.parse(savedValue) as { mouse: MousePreferences };
  const inputNote = saved.mouse.bindings.find(
    (binding) =>
      binding.action.kind === 'input-note' &&
      binding.trigger.kind === 'click' &&
      binding.trigger.button === 'left' &&
      binding.modifiers.length === 0,
  );
  expect(inputNote?.contexts).toEqual(['roll-empty', 'tonnetz-node']);
  expect(
    resolvePointerBinding(
      deepFreeze(saved.mouse.bindings),
      deepFreeze(saved.mouse.gestureModifiers),
      deepFreeze({
        context: 'keyboard',
        trigger: { kind: 'click', button: 'left' },
        modifiers: { ctrl: false, shift: false, alt: false, meta: false },
      }),
    ),
  ).toMatchObject({
    ok: true,
    value: { action: { kind: 'select', operation: 'replace' } },
  });

  const inputNoteRow = dialog
    .getByRole('table', { name: SURFACE_TABLE })
    .locator('tbody')
    .filter({ has: page.getByText('ノート入力', { exact: true }) })
    .locator('tr')
    .filter({ hasText: '左クリック' });
  await expect(
    inputNoteRow.locator('[data-place="true"][data-state="used"]'),
  ).toHaveCount(2);
});

test('resolves partial place conflicts and rejects edits with no places', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const surface = dialog.getByRole('table', { name: SURFACE_TABLE });
  const marqueeRows = surface
    .locator('tbody')
    .filter({ has: page.getByText('矩形選択', { exact: true }) })
    .locator('tr')
    .filter({ hasText: '右ドラッグ' });
  await marqueeRows
    .getByRole('button', { name: '矩形選択の右ドラッグを編集' })
    .click();
  let editor = page.getByRole('dialog', { name: '矩形選択' });
  await expect(
    editor
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="original"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('右ドラッグ');
  await editor.getByRole('checkbox', { name: 'ノートの右端' }).uncheck();
  await captureInputButton(page, editor, 'middle');
  const partialConflict = editor.locator('.mouse-binding-conflict');
  await expect(partialConflict).toHaveCount(1);
  await expect(
    partialConflict.first().locator('.mouse-binding-conflict-name'),
  ).toHaveText(
    'パン（時間と音高）の中ドラッグ（ピアノロールの空白、ノート本体、ノートの左端）',
  );
  await expect(
    partialConflict.first().locator('.mouse-binding-conflict-note'),
  ).toHaveCount(0);
  const change = editor.getByRole('button', {
    name: '競合先を外して変更',
    exact: true,
  });
  await expect(change).toBeEnabled();
  await change.click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return {
        pan: saved?.mouse?.bindings.find(
          (binding: PointerBinding) =>
            binding.action.kind === 'pan' &&
            binding.action.axis === 'both' &&
            binding.trigger.kind === 'drag' &&
            binding.trigger.button === 'middle',
        )?.contexts,
        marquee: saved?.mouse?.bindings.find(
          (binding: PointerBinding) =>
            binding.action.kind === 'marquee' &&
            binding.trigger.kind === 'drag' &&
            binding.trigger.button === 'middle',
        )?.contexts,
      };
    })
    .toEqual({
      pan: ['note-right-edge'],
      marquee: ['roll-empty', 'note-body', 'note-left-edge'],
    });

  const middleMarqueeRows = surface
    .locator('tbody')
    .filter({ has: page.getByText('矩形選択', { exact: true }) })
    .locator('tr')
    .filter({ hasText: '中ドラッグ' });
  await middleMarqueeRows
    .getByRole('button', { name: '矩形選択の中ドラッグを編集' })
    .click();
  editor = page.getByRole('dialog', { name: '矩形選択' });
  await editor.getByRole('checkbox', { name: 'ノートの右端' }).check();
  await captureInputButton(page, editor, 'middle');
  const removePan = editor.locator('.mouse-binding-conflict');
  await expect(removePan).toHaveCount(1);
  await expect(
    removePan.first().locator('.mouse-binding-conflict-name'),
  ).toHaveText('パン（時間と音高）の中ドラッグ（ノートの右端）');
  await expect(
    removePan.first().locator('.mouse-binding-conflict-note'),
  ).toHaveText('この操作の割当がなくなります。');
  await editor
    .getByRole('button', { name: '競合先を外して変更', exact: true })
    .click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.action.kind === 'pan' &&
          binding.action.axis === 'both' &&
          binding.trigger.kind === 'drag' &&
          binding.trigger.button === 'middle',
      );
    })
    .toBe(false);

  const beforeEmptyEdit = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  await middleMarqueeRows
    .getByRole('button', { name: '矩形選択の中ドラッグを編集' })
    .click();
  editor = page.getByRole('dialog', { name: '矩形選択' });
  for (const place of [
    'ピアノロールの空白',
    'ノート本体',
    'ノートの左端',
    'ノートの右端',
  ])
    await editor.getByRole('checkbox', { name: place }).uncheck();
  await expect(
    editor
      .getByRole('status')
      .filter({ hasText: '場所を1つ以上選んでください。' }),
  ).toBeVisible();
  await expect(
    editor.getByRole('button', { name: '変更', exact: true }),
  ).toBeDisabled();
  await editor.getByRole('button', { name: 'キャンセル' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(beforeEmptyEdit);
});

test('resolves a helper conflict by removing only the candidate scope', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '補助割当に効果を追加' }).click();
  const candidate = page.getByRole('dialog', { name: '効果を追加' });
  await candidate
    .getByLabel('効果')
    .selectOption({ label: '一時スナップ: ON' });
  await captureKeys(page, candidate, ['Alt']);
  await candidate.getByRole('checkbox', { name: 'ノートの入力' }).check();
  const conflict = candidate.locator('.mouse-binding-conflict');
  await expect(conflict).toHaveCount(1);
  await expect(
    conflict.first().locator('.mouse-binding-conflict-name'),
  ).toHaveText('一時スナップ: OFFのAlt（ノートの入力）');
  const add = candidate.getByRole('button', {
    name: '競合先を外して追加',
    exact: true,
  });
  await expect(add).toBeEnabled();
  await add.click();

  await expect
    .poll(async () => {
      const savedValue = await page.evaluate(() =>
        localStorage.getItem('tonnetz-roll.settings'),
      );
      if (!savedValue) return null;
      const saved = JSON.parse(savedValue) as { mouse: MousePreferences };
      return saved.mouse.gestureModifiers.find(
        (binding) =>
          binding.modifiers.length === 1 &&
          binding.modifiers[0] === 'alt' &&
          binding.effect.kind === 'snap' &&
          binding.effect.value === 'off',
      )?.scopes;
    })
    .toEqual(['move', 'resize']);

  const savedValue = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  if (!savedValue) throw new Error('保存設定を読み取れません。');
  const saved = JSON.parse(savedValue) as { mouse: MousePreferences };
  expect(saved.mouse.gestureModifiers).toContainEqual({
    scopes: ['move', 'resize'],
    modifiers: ['alt'],
    effect: { kind: 'snap', value: 'off' },
  });
  expect(saved.mouse.gestureModifiers).toContainEqual({
    scopes: ['input'],
    modifiers: ['alt'],
    effect: { kind: 'snap', value: 'on' },
  });
});

test('shows conflicts exposed by removing their earlier opponent', async ({
  page,
}) => {
  const bindings: PointerBinding[] = [...defaults.mouse.bindings];
  bindings.push({
    contexts: ['roll-empty'],
    trigger: { kind: 'click', button: 'middle' },
    modifiers: [],
    action: { kind: 'input-note' },
  });
  bindings.push({
    contexts: ['roll-empty'],
    trigger: { kind: 'click', button: 'middle' },
    modifiers: ['shift'],
    action: { kind: 'command', command: 'undo' },
  });
  const mouse = { ...defaults.mouse, bindings };
  await installSettings(page, mouse);
  await page.goto('/');
  await expectSavedMousePreferencesAccepted(page);
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  const openCandidate = async () => {
    await page.getByTestId('mouse-settings-open').click();
    const settings = page.getByRole('dialog', { name: 'マウス操作' });
    await settings
      .getByRole('button', {
        name: '開始割当に操作を追加',
      })
      .click();
    const candidate = page.getByRole('dialog', { name: '操作を追加' });
    await candidate.getByLabel('操作').selectOption({ label: 'スナップ切替' });
    await choosePointerInput(candidate, 'ダブルクリック');
    await captureInputButton(page, candidate, 'middle', ['Shift']);
    await candidate
      .getByRole('checkbox', { name: 'ピアノロールの空白' })
      .check();
    return { settings, candidate };
  };
  const expectChainRows = async (candidate: Locator) => {
    const rows = candidate.locator('.mouse-binding-conflict');
    await expect(rows).toHaveCount(2);
    await expect(
      rows.nth(0).locator('.mouse-binding-conflict-name'),
    ).toHaveText('元に戻すのShift+中クリック（ピアノロールの空白）');
    await expect(
      rows.nth(0).locator('.mouse-binding-conflict-note'),
    ).toHaveText([
      'Shift+中クリックで「元に戻す」が働くので、ダブルクリックと併用できません。',
      'この操作の割当がなくなります。',
    ]);
    await expect(
      rows.nth(1).locator('.mouse-binding-conflict-name'),
    ).toHaveText('ノート入力の中クリック（ピアノロールの空白）');
    await expect(
      rows.nth(1).locator('.mouse-binding-conflict-note'),
    ).toHaveText(
      'Shift+中クリックで「ノート入力」が働くので、ダブルクリックと併用できません。',
    );
    await expect(
      candidate.getByRole('button', {
        name: '競合先を外して追加',
        exact: true,
      }),
    ).toBeEnabled();
  };

  const { settings, candidate } = await openCandidate();
  await expectChainRows(candidate);
  await captureConflictDialog(page, candidate, 'conflict-chain', 'dark');
  await candidate.getByRole('button', { name: 'キャンセル' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(initial);
  await settings.getByRole('button', { name: '閉じる' }).click();

  await selectLightTheme(page);
  const lightCandidate = await openCandidate();
  await expectChainRows(lightCandidate.candidate);
  await captureConflictDialog(
    page,
    lightCandidate.candidate,
    'conflict-chain',
    'light',
  );
  await lightCandidate.candidate
    .getByRole('button', { name: '競合先を外して追加', exact: true })
    .click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.contexts.includes('roll-empty') &&
          binding.trigger.kind === 'double-click' &&
          binding.trigger.button === 'middle' &&
          binding.modifiers.length === 1 &&
          binding.modifiers[0] === 'shift' &&
          binding.action.kind === 'command' &&
          binding.action.command === 'toggle-snap',
      );
    })
    .toBe(true);
  const savedValue = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  if (!savedValue) throw new Error('保存設定を読み取れません。');
  const saved = JSON.parse(savedValue) as { mouse: MousePreferences };
  expect(
    saved.mouse.bindings.some(
      (binding) =>
        binding.contexts.includes('roll-empty') &&
        binding.trigger.kind === 'click' &&
        binding.trigger.button === 'middle' &&
        binding.modifiers.length === 1 &&
        binding.modifiers[0] === 'shift' &&
        binding.action.kind === 'command' &&
        binding.action.command === 'undo',
    ),
  ).toBe(false);
  expect(
    saved.mouse.bindings.some(
      (binding) =>
        binding.contexts.includes('roll-empty') &&
        binding.trigger.kind === 'click' &&
        binding.trigger.button === 'middle' &&
        binding.modifiers.length === 0 &&
        binding.action.kind === 'input-note',
    ),
  ).toBe(false);
  expect(
    saved.mouse.bindings.some(
      (binding) =>
        binding.trigger.kind === 'click' &&
        binding.trigger.button === 'left' &&
        binding.action.kind === 'input-note',
    ),
  ).toBe(true);
  expect(
    inspectMouseBindings(
      deepFreeze(saved.mouse.bindings),
      deepFreeze(saved.mouse.gestureModifiers),
    ).conflicts,
  ).toEqual([]);
  await expectSavedMousePreferencesAccepted(page);
});

test('keeps the mouse input fixed and suppresses the context menu on conflict', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const settings = page.getByRole('dialog', { name: 'マウス操作' });
  const openEditor = async () => {
    await settings
      .getByRole('button', { name: 'ノート入力の左クリックを編集' })
      .click();
    return page.getByRole('dialog', { name: 'ノート入力' });
  };
  const createConflict = async (editor: Locator) => {
    const input = editor.getByRole('group', { name: '入力', exact: true });
    const before = await input.boundingBox();
    if (before === null) throw new Error('入力欄の位置を取得できません。');
    await page.evaluate(() => {
      document.body.dataset.contextmenuResults = '';
      window.addEventListener(
        'contextmenu',
        (event) => {
          setTimeout(() => {
            const current = document.body.dataset.contextmenuResults;
            document.body.dataset.contextmenuResults = current
              ? `${current},${event.defaultPrevented}`
              : String(event.defaultPrevented);
          }, 0);
        },
        true,
      );
    });
    const x = before.x + before.width / 2;
    const y = before.y + before.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(x, before.y - 40);
    await page.mouse.up({ button: 'right' });

    const conflicts = editor.locator('.mouse-binding-conflicts');
    await expect(conflicts.locator('.mouse-binding-conflict-name')).toHaveText(
      'メニューの右クリック（ピアノロールの空白）',
    );
    await expect(conflicts.locator('[role="status"]')).toHaveText(
      '次の割当と競合します。このまま確定すると、競合先の割当が解除されます。',
    );
    await expect(conflicts.locator('h3')).toHaveCount(0);
    await expect(conflicts).not.toContainText('競合先を残すには');
    const after = await input.boundingBox();
    if (after === null) throw new Error('入力欄の位置を取得できません。');
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(0.5);
    await expect
      .poll(() => page.locator('body').getAttribute('data-contextmenu-results'))
      .not.toBe('');
    const prevented = await page
      .locator('body')
      .getAttribute('data-contextmenu-results');
    expect(prevented?.split(',').every((value) => value === 'true')).toBe(true);
    await expectWarningColor(conflicts.locator('[role="status"]'));
  };

  let editor = await openEditor();
  await createConflict(editor);
  await captureConflictDialog(page, editor, 'conflict-input', 'dark');
  await editor.getByRole('button', { name: 'キャンセル' }).click();
  await settings.getByRole('button', { name: '閉じる' }).click();
  await selectLightTheme(page);
  await page.getByTestId('mouse-settings-open').click();
  editor = await openEditor();
  await createConflict(editor);
  await captureConflictDialog(page, editor, 'conflict-input', 'light');
  await editor.getByRole('button', { name: 'キャンセル' }).click();
});

test('keeps a conflicting opponent when its place is removed', async ({
  page,
}) => {
  await page.goto('/');
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  const openCandidate = async () => {
    await page.getByTestId('mouse-settings-open').click();
    const settings = page.getByRole('dialog', { name: 'マウス操作' });
    await settings
      .getByRole('button', {
        name: '開始割当に操作を追加',
      })
      .click();
    const candidate = page.getByRole('dialog', { name: '操作を追加' });
    await candidate
      .getByLabel('操作')
      .selectOption({ label: 'パン（時間と音高）' });
    await choosePointerInput(candidate, 'ドラッグ');
    await captureInputButton(page, candidate, 'left', ['Control']);
    await candidate
      .getByRole('checkbox', { name: 'ピアノロールの空白' })
      .check();
    await candidate.getByRole('checkbox', { name: 'ノート本体' }).check();
    return { settings, candidate };
  };
  const expectPlaceConflict = async (candidate: Locator) => {
    const row = candidate.locator('.mouse-binding-conflict');
    await expect(row).toHaveCount(1);
    await expect(
      row.first().locator('.mouse-binding-conflict-name'),
    ).toHaveText('矩形選択のCtrl+左ドラッグ（ピアノロールの空白）');
    const table = candidate.getByRole('table', { name: SURFACE_TABLE });
    const candidateRow = table.locator('tbody[data-action="candidate"] tr');
    await expect(
      candidateRow.locator('td[data-context="roll-empty"]'),
    ).toHaveAttribute('data-conflict', 'true');
    await expect(
      candidateRow.locator('td[data-context="note-body"]'),
    ).not.toHaveAttribute('data-conflict', 'true');
    await expect(
      candidate.locator('.mouse-binding-conflicts'),
    ).not.toContainText('競合先を残すには');
    await expect(
      candidate.locator('.mouse-binding-conflicts [role="status"]'),
    ).toHaveText(
      '次の割当と競合します。このまま確定すると、競合先の割当が解除されます。',
    );
  };

  const { settings, candidate } = await openCandidate();
  await expectPlaceConflict(candidate);
  await expect(
    candidate.getByRole('button', { name: '競合先を外して追加', exact: true }),
  ).toBeEnabled();
  await captureConflictDialog(page, candidate, 'conflict-place', 'dark');
  await candidate.getByRole('button', { name: 'キャンセル' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(initial);
  await settings.getByRole('button', { name: '閉じる' }).click();

  await selectLightTheme(page);
  const lightCandidate = await openCandidate();
  await expectPlaceConflict(lightCandidate.candidate);
  await captureConflictDialog(
    page,
    lightCandidate.candidate,
    'conflict-place',
    'light',
  );
  await lightCandidate.candidate
    .getByRole('checkbox', { name: 'ピアノロールの空白' })
    .uncheck();
  await expect(
    lightCandidate.candidate.locator('.mouse-binding-conflicts'),
  ).toHaveCount(0);
  await expect(
    lightCandidate.candidate.getByRole('button', {
      name: '競合先を外して追加',
      exact: true,
    }),
  ).toHaveCount(0);
  const add = lightCandidate.candidate.getByRole('button', {
    name: '追加',
    exact: true,
  });
  await expect(add).toBeEnabled();
  await add.click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      const pan = saved?.mouse?.bindings.find(
        (binding: PointerBinding) =>
          binding.action.kind === 'pan' &&
          binding.action.axis === 'both' &&
          binding.trigger.kind === 'drag' &&
          binding.trigger.button === 'left' &&
          binding.modifiers.includes('ctrl'),
      );
      const marquee = saved?.mouse?.bindings.find(
        (binding: PointerBinding) =>
          binding.contexts.includes('roll-empty') &&
          binding.action.kind === 'marquee' &&
          binding.trigger.kind === 'drag' &&
          binding.trigger.button === 'left' &&
          binding.modifiers.includes('ctrl'),
      );
      return { pan: pan?.contexts, hasMarquee: Boolean(marquee) };
    })
    .toEqual({ pan: ['note-body'], hasMarquee: true });
  const savedValue = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  if (!savedValue) throw new Error('保存設定を読み取れません。');
  const saved = JSON.parse(savedValue) as { mouse: MousePreferences };
  expect(
    inspectMouseBindings(
      deepFreeze(saved.mouse.bindings),
      deepFreeze(saved.mouse.gestureModifiers),
    ).conflicts,
  ).toEqual([]);
  await expectSavedMousePreferencesAccepted(page);
});

test('deletes an edited pointer binding and restores all start bindings', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('button', { name: 'ノート入力の左クリックを編集' })
    .click();
  const candidate = page.getByRole('dialog', { name: 'ノート入力' });
  await expect(candidate.getByLabel('操作')).toHaveCount(0);
  await choosePointerInput(candidate, 'ダブルクリック');
  await captureInputButton(page, candidate, 'middle', ['Alt']);
  await candidate.getByRole('button', { name: '変更', exact: true }).click();
  await expect(
    dialog.getByRole('button', {
      name: 'ノート入力のAlt+中ダブルクリックを削除',
    }),
  ).toBeVisible();
  await dialog
    .getByRole('button', {
      name: 'ノート入力のAlt+中ダブルクリックを削除',
    })
    .click();
  await dialog.getByRole('button', { name: '開始割当を既定に戻す' }).click();
  await page
    .getByRole('dialog', { name: '開始割当を既定に戻す' })
    .getByRole('button', { name: '戻す' })
    .click();

  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings;
    })
    .toEqual(defaults.mouse.bindings);
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
  );
  expect(stored.mouse.bindings).toEqual(defaults.mouse.bindings);
});

test('edits a helper modifier and scopes together without moving its saved row', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const table = dialog.getByRole('table', {
    name: 'ノートの操作の補助割当',
  });
  const originalIndex = defaults.mouse.gestureModifiers.findIndex(
    (binding) =>
      binding.effect.kind === 'snap' &&
      binding.effect.value === 'off' &&
      binding.modifiers.length === 1 &&
      binding.modifiers[0] === 'alt',
  );
  const row = table.locator(`tr[data-binding-index="${originalIndex}"]`);
  await row
    .getByRole('button', { name: '一時スナップ: OFFのAltを編集' })
    .click();
  const editor = page.getByRole('dialog', { name: '一時スナップ: OFF' });
  await expect(editor.getByLabel('効果')).toHaveCount(0);
  const selectorTables = editor.locator('.mouse-binding-selector-tables');
  const noteSelector = editor.getByRole('table', {
    name: 'ノートの操作の補助割当',
  });
  await expect(
    noteSelector.locator(
      'tbody[data-effect="original"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('Alt');
  await expect(editor.locator('.mouse-binding-original')).toHaveCount(0);
  const editFormOrder = await editor
    .locator('.mouse-binding-form')
    .evaluate((form) => {
      const children = Array.from(form.children);
      const keyField = form
        .querySelector('.mouse-binding-input-field')
        ?.closest('.mouse-setting-row');
      const scopes = form.querySelector('.mouse-binding-selector-tables');
      if (!keyField || !scopes)
        throw new Error('編集フォームの順序を取得できません。');
      return [keyField, scopes].map((element) => children.indexOf(element));
    });
  expect(editFormOrder.every((index) => index >= 0)).toBe(true);
  expect(editFormOrder[0]).toBeLessThan(editFormOrder[1]!);
  await expect(selectorTables).toHaveCount(1);
  await expect(
    editor.getByRole('group', { name: 'キー', exact: true }),
  ).toHaveText('Alt');
  await expect(
    editor.getByRole('checkbox', { name: 'ノートの入力' }),
  ).toBeChecked();
  await expect(
    editor.getByRole('checkbox', { name: 'ノートの移動' }),
  ).toBeChecked();
  await expect(
    editor.getByRole('checkbox', { name: 'ノートのリサイズ' }),
  ).toBeChecked();
  await editor.getByRole('checkbox', { name: 'ノートのリサイズ' }).uncheck();
  await captureKeys(page, editor, ['Alt', 'Shift']);
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  await expect(
    table
      .locator(`tr[data-binding-index="${originalIndex}"]`)
      .getByRole('button', { name: '一時スナップ: OFFのShift+Altを編集' }),
  ).toBeFocused();
  const expected = defaults.mouse.gestureModifiers.map((binding, index) =>
    index === originalIndex
      ? { ...binding, scopes: ['input', 'move'], modifiers: ['shift', 'alt'] }
      : binding,
  );
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.gestureModifiers;
    })
    .toEqual(expected);
});

test('shows the default helper assignments and all three cell states', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const note = dialog.getByRole('table', {
    name: 'ノートの操作の補助割当',
  });
  const selection = dialog.getByRole('table', {
    name: '範囲選択の補助割当',
  });
  await expect(note.locator('tbody tr')).toHaveCount(4);
  await expect(selection.locator('tbody tr')).toHaveCount(5);
  await expect(note.locator('thead th[scope="col"]').nth(1)).toHaveText('キー');
  await expect(selection.locator('thead th[scope="col"]').nth(1)).toHaveText(
    'キー',
  );
  await expect
    .poll(() =>
      note
        .locator('tbody th[scope="rowgroup"]')
        .evaluateAll((cells) => cells.map((cell) => cell.textContent?.trim())),
    )
    .toEqual(['複製', '軸: 動きの大きい軸', '一時スナップ: OFF']);
  await expect
    .poll(() =>
      selection
        .locator('tbody th[scope="rowgroup"]')
        .evaluateAll((cells) => cells.map((cell) => cell.textContent?.trim())),
    )
    .toEqual(['選択: 追加', '選択: 反転']);
  const axisShift = note
    .locator('tbody[data-effect]')
    .filter({ has: page.getByText('軸: 動きの大きい軸', { exact: true }) })
    .locator('tr');
  await expect(axisShift).toHaveCount(1);
  await expect(
    axisShift.locator('.mouse-binding-input-cell > span').first(),
  ).toHaveText('Shift');
  const snapOffAlt = note
    .locator('tbody[data-effect]')
    .filter({ has: page.getByText('一時スナップ: OFF', { exact: true }) })
    .locator('tr')
    .filter({ has: page.getByText('Alt', { exact: true }) });
  for (const scope of ['input', 'move', 'resize']) {
    const cell = snapOffAlt.locator(`td[data-scope="${scope}"]`);
    await expect(cell).toHaveAttribute('data-state', 'used');
    await expect(cell).not.toHaveAttribute('aria-label', /.+/);
  }
  const duplicateCtrl = note
    .locator('tbody[data-effect]')
    .filter({ has: page.getByText('複製', { exact: true }) })
    .locator('tr')
    .filter({ has: page.getByText('Ctrl', { exact: true }) });
  await expect(duplicateCtrl.locator('td[data-scope="move"]')).toHaveAttribute(
    'data-state',
    'used',
  );
  for (const scope of ['input', 'resize'])
    await expect(
      duplicateCtrl.locator(`td[data-scope="${scope}"]`),
    ).toHaveAttribute('data-state', 'unavailable');
  const toggleCtrl = selection
    .locator('tbody[data-effect]')
    .filter({ has: page.getByText('選択: 反転', { exact: true }) })
    .locator('tr')
    .filter({ has: page.getByText('Ctrl', { exact: true }) });
  await expect(toggleCtrl.locator('td[data-scope="marquee"]')).toHaveAttribute(
    'data-state',
    'used',
  );
  await expect(
    toggleCtrl.locator('td[data-scope="time-range"]'),
  ).toHaveAttribute('data-state', 'available');
  await expect(
    toggleCtrl.locator('td[data-scope="time-range"]'),
  ).not.toHaveAttribute('aria-hidden', 'true');
  await expect(duplicateCtrl.locator('td[data-scope="input"]')).toHaveAttribute(
    'aria-hidden',
    'true',
  );
});

test('adds an effect with scope choices after the key field', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '補助割当に効果を追加' }).click();
  const editor = page.getByRole('dialog', { name: '効果を追加' });
  await expect(
    editor.locator('.mouse-binding-form input[type="checkbox"]'),
  ).toHaveCount(0);
  await editor.getByLabel('効果').selectOption({ label: '一時スナップ: ON' });
  await captureKeys(page, editor, ['Control']);
  await expect(
    editor.getByRole('checkbox', { name: 'ノートの入力' }),
  ).not.toBeChecked();
  await expect(
    editor.getByRole('checkbox', { name: 'ノートの移動' }),
  ).not.toBeChecked();
  await expect(
    editor.getByRole('checkbox', { name: 'ノートのリサイズ' }),
  ).not.toBeChecked();
  const noteSelector = editor.getByRole('table', {
    name: 'ノートの操作の補助割当',
  });
  await expect(
    noteSelector.locator(
      'tbody[data-effect="candidate"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('Ctrl');
  await expect(editor.locator('.mouse-binding-original')).toHaveCount(0);
  await expect(editor.locator('.mouse-binding-candidate-row')).toHaveCount(0);
  await expect(
    editor.getByRole('button', { name: '追加', exact: true }),
  ).toBeDisabled();
});

test('preselects only note move when duplicate effect is chosen', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '補助割当に効果を追加' }).click();
  const editor = page.getByRole('dialog', { name: '効果を追加' });
  await editor.getByLabel('効果').selectOption({ label: '複製' });
  const scopes = editor.locator('.mouse-binding-selector-tables');
  await expect(scopes.getByRole('checkbox')).toHaveCount(3);
  await expect(
    scopes.locator('td.mouse-binding-selector-cell input:not(:disabled)'),
  ).toHaveCount(1);
  await expect(
    scopes.getByRole('checkbox', { name: 'ノートの移動' }),
  ).toBeChecked();
});

test('starts selection effect additions with both scopes unselected', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const table = dialog.getByRole('table', { name: '範囲選択の補助割当' });
  const selectionAdd = table
    .locator('tbody[data-effect]')
    .filter({ has: page.getByText('選択: 追加', { exact: true }) })
    .getByRole('button', { name: '選択: 追加のキーを追加' });
  await selectionAdd.click();
  const editor = page.getByRole('dialog', { name: '選択: 追加' });
  await expect(
    editor.getByRole('checkbox', { name: '矩形選択' }),
  ).not.toBeChecked();
  await expect(
    editor.getByRole('checkbox', { name: '時間範囲選択' }),
  ).not.toBeChecked();
  await editor.getByRole('button', { name: 'キャンセル' }).click();
});

test('closes unchanged helper additions and edits without saving', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  const add = dialog.getByRole('button', { name: '補助割当に効果を追加' });
  await add.click();
  const candidate = page.getByRole('dialog', { name: '効果を追加' });
  await candidate
    .getByLabel('効果')
    .selectOption({ label: '一時スナップ: OFF' });
  await captureKeys(page, candidate, ['Alt']);
  for (const scope of ['ノートのリサイズ', 'ノートの移動', 'ノートの入力'])
    await candidate.getByRole('checkbox', { name: scope }).check();
  const addConfirm = candidate.getByRole('button', {
    name: '追加',
    exact: true,
  });
  await expect(addConfirm).toBeEnabled();
  await addConfirm.click();
  await expect(candidate).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(initial);

  const edit = dialog
    .getByRole('table', { name: 'ノートの操作の補助割当' })
    .getByRole('button', { name: '一時スナップ: OFFのAltを編集' });
  await edit.click();
  const replace = page.getByRole('dialog', { name: '一時スナップ: OFF' });
  await replace.getByRole('button', { name: '変更', exact: true }).click();
  await expect(replace).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(initial);
});

test('deletes an existing helper row when every conflicting scope is selected', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '補助割当に効果を追加' }).click();
  const editor = page.getByRole('dialog', { name: '効果を追加' });
  await editor.getByLabel('効果').selectOption({ label: '一時スナップ: ON' });
  await captureKeys(page, editor, ['Alt']);
  for (const scope of ['ノートのリサイズ', 'ノートの移動', 'ノートの入力'])
    await editor.getByRole('checkbox', { name: scope }).check();
  await expect(
    editor
      .getByRole('table', { name: 'ノートの操作の補助割当' })
      .locator(
        'tbody[data-effect="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('Alt');
  const conflict = editor.locator('.mouse-binding-conflict');
  await expect(conflict).toHaveCount(1);
  await expect(
    conflict.first().locator('.mouse-binding-conflict-name'),
  ).toHaveText(
    '一時スナップ: OFFのAlt（ノートの入力、ノートの移動、ノートのリサイズ）',
  );
  await expect(
    conflict.first().locator('.mouse-binding-conflict-note'),
  ).toHaveText('この効果の割当がなくなります。');
  await page.setViewportSize({ width: 1280, height: 900 });
  await editor.screenshot({ path: 'test-results/helper-conflict-1280.png' });
  await expect(
    editor.getByRole('button', {
      name: '競合先を外して追加',
      exact: true,
    }),
  ).toBeEnabled();
  await editor
    .getByRole('button', { name: '競合先を外して追加', exact: true })
    .click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.gestureModifiers;
    })
    .toEqual([
      {
        scopes: ['move'],
        modifiers: ['ctrl'],
        effect: { kind: 'duplicate' },
      },
      {
        scopes: ['move'],
        modifiers: ['meta'],
        effect: { kind: 'duplicate' },
      },
      {
        scopes: ['move'],
        modifiers: ['shift'],
        effect: { kind: 'axis', value: 'dominant' },
      },
      {
        scopes: ['marquee', 'time-range'],
        modifiers: ['shift'],
        effect: { kind: 'selection', operation: 'add' },
      },
      {
        scopes: ['marquee'],
        modifiers: ['ctrl'],
        effect: { kind: 'selection', operation: 'toggle' },
      },
      {
        scopes: ['marquee'],
        modifiers: ['ctrl', 'shift'],
        effect: { kind: 'selection', operation: 'add' },
      },
      {
        scopes: ['marquee'],
        modifiers: ['meta'],
        effect: { kind: 'selection', operation: 'toggle' },
      },
      {
        scopes: ['marquee'],
        modifiers: ['shift', 'meta'],
        effect: { kind: 'selection', operation: 'add' },
      },
      {
        scopes: ['input', 'move', 'resize'],
        modifiers: ['alt'],
        effect: { kind: 'snap', value: 'on' },
      },
    ]);
});

test('keeps same effect and modifier rows separate until they are integrated', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const table = dialog.getByRole('table', {
    name: '範囲選択の補助割当',
  });
  const shiftAdd = table
    .locator('tbody[data-effect]')
    .filter({ has: page.getByText('選択: 追加', { exact: true }) })
    .locator('tr')
    .filter({ has: page.getByText('Shift', { exact: true }) })
    .first();
  await shiftAdd
    .getByRole('button', { name: '選択: 追加のShiftを編集' })
    .click();
  const edit = page.getByRole('dialog', { name: '選択: 追加' });
  await edit.getByRole('checkbox', { name: '時間範囲選択' }).uncheck();
  await edit.getByRole('button', { name: '変更', exact: true }).click();

  await table
    .locator('tbody[data-effect]')
    .filter({ has: page.getByText('選択: 追加', { exact: true }) })
    .getByRole('button', { name: '選択: 追加のキーを追加' })
    .click();
  const add = page.getByRole('dialog', { name: '選択: 追加' });
  await captureKeys(page, add, ['Shift']);
  await add.getByRole('checkbox', { name: '時間範囲選択' }).check();
  await expect(
    add.getByText(
      '同じキーと効果の行がほかにあります。別の行として保存します。',
      { exact: true },
    ),
  ).toBeVisible();
  await add.getByRole('button', { name: '追加', exact: true }).click();

  const addGroup = table
    .locator('tbody[data-effect]')
    .filter({ has: page.getByText('選択: 追加', { exact: true }) });
  const shiftRows = addGroup
    .locator('tr')
    .filter({ has: page.getByText('Shift', { exact: true }) });
  await expect(shiftRows).toHaveCount(2);
  await expect(
    shiftRows.nth(0).getByRole('button', { name: /を上の行と統合$/ }),
  ).toHaveCount(0);
  await shiftRows
    .nth(1)
    .getByRole('button', { name: '選択: 追加のShiftを上の行と統合' })
    .click();
  await expect(shiftRows).toHaveCount(1);
  await expect(
    shiftRows.nth(0).locator('td[data-scope="marquee"]'),
  ).toHaveAttribute('data-state', 'used');
  await expect(
    shiftRows.nth(0).locator('td[data-scope="time-range"]'),
  ).toHaveAttribute('data-state', 'used');
  await expect(
    shiftRows.nth(0).getByRole('button', { name: '選択: 追加のShiftを編集' }),
  ).toBeFocused();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.gestureModifiers.filter(
        (binding: MousePreferences['gestureModifiers'][number]) =>
          binding.modifiers.length === 1 &&
          binding.modifiers[0] === 'shift' &&
          binding.effect.kind === 'selection' &&
          binding.effect.operation === 'add',
      );
    })
    .toEqual([
      {
        scopes: ['marquee', 'time-range'],
        modifiers: ['shift'],
        effect: { kind: 'selection', operation: 'add' },
      },
    ]);
});

test('moves between scope checkboxes with Tab and toggles one with Space', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const table = dialog.getByRole('table', {
    name: 'ノートの操作の補助割当',
  });
  await table
    .getByRole('button', { name: '一時スナップ: OFFのAltを編集' })
    .click();
  const editor = page.getByRole('dialog', { name: '一時スナップ: OFF' });
  const inputScope = editor.getByRole('checkbox', { name: 'ノートの入力' });
  await expect(
    editor.getByRole('group', { name: 'キー', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(inputScope).toBeFocused();
  await page.keyboard.press('Space');
  await expect(inputScope).not.toBeChecked();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(
    editor.getByRole('button', { name: '変更', exact: true }),
  ).toBeFocused();
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.gestureModifiers.find(
        (binding: MousePreferences['gestureModifiers'][number]) =>
          binding.modifiers.length === 1 &&
          binding.modifiers[0] === 'alt' &&
          binding.effect.kind === 'snap' &&
          binding.effect.value === 'off',
      )?.scopes;
    })
    .toEqual(['move', 'resize']);
});

test('restores only helper assignments after confirmation and preserves other mouse settings', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const restoreButton = dialog.getByRole('button', {
    name: '補助割当を既定に戻す',
  });
  await expect(restoreButton).toBeDisabled();
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  const overlap = dialog.getByLabel('重なりの補正');
  await overlap.selectOption('truncate-earlier');
  await expect(overlap).toHaveValue('truncate-earlier');
  await dialog.getByRole('tab', { name: '割当' }).click();
  await dialog
    .getByRole('button', { name: 'ノート入力の左クリックを編集' })
    .click();
  const pointerEdit = page.getByRole('dialog', { name: 'ノート入力' });
  await choosePointerInput(pointerEdit, 'ダブルクリック');
  await captureInputButton(page, pointerEdit, 'middle', ['Alt']);
  await pointerEdit.getByRole('button', { name: '変更', exact: true }).click();

  const noteTable = dialog.getByRole('table', {
    name: 'ノートの操作の補助割当',
  });
  await noteTable
    .getByRole('button', { name: '一時スナップ: OFFのAltを編集' })
    .click();
  const gestureEdit = page.getByRole('dialog', { name: '一時スナップ: OFF' });
  await gestureEdit
    .getByRole('checkbox', { name: 'ノートのリサイズ' })
    .uncheck();
  await gestureEdit.getByRole('button', { name: '変更', exact: true }).click();
  await expect(restoreButton).toBeEnabled();
  const beforeCancel = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  await restoreButton.click();
  const restore = page.getByRole('dialog', { name: '補助割当を既定に戻す' });
  await expect(
    restore.getByRole('button', { name: 'キャンセル' }),
  ).toBeFocused();
  await expect(restore).toContainText(
    'すべての補助割当を既定に戻します。開始割当・編集動作・視点操作は変わりません。',
  );
  await restore.getByRole('button', { name: 'キャンセル' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(beforeCancel);

  await restoreButton.click();
  await page
    .getByRole('dialog', { name: '補助割当を既定に戻す' })
    .getByRole('button', { name: '戻す' })
    .click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.gestureModifiers;
    })
    .toEqual(defaults.mouse.gestureModifiers);
  await expect(restoreButton).toBeDisabled();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return {
        pointer: saved?.mouse?.bindings.some(
          (binding: PointerBinding) =>
            binding.action.kind === 'input-note' &&
            binding.trigger.kind === 'double-click' &&
            binding.trigger.button === 'middle' &&
            binding.modifiers.includes('alt'),
        ),
        overlap: saved?.mouse?.editing.overlap,
      };
    })
    .toEqual({ pointer: true, overlap: 'truncate-earlier' });
});

test('shows conflicts exposed by removing a place during editing', async ({
  page,
}) => {
  const bindings: PointerBinding[] = [...defaults.mouse.bindings];
  bindings.push({
    contexts: ['roll-empty'],
    trigger: { kind: 'click', button: 'middle' },
    modifiers: [],
    action: { kind: 'input-note' },
  });
  bindings.push({
    contexts: ['roll-empty'],
    trigger: { kind: 'double-click', button: 'middle' },
    modifiers: ['shift'],
    action: { kind: 'command', command: 'toggle-snap' },
  });
  bindings.push({
    contexts: ['roll-empty', 'note-body'],
    trigger: { kind: 'click', button: 'middle' },
    modifiers: ['shift'],
    action: { kind: 'command', command: 'toggle-snap' },
  });
  expect(
    inspectMouseBindings(bindings, defaults.mouse.gestureModifiers).conflicts,
  ).toEqual([]);
  await installSettings(page, { ...defaults.mouse, bindings });
  await page.goto('/');
  await expectSavedMousePreferencesAccepted(page);
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const surface = dialog.getByRole('table', { name: SURFACE_TABLE });
  await surface
    .getByRole('button', {
      name: 'スナップ切替のShift+中クリックを編集',
    })
    .click();
  const editor = page.getByRole('dialog', { name: 'スナップ切替' });
  await editor.getByRole('checkbox', { name: 'ピアノロールの空白' }).uncheck();
  const conflicts = editor.locator('.mouse-binding-conflicts');
  await expect(conflicts).toBeVisible();
  const conflictRows = conflicts.locator('.mouse-binding-conflict');
  await expect(conflictRows).toHaveCount(1);
  await expect(
    conflictRows.first().locator('.mouse-binding-conflict-name'),
  ).toHaveText(
    'ノート入力の中クリックと、スナップ切替のShift+中ダブルクリック（ピアノロールの空白）',
  );
  await expect(
    conflictRows.first().locator('.mouse-binding-conflict-note'),
  ).toHaveText(
    'Shift+中クリックで「ノート入力」が働くので、ダブルクリックと併用できません。',
  );
  const removeInputNote = editor.getByLabel('ノート入力の中クリックを削除する');
  await expect(removeInputNote).toBeVisible();
  const change = editor.getByRole('button', { name: '変更', exact: true });
  await expect(change).toBeDisabled();
  await removeInputNote.check();
  await expect(change).toBeEnabled();
  await editor.getByRole('button', { name: 'キャンセル' }).click();
  await expect
    .poll(async () => {
      return page.evaluate(() => localStorage.getItem('tonnetz-roll.settings'));
    })
    .toBe(initial);
});

test('confirms a deletion that exposes a pointer conflict', async ({
  page,
}) => {
  const bindings: PointerBinding[] = [...defaults.mouse.bindings];
  bindings.push({
    contexts: ['roll-empty'],
    trigger: { kind: 'click', button: 'middle' },
    modifiers: [],
    action: { kind: 'input-note' },
  });
  bindings.push({
    contexts: ['roll-empty'],
    trigger: { kind: 'double-click', button: 'middle' },
    modifiers: ['shift'],
    action: { kind: 'command', command: 'toggle-snap' },
  });
  bindings.push({
    contexts: ['roll-empty', 'note-body'],
    trigger: { kind: 'click', button: 'middle' },
    modifiers: ['shift'],
    action: { kind: 'command', command: 'toggle-snap' },
  });
  expect(
    inspectMouseBindings(bindings, defaults.mouse.gestureModifiers).conflicts,
  ).toEqual([]);
  await installSettings(page, { ...defaults.mouse, bindings });
  await page.goto('/');
  await expectSavedMousePreferencesAccepted(page);
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const surface = dialog.getByRole('table', { name: SURFACE_TABLE });
  await surface
    .getByRole('button', {
      name: 'スナップ切替のShift+中クリックを削除',
    })
    .click();
  const confirmation = page.getByRole('dialog', { name: '削除の競合' });
  const conflicts = confirmation.locator('.mouse-binding-conflicts');
  await expect(conflicts).toBeVisible();
  const conflictRows = conflicts.locator('.mouse-binding-conflict');
  await expect(conflictRows).toHaveCount(1);
  await expect(
    conflictRows.first().locator('.mouse-binding-conflict-name'),
  ).toHaveText(
    'ノート入力の中クリックと、スナップ切替のShift+中ダブルクリック（ピアノロールの空白）',
  );
  await expect(
    conflictRows.first().locator('.mouse-binding-conflict-note'),
  ).toHaveText(
    'Shift+中クリックで「ノート入力」が働くので、ダブルクリックと併用できません。',
  );
  await page.setViewportSize({ width: 1280, height: 900 });
  await confirmation.screenshot({
    path: 'test-results/deletion-conflict-1280.png',
  });
  const removeInputNote =
    confirmation.getByLabel('ノート入力の中クリックを削除する');
  await expect(removeInputNote).toBeVisible();
  const remove = confirmation.getByRole('button', {
    name: '削除',
    exact: true,
  });
  await expect(remove).toBeDisabled();
  await removeInputNote.check();
  await expect(remove).toBeEnabled();
  await remove.click();

  await expect
    .poll(async () => {
      const savedValue = await page.evaluate(() =>
        localStorage.getItem('tonnetz-roll.settings'),
      );
      if (!savedValue) return false;
      const saved = JSON.parse(savedValue) as { mouse: MousePreferences };
      const hasInputNote = saved.mouse.bindings.some(
        (binding) =>
          binding.contexts.includes('roll-empty') &&
          binding.trigger.kind === 'click' &&
          binding.trigger.button === 'middle' &&
          binding.modifiers.length === 0 &&
          binding.action.kind === 'input-note',
      );
      const hasCombined = saved.mouse.bindings.some(
        (binding) =>
          binding.trigger.kind === 'click' &&
          binding.trigger.button === 'middle' &&
          binding.modifiers.length === 1 &&
          binding.modifiers[0] === 'shift' &&
          binding.contexts.length === 2 &&
          binding.contexts.includes('note-body') &&
          binding.action.kind === 'command' &&
          binding.action.command === 'toggle-snap',
      );
      const hasDoubleClick = saved.mouse.bindings.some(
        (binding) =>
          binding.contexts.includes('roll-empty') &&
          binding.trigger.kind === 'double-click' &&
          binding.trigger.button === 'middle' &&
          binding.modifiers.length === 1 &&
          binding.modifiers[0] === 'shift' &&
          binding.action.kind === 'command' &&
          binding.action.command === 'toggle-snap',
      );
      return !hasInputNote && !hasCombined && hasDoubleClick;
    })
    .toBe(true);

  const storedValue = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  if (!storedValue) throw new Error('保存設定を読み取れません。');
  const stored = JSON.parse(storedValue) as { mouse: MousePreferences };
  expect(
    stored.mouse.bindings.some(
      (binding) =>
        binding.contexts.includes('roll-empty') &&
        binding.trigger.kind === 'click' &&
        binding.trigger.button === 'middle' &&
        binding.modifiers.length === 0 &&
        binding.action.kind === 'input-note',
    ),
  ).toBe(false);
  expect(
    stored.mouse.bindings.some(
      (binding) =>
        binding.trigger.kind === 'click' &&
        binding.trigger.button === 'middle' &&
        binding.modifiers.length === 1 &&
        binding.modifiers[0] === 'shift' &&
        binding.contexts.length === 2 &&
        binding.contexts.includes('note-body') &&
        binding.action.kind === 'command' &&
        binding.action.command === 'toggle-snap',
    ),
  ).toBe(false);
  expect(
    stored.mouse.bindings.some(
      (binding) =>
        binding.contexts.includes('roll-empty') &&
        binding.trigger.kind === 'double-click' &&
        binding.trigger.button === 'middle' &&
        binding.modifiers.length === 1 &&
        binding.modifiers[0] === 'shift' &&
        binding.action.kind === 'command' &&
        binding.action.command === 'toggle-snap',
    ),
  ).toBe(true);
  await expectSavedMousePreferencesAccepted(page);
  const inspection = inspectMouseBindings(
    stored.mouse.bindings,
    stored.mouse.gestureModifiers,
  );
  expect(inspection.unsupportedBindings).toEqual([]);
  expect(inspection.conflicts).toEqual([]);
});

test('supports keyboard operation setup and returns focus after cancellation', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const add = dialog.getByRole('button', {
    name: '開始割当に操作を追加',
  });
  await add.click();
  let candidate = page.getByRole('dialog', { name: '操作を追加' });
  await expect(candidate).toBeVisible();
  const action = candidate.getByLabel('操作');
  await expect(action).toBeFocused();
  await expect(
    candidate.getByRole('group', { name: '入力の種類' }),
  ).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(candidate).toBeVisible();
  await expect(action).toBeFocused();
  await page.keyboard.press('Tab');
  const cancel = candidate.getByRole('button', { name: 'キャンセル' });
  await expect(cancel).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(candidate).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(add).toBeFocused();

  await page.keyboard.press('Enter');
  candidate = page.getByRole('dialog', { name: '操作を追加' });
  const operationSelect = candidate.getByLabel('操作');
  await expect(operationSelect).toBeFocused();
  await expect(
    operationSelect.getByRole('option', { name: '何もしない' }),
  ).toHaveCount(0);
  const undoIndex = await operationSelect
    .locator('option')
    .evaluateAll((options) =>
      options.findIndex((option) => option.textContent === '元に戻す'),
    );
  expect(undoIndex).toBeGreaterThanOrEqual(0);
  await operationSelect.press('Home');
  for (let index = 0; index < undoIndex; index += 1)
    await operationSelect.press('ArrowDown');
  await expect(operationSelect.locator('option:checked')).toHaveText(
    '元に戻す',
  );
  const triggerKind = candidate.getByRole('radio', {
    name: 'クリック',
    exact: true,
  });
  const capture = candidate.getByRole('group', {
    name: '入力',
    exact: true,
  });
  const exact = candidate.getByRole('checkbox', { name: '完全一致' });
  const addCandidate = candidate.getByRole('button', {
    name: '追加',
    exact: true,
  });
  await page.keyboard.press('Tab');
  await expect(triggerKind).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(
    candidate.getByRole('radio', {
      name: 'ダブルクリック',
      exact: true,
    }),
  ).toBeChecked();
  await captureInputButton(page, candidate, 'middle', ['Alt']);
  await expect(capture).toHaveText('Alt+中ボタン');
  await page.keyboard.press('Tab');
  await expect(exact).toBeFocused();
  await page.keyboard.press('Space');
  await expect(exact).toBeChecked();
  await expect(
    candidate
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('Alt+中ダブルクリック（完全一致）');
  await page.keyboard.press('Tab');
  const rollEmpty = candidate.getByRole('checkbox', {
    name: 'ピアノロールの空白',
    exact: true,
  });
  await expect(rollEmpty).toBeFocused();
  await page.keyboard.press('Space');
  await expect(rollEmpty).toBeChecked();
  await page.keyboard.press('Tab');
  const noteBody = candidate.getByRole('checkbox', {
    name: 'ノート本体',
    exact: true,
  });
  await expect(noteBody).toBeFocused();
  await page.keyboard.press('Space');
  await expect(noteBody).toBeChecked();
  await expect(addCandidate).toBeEnabled();
  for (let index = 0; index < 12; index += 1) await page.keyboard.press('Tab');
  await expect(addCandidate).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(candidate).toHaveCount(0);
  await expect(
    dialog.getByRole('button', {
      name: '元に戻すのAlt+中ダブルクリック（完全一致）を編集',
    }),
  ).toBeFocused();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.contexts.includes('roll-empty') &&
          binding.trigger.kind === 'double-click' &&
          binding.trigger.button === 'middle' &&
          binding.modifiers.includes('alt') &&
          binding.exact === true &&
          binding.action.kind === 'command' &&
          binding.action.command === 'undo',
      );
    })
    .toBe(true);
});

test('shows used, available, and unavailable places in start assignment cells', async ({
  page,
}) => {
  const bindings = defaults.mouse.bindings.map((binding) =>
    binding.action.kind === 'input-note' &&
    binding.trigger.kind === 'click' &&
    binding.trigger.button === 'left' &&
    binding.modifiers.length === 0 &&
    binding.contexts.includes('keyboard')
      ? {
          ...binding,
          contexts: binding.contexts.filter(
            (context) => context !== 'keyboard',
          ),
        }
      : binding,
  );
  await installSettings(page, { ...defaults.mouse, bindings });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const surface = dialog.getByRole('table', { name: SURFACE_TABLE });
  const pitchWheel = surface
    .locator('tbody')
    .filter({ has: page.getByText('パン（音高）', { exact: true }) })
    .locator('tr')
    .filter({ has: page.getByText('ホイール縦', { exact: true }) });
  for (const context of [
    'roll-empty',
    'note-body',
    'note-left-edge',
    'note-right-edge',
    'velocity-tip',
    'velocity-background',
    'keyboard',
    'tonnetz-node',
  ])
    await expect(
      pitchWheel.locator(`td[data-context="${context}"]`),
    ).toHaveAttribute('data-state', 'used');
  for (const context of ['time-axis', 'time-marker'])
    await expect(
      pitchWheel.locator(`td[data-context="${context}"]`),
    ).toHaveAttribute('data-state', 'unavailable');
  await expect(
    pitchWheel.locator('td[data-context="time-axis"]'),
  ).toHaveAttribute('aria-hidden', 'true');
  await expect(
    pitchWheel.getByRole('cell', { name: '時間軸', exact: true }),
  ).toHaveCount(0);
  await expect(
    pitchWheel.getByRole('cell', { name: 'ピアノロールの空白', exact: true }),
  ).toHaveCount(1);

  const menuRightClick = surface
    .locator('tbody')
    .filter({ has: page.getByText('メニュー', { exact: true }) })
    .locator('tr')
    .filter({ hasText: '右クリック' });
  for (const context of [
    'roll-empty',
    'note-body',
    'note-left-edge',
    'note-right-edge',
  ])
    await expect(
      menuRightClick.locator(`td[data-context="${context}"]`),
    ).toHaveAttribute('data-state', 'used');
  for (const context of [
    'velocity-tip',
    'velocity-background',
    'time-axis',
    'time-marker',
    'keyboard',
    'tonnetz-node',
  ])
    await expect(
      menuRightClick.locator(`td[data-context="${context}"]`),
    ).toHaveAttribute('data-state', 'available');
  await expect(
    menuRightClick.getByRole('cell', { name: '鍵盤', exact: true }),
  ).toHaveCount(0);

  const noteInput = surface
    .locator('tbody')
    .filter({ has: page.getByText('ノート入力', { exact: true }) })
    .locator('tr')
    .filter({ has: page.getByText('左クリック', { exact: true }) })
    .first();
  await expect(
    noteInput.locator('td[data-context="note-body"]'),
  ).toHaveAttribute('data-state', 'unavailable');
  const backgrounds = await noteInput.evaluate((row) => {
    const unavailable = row.querySelector<HTMLElement>(
      'td[data-state="unavailable"]',
    );
    const available = row.querySelector<HTMLElement>(
      'td[data-state="available"]',
    );
    if (!unavailable || !available)
      throw new Error('セルの状態を取得できません。');
    return [
      window.getComputedStyle(unavailable).backgroundColor,
      window.getComputedStyle(available).backgroundColor,
    ];
  });
  expect(backgrounds[0]).not.toBe(backgrounds[1]);
});

test('shows one assignment in both tables and edits its locations atomically', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  const editor = page.getByRole('dialog', { name: '操作を追加' });
  await editor.getByLabel('操作').selectOption({ label: 'スナップ切替' });
  await editor.getByRole('checkbox', { name: 'トラック行' }).check();
  await editor.getByRole('checkbox', { name: 'ピアノロールの空白' }).check();
  await choosePointerInput(editor, 'クリック');
  await captureInputButton(page, editor, 'left', ['Alt']);
  await expect(
    editor
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('Alt+左クリック');
  await editor.getByRole('button', { name: '追加', exact: true }).click();

  const surface = dialog.getByRole('table', { name: SURFACE_TABLE });
  const tracks = dialog.getByRole('table', { name: 'トラック一覧の開始割当' });
  const surfaceRow = surface
    .locator('tbody')
    .filter({ has: page.getByText('スナップ切替', { exact: true }) })
    .locator('tr')
    .filter({ hasText: 'Alt+左クリック' });
  const trackRow = tracks
    .locator('tbody')
    .filter({ has: page.getByText('スナップ切替', { exact: true }) })
    .locator('tr')
    .filter({ hasText: 'Alt+左クリック' });
  await expect(surfaceRow.locator('.mouse-binding-other-table')).toHaveText(
    '（トラック一覧でも使う）',
  );
  await expect(trackRow.locator('.mouse-binding-other-table')).toHaveText(
    '（ピアノロール・鍵盤・トネッツ図でも使う）',
  );
  await trackRow
    .getByRole('button', { name: 'スナップ切替のAlt+左クリックを編集' })
    .click();
  const edit = page.getByRole('dialog', { name: 'スナップ切替' });
  await expect(
    edit.getByRole('checkbox', { name: 'ピアノロールの空白' }),
  ).toBeChecked();
  await expect(
    edit.getByRole('checkbox', { name: 'トラック行' }),
  ).toBeChecked();
  await edit.getByRole('checkbox', { name: 'トラック行' }).uncheck();
  await edit.getByRole('button', { name: '変更', exact: true }).click();
  await expect(surfaceRow.locator('.mouse-binding-other-table')).toHaveCount(0);
  await expect(
    surfaceRow.locator('td[data-context="roll-empty"]'),
  ).toHaveAttribute('data-state', 'used');
  await expect(trackRow).toHaveCount(0);
});

test('keeps identical assignments separate until they are explicitly integrated', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  let editor = page.getByRole('dialog', { name: '操作を追加' });
  await editor.getByLabel('操作').selectOption({ label: 'メニュー' });
  await captureInputButton(page, editor, 'right');
  await editor.getByRole('checkbox', { name: 'ベロシティの背景' }).check();
  await expect(
    editor.getByText(
      '同じ入力と操作の行がほかにあります。別の行として保存します。',
      { exact: true },
    ),
  ).toBeVisible();
  await editor.getByRole('button', { name: '追加', exact: true }).click();

  const surface = dialog.getByRole('table', { name: SURFACE_TABLE });
  let menuRows = surface
    .locator('tbody')
    .filter({ has: page.getByText('メニュー', { exact: true }) })
    .locator('tr')
    .filter({ hasText: '右クリック' });
  await expect(menuRows).toHaveCount(2);
  await expect(
    menuRows.nth(0).getByRole('button', { name: /を上の行と統合$/ }),
  ).toHaveCount(0);
  await expect(
    menuRows
      .nth(1)
      .getByRole('button', { name: 'メニューの右クリックを上の行と統合' }),
  ).toBeVisible();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings.filter(
        (binding: PointerBinding) =>
          binding.action.kind === 'menu' &&
          binding.trigger.kind === 'click' &&
          binding.trigger.button === 'right',
      ).length;
    })
    .toBe(2);
  await menuRows
    .nth(0)
    .getByRole('button', { name: 'メニューの右クリックを編集' })
    .click();
  editor = page.getByRole('dialog', { name: 'メニュー' });
  for (const context of ['ピアノロールの空白', 'ノート本体', 'ノートの左端'])
    await editor.getByRole('checkbox', { name: context }).uncheck();
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  await expect(menuRows).toHaveCount(2);
  await expect(
    menuRows.nth(0).getByRole('button', { name: 'メニューの右クリックを編集' }),
  ).toBeFocused();
  await expect(menuRows.nth(0).locator('[data-state="used"]')).toHaveCount(1);
  await expect(menuRows.nth(1).locator('[data-state="used"]')).toHaveCount(1);
  await expect(
    menuRows.nth(0).getByRole('button', { name: /を上の行と統合$/ }),
  ).toHaveCount(0);
  await expect(
    menuRows
      .nth(1)
      .getByRole('button', { name: 'メニューの右クリックを上の行と統合' }),
  ).toBeVisible();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings
        .filter(
          (binding: PointerBinding) =>
            binding.action.kind === 'menu' &&
            binding.trigger.kind === 'click' &&
            binding.trigger.button === 'right',
        )
        .map((binding: PointerBinding) => binding.contexts);
    })
    .toEqual([['note-right-edge'], ['velocity-background']]);
  await menuRows
    .nth(1)
    .getByRole('button', { name: 'メニューの右クリックを編集' })
    .click();
  editor = page.getByRole('dialog', { name: 'メニュー' });
  await editor.getByRole('checkbox', { name: 'ベロシティの背景' }).uncheck();
  for (const context of [
    'ピアノロールの空白',
    'ノート本体',
    'ノートの左端',
    'ノートの右端',
  ])
    await editor.getByRole('checkbox', { name: context }).check();
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  await expect(menuRows).toHaveCount(2);
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings.filter(
        (binding: PointerBinding) =>
          binding.action.kind === 'menu' &&
          binding.trigger.kind === 'click' &&
          binding.trigger.button === 'right',
      ).length;
    })
    .toBe(2);
  await page.reload();
  await page.getByTestId('mouse-settings-open').click();
  const restored = page.getByRole('dialog', { name: 'マウス操作' });
  menuRows = restored
    .getByRole('table', { name: SURFACE_TABLE })
    .locator('tbody')
    .filter({ has: page.getByText('メニュー', { exact: true }) })
    .locator('tr')
    .filter({ hasText: '右クリック' });
  await expect(menuRows).toHaveCount(2);
  await menuRows
    .nth(1)
    .getByRole('button', { name: 'メニューの右クリックを上の行と統合' })
    .click();
  await expect(menuRows).toHaveCount(1);
  await expect(
    menuRows.getByRole('button', { name: 'メニューの右クリックを編集' }),
  ).toBeFocused();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings.filter(
        (binding: PointerBinding) =>
          binding.action.kind === 'menu' &&
          binding.trigger.kind === 'click' &&
          binding.trigger.button === 'right',
      ).length;
    })
    .toBe(1);
  await page.reload();
  await page.getByTestId('mouse-settings-open').click();
  await expect(
    page
      .getByRole('table', { name: SURFACE_TABLE })
      .locator('tbody')
      .filter({ has: page.getByText('メニュー', { exact: true }) })
      .locator('tr')
      .filter({ hasText: '右クリック' }),
  ).toHaveCount(1);
});

test('preselects a location when a new input allows exactly one', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  const editor = page.getByRole('dialog', { name: '操作を追加' });
  await editor
    .getByLabel('操作')
    .selectOption({ label: 'ベロシティカーブ入力' });
  await expect(editor.getByRole('group', { name: '入力の種類' })).toHaveCount(
    0,
  );
  await expect(
    editor.getByRole('checkbox', { name: 'ベロシティの背景' }),
  ).toBeChecked();
  await expect(
    editor.locator(
      '.mouse-binding-table--selector td.mouse-binding-selector-cell input:not(:disabled)',
    ),
  ).toHaveCount(1);
  await expect(
    editor.getByRole('heading', { name: 'トラック一覧', exact: true }),
  ).toHaveCount(0);
  await editor.getByRole('button', { name: 'キャンセル' }).click();
});

test('edits an input and locations together for a supported operation', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  let editor = page.getByRole('dialog', { name: '操作を追加' });
  await editor.getByLabel('操作').selectOption({ label: '再生位置を移動' });
  await choosePointerInput(editor, 'ダブルクリック');
  await captureInputButton(page, editor, 'left', ['Shift']);
  await editor.getByRole('checkbox', { name: '時間軸', exact: true }).check();
  await editor.getByRole('checkbox', { name: '時間軸の印' }).check();
  await editor.getByRole('button', { name: '追加', exact: true }).click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.action.kind === 'head-scrub' &&
          binding.trigger.kind === 'double-click' &&
          binding.trigger.button === 'left' &&
          binding.modifiers.length === 1 &&
          binding.modifiers[0] === 'shift' &&
          binding.contexts.includes('time-axis') &&
          binding.contexts.includes('time-marker'),
      );
    })
    .toBe(true);

  await dialog
    .getByRole('table', { name: SURFACE_TABLE })
    .getByRole('button', {
      name: '再生位置を移動のShift+左ダブルクリックを編集',
    })
    .click();
  editor = page.getByRole('dialog', { name: '再生位置を移動' });
  const selectionTable = editor.getByRole('table', {
    name: SURFACE_TABLE,
  });
  await expect(
    selectionTable.locator(
      'tbody[data-action="original"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('Shift+左ダブルクリック');
  await expect(editor.locator('.mouse-binding-original')).toHaveCount(0);
  await expect(
    editor.getByRole('checkbox', { name: '時間軸', exact: true }),
  ).toBeChecked();
  await expect(
    editor.getByRole('checkbox', { name: '時間軸の印' }),
  ).toBeChecked();
  await choosePointerInput(editor, 'クリック');
  await expect(
    editor.getByRole('checkbox', { name: '時間軸の印' }),
  ).toBeChecked();
  await expect(
    editor.getByRole('checkbox', { name: '時間軸', exact: true }),
  ).toBeChecked();
  await editor.getByRole('checkbox', { name: '時間軸の印' }).uncheck();
  await captureInputButton(page, editor, 'middle', ['Shift']);
  await expect(
    selectionTable.locator(
      'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('Shift+中クリック');
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings
        .filter(
          (binding: PointerBinding) =>
            binding.action.kind === 'head-scrub' &&
            binding.trigger.kind === 'click' &&
            binding.trigger.button === 'middle' &&
            binding.modifiers.length === 1 &&
            binding.modifiers[0] === 'shift',
        )
        .map((binding: PointerBinding) => binding.contexts);
    })
    .toEqual([['time-axis']]);
});

test('keeps press cancellations in a location-free list', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const startSection = dialog.locator('.mouse-settings-section').first();
  const pressList = startSection.getByRole('list', { name: '操作中の割当' });
  await expect(pressList).toContainText('右ボタンを押す');
  await expect(
    startSection.getByRole('table', { name: SURFACE_TABLE }),
  ).not.toContainText('右ボタンを押す');
  await expect(pressList.locator('[data-place="true"]')).toHaveCount(0);
  await startSection
    .getByRole('button', { name: '操作中の割当に操作を追加' })
    .click();
  const editor = page.getByRole('dialog', { name: '操作を追加' });
  await editor.getByLabel('操作').selectOption({ label: '操作を取り消す' });
  await expect(editor.getByRole('group', { name: '入力の種類' })).toHaveCount(
    0,
  );
  await expect(editor.getByRole('group', { name: '場所' })).toHaveCount(0);
  await expect(
    editor.getByRole('checkbox', { name: '完全一致' }),
  ).not.toBeChecked();
  await captureInputButton(page, editor, 'middle', ['Shift']);
  await editor.getByRole('button', { name: '追加', exact: true }).click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.contexts.length === 1 &&
          binding.contexts[0] === 'active-gesture' &&
          binding.trigger.kind === 'press' &&
          binding.trigger.button === 'middle' &&
          binding.modifiers.includes('shift') &&
          binding.action.kind === 'cancel',
      );
    })
    .toBe(true);

  await pressList
    .getByRole('button', {
      name: '操作を取り消すのShift+中ボタンを押すを編集',
    })
    .click();
  const edit = page.getByRole('dialog', { name: '操作を取り消す' });
  const editRowOrder = await edit
    .locator('.mouse-binding-form')
    .evaluate((form) => {
      const children = Array.from(form.children);
      const inputRow = form
        .querySelector('.mouse-binding-input-field')
        ?.closest('.mouse-setting-row');
      const original = form.querySelector('.mouse-binding-original');
      const candidate = form.querySelector('.mouse-binding-candidate-row');
      if (!inputRow || !original || !candidate)
        throw new Error('取消割当の表示行を取得できません。');
      return [inputRow, original, candidate].map((element) =>
        children.indexOf(element),
      );
    });
  expect(editRowOrder.every((index) => index >= 0)).toBe(true);
  expect(editRowOrder[0]).toBeLessThan(editRowOrder[1]!);
  expect(editRowOrder[1]).toBeLessThan(editRowOrder[2]!);
  await expect(
    edit.getByRole('checkbox', { name: '完全一致' }),
  ).not.toBeChecked();
  await edit.screenshot({
    path: 'test-results/operation-cancel-edit-1280.png',
  });
  await edit.getByRole('button', { name: 'キャンセル' }).click();
});

test('aligns start and helper columns and captures wide and narrow layouts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const pointerSection = dialog.locator('.mouse-settings-section').first();
  const surface = pointerSection.getByRole('table', {
    name: SURFACE_TABLE,
  });
  const tracks = pointerSection.getByRole('table', {
    name: 'トラック一覧の開始割当',
  });
  const helperSection = dialog.locator('.mouse-settings-section').nth(1);
  const noteHelpers = helperSection.getByRole('table', {
    name: 'ノートの操作の補助割当',
  });
  const rangeHelpers = helperSection.getByRole('table', {
    name: '範囲選択の補助割当',
  });
  const helperAltOff = noteHelpers
    .locator('tbody[data-effect]')
    .filter({ has: page.getByText('一時スナップ: OFF', { exact: true }) })
    .locator('tr')
    .filter({ has: page.getByText('Alt', { exact: true }) });
  const pitchPan = surface
    .locator('tbody')
    .filter({ has: page.getByText('パン（音高）', { exact: true }) })
    .locator('tr')
    .filter({ hasText: 'ホイール縦' });
  const noteInput = surface
    .locator('tbody')
    .filter({ has: page.getByText('ノート入力', { exact: true }) })
    .locator('tr')
    .filter({ hasText: '左クリック' });
  const tableWrapStyle = await surface.evaluate((table) => {
    const wrapper = table.parentElement;
    if (wrapper === null) return null;
    const style = window.getComputedStyle(wrapper);
    return { maxHeight: style.maxHeight, overflowY: style.overflowY };
  });
  expect(tableWrapStyle).toEqual({ maxHeight: 'none', overflowY: 'visible' });
  const commonContexts = ['roll-empty', 'keyboard', 'tonnetz-node'];
  for (const row of [pitchPan, noteInput])
    await expect(row.locator('[data-state="used"]')).toHaveCount(
      row === pitchPan ? 8 : 3,
    );
  const commonCenters = await Promise.all(
    commonContexts.map(async (context) => {
      const pitchMark = await pitchPan
        .locator(
          `td[data-context="${context}"][data-state="used"] > span[aria-hidden="true"]`,
        )
        .boundingBox();
      const inputMark = await noteInput
        .locator(
          `td[data-context="${context}"][data-state="used"] > span[aria-hidden="true"]`,
        )
        .boundingBox();
      const heading = await surface
        .locator(`thead th[data-context="${context}"]`)
        .boundingBox();
      if (pitchMark === null || inputMark === null || heading === null)
        throw new Error('共有する場所列の印の位置を取得できません。');
      return [
        pitchMark.x + pitchMark.width / 2,
        inputMark.x + inputMark.width / 2,
        heading.x + heading.width / 2,
      ] as const;
    }),
  );
  for (const [pitchCenter, inputCenter, headingCenter] of commonCenters) {
    expect(Math.abs(pitchCenter - inputCenter)).toBeLessThanOrEqual(1);
    expect(Math.abs(pitchCenter - headingCenter)).toBeLessThanOrEqual(1);
  }
  const orderedColumns = await noteInput.evaluate((row) => {
    const operation = row
      .querySelector('[scope="rowgroup"]')!
      .getBoundingClientRect();
    const input = row
      .querySelector('.mouse-binding-input-cell')!
      .getBoundingClientRect();
    const place = row
      .querySelector('[data-place="true"]')!
      .getBoundingClientRect();
    const actions = row
      .querySelector('.mouse-binding-row-actions')!
      .getBoundingClientRect();
    return [operation.left, input.left, place.left, actions.left];
  });
  expect(orderedColumns[0]).toBeLessThan(orderedColumns[1]!);
  expect(orderedColumns[1]).toBeLessThan(orderedColumns[2]!);
  expect(orderedColumns[2]).toBeLessThan(orderedColumns[3]!);
  await expect(surface).not.toContainText('編集対象トラックを選択');
  await expect(tracks.locator('tbody tr')).toHaveCount(7);
  await expect(tracks.locator('thead')).not.toContainText('ノート');
  await expect(surface.locator('thead th[data-place="true"]')).toHaveCount(10);
  await expect(
    pointerSection.locator('.mouse-binding-table input[type="checkbox"]'),
  ).toHaveCount(0);
  await expect(
    surface
      .locator('thead th[scope="colgroup"]')
      .filter({ hasText: 'ピアノロール' }),
  ).toHaveCSS('white-space', 'nowrap');
  await expect(surface.locator('thead tr:first-child th').nth(0)).toHaveCSS(
    'text-align',
    'left',
  );
  await expect(surface.locator('thead tr:first-child th').nth(1)).toHaveCSS(
    'text-align',
    'left',
  );
  await expect(tracks.locator('thead tr:first-child th').nth(0)).toHaveCSS(
    'text-align',
    'left',
  );
  await expect(tracks.locator('thead tr:first-child th').nth(1)).toHaveCSS(
    'text-align',
    'left',
  );
  await expect(noteInput.locator('.mouse-binding-places-summary')).toBeHidden();
  const noteHeader = noteHelpers.locator('thead th').nth(2);
  await expect(noteHeader).toHaveText('入力');
  await expect(noteHelpers.locator('thead th').nth(3)).toHaveText('移動');
  await expect(noteHelpers.locator('thead th').nth(4)).toHaveText('リサイズ');
  const actionHeader = surface
    .locator('thead th[scope="col"]')
    .filter({ hasText: '編集・削除' });
  const actionHeaderBox = await actionHeader.boundingBox();
  const actionBox = await noteInput
    .locator('.mouse-binding-row-actions')
    .boundingBox();
  if (actionHeaderBox === null || actionBox === null)
    throw new Error('編集列の位置を取得できません。');
  expect(
    Math.abs(
      actionHeaderBox.x +
        actionHeaderBox.width / 2 -
        (actionBox.x + actionBox.width / 2),
    ),
  ).toBeLessThanOrEqual(1);
  const operationBox = await noteInput
    .locator('[scope="rowgroup"]')
    .boundingBox();
  const addBox = await noteInput
    .locator('.mouse-binding-add-cell')
    .boundingBox();
  if (operationBox === null || addBox === null)
    throw new Error('操作名と追加ボタンの位置を取得できません。');
  expect(Math.abs(operationBox.y - addBox.y)).toBeLessThanOrEqual(1);
  const pointerAddHeading = await surface
    .getByRole('columnheader', { name: '追加', exact: true })
    .boundingBox();
  const pointerAddButton = await noteInput
    .locator('.mouse-binding-add-cell button')
    .boundingBox();
  if (pointerAddHeading === null || pointerAddButton === null)
    throw new Error('開始割当の追加見出しとボタン位置を取得できません。');
  expect(
    Math.abs(
      pointerAddHeading.x +
        pointerAddHeading.width / 2 -
        (pointerAddButton.x + pointerAddButton.width / 2),
    ),
  ).toBeLessThanOrEqual(1);

  for (const scope of ['input', 'move', 'resize']) {
    const marker = await helperAltOff
      .locator(
        `td[data-scope="${scope}"][data-state="used"] span[aria-hidden="true"]`,
      )
      .boundingBox();
    const heading = await noteHelpers
      .locator(`thead th[data-scope="${scope}"]`)
      .boundingBox();
    if (marker === null || heading === null)
      throw new Error('補助割当のscope列位置を取得できません。');
    expect(
      Math.abs(marker.x + marker.width / 2 - (heading.x + heading.width / 2)),
    ).toBeLessThanOrEqual(1);
    await expect(
      helperAltOff.locator(`td[data-scope="${scope}"]`),
    ).not.toHaveAttribute('aria-label', /.+/);
  }
  await expect(
    noteHelpers.locator('.mouse-binding-places-summary:visible'),
  ).toHaveCount(0);
  await expect(rangeHelpers.locator('thead th[data-scope]')).toHaveCount(2);
  const helperHeader = noteHelpers.locator('thead th').nth(0);
  const helperHeading = helperAltOff.locator('[scope="rowgroup"]');
  await expect(helperHeader).toHaveCSS('text-align', 'left');
  const helperHeaderBox = await helperHeader.boundingBox();
  const helperHeadingBox = await helperHeading.boundingBox();
  if (helperHeaderBox === null || helperHeadingBox === null)
    throw new Error('補助割当の効果列位置を取得できません。');
  expect(Math.abs(helperHeaderBox.x - helperHeadingBox.x)).toBeLessThanOrEqual(
    1,
  );
  const helperActionHeader = noteHelpers.locator('thead th').nth(5);
  await expect(helperActionHeader).toHaveText('編集・削除');
  const helperActionBox = await helperAltOff
    .locator('.mouse-binding-row-actions')
    .boundingBox();
  const helperActionHeaderBox = await helperActionHeader.boundingBox();
  if (helperActionBox === null || helperActionHeaderBox === null)
    throw new Error('補助割当の編集列位置を取得できません。');
  expect(
    Math.abs(
      helperActionHeaderBox.x +
        helperActionHeaderBox.width / 2 -
        (helperActionBox.x + helperActionBox.width / 2),
    ),
  ).toBeLessThanOrEqual(1);
  const helperEffectBox = await helperAltOff
    .locator('[scope="rowgroup"]')
    .boundingBox();
  const helperAddBox = await helperAltOff
    .locator('.mouse-binding-add-cell')
    .boundingBox();
  if (helperEffectBox === null || helperAddBox === null)
    throw new Error('補助割当の効果名と追加ボタンの位置を取得できません。');
  expect(Math.abs(helperEffectBox.y - helperAddBox.y)).toBeLessThanOrEqual(1);
  const helperAddHeading = await noteHelpers
    .getByRole('columnheader', { name: '追加', exact: true })
    .boundingBox();
  const helperAddButton = await helperAltOff
    .locator('.mouse-binding-add-cell button')
    .boundingBox();
  if (helperAddHeading === null || helperAddButton === null)
    throw new Error('補助割当の追加見出しとボタン位置を取得できません。');
  expect(
    Math.abs(
      helperAddHeading.x +
        helperAddHeading.width / 2 -
        (helperAddButton.x + helperAddButton.width / 2),
    ),
  ).toBeLessThanOrEqual(1);

  const content = dialog.locator('.mouse-settings-content');
  const scrollToHelperSection = async () => {
    const sectionBox = await helperSection.boundingBox();
    const contentBox = await content.boundingBox();
    if (sectionBox === null || contentBox === null)
      throw new Error('補助割当表の位置を取得できません。');
    await content.evaluate((element, offset) => {
      element.scrollTop += offset;
    }, sectionBox.y - contentBox.y);
  };
  await content.evaluate((element) => {
    element.scrollTop = 460;
  });
  await expect
    .poll(async () => {
      const header = await surface.locator('thead').boundingBox();
      const contentBox = await content.boundingBox();
      return header && contentBox ? header.y - contentBox.y : null;
    })
    .toBeGreaterThanOrEqual(0);
  const stickyOffset = await surface.locator('thead').evaluate((element) => {
    const contentElement = element.closest('.mouse-settings-content');
    if (!contentElement) return null;
    return (
      element.getBoundingClientRect().top -
      contentElement.getBoundingClientRect().top
    );
  });
  expect(stickyOffset).toBeLessThanOrEqual(8);
  await content.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.screenshot({ path: 'test-results/layout-1280.png' });
  await scrollToHelperSection();
  await page.screenshot({ path: 'test-results/layout-helpers-1280.png' });

  await page.setViewportSize({ width: 720, height: 900 });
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
  await expect(noteInput.locator('.mouse-binding-places-summary')).toHaveText(
    'ピアノロールの空白、鍵盤、トネッツのノード',
  );
  await expect(
    noteInput.locator('.mouse-binding-places-summary'),
  ).toBeVisible();
  await expect(
    helperAltOff.locator('.mouse-binding-places-summary'),
  ).toHaveText('ノートの入力、ノートの移動、ノートのリサイズ');
  await expect(
    helperAltOff.locator('.mouse-binding-places-summary'),
  ).toBeVisible();
  await expect(
    surface.locator('thead th[data-place="true"]:visible'),
  ).toHaveCount(0);
  await expect(noteHelpers.locator('thead th[data-scope]:visible')).toHaveCount(
    0,
  );
  await expect(helperAltOff.locator('td[data-scope]:visible')).toHaveCount(0);
  await expect(noteInput.locator('td[data-place="true"]:visible')).toHaveCount(
    0,
  );
  const narrowActionHeaderBox = await actionHeader.boundingBox();
  const narrowActionBox = await noteInput
    .locator('.mouse-binding-row-actions')
    .boundingBox();
  if (narrowActionHeaderBox === null || narrowActionBox === null)
    throw new Error('狭い配置の編集列の位置を取得できません。');
  expect(
    Math.abs(
      narrowActionHeaderBox.x +
        narrowActionHeaderBox.width / 2 -
        (narrowActionBox.x + narrowActionBox.width / 2),
    ),
  ).toBeLessThanOrEqual(1);
  const narrowOperationBox = await noteInput
    .locator('[scope="rowgroup"]')
    .boundingBox();
  const narrowAddBox = await noteInput
    .locator('.mouse-binding-add-cell')
    .boundingBox();
  if (narrowOperationBox === null || narrowAddBox === null)
    throw new Error('狭い配置の操作名と追加ボタンの位置を取得できません。');
  expect(Math.abs(narrowOperationBox.y - narrowAddBox.y)).toBeLessThanOrEqual(
    1,
  );
  const narrowPointerAddHeading = await surface
    .getByRole('columnheader', { name: '追加', exact: true })
    .boundingBox();
  const narrowPointerAddButton = await noteInput
    .locator('.mouse-binding-add-cell button')
    .boundingBox();
  if (narrowPointerAddHeading === null || narrowPointerAddButton === null)
    throw new Error('狭い開始割当の追加見出しとボタン位置を取得できません。');
  expect(
    Math.abs(
      narrowPointerAddHeading.x +
        narrowPointerAddHeading.width / 2 -
        (narrowPointerAddButton.x + narrowPointerAddButton.width / 2),
    ),
  ).toBeLessThanOrEqual(1);
  const summaryNames = await helperAltOff
    .locator('.mouse-binding-summary-name')
    .all();
  for (const summaryName of summaryNames)
    await expect(summaryName).toHaveCSS('white-space', 'nowrap');
  const narrowHelperAddHeading = await noteHelpers
    .getByRole('columnheader', { name: '追加', exact: true })
    .boundingBox();
  const narrowHelperAddButton = await helperAltOff
    .locator('.mouse-binding-add-cell button')
    .boundingBox();
  if (narrowHelperAddHeading === null || narrowHelperAddButton === null)
    throw new Error('狭い補助割当の追加見出しとボタン位置を取得できません。');
  expect(
    Math.abs(
      narrowHelperAddHeading.x +
        narrowHelperAddHeading.width / 2 -
        (narrowHelperAddButton.x + narrowHelperAddButton.width / 2),
    ),
  ).toBeLessThanOrEqual(1);
  await content.evaluate((element) => {
    element.scrollTop = 0;
  });
  await page.screenshot({ path: 'test-results/layout-720.png' });
  await scrollToHelperSection();
  await page.screenshot({ path: 'test-results/layout-helpers-720.png' });
});

test('accepts keyed assignments, displays them, and preserves a key while editing its place', async ({
  page,
}) => {
  const keyedBinding: PointerBinding = {
    contexts: ['roll-empty'],
    trigger: { kind: 'click', button: 'left' },
    modifiers: [],
    key: ' ',
    action: { kind: 'menu' },
  };
  const keyedGesture: MousePreferences['gestureModifiers'][number] = {
    scopes: ['move'],
    modifiers: [],
    key: 'R',
    effect: { kind: 'duplicate' },
  };
  await installSettings(page, {
    ...defaults.mouse,
    bindings: [...defaults.mouse.bindings, keyedBinding],
    gestureModifiers: [...defaults.mouse.gestureModifiers, keyedGesture],
  });
  await page.goto('/');
  await expectSavedMousePreferencesAccepted(page);
  await page.getByTestId('mouse-settings-open').click();

  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const surface = dialog.locator('.mouse-binding-table--surface');
  const keyedRow = surface
    .locator('tbody tr')
    .filter({ hasText: 'Space+左クリック' });
  await expect(keyedRow).toHaveCount(1);
  await expect(
    keyedRow.locator(
      '.mouse-binding-input-cell > span:not(.mouse-binding-places-summary)',
    ),
  ).toHaveText('Space+左クリック');

  const helperKey = dialog
    .locator(
      '.mouse-binding-table--gesture .mouse-binding-input-cell > span:not(.mouse-binding-places-summary)',
    )
    .filter({ hasText: /^R$/ });
  await expect(helperKey).toHaveCount(1);
  await expect(helperKey).toHaveText('R');

  await keyedRow
    .getByRole('button', { name: 'メニューのSpace+左クリックを編集' })
    .click();
  const editor = page.getByRole('dialog', { name: 'メニュー' });
  await expect(
    editor
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="original"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('Space+左クリック');
  await editor
    .getByRole('checkbox', { name: 'ノート本体', exact: true })
    .check();
  await editor
    .getByRole('checkbox', { name: 'ピアノロールの空白', exact: true })
    .uncheck();
  await editor.getByRole('button', { name: '変更', exact: true }).click();

  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.key === 'Space' &&
          binding.contexts.length === 1 &&
          binding.contexts[0] === 'note-body' &&
          binding.trigger.kind === 'click' &&
          binding.trigger.button === 'left' &&
          binding.action.kind === 'menu',
      );
    })
    .toBe(true);
  await expect(
    surface
      .locator('tbody tr')
      .filter({ hasText: 'Space+左クリック' })
      .locator('td[data-context="note-body"]'),
  ).toHaveAttribute('data-state', 'used');
});

test('captures Space with a note drag and saves the normalized key', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('table', { name: SURFACE_TABLE })
    .getByRole('button', { name: 'ノート移動の左ドラッグを編集' })
    .click();
  const editor = page.getByRole('dialog', { name: 'ノート移動' });
  await editor.screenshot({
    path: 'test-results/start-note-move-edit-1280.png',
  });
  await expect(
    editor.getByRole('table', { name: 'トラック一覧の開始割当' }),
  ).toHaveCount(0);
  const capture = editor.getByRole('group', { name: '入力', exact: true });
  await expect(capture).toBeFocused();
  await expect(capture).toHaveText('左ボタン');
  const descriptionId = await capture.getAttribute('aria-describedby');
  await expect(editor.locator(`#${descriptionId}`)).toHaveText(
    'ドラッグに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。',
  );
  await captureInputButton(page, editor, 'left', ['Space']);
  await expect(capture).toHaveText('Space+左ボタン');

  await expect(
    editor
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('Space+左ドラッグ');
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.action.kind === 'move-note' &&
          binding.trigger.kind === 'drag' &&
          binding.key === 'Space',
      );
    })
    .toBe(true);
  await expectSavedMousePreferencesAccepted(page);
});

test('starts a pointer assignment empty until a button is pressed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  const candidate = page.getByRole('dialog', { name: '操作を追加' });
  await candidate.getByLabel('操作').selectOption({ label: 'ノート入力' });
  await expect(
    candidate.getByRole('radio', { name: 'クリック', exact: true }),
  ).toBeChecked();
  await candidate.getByRole('checkbox', { name: 'ピアノロールの空白' }).check();
  const input = candidate.getByRole('group', { name: '入力', exact: true });
  const add = candidate.getByRole('button', { name: '追加', exact: true });
  await expect(input).toHaveText('ここでボタンを押してください');
  await expect(add).toBeDisabled();
  await expect(
    candidate.getByText(
      '同じ入力と操作の行がほかにあります。別の行として保存します。',
      { exact: true },
    ),
  ).toHaveCount(0);
  await input.focus();
  await page.keyboard.down('Control');
  await expect(input).toHaveText('ここでボタンを押してください');
  await page.keyboard.up('Control');
  await candidate.screenshot({ path: 'test-results/mouse-operation-add.png' });
  await captureInputButton(page, candidate, 'left', ['Control']);
  await expect(input).toHaveText('Ctrl+左ボタン');
  await expect(add).toBeEnabled();
});

test('records button presses without inferring click count and prevents defaults', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('button', { name: 'ノート入力の左クリックを編集' })
    .click();
  const editor = page.getByRole('dialog', { name: 'ノート入力' });
  const capture = editor.getByRole('group', { name: '入力', exact: true });
  const descriptionId = await capture.getAttribute('aria-describedby');
  await expect(editor.locator(`#${descriptionId}`)).toHaveText(
    'クリックに使うボタンを、ここで押してください。そのとき押しているキーも組み合わせます。',
  );
  await expect(capture).toBeFocused();
  await expect(capture).toHaveText('左ボタン');
  const candidateRow = editor
    .getByRole('table', { name: SURFACE_TABLE })
    .locator(
      'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
    );
  await expect(candidateRow).toHaveText('左クリック');
  const bounds = await capture.boundingBox();
  if (bounds === null) throw new Error('取得領域の位置を取得できません。');
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;

  await page.keyboard.down('Control');
  await page.keyboard.down('r');
  await page.keyboard.up('r');
  await page.keyboard.up('Control');
  await expect(capture).toHaveText('左ボタン');
  await expect(candidateRow).toHaveText('左クリック');
  await page.keyboard.down('Control');
  await expect(capture).toHaveText('左ボタン');
  await expect(candidateRow).toHaveText('左クリック');
  await page.keyboard.up('Control');
  await expect(capture).toHaveText('左ボタン');
  await expect(candidateRow).toHaveText('左クリック');
  await captureInputButton(page, editor, 'left', ['Control', 'r']);
  await expect(capture).toHaveText('Ctrl+R+左ボタン');
  await captureInputButton(page, editor, 'left');
  await expect(capture).toHaveText('左ボタン');
  const exact = editor.getByRole('checkbox', { name: '完全一致' });
  await page.keyboard.press('Tab');
  await expect(exact).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(capture).toBeFocused();

  await page.mouse.click(x, y, { clickCount: 1 });
  await expect(
    editor
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('左クリック');
  await page.mouse.click(x, y, { clickCount: 2 });
  await expect(capture).toHaveText('左ボタン');
  await expect(
    editor
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('左クリック');
  await choosePointerInput(editor, 'ダブルクリック');
  await expect(capture).toHaveText('左ボタン');
  await expect(
    editor
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('左ダブルクリック');

  const contextMenuPrevented = await capture.evaluate((element) => {
    const event = new MouseEvent('contextmenu', {
      bubbles: true,
      cancelable: true,
    });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  await page.mouse.click(x, y, { button: 'right' });
  expect(contextMenuPrevented).toBe(true);
  await expect(capture).toHaveText('右ボタン');
  await expect(
    editor
      .getByRole('table', { name: SURFACE_TABLE })
      .locator(
        'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
      ),
  ).toHaveText('右ダブルクリック');

  const middleMouseDownPrevented = await capture.evaluate((element) => {
    const event = new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 1,
    });
    element.dispatchEvent(event);
    return event.defaultPrevented;
  });
  await captureInputButton(page, editor, 'middle');
  expect(middleMouseDownPrevented).toBe(true);
  await expect(capture).toHaveText('中ボタン');
  await capture.focus();
  await page.keyboard.press('Escape');
  await expect(editor).toBeVisible();
  await expect(capture).toHaveText('中ボタン');
  await editor.getByRole('button', { name: 'キャンセル' }).click();
  await expect(editor).toHaveCount(0);
  await expect(
    dialog.getByRole('button', { name: 'ノート入力の左クリックを編集' }),
  ).toBeVisible();
});

test('takes Escape as a binding key in child modals', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('button', { name: 'ノート入力の左クリックを編集' })
    .click();
  const editor = page.getByRole('dialog', { name: 'ノート入力' });
  const capture = editor.getByRole('group', { name: '入力', exact: true });
  const candidateRow = editor
    .getByRole('table', { name: SURFACE_TABLE })
    .locator(
      'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
    );

  await expect(capture).toHaveText('左ボタン');
  await page.keyboard.press('Escape');
  await expect(editor).toBeVisible();
  await expect(capture).toHaveText('左ボタン');
  await captureInputButton(page, editor, 'left', ['Escape']);
  await expect(capture).toHaveText('Escape+左ボタン');
  await expect(candidateRow).toHaveText('Escape+左クリック');
  await captureInputButton(page, editor, 'left', ['Tab']);
  await expect(capture).toHaveText('Tab+左ボタン');
  await captureInputButton(page, editor, 'left', ['Escape']);
  await expect(capture).toHaveText('Escape+左ボタン');
  await expect(candidateRow).toHaveText('Escape+左クリック');
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      const binding = stored?.mouse?.bindings.find(
        (candidate: PointerBinding) =>
          candidate.contexts.includes('roll-empty') &&
          candidate.trigger.kind === 'click' &&
          candidate.trigger.button === 'left' &&
          candidate.action.kind === 'input-note',
      );
      return binding?.key ?? null;
    })
    .toBe('Escape');

  const noteTable = dialog.getByRole('table', {
    name: 'ノートの操作の補助割当',
  });
  await noteTable
    .getByRole('button', { name: '一時スナップ: OFFのAltを編集' })
    .click();
  const gestureEditor = page.getByRole('dialog', { name: '一時スナップ: OFF' });
  const keyField = gestureEditor.getByRole('group', {
    name: 'キー',
    exact: true,
  });
  await captureKeys(page, gestureEditor, ['Control', 'Escape']);
  await expect(keyField).toHaveText('Ctrl+Escape');
  await expect(gestureEditor).toBeVisible();
  await captureKeys(page, gestureEditor, ['Escape']);
  await expect(keyField).toHaveText('Escape');
  await page.keyboard.press('Tab');
  await expect(keyField).not.toBeFocused();
  await expect(keyField).toHaveText('Escape');
  await gestureEditor
    .getByRole('button', { name: '変更', exact: true })
    .click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      const binding = stored?.mouse?.gestureModifiers.find(
        (candidate: MousePreferences['gestureModifiers'][number]) =>
          candidate.scopes.includes('move') &&
          candidate.modifiers.length === 0 &&
          candidate.key === 'Escape' &&
          candidate.effect.kind === 'snap' &&
          candidate.effect.value === 'off',
      );
      return binding?.key ?? null;
    })
    .toBe('Escape');

  await page.reload();
  await expectSavedMousePreferencesAccepted(page);
  await page.getByTestId('mouse-settings-open').click();
  const reloadedDialog = page.getByRole('dialog', { name: 'マウス操作' });
  await expect(
    reloadedDialog.getByRole('button', {
      name: 'ノート入力のEscape+左クリックを編集',
    }),
  ).toBeVisible();
  const reloadedNoteTable = reloadedDialog.getByRole('table', {
    name: 'ノートの操作の補助割当',
  });
  await expect(
    reloadedNoteTable.getByRole('button', {
      name: '一時スナップ: OFFのEscapeを編集',
    }),
  ).toBeVisible();

  await reloadedDialog
    .getByRole('button', { name: '補助割当を既定に戻す' })
    .click();
  const restore = page.getByRole('dialog', { name: '補助割当を既定に戻す' });
  await expect(restore).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(restore).toHaveCount(0);
  await expect(
    reloadedNoteTable.getByRole('button', {
      name: '一時スナップ: OFFのEscapeを編集',
    }),
  ).toBeVisible();
});

test('changes the input field only by mouse input', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('button', { name: 'ノート入力の左クリックを編集' })
    .click();
  const editor = page.getByRole('dialog', { name: 'ノート入力' });
  const capture = editor.getByRole('group', { name: '入力', exact: true });
  const candidateRow = editor
    .getByRole('table', { name: SURFACE_TABLE })
    .locator(
      'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
    );
  await expect(capture).toBeFocused();
  await expect(capture).toHaveText('左ボタン');
  await expect(candidateRow).toHaveText('左クリック');

  await page.keyboard.down('Shift');
  await expect(capture).toHaveText('左ボタン');
  await expect(candidateRow).toHaveText('左クリック');
  await page.keyboard.up('Shift');
  await expect(capture).toHaveText('左ボタン');
  await expect(candidateRow).toHaveText('左クリック');

  await page.evaluate(() => {
    document.addEventListener(
      'keydown',
      (event) => {
        setTimeout(() => {
          document.documentElement.dataset.spaceKeydownPrevented = String(
            event.defaultPrevented,
          );
        }, 0);
      },
      { capture: true, once: true },
    );
  });
  await page.keyboard.press('Space');
  await expect(page.locator('html')).toHaveAttribute(
    'data-space-keydown-prevented',
    'true',
  );
  await expect(capture).toHaveText('左ボタン');
  await expect(candidateRow).toHaveText('左クリック');

  await captureInputButton(page, editor, 'middle', ['Shift']);
  await expect(capture).toHaveText('Shift+中ボタン');
  await expect(candidateRow).toHaveText('Shift+中クリック');
  await page.keyboard.down('Alt');
  await page.keyboard.up('Alt');
  await expect(capture).toHaveText('Shift+中ボタン');
  await expect(candidateRow).toHaveText('Shift+中クリック');
  await editor.getByRole('button', { name: 'キャンセル' }).click();

  await dialog
    .getByRole('table', { name: SURFACE_TABLE })
    .getByRole('button', {
      name: 'パン（時間）のShift+ホイール縦か横を編集',
    })
    .click();
  const wheelEditor = page.getByRole('dialog', { name: 'パン（時間）' });
  const wheelCapture = wheelEditor.getByRole('group', {
    name: '入力',
    exact: true,
  });
  const wheelCandidateRow = wheelEditor
    .getByRole('table', { name: SURFACE_TABLE })
    .locator(
      'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
    );
  await expect(wheelCapture).toBeFocused();
  await expect(wheelCapture).toHaveText('Shift+ホイール');
  await expect(wheelCandidateRow).toHaveText('Shift+ホイール縦か横');
  await page.keyboard.down('Control');
  await page.keyboard.up('Control');
  await expect(wheelCapture).toHaveText('Shift+ホイール');
  await expect(wheelCandidateRow).toHaveText('Shift+ホイール縦か横');

  const wheelBounds = await wheelCapture.boundingBox();
  if (wheelBounds === null) throw new Error('入力欄の位置を取得できません。');
  await page.mouse.move(
    wheelBounds.x + wheelBounds.width / 2,
    wheelBounds.y + wheelBounds.height / 2,
  );
  await page.keyboard.down('Control');
  await page.mouse.wheel(100, 0);
  await page.keyboard.up('Control');
  await expect(wheelCapture).toHaveText('Ctrl+ホイール');
  await expect(wheelCandidateRow).toHaveText('Ctrl+ホイール縦か横');
});

test('captures a nonmodifier key while the focus is outside the input field', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('button', { name: 'ノート入力の左クリックを編集' })
    .click();
  const editor = page.getByRole('dialog', { name: 'ノート入力' });
  const capture = editor.getByRole('group', { name: '入力', exact: true });
  const exact = editor.getByRole('checkbox', { name: '完全一致' });
  await exact.focus();
  await page.keyboard.down('r');
  await captureInputButton(page, editor, 'left');
  await page.keyboard.up('r');
  await expect(capture).toHaveText('R+左ボタン');
  await expect(exact).not.toBeChecked();
});

test('captures wheel axes and shows the selected direction meaning', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('table', { name: SURFACE_TABLE })
    .getByRole('button', {
      name: 'パン（時間）のShift+ホイール縦か横を編集',
    })
    .click();
  const panEditor = page.getByRole('dialog', { name: 'パン（時間）' });
  await expect(
    panEditor.getByRole('heading', { name: '機能する場所', exact: true }),
  ).toBeVisible();
  await panEditor.screenshot({
    path: 'test-results/start-pan-time-edit-1280.png',
  });
  await panEditor.getByRole('button', { name: 'キャンセル' }).click();
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  let editor = page.getByRole('dialog', { name: '操作を追加' });
  await editor.getByLabel('操作').selectOption({ label: 'パン（時間）' });
  await choosePointerInput(editor, 'ホイール縦');
  await editor.getByRole('checkbox', { name: 'ピアノロールの空白' }).check();
  const capture = editor.getByRole('group', { name: '入力', exact: true });
  await expect(capture).toHaveText('ホイール');
  const inputDescriptionId = await capture.getAttribute('aria-describedby');
  await expect(editor.locator(`#${inputDescriptionId}`)).toHaveText(
    'ここでホイールを回してください。そのとき押しているキーを組み合わせます。',
  );
  await expect(
    editor.getByRole('radio', { name: 'ホイール縦', exact: true }),
  ).toBeChecked();
  await expect(editor.getByText('縦の回転を使います。')).toHaveCount(0);
  await choosePointerInput(editor, 'ホイール横');
  await expect(
    editor.getByRole('radio', { name: 'ホイール横', exact: true }),
  ).toBeChecked();
  await expect(editor.getByText('横の回転を使います。')).toHaveCount(0);
  await choosePointerInput(editor, 'ホイール縦か横');
  await expect(
    editor.getByRole('radio', { name: 'ホイール縦か横', exact: true }),
  ).toBeChecked();
  await expect(
    editor.getByText('縦の回転を使い、縦がなければ横を使います。', {
      exact: true,
    }),
  ).toBeVisible();
  await choosePointerInput(editor, 'ホイール縦');
  await expect(
    editor.getByText('縦の回転を使い、縦がなければ横を使います。', {
      exact: true,
    }),
  ).toHaveCount(0);
  const bounds = await capture.boundingBox();
  if (bounds === null) throw new Error('取得領域の位置を取得できません。');
  const x = bounds.x + bounds.width / 2;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(x, y);
  const wheelPrevented = page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        document.addEventListener(
          'wheel',
          (event) => setTimeout(() => resolve(event.defaultPrevented), 0),
          { capture: true, once: true },
        );
      }),
  );
  await page.keyboard.down('Control');
  await page.mouse.wheel(100, 0);
  await page.keyboard.up('Control');
  await expect(capture).toHaveText('Ctrl+ホイール');
  await expect(
    editor.getByRole('radio', { name: 'ホイール縦', exact: true }),
  ).toBeChecked();
  await expect(await wheelPrevented).toBe(true);
  await page.mouse.click(x, y);
  await expect(capture).toHaveText('Ctrl+ホイール');
  await editor.screenshot({ path: 'test-results/mouse-wheel-add.png' });
  await expect(
    editor.getByRole('button', { name: '追加', exact: true }),
  ).toBeEnabled();
  await editor.getByRole('button', { name: 'キャンセル' }).click();

  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  editor = page.getByRole('dialog', { name: '操作を追加' });
  await editor.getByLabel('操作').selectOption({ label: 'パン（時間と音高）' });
  await choosePointerInput(editor, 'ホイール縦横');
  await editor.getByRole('checkbox', { name: 'ピアノロールの空白' }).check();
  const twoAxisCapture = editor.getByRole('group', {
    name: '入力',
    exact: true,
  });
  await expect(twoAxisCapture).toHaveText('ホイール');
  await expect(
    editor.getByRole('radio', { name: 'ホイール縦横', exact: true }),
  ).toBeChecked();
  await expect(
    editor.getByText('縦と横の回転を両方使い、二軸に動かします。', {
      exact: true,
    }),
  ).toBeVisible();
});

test('does not infer a wheel input or show a rejection state', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('button', { name: 'ノート入力の左クリックを編集' })
    .click();
  const editor = page.getByRole('dialog', { name: 'ノート入力' });
  const capture = editor.getByRole('group', { name: '入力', exact: true });
  await expect(capture).toHaveText('左ボタン');
  const bounds = await capture.boundingBox();
  if (bounds === null) throw new Error('取得領域の位置を取得できません。');
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  const wheelPrevented = page.evaluate(
    () =>
      new Promise<boolean>((resolve) => {
        document.addEventListener(
          'wheel',
          (event) => setTimeout(() => resolve(event.defaultPrevented), 0),
          { capture: true, once: true },
        );
      }),
  );
  await page.mouse.wheel(0, 200);
  await expect(capture).toHaveText('左ボタン');
  await expect(editor.getByText('この操作には使えない入力です')).toHaveCount(0);
  await expect(capture).not.toHaveAttribute('aria-invalid', 'true');
  await expect(
    editor.getByRole('radio', { name: 'クリック', exact: true }),
  ).toBeChecked();
  await expect(await wheelPrevented).toBe(true);
});

test('keeps an added helper heading empty until a key is captured', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '補助割当に効果を追加' }).click();
  const editor = page.getByRole('dialog', { name: '効果を追加' });
  await editor.getByLabel('効果').selectOption({ label: '複製' });
  const keyField = editor.getByRole('group', { name: 'キー', exact: true });
  const candidateHeading = editor
    .getByRole('table', { name: 'ノートの操作の補助割当' })
    .locator(
      'tbody[data-effect="candidate"] .mouse-binding-input-cell > span:first-child',
    );

  await expect(keyField).toHaveText('ここでキーを押してください');
  await expect(candidateHeading).toHaveText('');
  await editor.screenshot({ path: 'test-results/mouse-helper-empty.png' });
  await captureKeys(page, editor, ['r']);
  await expect(keyField).toHaveText('R');
  await expect(candidateHeading).toHaveText('R');
});

test('captures helper keys without changing them on mouse input', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '補助割当に効果を追加' }).click();
  const editor = page.getByRole('dialog', { name: '効果を追加' });
  await editor.getByLabel('効果').selectOption({ label: '複製' });
  const keyField = editor.getByRole('group', { name: 'キー', exact: true });
  const descriptionId = await keyField.getAttribute('aria-describedby');
  await expect(editor.locator(`#${descriptionId}`)).toHaveText(
    '使うキーを、ここで押してください。同時に押したキーをまとめて使います。',
  );
  const add = editor.getByRole('button', { name: '追加', exact: true });
  await expect(keyField).toHaveText('ここでキーを押してください');
  await expect(add).toBeDisabled();
  await captureKeys(page, editor, ['r']);
  await expect(keyField).toHaveText('R');
  await expect(add).toBeEnabled();
  await editor.screenshot({ path: 'test-results/mouse-helper-value.png' });

  const bounds = await keyField.boundingBox();
  if (bounds === null) throw new Error('キー欄の位置を取得できません。');
  await page.mouse.click(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await expect(keyField).toHaveText('R');
  await captureKeys(page, editor, ['Control', 'Shift']);
  await expect(keyField).toHaveText('Ctrl+Shift');
  await expect(editor.getByRole('button', { name: 'キーを外す' })).toHaveCount(
    0,
  );
  await expect(add).toBeEnabled();
});

test('captures the cancel button press in its child modal', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('button', { name: '操作中の割当に操作を追加' })
    .click();
  const editor = page.getByRole('dialog', { name: '操作を追加' });
  await editor.getByLabel('操作').selectOption({ label: '操作を取り消す' });
  const capture = editor.getByRole('group', { name: '入力', exact: true });
  const descriptionId = await capture.getAttribute('aria-describedby');
  await expect(editor.locator(`#${descriptionId}`)).toHaveText(
    '操作中に押すボタンを、ここで押してください。そのとき押しているキーも組み合わせます。',
  );
  await captureInputButton(page, editor, 'middle');
  const candidateRowOrder = await editor
    .locator('.mouse-binding-form')
    .evaluate((form) => {
      const children = Array.from(form.children);
      const inputRow = form
        .querySelector('.mouse-binding-input-field')
        ?.closest('.mouse-setting-row');
      const candidate = form.querySelector('.mouse-binding-candidate-row');
      if (!inputRow || !candidate)
        throw new Error('取消割当の表示行を取得できません。');
      return [inputRow, candidate].map((element) => children.indexOf(element));
    });
  expect(candidateRowOrder.every((index) => index >= 0)).toBe(true);
  expect(candidateRowOrder[0]).toBeLessThan(candidateRowOrder[1]!);
  await editor.screenshot({
    path: 'test-results/operation-cancel-add-1280.png',
  });
  await expect(
    editor.locator('.mouse-binding-candidate-row [role="status"]'),
  ).toContainText('中ボタンを押す');
});

test('uses Tab and Ctrl+R to capture a key and finish an assignment', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  const editor = page.getByRole('dialog', { name: '操作を追加' });
  const action = editor.getByLabel('操作');
  const noteMoveIndex = await action
    .locator('option')
    .evaluateAll((options) =>
      options.findIndex((option) => option.textContent === 'ノート移動'),
    );
  expect(noteMoveIndex).toBeGreaterThanOrEqual(0);
  await action.press('Home');
  for (let index = 0; index < noteMoveIndex; index += 1)
    await action.press('ArrowDown');
  await expect(action.locator('option:checked')).toHaveText('ノート移動');

  await page.keyboard.press('Tab');
  const capture = editor.getByRole('group', { name: '入力', exact: true });
  await expect(capture).toBeFocused();
  await captureInputButton(page, editor, 'left', ['Control', 'r']);
  await expect(capture).toHaveText('Ctrl+R+左ボタン');
  await page.keyboard.press('Tab');
  const exact = editor.getByRole('checkbox', { name: '完全一致' });
  await expect(exact).toBeFocused();
  await page.keyboard.press('Tab');
  const noteBody = editor.getByRole('checkbox', { name: 'ノート本体' });
  await expect(noteBody).toBeFocused();
  await page.keyboard.press('Space');
  const add = editor.getByRole('button', { name: '追加', exact: true });
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(add).toBeFocused();
  await expect(add).toBeEnabled();
  await page.keyboard.press('Enter');
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.action.kind === 'move-note' && binding.key === 'r',
      );
    })
    .toBe(true);
  await expectSavedMousePreferencesAccepted(page);
});

test('uses shared assignment tables in child editors at wide and narrow widths', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const settings = page.getByRole('dialog', { name: 'マウス操作' });

  await settings
    .getByRole('table', { name: SURFACE_TABLE })
    .getByRole('button', { name: 'ノート入力の左クリックを編集' })
    .click();
  let editor = page.getByRole('dialog', { name: 'ノート入力' });
  await expect(
    editor.getByRole('heading', { name: '機能する場所', exact: true }),
  ).toBeVisible();
  await expect(
    editor.getByRole('table', { name: '編集面の開始割当' }),
  ).toHaveCount(0);
  let startTable = editor.getByRole('table', { name: SURFACE_TABLE });
  const firstColumnHeading = startTable
    .locator('thead th[scope="col"]')
    .first();
  await expect(firstColumnHeading.locator('.visually-hidden')).toHaveText(
    '元と変更後',
  );
  await expect(startTable.locator('thead th[scope="col"]').nth(1)).toHaveText(
    '入力',
  );
  await expect(
    startTable.locator('tbody[data-action="original"] tr'),
  ).toHaveCount(1);
  await expect(
    startTable.locator('tbody[data-action="candidate"] tr'),
  ).toHaveCount(1);
  await expect(
    startTable.locator('thead tr').first().locator('th[scope="colgroup"]'),
  ).toHaveText([
    'ピアノロール',
    'ノート',
    'ベロシティ',
    '時間軸',
    '鍵盤',
    'トネッツ',
  ]);
  await expect(
    startTable.locator('tbody[data-action="original"] th[scope="row"]'),
  ).toHaveText('元');
  await expect(
    startTable.locator(
      'tbody[data-action="original"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('左クリック');
  await expect(
    startTable.locator('tbody[data-action="candidate"] th[scope="row"]'),
  ).toHaveText('変更後');
  await expect(
    startTable.locator(
      'tbody[data-action="candidate"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('左クリック');
  await expect(
    startTable.locator(
      'tbody[data-action="original"] td[data-context="roll-empty"]',
    ),
  ).toHaveAttribute('data-state', 'used');
  const unavailablePlace = startTable.locator(
    'tbody[data-action="candidate"] td[data-context="time-axis"]',
  );
  await expect(unavailablePlace).toHaveAttribute('data-state', 'unavailable');
  await expect(unavailablePlace.locator('input')).toBeDisabled();
  const candidateUsedPlace = startTable.locator(
    'tbody[data-action="candidate"] td[data-context="roll-empty"]',
  );
  const originalUsedPlace = startTable.locator(
    'tbody[data-action="original"] td[data-context="roll-empty"]',
  );
  const readOutline = (cell: typeof candidateUsedPlace) =>
    cell.evaluate((element) => {
      const style = getComputedStyle(element, '::after');
      return {
        borderWidth: style.borderTopWidth,
        borderStyle: style.borderTopStyle,
        borderColor: style.borderTopColor,
        borderRadius: style.borderRadius,
      };
    });
  const [usedOutline, unavailableOutline, originalOutline] = await Promise.all([
    readOutline(candidateUsedPlace),
    readOutline(unavailablePlace),
    readOutline(originalUsedPlace),
  ]);
  expect(usedOutline.borderWidth).toBe('1px');
  expect(usedOutline.borderStyle).toBe('solid');
  expect(usedOutline.borderRadius).toBe('3px');
  expect(unavailableOutline.borderWidth).not.toBe('1px');
  expect(originalOutline.borderWidth).not.toBe('1px');
  const unavailableFill = await unavailablePlace.evaluate(
    (cell) => getComputedStyle(cell).backgroundColor,
  );
  const availableFill = await startTable
    .locator('tbody[data-action="candidate"] td[data-context="roll-empty"]')
    .evaluate((cell) => getComputedStyle(cell).backgroundColor);
  expect(unavailableFill).not.toBe(availableFill);
  await expect(
    editor.getByText('競合はありません。', { exact: true }),
  ).toHaveCount(0);
  const columnWidths = await page.evaluate(() => {
    const listColumn = document.querySelector<HTMLElement>(
      '.mouse-binding-table--surface:not(.mouse-binding-table--selector) col:nth-child(2)',
    );
    const editorColumn = document.querySelector<HTMLElement>(
      '.mouse-binding-table--selector.mouse-binding-table--surface col:nth-child(2)',
    );
    if (!listColumn || !editorColumn)
      throw new Error('編集面の入力列を取得できません。');
    return [
      listColumn.getBoundingClientRect().width,
      editorColumn.getBoundingClientRect().width,
    ];
  });
  expect(Math.abs(columnWidths[0]! - columnWidths[1]!)).toBeLessThanOrEqual(1);
  const statusColumnWidth = await startTable
    .locator('colgroup col:first-child')
    .evaluate((element) => element.getBoundingClientRect().width);
  expect(statusColumnWidth).toBeGreaterThanOrEqual(48);
  expect(statusColumnWidth).toBeLessThanOrEqual(60);

  const readSettingGeometry = () =>
    editor.locator('.mouse-binding-form').evaluate((form) =>
      Array.from(
        form.querySelectorAll<HTMLElement>(':scope > .mouse-setting-row'),
      )
        .map((row) => {
          const label = row.querySelector<HTMLElement>('.mouse-setting-label');
          const control = row.querySelector<HTMLElement>(
            '.mouse-setting-control',
          );
          if (!label || !control)
            throw new Error('設定項目の位置を取得できません。');
          const labelBounds = label.getBoundingClientRect();
          const controlBounds = control.getBoundingClientRect();
          return {
            label: label.textContent?.trim() ?? '',
            labelRight: labelBounds.right,
            labelBottom: labelBounds.bottom,
            controlLeft: controlBounds.left,
            controlTop: controlBounds.top,
          };
        })
        .filter(({ label }) =>
          ['入力の種類', '入力', '完全一致'].includes(label),
        ),
    );
  const settingGeometryAt1280 = await readSettingGeometry();
  expect(settingGeometryAt1280.map(({ label }) => label)).toEqual([
    '入力の種類',
    '入力',
    '完全一致',
  ]);
  expect(
    Math.max(...settingGeometryAt1280.map(({ controlLeft }) => controlLeft)) -
      Math.min(...settingGeometryAt1280.map(({ controlLeft }) => controlLeft)),
  ).toBeLessThanOrEqual(1);
  expect(
    settingGeometryAt1280.every(
      ({ labelRight, controlLeft }) => labelRight <= controlLeft,
    ),
  ).toBe(true);
  await page.screenshot({ path: 'test-results/child-start-edit-1280.png' });

  await page.setViewportSize({ width: 480, height: 900 });
  await expect(
    startTable.locator(
      'tbody[data-action="original"] .mouse-binding-places-summary',
    ),
  ).toHaveText('ピアノロールの空白、鍵盤、トネッツのノード');
  await expect(
    startTable.locator(
      'tbody[data-action="candidate"] .mouse-binding-selector-compact',
    ),
  ).toBeVisible();
  await expect(startTable.locator('td[data-context]:visible')).toHaveCount(0);
  const settingGeometryAt480 = await readSettingGeometry();
  expect(
    settingGeometryAt480.every(
      ({ labelBottom, controlTop }) => labelBottom <= controlTop,
    ),
  ).toBe(true);
  expect(
    await editor.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(480);
  await page.screenshot({ path: 'test-results/child-start-edit-480.png' });
  await editor.getByRole('button', { name: 'キャンセル' }).click();

  await page.setViewportSize({ width: 1280, height: 900 });
  await settings.getByRole('button', { name: '開始割当に操作を追加' }).click();
  editor = page.getByRole('dialog', { name: '操作を追加' });
  await editor.getByLabel('操作').selectOption({ label: 'ノート入力' });
  startTable = editor.getByRole('table', { name: SURFACE_TABLE });
  await expect(startTable.locator('tbody[data-action="original"]')).toHaveCount(
    0,
  );
  await expect(
    startTable.locator('tbody[data-action="candidate"] tr'),
  ).toHaveCount(1);
  await expect(
    editor.getByText('競合はありません。', { exact: true }),
  ).toHaveCount(0);
  await startTable
    .getByRole('checkbox', { name: 'ピアノロールの空白' })
    .check();
  const addAvailablePlace = startTable.locator(
    'tbody[data-action="candidate"] td[data-context="keyboard"]',
  );
  await expect(addAvailablePlace).toHaveAttribute('data-state', 'available');
  const addAvailableOutline = await readOutline(addAvailablePlace);
  expect(addAvailableOutline.borderWidth).toBe('1px');
  expect(addAvailableOutline.borderStyle).toBe('solid');
  expect(addAvailableOutline.borderRadius).toBe('3px');
  await addAvailablePlace.hover();
  const hoveredOutline = await readOutline(addAvailablePlace);
  expect(hoveredOutline.borderWidth).toBe('2px');
  expect(hoveredOutline.borderColor).not.toBe(addAvailableOutline.borderColor);
  await page.mouse.move(0, 0);
  await page.screenshot({ path: 'test-results/child-start-add-1280.png' });

  await page.setViewportSize({ width: 480, height: 900 });
  await expect(
    startTable.locator(
      'tbody[data-action="candidate"] .mouse-binding-selector-compact',
    ),
  ).toBeVisible();
  expect(
    await editor.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(480);
  await page.screenshot({ path: 'test-results/child-start-add-480.png' });
  await editor.getByRole('button', { name: 'キャンセル' }).click();

  await page.setViewportSize({ width: 1280, height: 900 });
  await settings
    .getByRole('table', { name: 'ノートの操作の補助割当' })
    .getByRole('button', { name: '一時スナップ: OFFのAltを編集' })
    .click();
  editor = page.getByRole('dialog', { name: '一時スナップ: OFF' });
  await expect(
    editor.getByRole('heading', { name: '機能する操作', exact: true }),
  ).toBeVisible();
  await expect(
    editor.getByRole('table', { name: '編集面の開始割当' }),
  ).toHaveCount(0);
  const scopeTable = editor.getByRole('table', {
    name: 'ノートの操作の補助割当',
  });
  await expect(
    scopeTable
      .locator('thead th[scope="col"]')
      .first()
      .locator('.visually-hidden'),
  ).toHaveText('元と変更後');
  await expect(scopeTable.locator('thead th[scope="col"]').nth(1)).toHaveText(
    'キー',
  );
  await expect(
    scopeTable.locator('tbody[data-effect="original"] tr'),
  ).toHaveCount(1);
  await expect(
    scopeTable.locator('tbody[data-effect="candidate"] tr'),
  ).toHaveCount(1);
  await expect(
    scopeTable.locator('tbody[data-effect="original"] th[scope="row"]'),
  ).toHaveText('元');
  await expect(
    scopeTable.locator(
      'tbody[data-effect="original"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('Alt');
  await expect(
    scopeTable.locator('tbody[data-effect="candidate"] th[scope="row"]'),
  ).toHaveText('変更後');
  await expect(
    scopeTable.locator(
      'tbody[data-effect="candidate"] .mouse-binding-input-cell > span:first-child',
    ),
  ).toHaveText('Alt');
  await expect(
    editor.getByText('競合はありません。', { exact: true }),
  ).toHaveCount(0);
  await page.screenshot({ path: 'test-results/child-helper-edit-1280.png' });

  await page.setViewportSize({ width: 480, height: 900 });
  await expect(
    scopeTable.locator(
      'tbody[data-effect="original"] .mouse-binding-places-summary',
    ),
  ).toHaveText('ノートの入力、ノートの移動、ノートのリサイズ');
  await expect(
    scopeTable.locator(
      'tbody[data-effect="candidate"] .mouse-binding-selector-compact',
    ),
  ).toBeVisible();
  expect(
    await editor.evaluate(
      (element) => element.scrollWidth - element.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(480);
  await page.screenshot({ path: 'test-results/child-helper-edit-480.png' });
});
