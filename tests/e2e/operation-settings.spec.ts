import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import type { MousePreferences } from '../../src/application/config';
import {
  installSavedSettings,
  openOperationSettings,
} from './operation-settings';

const defaults = createDefaultAppConfig();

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
  const reloadedDialog = await openOperationSettings(page, '編集動作');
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

  const dialog = await openOperationSettings(page, '編集動作');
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

  const updatedDialog = await openOperationSettings(page, '編集動作');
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
  const dialog = await openOperationSettings(page, '編集動作');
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
  const restored = await openOperationSettings(page, '編集動作');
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
  const dialog = await openOperationSettings(page, '編集動作');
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
  await installSavedSettings(page, customMouse, customKeymap);
  await page.goto('/');
  const dialog = await openOperationSettings(page, '編集動作');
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
  await openOperationSettings(page, 'キー割当');
  await expect(
    page
      .getByRole('dialog', { name: 'キーマップ設定' })
      .locator('[data-command="toggle-snap"] kbd'),
  ).toHaveText('Z');
});

test('fits both pages at 1280px, 720px, and 480px', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const dialog = await openOperationSettings(page, '編集動作');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
