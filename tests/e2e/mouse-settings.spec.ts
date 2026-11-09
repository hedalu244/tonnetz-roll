import { expect, test } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import {
  inspectMouseBindings,
  type MousePreferences,
  type PointerBinding,
  resolvePointerBinding,
} from '../../src/application/config';
import {
  mapPointerContext,
  pointerBindingsAtContext,
  withoutPointerContext,
} from '../fixtures/mouse-bindings';
import { deepFreeze } from '../fixtures/project';

const defaults = createDefaultAppConfig();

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

test('lists bindings by operation and keeps operation fixed when replacing input', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const startList = dialog
    .locator('.mouse-settings-section')
    .first()
    .locator('.mouse-binding-list');
  const inputNote = startList
    .locator('.mouse-binding-row')
    .filter({ has: page.getByText('ノート入力', { exact: true }) });
  await expect(inputNote.locator('.mouse-binding-binding')).toHaveCount(2);
  await expect
    .poll(() =>
      inputNote.locator('.mouse-binding-binding > span').allTextContents(),
    )
    .toEqual(['左クリック', '左ドラッグ']);
  await expect(
    startList.locator('.mouse-binding-row > strong').last(),
  ).toHaveText('何もしない');
  const columns = await inputNote.evaluate((row) => {
    const action = row.querySelector('strong')!.getBoundingClientRect();
    const inputs = row
      .querySelector('.mouse-binding-bindings')!
      .getBoundingClientRect();
    return { actionRight: action.right, inputLeft: inputs.left };
  });
  expect(columns.actionRight).toBeLessThan(columns.inputLeft);
  const replaceLeft = inputNote
    .getByRole('button', { name: 'ノート入力の左クリックを置換' })
    .first();
  await replaceLeft.click();
  const replacement = page.getByRole('dialog', { name: 'ノート入力' });
  const replacementOrder = await replacement
    .locator('.mouse-binding-form')
    .evaluate((form) =>
      Array.from(form.children)
        .slice(0, 3)
        .map((element) => element.className),
    );
  expect(replacementOrder).toEqual([
    'mouse-binding-original',
    'mouse-binding-candidate-row',
    'mouse-select-field',
  ]);
  await expect(replacement.getByLabel('操作')).toHaveCount(0);
  await expect(replacement.locator('.mouse-binding-original')).toHaveText(
    '左クリック',
  );
  await expect(replacement.getByLabel('入力の種類')).toHaveValue('click');
  await expect(replacement.getByLabel('ボタン')).toHaveValue('left');
  await expect(
    replacement.locator('.mouse-binding-candidate-row [role="status"]'),
  ).toHaveText('左クリック');
  await replacement.getByLabel('入力の種類').selectOption('double-click');
  await replacement.getByLabel('ボタン').selectOption('middle');
  await replacement.getByRole('checkbox', { name: 'Alt' }).check();
  await expect(
    replacement.locator('.mouse-binding-candidate-row [role="status"]'),
  ).toHaveText('Alt+中ダブルクリック');
  await replacement.getByRole('button', { name: '置換', exact: true }).click();
  const replaced = dialog.getByRole('button', {
    name: 'ノート入力のAlt+中ダブルクリックを置換',
  });
  await expect(replaced).toBeFocused();
  await expect(
    dialog.getByRole('button', { name: 'ノート入力の左ドラッグを削除' }),
  ).toBeVisible();
  await dialog
    .getByRole('button', {
      name: 'ノート入力のAlt+中ダブルクリックを削除',
    })
    .click();
  await dialog
    .getByRole('button', {
      name: 'ピアノロールの空白の割当を既定に戻す',
    })
    .click();

  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.filter((binding: PointerBinding) =>
        binding.contexts.includes('roll-empty'),
      );
    })
    .toEqual(pointerBindingsAtContext(defaults.mouse.bindings, 'roll-empty'));
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
  );
  expect(pointerBindingsAtContext(stored.mouse.bindings, 'note-body')).toEqual(
    pointerBindingsAtContext(defaults.mouse.bindings, 'note-body'),
  );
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
    candidate.locator('.mouse-binding-candidate-row [role="status"]'),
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

  const replace = dialog.getByRole('button', {
    name: 'ノート入力の左クリックを置換',
  });
  await replace.click();
  candidate = page.getByRole('dialog', { name: 'ノート入力' });
  await expect(
    candidate.locator('.mouse-binding-candidate-row [role="status"]'),
  ).toHaveText('左クリック');
  const replaceConfirm = candidate.getByRole('button', {
    name: '置換',
    exact: true,
  });
  await expect(replaceConfirm).toBeEnabled();
  await replaceConfirm.click();
  await expect(candidate).toHaveCount(0);
  await expect(replace).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(initial);
});

test('selects an operation before input and filters allowed input types', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const add = dialog.getByRole('button', {
    name: 'ピアノロールの空白に操作を追加',
  });
  await add.click();
  const candidate = page.getByRole('dialog', { name: '操作を追加' });
  const action = candidate.getByLabel('操作');
  await expect(action).toHaveValue('');
  await expect(candidate.getByLabel('入力の種類')).toHaveCount(0);
  await action.selectOption({ label: '矩形選択' });
  const addFormOrder = await candidate
    .locator('.mouse-binding-form')
    .evaluate((form) =>
      Array.from(form.children)
        .slice(0, 3)
        .map((element) => element.className),
    );
  expect(addFormOrder).toEqual([
    'mouse-select-field',
    'mouse-binding-candidate-row',
    'mouse-select-field',
  ]);
  const triggerKind = candidate.getByLabel('入力の種類');
  await expect(triggerKind.locator('option')).toHaveCount(1);
  await expect(triggerKind).toHaveValue('drag');
  await candidate.getByRole('button', { name: 'キャンセル' }).click();

  await add.click();
  const commandCandidate = page.getByRole('dialog', { name: '操作を追加' });
  await commandCandidate.getByLabel('操作').selectOption({ label: '元に戻す' });
  await expect(
    commandCandidate.getByLabel('入力の種類').locator('option'),
  ).toHaveText(['クリック', 'ダブルクリック']);
});

test('groups zoom inputs and replaces a drag direction within the operation', async ({
  page,
}) => {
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
  await dialog.getByLabel('割当の場所').selectOption('time-axis');
  const zoom = dialog
    .locator('.mouse-binding-row')
    .filter({ has: page.getByText('ズーム（時間）', { exact: true }) });
  await expect(zoom.locator('.mouse-binding-binding > span')).toHaveText([
    'Ctrl+Alt+中ドラッグ（横）',
    'ホイール縦',
  ]);
  const replace = zoom.getByRole('button', {
    name: 'ズーム（時間）のCtrl+Alt+中ドラッグ（横）を置換',
  });
  await replace.click();
  const candidate = page.getByRole('dialog', { name: 'ズーム（時間）' });
  await expect(candidate.getByLabel('操作')).toHaveCount(0);
  await expect(candidate.locator('.mouse-binding-original')).toHaveText(
    'Ctrl+Alt+中ドラッグ（横）',
  );
  await expect(candidate.getByLabel('ドラッグの向き')).toHaveValue('x');
  await candidate.getByLabel('ドラッグの向き').selectOption('y');
  await expect(
    candidate.locator('.mouse-binding-candidate-row [role="status"]'),
  ).toHaveText('Ctrl+Alt+中ドラッグ（縦）');
  await candidate.getByRole('button', { name: '置換', exact: true }).click();
  await expect(
    zoom.getByRole('button', {
      name: 'ズーム（時間）のCtrl+Alt+中ドラッグ（縦）を置換',
    }),
  ).toBeFocused();
  await expect(zoom.locator('.mouse-binding-binding > span')).toHaveText([
    'Ctrl+Alt+中ドラッグ（縦）',
    'ホイール縦',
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
    name: 'ピアノロールの空白に操作を追加',
  });
  await add.click();
  const candidate = page.getByRole('dialog', { name: '操作を追加' });
  await candidate.getByLabel('操作').selectOption({ label: 'パン（時間）' });
  await expect(candidate.getByLabel('入力の種類')).toHaveValue('drag');
  await candidate.getByLabel('ボタン').selectOption('right');
  await candidate.getByRole('checkbox', { name: 'Alt' }).check();
  await expect(
    candidate.locator('.mouse-binding-candidate-row [role="status"]'),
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

test('previews conflicts and applies selected removals with a pointer candidate', async ({
  page,
}) => {
  await page.goto('/');
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const add = dialog.getByRole('button', {
    name: 'ピアノロールの空白に操作を追加',
  });
  const openCandidate = async () => {
    await add.click();
    const candidate = page.getByRole('dialog', { name: '操作を追加' });
    await candidate.getByLabel('操作').selectOption({ label: 'パン（時間）' });
    await candidate.getByLabel('ボタン').selectOption('left');
    await candidate.getByRole('checkbox', { name: 'Ctrl' }).check();
    return candidate;
  };

  const cancelled = await openCandidate();
  await expect(cancelled.getByText(/Ctrl を押したとき/).first()).toBeVisible();
  await expect(
    cancelled.getByText(/Ctrl\+Meta を押したとき/).first(),
  ).toBeVisible();
  const addCandidate = cancelled.getByRole('button', {
    name: '追加',
    exact: true,
  });
  await expect(addCandidate).toBeDisabled();
  await cancelled.getByRole('button', { name: 'キャンセル' }).click();
  await expect(add).toBeFocused();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(initial);

  const committed = await openCandidate();
  await committed
    .getByLabel(
      'この割当を削除する: 矩形選択（ピアノロールの空白・Ctrl+左ドラッグ）',
    )
    .first()
    .check();
  await committed
    .getByLabel(
      'この割当を削除する: 矩形選択（ピアノロールの空白・Meta+左ドラッグ）',
    )
    .first()
    .check();
  await expect(
    committed.getByRole('button', { name: '追加', exact: true }),
  ).toBeEnabled();
  await committed.getByRole('button', { name: '追加', exact: true }).click();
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
  ).toBe(false);
});

test('removes a pointer conflict from only the selected context', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByLabel('割当の場所').selectOption('keyboard');
  const keyboardList = dialog.getByLabel('鍵盤の開始割当');
  await keyboardList
    .getByRole('button', { name: '選択（置換）の入力を追加' })
    .click();
  const candidate = page.getByRole('dialog', { name: '選択（置換）' });
  await expect(candidate.getByLabel('入力の種類')).toHaveValue('click');
  await expect(candidate.getByLabel('ボタン')).toHaveValue('left');
  await candidate
    .getByLabel('この割当を削除する: ノート入力（鍵盤・左クリック）')
    .first()
    .check();
  const add = candidate.getByRole('button', { name: '追加', exact: true });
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

  await dialog.getByLabel('割当の場所').selectOption('roll-empty');
  const rollList = dialog.getByLabel('ピアノロールの空白の開始割当');
  const inputNoteRow = rollList
    .locator('.mouse-binding-row')
    .filter({ has: page.getByText('ノート入力', { exact: true }) });
  await expect
    .poll(() =>
      inputNoteRow.locator('.mouse-binding-binding > span').allTextContents(),
    )
    .toContain('左クリック');
});

test('removes a gesture conflict from only the selected scope', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const inputScope = dialog.locator('.mouse-gesture-scope').filter({
    has: page.getByRole('heading', { name: 'ノートの入力', exact: true }),
  });
  await inputScope
    .getByRole('button', { name: 'ノートの入力に効果を追加' })
    .click();
  const candidate = page.getByRole('dialog', { name: '効果を追加' });
  await candidate
    .getByLabel('効果')
    .selectOption({ label: '一時スナップ: ON' });
  await candidate.getByRole('checkbox', { name: 'Alt' }).check();
  await candidate
    .getByLabel('この割当を削除する: 一時スナップ: OFF（ノートの入力・Alt）')
    .first()
    .check();
  const add = candidate.getByRole('button', { name: '追加', exact: true });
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

test('deletes a replaced pointer input and restores only its location', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('button', { name: 'ノート入力の左クリックを置換' })
    .click();
  const candidate = page.getByRole('dialog', { name: 'ノート入力' });
  await expect(candidate.getByLabel('操作')).toHaveCount(0);
  await candidate.getByLabel('入力の種類').selectOption('double-click');
  await candidate.getByLabel('ボタン').selectOption('middle');
  await candidate.getByRole('checkbox', { name: 'Alt' }).check();
  await candidate.getByRole('button', { name: '置換', exact: true }).click();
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
  await dialog
    .getByRole('button', {
      name: 'ピアノロールの空白の割当を既定に戻す',
    })
    .click();

  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.filter((binding: PointerBinding) =>
        binding.contexts.includes('roll-empty'),
      );
    })
    .toEqual(pointerBindingsAtContext(defaults.mouse.bindings, 'roll-empty'));
  const stored = await page.evaluate(() =>
    JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
  );
  expect(pointerBindingsAtContext(stored.mouse.bindings, 'note-body')).toEqual(
    pointerBindingsAtContext(defaults.mouse.bindings, 'note-body'),
  );
});

test('lists helper effects first and replaces only the modifier', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const move = dialog.locator('.mouse-gesture-scope').filter({
    has: page.getByRole('heading', { name: 'ノートの移動', exact: true }),
  });
  const effectGroup = move
    .locator('.mouse-binding-row')
    .filter({ has: page.getByText('軸: 動きの大きい軸', { exact: true }) });
  await expect(effectGroup.locator('.mouse-binding-binding > span')).toHaveText(
    ['Shift'],
  );

  await move.getByRole('button', { name: 'ノートの移動に効果を追加' }).click();
  const addEffect = page.getByRole('dialog', { name: '効果を追加' });
  await expect(addEffect.getByRole('checkbox')).toHaveCount(0);
  await addEffect.getByLabel('効果').selectOption({ label: '軸: 時間のみ' });
  const addEffectOrder = await addEffect
    .locator('.mouse-binding-form')
    .evaluate((form) =>
      Array.from(form.children)
        .slice(0, 3)
        .map((element) => element.className),
    );
  expect(addEffectOrder).toEqual([
    'mouse-select-field',
    'mouse-binding-candidate-row',
    'mouse-binding-modifiers',
  ]);
  await addEffect.getByRole('checkbox', { name: 'Shift' }).check();
  await expect(
    addEffect.getByText(/ノートの移動で Shift を押したとき/),
  ).toBeVisible();
  await addEffect
    .getByLabel(/この割当を削除する: 軸: 動きの大きい軸（ノートの移動・Shift）/)
    .first()
    .check();
  await addEffect.getByRole('button', { name: '追加', exact: true }).click();

  const timeAxis = move
    .locator('.mouse-binding-row')
    .filter({ has: page.getByText('軸: 時間のみ', { exact: true }) });
  const replace = timeAxis.getByRole('button', {
    name: 'ノートの移動の軸: 時間のみのShiftを置換',
  });
  await replace.click();
  const replaceModifier = page.getByRole('dialog', {
    name: 'ノートの移動: 軸: 時間のみ',
  });
  const replaceEffectOrder = await replaceModifier
    .locator('.mouse-binding-form')
    .evaluate((form) =>
      Array.from(form.children)
        .slice(0, 3)
        .map((element) => element.className),
    );
  expect(replaceEffectOrder).toEqual([
    'mouse-binding-original',
    'mouse-binding-candidate-row',
    'mouse-binding-modifiers',
  ]);
  await expect(replaceModifier.getByLabel('効果')).toHaveCount(0);
  await expect(replaceModifier.locator('.mouse-binding-original')).toHaveText(
    'Shift',
  );
  await expect(
    replaceModifier.getByRole('checkbox', { name: 'Shift' }),
  ).toBeChecked();
  await replaceModifier.getByRole('checkbox', { name: 'Shift' }).uncheck();
  await replaceModifier.getByRole('checkbox', { name: 'Ctrl' }).check();
  await replaceModifier
    .getByRole('button', { name: '置換', exact: true })
    .click();
  await expect(
    timeAxis.getByRole('button', {
      name: 'ノートの移動の軸: 時間のみのCtrlを置換',
    }),
  ).toBeFocused();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.gestureModifiers.find(
        (binding: MousePreferences['gestureModifiers'][number]) =>
          binding.scopes.includes('move') &&
          binding.effect.kind === 'axis' &&
          binding.effect.value === 'time',
      );
    })
    .toEqual({
      scopes: ['move'],
      modifiers: ['ctrl'],
      effect: { kind: 'axis', value: 'time' },
    });
});

test('confirms a deletion that exposes a pointer conflict', async ({
  page,
}) => {
  const bindings: PointerBinding[] = mapPointerContext(
    defaults.mouse.bindings,
    'roll-empty',
    (binding) =>
      binding.trigger.kind === 'drag' &&
      binding.trigger.button === 'left' &&
      binding.modifiers.length === 1 &&
      binding.modifiers[0] === 'ctrl'
        ? { ...binding, action: { kind: 'pan', axis: 'time' } }
        : binding,
  );
  bindings.push({
    contexts: ['roll-empty'],
    trigger: { kind: 'drag', button: 'left' },
    modifiers: ['ctrl', 'meta'],
    action: { kind: 'none' },
  });
  expect(
    inspectMouseBindings(bindings, defaults.mouse.gestureModifiers).conflicts,
  ).toEqual([]);
  await installSettings(page, { ...defaults.mouse, bindings });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('button', { name: '何もしないのCtrl+Meta+左ドラッグを削除' })
    .click();
  const confirmation = page.getByRole('dialog', { name: '削除の競合' });
  await expect(
    confirmation.getByText(/Ctrl\+Meta を押したとき/).first(),
  ).toBeVisible();
  await expect(
    confirmation.getByRole('button', { name: '削除', exact: true }),
  ).toBeDisabled();
  await confirmation
    .getByLabel(
      /この割当を削除する: パン（時間）（ピアノロールの空白・Ctrl\+左ドラッグ）/,
    )
    .first()
    .check();
  await confirmation.getByRole('button', { name: '削除', exact: true }).click();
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
          binding.modifiers.length === 2 &&
          binding.modifiers.includes('ctrl') &&
          binding.modifiers.includes('meta'),
      );
    })
    .toBe(false);
});

test('supports keyboard operation setup and returns focus after cancellation', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const add = dialog.getByRole('button', {
    name: 'ピアノロールの空白に操作を追加',
  });
  await add.focus();
  await page.keyboard.press('Enter');
  let candidate = page.getByRole('dialog', { name: '操作を追加' });
  await expect(candidate).toBeVisible();
  const action = candidate.getByLabel('操作');
  await expect(action).toBeFocused();
  await expect(candidate.getByLabel('入力の種類')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(candidate).toHaveCount(0);
  await expect(dialog).toBeVisible();
  await expect(add).toBeFocused();

  await page.keyboard.press('Enter');
  candidate = page.getByRole('dialog', { name: '操作を追加' });
  const operationSelect = candidate.getByLabel('操作');
  await expect(operationSelect).toBeFocused();
  await operationSelect.press('End');
  await expect(operationSelect.locator('option:checked')).toHaveText(
    '何もしない',
  );
  const triggerKind = candidate.getByLabel('入力の種類');
  const button = candidate.getByLabel('ボタン');
  const ctrl = candidate.getByRole('checkbox', { name: 'Ctrl' });
  const shift = candidate.getByRole('checkbox', { name: 'Shift' });
  const alt = candidate.getByRole('checkbox', { name: 'Alt' });
  const meta = candidate.getByRole('checkbox', { name: 'Meta' });
  const addCandidate = candidate.getByRole('button', {
    name: '追加',
    exact: true,
  });
  await page.keyboard.press('Tab');
  await expect(triggerKind).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(ctrl).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(shift).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(alt).toBeFocused();
  await page.keyboard.press('Space');
  await expect(alt).toBeChecked();
  await page.keyboard.press('Tab');
  await expect(meta).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(addCandidate).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(candidate).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.bindings.some(
        (binding: PointerBinding) =>
          binding.contexts.includes('roll-empty') &&
          binding.trigger.kind === 'click' &&
          binding.modifiers.includes('alt') &&
          binding.action.kind === 'none',
      );
    })
    .toBe(true);
});

test('aligns and captures assignment lists at 1280px and 720px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const pointerSection = dialog.locator('.mouse-settings-section').first();
  const list = pointerSection.locator('.mouse-binding-list').first();
  const noteInput = list
    .locator('.mouse-binding-row')
    .filter({ has: page.getByText('ノート入力', { exact: true }) });
  await expect
    .poll(() =>
      noteInput.locator('.mouse-binding-binding > span').allTextContents(),
    )
    .toEqual(['左クリック', '左ドラッグ']);
  const horizontal = await pointerSection
    .locator('.mouse-binding-binding button')
    .evaluateAll((buttons) =>
      buttons.map((button) => ({
        label: button.getAttribute('aria-label'),
        left: button.getBoundingClientRect().left,
      })),
    );
  const replacePositions = horizontal
    .filter(({ label }) => label?.endsWith('を置換'))
    .map(({ left }) => left);
  const deletePositions = horizontal
    .filter(({ label }) => label?.endsWith('を削除'))
    .map(({ left }) => left);
  expect(new Set(replacePositions).size).toBe(1);
  expect(new Set(deletePositions).size).toBe(1);
  const columns = await noteInput.evaluate((row) => {
    const action = row.querySelector('strong')!.getBoundingClientRect();
    const inputs = row
      .querySelector('.mouse-binding-bindings')!
      .getBoundingClientRect();
    return { actionRight: action.right, inputLeft: inputs.left };
  });
  expect(columns.actionRight).toBeLessThan(columns.inputLeft);
  await page.screenshot({
    path: 'test-results/mouse-settings-bindings-1280.png',
  });

  await page.setViewportSize({ width: 720, height: 900 });
  await expect
    .poll(() =>
      dialog.evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  const listScrollStyle = await list.evaluate((element) => {
    const style = window.getComputedStyle(element);
    return { maxHeight: style.maxHeight, overflowY: style.overflowY };
  });
  expect(listScrollStyle).toEqual({
    maxHeight: 'none',
    overflowY: 'visible',
  });
  await expect
    .poll(() =>
      dialog
        .locator('.mouse-settings-content')
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  const narrowColumns = await noteInput.evaluate((row) => {
    const action = row.querySelector('strong')!.getBoundingClientRect();
    const inputs = row
      .querySelector('.mouse-binding-bindings')!
      .getBoundingClientRect();
    return { actionBottom: action.bottom, inputTop: inputs.top };
  });
  expect(narrowColumns.actionBottom).toBeLessThanOrEqual(
    narrowColumns.inputTop,
  );
  await page.screenshot({
    path: 'test-results/mouse-settings-bindings-720.png',
  });
});
