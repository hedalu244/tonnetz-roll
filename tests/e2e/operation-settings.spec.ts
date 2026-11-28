import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import type { MousePreferences } from '../../src/application/config';
import { openOperationSettings } from './operation-settings';
import { openAppearanceDialog } from './toolbar';
import { installSavedSettings, readSavedSettings } from './saved-settings';

const defaults = createDefaultAppConfig();

test('persists the head-after-edit preference across reloads', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openOperationSettings(page, '編集動作');
  await expect(
    dialog.getByRole('heading', { name: '編集ヘッド' }),
  ).toBeVisible();
  const preference = dialog.getByLabel(
    '既にあるノートや変化点を編集した後の編集ヘッド',
    { exact: true },
  );
  await expect(preference).toHaveValue('nearest-grid');
  await expect(preference.locator('option')).toHaveText([
    '編集した位置へ動かす',
    '編集した位置に最も近いグリッド線へ動かす',
    '動かさない',
  ]);
  await expect(dialog).toContainText(
    'ノートの移動・リサイズ・キーボードでの編集と、変化点の値の変更・移動に働きます。',
  );
  const barPreference = dialog.getByLabel(
    '再生中の小節移動を再生ヘッド基準にする',
  );
  const seekPreference = dialog.getByLabel(
    '再生中のヘッド移動で再生位置も移動する',
  );
  const insertedNotesPreference = dialog.getByLabel(
    '再生中のノート入力後に入力範囲の先頭から再生する',
  );
  await expect(dialog).toContainText('録音中は再生位置を移動しません。');
  await barPreference.check();
  await seekPreference.check();
  await insertedNotesPreference.check();
  await expect
    .poll(async () => (await readSavedSettings(page))?.preferences)
    .toMatchObject({
      barNavigationFromPlaybackHead: true,
      seekPlaybackOnHeadMove: true,
      playFromInsertedNotes: true,
    });
  await preference.selectOption('position');
  await expect
    .poll(
      async () => (await readSavedSettings(page))?.mouse?.editing.headAfterEdit,
    )
    .toBe('position');

  await page.reload();
  const reloadedDialog = await openOperationSettings(page, '編集動作');
  await expect(
    reloadedDialog.getByLabel(
      '既にあるノートや変化点を編集した後の編集ヘッド',
      { exact: true },
    ),
  ).toHaveValue('position');
  await expect(
    reloadedDialog.getByLabel('再生中の小節移動を再生ヘッド基準にする'),
  ).toBeChecked();
  await expect(
    reloadedDialog.getByLabel('再生中のヘッド移動で再生位置も移動する'),
  ).toBeChecked();
  await expect(
    reloadedDialog.getByLabel(
      '再生中のノート入力後に入力範囲の先頭から再生する',
    ),
  ).toBeChecked();
});

test('opens four pages, applies click length, and returns focus on close', async ({
  page,
}) => {
  await page.goto('/');
  const opener = page.getByText('設定', { exact: true });
  await expect(page.locator('.editing-selection-diagram')).toHaveCount(0);
  await expect(page.locator('.key-binding-list')).toHaveCount(0);
  await opener.click();
  await page.getByTestId('operation-settings-open').click();
  const dialog = page.getByRole('dialog', { name: '操作設定' });
  const tabs = dialog.getByRole('tablist', { name: '操作設定のページ' });
  const bindingsTab = tabs.getByRole('tab', { name: 'キー割当' });
  const mouseBindingsTab = tabs.getByRole('tab', { name: 'マウス割当' });
  const editingTab = tabs.getByRole('tab', { name: '編集動作' });
  const navigationTab = tabs.getByRole('tab', { name: '視点操作' });

  await expect(tabs.getByRole('tab')).toHaveText([
    'キー割当',
    'マウス割当',
    '編集動作',
    '視点操作',
  ]);
  await expect(page.getByTestId('operation-settings-open')).toHaveCount(1);
  await expect(bindingsTab).toHaveAttribute('aria-selected', 'true');
  await expect(
    dialog.getByRole('tabpanel', { name: 'キー割当' }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('tabpanel', {
      name: 'マウス割当',
      includeHidden: true,
    }),
  ).toBeHidden();
  await bindingsTab.focus();
  await page.keyboard.press('ArrowDown');
  await expect(mouseBindingsTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(editingTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowUp');
  await expect(mouseBindingsTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(bindingsTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('End');
  await expect(navigationTab).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Home');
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
    .getByLabel('クリックで作成するノートの長さ', { exact: true })
    .selectOption('fixed');
  const numerator = dialog.getByLabel('音価の分子', { exact: true });
  const denominator = dialog.getByLabel('音価の分母', { exact: true });
  await expect(numerator).toBeVisible();
  await expect(denominator).toBeVisible();
  await expect(
    dialog.getByLabel('長さを記憶する操作', { exact: true }),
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
    .getByLabel('クリックで作成するノートの長さ', { exact: true })
    .selectOption('grid');
  await dialog
    .getByLabel('クリックで作成するノートの長さ', { exact: true })
    .selectOption('fixed');
  await expect(numerator).toHaveValue('1');
  await expect(denominator).toHaveValue('2');
  await dialog
    .getByLabel('クリックで作成するノートの長さ', { exact: true })
    .selectOption('remember');
  await dialog
    .getByLabel('長さを記憶する操作', { exact: true })
    .selectOption('selection');
  await dialog
    .getByLabel('クリックで作成するノートの長さ', { exact: true })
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
  await expect(page.locator('.editing-selection-diagram')).toHaveCount(0);
  await expect(page.locator('.key-binding-list')).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await page.getByTestId('operation-settings-open').click();
  await expect(editingTab).toHaveAttribute('aria-selected', 'true');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect(opener).toBeFocused();

  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  await expect(page.locator('.editor-svg')).toBeVisible();
  await expect(page.locator('.piano-row[data-step="-12"]')).toBeVisible();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const svg = await page.locator('.editor-svg').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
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
  const note = page.locator('.piano-note[data-step="-12"] .piano-note-shape');
  await expect(note).toHaveCount(1);
  await expect
    .poll(async () => Number(await note.getAttribute('width')))
    .toBeCloseTo((nextX - startX) * 2, 5);

  await page.reload();
  await opener.click();
  await page.getByTestId('operation-settings-open').click();
  const reloadedDialog = page.getByRole('dialog', { name: '操作設定' });
  await expect(
    reloadedDialog.getByRole('tab', { name: 'キー割当' }),
  ).toHaveAttribute('aria-selected', 'true');
  await reloadedDialog.getByRole('tab', { name: '編集動作' }).click();
  await expect(
    reloadedDialog.getByLabel('クリックで作成するノートの長さ', {
      exact: true,
    }),
  ).toHaveValue('fixed');
  await expect(reloadedDialog.getByLabel('音価の分子')).toHaveValue('1');
  await expect(reloadedDialog.getByLabel('音価の分母')).toHaveValue('2');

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
  const row = await page.locator('.piano-row[data-step="0"]').boundingBox();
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

  const noteGroups = page.locator('.piano-note[data-step="0"]');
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
  const selection = dialog.getByLabel('範囲選択で選ぶノート');
  const selectionDiagram = dialog.locator('.editing-selection-diagram');
  const expectedSelection = {
    intersect: ['true', 'true', 'true'],
    contain: ['true', 'false', 'false'],
    onset: ['true', 'false', 'true'],
  } as const;
  const expectedDescriptions = {
    intersect: '範囲と一部が重なるノート: 矩形に触れる3つのノートをすべて選択',
    contain: '範囲に全体が収まるノート: 矩形に収まるノートだけを選択',
    onset: '範囲に開始が入るノート: 矩形の中から始まる2つのノートを選択',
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
    '.piano-note[data-step="0"][data-selected="false"]',
  );
  const actualSelected = page.locator(
    '.piano-note[data-step="0"][data-selected="true"]',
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
    path: 'test-results/editing-diagrams-1280.png',
  });

  await page.keyboard.press('Escape');
  const editTrack = page.locator('.track-row--edit-target');
  const colorButton = editTrack.getByRole('button', { name: /色を選ぶ/ });
  await colorButton.click();
  const picker = page.getByRole('dialog', { name: /色選択/ });
  const hue = picker.locator('input[aria-label$=" の H"]');
  const currentHue = Number(await hue.inputValue());
  const nextHue = (currentHue + 90) % 360;
  await hue.fill(String(nextHue));
  await hue.press('Enter');
  await page.keyboard.press('Escape');
  await expect(picker).not.toBeVisible();

  const updatedDialog = await openOperationSettings(page, '編集動作');
  await updatedDialog
    .getByLabel('範囲選択で選ぶノート')
    .selectOption('contain');
  const updatedDiagramNormal = updatedDialog
    .locator('.editing-selection-diagram')
    .locator('[data-note-name="B"]');
  await expect
    .poll(async () => (await computedNoteStyle(updatedDiagramNormal)).fill)
    .not.toBe(previousDiagramFill);
  expect(await computedNoteStyle(actualNormal)).toEqual(
    await computedNoteStyle(updatedDiagramNormal),
  );
  const overlap = updatedDialog.getByLabel(
    '同じトラック・同じ音高のノートが重なったとき',
  );
  const overlapCases = updatedDialog.locator('.editing-overlap-example');
  await expect(overlapCases).toHaveCount(2);
  await expect(
    updatedDialog.locator('.editing-overlap-legend-item'),
  ).toHaveCount(2);

  for (const mode of [
    'preserve',
    'truncate-earlier',
    'replace-existing',
  ] as const) {
    await overlap.selectOption(mode);
    for (const exampleId of ['back', 'front'] as const) {
      const example = updatedDialog.locator(
        `.editing-overlap-example[data-example="${exampleId}"]`,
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
    .locator('.editing-overlap-diagrams')
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: 'test-results/editing-diagrams-720.png',
  });
});

test('does not open during a pointer gesture', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  await expect(page.locator('.piano-row[data-step="-12"]')).toBeVisible();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ノート入力の位置を取得できません。');
  const opener = page.getByTestId('operation-settings-open');
  await page.getByText('設定', { exact: true }).click();
  await page.mouse.move(roll.x + 80, row.y + row.height / 2);
  await page.mouse.down();
  await expect(page.locator('.piano-preview')).toBeVisible();
  await opener.evaluate((button) =>
    button.dispatchEvent(new MouseEvent('click', { bubbles: true })),
  );
  await expect(page.getByRole('dialog', { name: '操作設定' })).toHaveCount(0);
  await page.mouse.up();
});

test('keeps the operation settings dialog open when child dialogs close', async ({
  page,
}) => {
  const conflictKeymap = {
    ...defaults.keymap,
    'save-project': [],
    'save-project-as': [
      { key: 's', ctrl: true, shift: false, alt: false, meta: false },
      { key: 's', ctrl: false, shift: false, alt: false, meta: true },
    ],
  };
  await installSavedSettings(page, {
    mouse: defaults.mouse,
    keymap: conflictKeymap,
  });
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'キー割当');
  const expectPageSelected = async (pageName: string) => {
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('tab', { name: pageName })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  };

  const keyPanel = dialog.getByRole('tabpanel', { name: 'キー割当' });
  await keyPanel.getByRole('button', { name: 'キー割当を既定に戻す' }).click();
  const keyRestore = page.getByRole('dialog', {
    name: 'キー割当を既定に戻す',
  });
  await expect(keyRestore).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(keyRestore).not.toBeVisible();
  await expectPageSelected('キー割当');

  const saveProject = keyPanel.locator('[data-command="save-project"]');
  await saveProject.getByRole('button', { name: '追加' }).click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await expect(input).toBeVisible();
  await input.getByRole('button', { name: 'キャンセル' }).click();
  await expect(input).not.toBeVisible();
  await expectPageSelected('キー割当');

  await saveProject.getByRole('button', { name: '既定に戻す' }).click();
  const conflict = page.getByRole('dialog', { name: '既定キーの競合' });
  await expect(conflict).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(conflict).not.toBeVisible();
  await expectPageSelected('キー割当');

  await dialog.getByRole('tab', { name: 'マウス割当' }).click();
  const mousePanel = dialog.getByRole('tabpanel', { name: 'マウス割当' });
  await mousePanel
    .getByRole('button', { name: '開始割当に操作を追加' })
    .click();
  const mouseEditor = page.getByRole('dialog', { name: '操作を追加' });
  await expect(mouseEditor).toBeVisible();
  await mouseEditor.getByRole('button', { name: 'キャンセル' }).click();
  await expect(mouseEditor).not.toBeVisible();
  await expectPageSelected('マウス割当');

  await dialog.getByRole('tab', { name: '編集動作' }).click();
  await dialog
    .getByRole('button', { name: '操作設定をすべて既定に戻す' })
    .click();
  const operationRestore = page.getByRole('dialog', {
    name: '操作設定をすべて既定に戻す',
  });
  await expect(operationRestore).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(operationRestore).not.toBeVisible();
  await expectPageSelected('編集動作');
});

test('resets the shared content scroll when changing pages', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
  const content = dialog.locator('.operation-settings-content');
  await content.evaluate((element) => {
    element.scrollTop = element.scrollHeight;
  });
  await expect
    .poll(() => content.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  await expect(content).toHaveJSProperty('scrollTop', 0);
});

test('keeps consuming a held key after switching operation settings pages', async ({
  page,
}) => {
  await installSavedSettings(page, {
    mouse: defaults.mouse,
    keymap: {
      ...defaults.keymap,
      'seek-next-grid': [],
    },
  });
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'キー割当');
  const row = dialog
    .getByRole('tabpanel', { name: 'キー割当' })
    .locator('[data-command="seek-next-grid"]');
  await row.getByRole('button', { name: '追加' }).click();
  const input = page.getByRole('dialog', { name: 'キー入力' });
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'x',
        code: 'KeyX',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await expect(input.locator('kbd')).toHaveText('X');
  await input.getByRole('button', { name: '追加', exact: true }).click();
  await expect(input).not.toBeVisible();
  await dialog.getByRole('tab', { name: 'マウス割当' }).click();
  await expect(dialog.getByRole('tab', { name: 'マウス割当' })).toHaveAttribute(
    'aria-selected',
    'true',
  );
  await dialog.getByRole('button', { name: '閉じる' }).click();

  const editor = page.getByRole('img', { name: 'Tonnetz Roll エディタ' });
  await editor.focus();
  const head = page.locator('.head-status output');
  const beforeRepeat = await head.textContent();
  await page.evaluate(() => {
    document.activeElement?.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'x',
        code: 'KeyX',
        bubbles: true,
        cancelable: true,
        repeat: true,
      }),
    );
  });
  await expect(head).toHaveText(beforeRepeat ?? '');
  await editor.evaluate((element) => {
    element.dispatchEvent(
      new KeyboardEvent('keyup', {
        key: 'x',
        code: 'KeyX',
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await page.keyboard.press('x');
  await expect(head).not.toHaveText(beforeRepeat ?? '');
});

test('captures page and child dialog layouts at desktop and narrow widths', async ({
  page,
}) => {
  const viewports = [
    { width: 1280, height: 900 },
    { width: 720, height: 900 },
    { width: 480, height: 1100 },
  ] as const;
  const screenshotChord = {
    key: 's',
    ctrl: true,
    shift: false,
    alt: false,
    meta: false,
  };
  await installSavedSettings(page, {
    mouse: defaults.mouse,
    keymap: {
      ...defaults.keymap,
      'save-project': [],
      'toggle-snap': [
        { key: 'x', ctrl: false, shift: false, alt: false, meta: false },
      ],
      'save-project-as': [screenshotChord],
    },
  });
  for (const { width, height } of viewports) {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const dialog = await openOperationSettings(page, 'キー割当');
    const panels = [
      ['キー割当', 'keys'],
      ['マウス割当', 'mouse'],
      ['編集動作', 'editing'],
      ['視点操作', 'navigation'],
    ] as const;
    for (const [pageName, filename] of panels) {
      const tab = dialog.getByRole('tab', { name: pageName });
      if (pageName !== 'キー割当') await tab.click();
      const panel = dialog.getByRole('tabpanel', { name: pageName });
      await expect(panel).toBeVisible();
      await page.screenshot({ path: `test-results/${filename}-${width}.png` });
    }

    const childPositions: number[] = [];
    const captureChild = async (
      child: Locator,
      filename: string,
      trackPosition = true,
    ) => {
      await expect(child).toBeVisible();
      const bounds = await child.boundingBox();
      if (bounds === null) throw new Error('子ダイアログの位置がありません。');
      await page.screenshot({ path: `test-results/${filename}-${width}.png` });
      if (trackPosition && width !== 720) childPositions.push(bounds.y);
      return child.evaluate((element) => {
        const style = getComputedStyle(element);
        const heading = element.querySelector('h2');
        const button = element.querySelector(
          '.operation-settings-child-actions button',
        );
        if (!button) throw new Error('子ダイアログの内容がありません。');
        const buttonStyle = getComputedStyle(button);
        return {
          padding: style.padding,
          border: style.border,
          borderRadius: style.borderRadius,
          fontSize: style.fontSize,
          headingFontSize: heading ? getComputedStyle(heading).fontSize : null,
          buttonMinHeight: buttonStyle.minHeight,
          buttonPadding: buttonStyle.padding,
          buttonFontSize: buttonStyle.fontSize,
        };
      });
    };
    const keyPanel = dialog.getByRole('tabpanel', { name: 'キー割当' });
    await dialog.getByRole('tab', { name: 'キー割当' }).click();
    const buttonSize = async (button: Locator) =>
      button.evaluate((element) => {
        const style = getComputedStyle(element);
        return {
          minHeight: style.minHeight,
          padding: style.padding,
          fontSize: style.fontSize,
        };
      });
    const keyButtonSize = await buttonSize(
      keyPanel.locator('.key-binding-row button').first(),
    );
    expect(keyButtonSize).toEqual({
      minHeight: '22px',
      padding: '2px 4px',
      fontSize: '13px',
    });
    expect(
      await buttonSize(
        dialog.locator('.mouse-binding-press-group > button').first(),
      ),
    ).toEqual(keyButtonSize);
    await keyPanel
      .locator('[data-command="toggle-snap"]')
      .getByRole('button', { name: '追加' })
      .click();
    const input = page.getByRole('dialog', { name: 'キー入力' });
    const childStyle = await captureChild(input, 'capture-add-empty');
    expect(childStyle).toMatchObject({
      padding: '14px',
      fontSize: '13px',
      headingFontSize: '18px',
      buttonMinHeight: '22px',
      buttonPadding: '2px 4px',
      buttonFontSize: '13px',
    });
    await page.keyboard.press('Control+s');
    await expect(input.getByText(/次の割当と競合します/)).toBeVisible();
    expect(await captureChild(input, 'capture-add-conflict', false)).toEqual(
      childStyle,
    );
    await input.getByRole('button', { name: 'キャンセル' }).click();
    await keyPanel
      .locator('[data-command="toggle-snap"]')
      .getByRole('button', { name: /置換/ })
      .click();
    const replacement = page.getByRole('dialog', { name: 'キー入力' });
    expect(
      await captureChild(replacement, 'capture-replace-empty', false),
    ).toEqual(childStyle);
    await page.keyboard.press('q');
    await expect(replacement.getByRole('status').locator('kbd')).toHaveText(
      'Q',
    );
    expect(
      await captureChild(replacement, 'capture-replace-candidate', false),
    ).toEqual(childStyle);
    await replacement.getByRole('button', { name: 'キャンセル' }).click();

    await keyPanel
      .locator('[data-command="save-project"]')
      .getByRole('button', { name: '既定に戻す' })
      .click();
    const defaultKeyConflict = page.getByRole('dialog', {
      name: '既定キーの競合',
    });
    await expect(defaultKeyConflict).toBeVisible();
    expect(
      await captureChild(defaultKeyConflict, 'default-key-conflict', false),
    ).toEqual({ ...childStyle, headingFontSize: null });
    await defaultKeyConflict
      .getByRole('button', { name: 'キャンセル' })
      .click();

    await keyPanel
      .getByRole('button', { name: 'キー割当を既定に戻す' })
      .click();
    const keyRestore = page.getByRole('dialog', {
      name: 'キー割当を既定に戻す',
    });
    expect(await captureChild(keyRestore, 'restore-confirm')).toEqual(
      childStyle,
    );
    await keyRestore.getByRole('button', { name: 'キャンセル' }).click();

    await dialog.getByRole('tab', { name: 'マウス割当' }).click();
    await dialog
      .getByRole('tabpanel', { name: 'マウス割当' })
      .getByRole('button', { name: '開始割当に操作を追加' })
      .click();
    const assignment = page.getByRole('dialog', { name: '操作を追加' });
    expect(await captureChild(assignment, 'assignment')).toEqual(childStyle);
    await assignment.getByRole('button', { name: 'キャンセル' }).click();

    if (width !== 720) {
      const expectedTop = Math.max(16, height * 0.06);
      for (const top of childPositions) expect(top).toBeCloseTo(expectedTop, 0);
      expect(childPositions[1]).toBeCloseTo(childPositions[0] ?? Number.NaN, 0);
      expect(childPositions[2]).toBeCloseTo(childPositions[0] ?? Number.NaN, 0);
    }
  }
});

test('commits numbers on Enter or blur, rejects invalid numbers, and restores leaves', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openOperationSettings(page, '編集動作');
  const edgeWidth = dialog.getByLabel('リサイズできる端の幅 (px)', {
    exact: true,
  });
  const defaultEdgeWidth = defaults.mouse.editing.noteEdgeHandlePx;
  await edgeWidth.fill('18');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .mouse.editing.noteEdgeHandlePx,
      ),
    )
    .toBe(18);
  await edgeWidth.press('Enter');
  await expect(edgeWidth).toHaveValue('18');

  await edgeWidth.fill('-1');
  await edgeWidth.press('Enter');
  await expect(edgeWidth).toHaveValue('18');

  await edgeWidth.fill('20');
  await dialog.getByLabel('範囲選択で選ぶノート', { exact: true }).focus();
  await expect(edgeWidth).toHaveValue('20');
  await dialog
    .getByRole('button', {
      name: 'リサイズできる端の幅 (px)を既定に戻す',
    })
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
    restored.getByLabel('クリックで作成するノートの長さ', { exact: true }),
  ).toHaveValue(defaults.mouse.editing.clickLength.kind);
  await expect(
    restored.getByLabel('リサイズできる端の幅 (px)', { exact: true }),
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
      'ホイールのパン・トネッツ図の横の感度',
      defaults.mouse.navigation.scroll.tonnetz.gain,
    ],
    ['ドラッグのパン・時間の感度', defaults.mouse.navigation.pan.time.gain],
    ['ドラッグのパン・音高の感度', defaults.mouse.navigation.pan.pitch.gain],
    [
      'ドラッグのパン・トネッツ図の横の感度',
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
  const velocityMode = dialog.getByLabel('入力するノートのベロシティ', {
    exact: true,
  });
  await expect(dialog.getByText('値', { exact: true })).toBeVisible();
  await velocityMode.selectOption('remember');
  await expect(
    dialog.getByText('記憶がないときの値', { exact: true }),
  ).toBeVisible();

  await dialog.getByRole('tab', { name: '視点操作' }).click();
  const autoScrollSection = dialog
    .getByRole('tabpanel', { name: '視点操作' })
    .locator('.operation-settings-section')
    .nth(2);
  await expect(
    autoScrollSection.locator('.operation-settings-row-label').first(),
  ).toHaveText('自動スクロールする操作');
  await expect(
    autoScrollSection.locator('.operation-settings-row--child'),
  ).toHaveCount(0);
  const restore = dialog.getByRole('button', {
    name: '自動スクロールを既定に戻す',
  });
  expect(
    await autoScrollSection
      .locator('.operation-settings-rows')
      .evaluate((rows) =>
        rows.lastElementChild?.classList.contains(
          'operation-settings-row-reset',
        ),
      ),
  ).toBe(true);
  await expect(restore).toBeDisabled();
  const targets = [
    'ノート・変化点の移動',
    'ノートのリサイズ',
    '矩形選択',
    '時間範囲選択',
    'ノートの直接入力',
  ] as const;
  const navigationPanel = dialog.getByRole('tabpanel', { name: '視点操作' });
  for (const target of targets) {
    const checkbox = navigationPanel.getByLabel(target, { exact: true });
    if (await checkbox.isChecked()) await checkbox.uncheck();
    else await checkbox.check();
  }
  const margin = dialog.getByLabel('スクロールが始まる端の幅 (px)', {
    exact: true,
  });
  const speed = dialog.getByLabel('最大速度 (px/フレーム)', { exact: true });
  const defaultsAutoScroll = defaults.mouse.navigation.autoScroll;
  await margin.fill(String(defaultsAutoScroll.marginPx + 1));
  await margin.press('Enter');
  await speed.fill(String(defaultsAutoScroll.maxSpeedPxPerFrame + 1));
  await speed.press('Enter');
  await expect(restore).toBeEnabled();
  await restore.click();
  for (const [target, key] of [
    ['ノート・変化点の移動', 'move'],
    ['ノートのリサイズ', 'resize'],
    ['矩形選択', 'marquee'],
    ['時間範囲選択', 'timeRange'],
    ['ノートの直接入力', 'input'],
  ] as const) {
    await expect(
      navigationPanel.getByLabel(target, { exact: true }),
    ).toHaveJSProperty('checked', defaultsAutoScroll[key]);
  }
  await expect(margin).toHaveValue(String(defaultsAutoScroll.marginPx));
  await expect(speed).toHaveValue(
    String(defaultsAutoScroll.maxSpeedPxPerFrame),
  );
  await expect(restore).toBeDisabled();
  await expect(
    dialog.getByRole('button', {
      name: 'スクロールが始まる端の幅 (px)を既定に戻す',
    }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole('button', {
      name: '最大速度 (px/フレーム)を既定に戻す',
    }),
  ).toHaveCount(0);
});

test('restores all operation settings only after confirmation', async ({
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
  await installSavedSettings(page, {
    mouse: customMouse,
    keymap: customKeymap,
    preferences: {
      ...defaults.preferences,
      barNavigationFromPlaybackHead: true,
      seekPlaybackOnHeadMove: true,
      playFromInsertedNotes: true,
      snapEnabled: false,
      grid: { ...defaults.preferences.grid, noteQuarters: 0.5 },
    },
  });
  await page.goto('/');
  const appearanceDialog = await openAppearanceDialog(page);
  await appearanceDialog.getByLabel('音の配色').selectOption('pitch-class');
  await appearanceDialog.getByRole('button', { name: '閉じる' }).click();
  const dialog = await openOperationSettings(page, '編集動作');
  const keyBindingsPanel = dialog.getByRole('tabpanel', {
    name: 'キー割当',
    includeHidden: true,
  });
  await expect(
    keyBindingsPanel.locator('[data-command="toggle-snap"] kbd'),
  ).toHaveText('Z');
  const appearanceBeforeRestore = await page.evaluate(() => {
    const settings = JSON.parse(
      localStorage.getItem('tonnetz-roll.settings') ?? '{}',
    ) as { appearance?: unknown };
    return JSON.stringify(settings.appearance ?? null);
  });
  await expect(
    dialog.getByLabel('ピアノロールで入力するノートの音高', { exact: true }),
  ).toHaveValue('end');
  await expect(dialog.getByLabel('音価の分子')).toHaveValue('3');
  await expect(dialog.getByLabel('音価の分母')).toHaveValue('7');
  await expect(
    dialog.getByLabel('再生中の小節移動を再生ヘッド基準にする'),
  ).toBeChecked();
  await expect(
    dialog.getByLabel('再生中のヘッド移動で再生位置も移動する'),
  ).toBeChecked();
  await expect(
    dialog.getByLabel('再生中のノート入力後に入力範囲の先頭から再生する'),
  ).toBeChecked();

  const restore = dialog.getByRole('button', {
    name: '操作設定をすべて既定に戻す',
  });
  await restore.click();
  const confirmation = page.getByRole('dialog', {
    name: '操作設定をすべて既定に戻す',
  });
  await expect(
    confirmation.getByRole('button', { name: 'キャンセル' }),
  ).toBeFocused();
  await confirmation.getByRole('button', { name: 'キャンセル' }).click();
  await expect(
    dialog.getByLabel('ピアノロールで入力するノートの音高', { exact: true }),
  ).toHaveValue('end');
  await expect(dialog.getByLabel('音価の分子')).toHaveValue('3');
  await expect(dialog.getByLabel('音価の分母')).toHaveValue('7');
  await expect(
    keyBindingsPanel.locator('[data-command="toggle-snap"] kbd'),
  ).toHaveText('Z');
  await expect(restore).toBeFocused();

  await restore.click();
  await page
    .getByRole('dialog', { name: '操作設定をすべて既定に戻す' })
    .getByRole('button', { name: '戻す' })
    .click();
  await expect(restore).toBeFocused();
  await dialog.getByRole('tab', { name: 'キー割当' }).click();
  await expect(
    keyBindingsPanel.locator('[data-command="toggle-snap"] kbd'),
  ).toHaveText('N');
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  await expect(
    dialog.getByLabel('ピアノロールで入力するノートの音高', { exact: true }),
  ).toHaveValue(defaults.mouse.editing.inputPitch);
  await expect(
    dialog.getByLabel('再生中の小節移動を再生ヘッド基準にする'),
  ).toBeChecked({
    checked: defaults.preferences.barNavigationFromPlaybackHead,
  });
  await expect(
    dialog.getByLabel('再生中のヘッド移動で再生位置も移動する'),
  ).toBeChecked({ checked: defaults.preferences.seekPlaybackOnHeadMove });
  await expect(
    dialog.getByLabel('再生中のノート入力後に入力範囲の先頭から再生する'),
  ).toBeChecked({ checked: defaults.preferences.playFromInsertedNotes });
  await expect
    .poll(
      async () =>
        (await readSavedSettings(page))?.preferences?.grid.noteQuarters,
    )
    .toBe(0.5);
  await expect
    .poll(async () => (await readSavedSettings(page))?.preferences?.snapEnabled)
    .toBe(false);
  const appearanceAfterRestore = await page.evaluate(() => {
    const settings = JSON.parse(
      localStorage.getItem('tonnetz-roll.settings') ?? '{}',
    ) as { appearance?: unknown };
    return JSON.stringify(settings.appearance ?? null);
  });
  expect(appearanceAfterRestore).toBe(appearanceBeforeRestore);
  const clickLength = dialog.getByLabel('クリックで作成するノートの長さ', {
    exact: true,
  });
  await expect(clickLength).toHaveValue('grid');
  await clickLength.selectOption('fixed');
  await expect(dialog.getByLabel('音価の分子')).toHaveValue('1');
  await expect(dialog.getByLabel('音価の分母')).toHaveValue('4');
  await clickLength.selectOption('remember');
  await expect(
    dialog.getByLabel('長さを記憶する操作', { exact: true }),
  ).toHaveValue('input');
  await page.reload();
  await openOperationSettings(page, 'キー割当');
  await expect(
    page
      .getByRole('dialog', { name: '操作設定' })
      .locator('[data-command="toggle-snap"] kbd'),
  ).toHaveText('Z');
});

test('fits the editing and navigation pages at 1280px, 720px, and 480px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const dialog = await openOperationSettings(page, '編集動作');
  const editingPanel = dialog.getByRole('tabpanel');
  await dialog
    .getByLabel('クリックで作成するノートの長さ', { exact: true })
    .selectOption('fixed');
  await dialog
    .getByLabel('入力するノートのベロシティ', { exact: true })
    .selectOption('remember');
  await expect(
    dialog
      .locator('.operation-settings-row--child .operation-settings-row-label')
      .filter({ hasText: '音価' }),
  ).toHaveText('音価');
  await expect(
    dialog.getByText('記憶がないときの値', { exact: true }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', {
      name: 'ピアノロールで入力するノートの音高を既定に戻す',
    }),
  ).toHaveCount(0);
  await expect(
    dialog.getByRole('button', {
      name: 'ノートの左端でリサイズするを既定に戻す',
    }),
  ).toHaveCount(0);

  const editingGeometry = await editingPanel
    .locator('.operation-settings-row')
    .evaluateAll((rows) =>
      rows.map((row) => ({
        labelLeft:
          row
            .querySelector('.operation-settings-row-label')
            ?.getBoundingClientRect().left ?? Number.NaN,
        controlLeft:
          row
            .querySelector('.operation-settings-row-control')
            ?.getBoundingClientRect().left ?? Number.NaN,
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

  const fixedGroup = editingPanel
    .locator('.operation-settings-row-group')
    .first();
  const fixedRows = fixedGroup.locator('.operation-settings-row');
  const fixedLayout = await fixedGroup.evaluate((group) => {
    const parent = group.querySelector('.operation-settings-row');
    const child = group.querySelector('.operation-settings-row--child');
    const sibling = group.nextElementSibling;
    if (!parent || !child || !sibling) return null;
    const textRect = (element: Element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect();
    };
    const parentLabel = textRect(
      parent.querySelector('.operation-settings-row-label')!,
    );
    const childLabel = textRect(
      child.querySelector('.operation-settings-row-label')!,
    );
    const parentControl = parent
      .querySelector('.operation-settings-row-control')!
      .getBoundingClientRect();
    const childControl = child
      .querySelector('.operation-settings-row-control')!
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
    .getByLabel('クリックで作成するノートの長さ', { exact: true })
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
    .getByLabel('リサイズできる端の幅 (px)', { exact: true })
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
  await expect(dialog.locator('.operation-settings-header')).toBeInViewport();
  await page.screenshot({
    path: 'test-results/mouse-editing-1280.png',
  });
  await dialog.getByRole('tab', { name: '視点操作' }).click();
  const navigationPanel = dialog.getByRole('tabpanel');
  const axisRows = navigationPanel.locator('.navigation-axis-table tbody tr');
  const axisTable = navigationPanel.locator('.navigation-axis-table');
  await expect(axisRows).toHaveCount(4);
  const tableWidth = await axisTable.evaluate(
    (table) => table.getBoundingClientRect().width,
  );
  const contentWidth = await dialog
    .locator('.operation-settings-content')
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
  await expect(dialog.locator('.operation-settings-header')).toBeInViewport();
  await page.screenshot({
    path: 'test-results/mouse-navigation-1280.png',
  });

  await page.setViewportSize({ width: 720, height: 900 });
  await dialog.evaluate((element) => {
    element.scrollTop = 0;
    const content = element.querySelector('.operation-settings-content');
    if (content) content.scrollTop = 0;
  });
  await expect(dialog.locator('.operation-settings-header')).toBeInViewport();
  await expect(dialog.getByRole('tab', { name: '視点操作' })).toBeInViewport();
  await expect
    .poll(() =>
      dialog.evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  await expect
    .poll(() =>
      dialog
        .locator('.operation-settings-content')
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  const navigationGeometryAt720 = await navigationPanel
    .locator('.operation-settings-row')
    .evaluateAll((rows) =>
      rows.map((row) => ({
        labelLeft:
          row
            .querySelector('.operation-settings-row-label')
            ?.getBoundingClientRect().left ?? Number.NaN,
        controlLeft:
          row
            .querySelector('.operation-settings-row-control')
            ?.getBoundingClientRect().left ?? Number.NaN,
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
    .locator('.operation-settings-row .operation-settings-row-control')
    .first()
    .evaluate((control) => control.getBoundingClientRect().left);
  expect(sensitivityControlLeftAt720).toBeCloseTo(settingControlLeftAt720, 0);
  const contentWidthAt720 = await dialog
    .locator('.operation-settings-content')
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
    const content = element.querySelector('.operation-settings-content');
    if (content) content.scrollTop = 0;
  });
  await expect(dialog.locator('.operation-settings-header')).toBeInViewport();
  await expect
    .poll(() =>
      dialog.evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  await expect
    .poll(() =>
      dialog
        .locator('.operation-settings-content')
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  const editingGeometryAt720 = await dialog
    .getByRole('tabpanel')
    .locator('.operation-settings-row')
    .evaluateAll((rows) =>
      rows.map((row) => ({
        labelLeft:
          row
            .querySelector('.operation-settings-row-label')
            ?.getBoundingClientRect().left ?? Number.NaN,
        controlLeft:
          row
            .querySelector('.operation-settings-row-control')
            ?.getBoundingClientRect().left ?? Number.NaN,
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
    .locator('.operation-settings-row-group')
    .first()
    .evaluate((group) => {
      const parent = group.querySelector('.operation-settings-row');
      const child = group.querySelector('.operation-settings-row--child');
      if (!parent || !child) return null;
      const textRect = (element: Element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getBoundingClientRect();
      };
      return {
        labelIndent:
          textRect(child.querySelector('.operation-settings-row-label')!).left -
          textRect(parent.querySelector('.operation-settings-row-label')!).left,
        controlOffset:
          child
            .querySelector('.operation-settings-row-control')!
            .getBoundingClientRect().left -
          parent
            .querySelector('.operation-settings-row-control')!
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
    const content = element.querySelector('.operation-settings-content');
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
        .locator('.operation-settings-content')
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  const stackedRows = await dialog
    .getByRole('tabpanel')
    .locator('.operation-settings-row')
    .evaluateAll((rows) =>
      rows.map((row) => {
        const label = row.querySelector('.operation-settings-row-label')!;
        const range = document.createRange();
        range.selectNodeContents(label);
        return {
          labelBottom: range.getBoundingClientRect().bottom,
          controlTop: row
            .querySelector('.operation-settings-row-control')!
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
    const content = element.querySelector('.operation-settings-content');
    if (content) content.scrollTop = 0;
  });
  await expect
    .poll(() =>
      dialog
        .locator('.operation-settings-content')
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    )
    .toBe(true);
  expect(
    await axisTable.evaluate((table) => table.scrollWidth <= table.clientWidth),
  ).toBe(true);
});

test('keeps operation settings text at least 12px and fits the mouse binding page', async ({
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
  await dialog.getByRole('tab', { name: 'キー割当' }).click();
  await expectReadableText(dialog.getByRole('tabpanel', { name: 'キー割当' }));
  await dialog.getByRole('tab', { name: 'マウス割当' }).click();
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
          .locator('.operation-settings-content')
          .evaluate((element) => element.scrollWidth <= element.clientWidth),
      )
      .toBe(true);
  }

  await page.setViewportSize({ width: 1280, height: 900 });
  for (const tab of ['編集動作', '視点操作']) {
    await dialog.getByRole('tab', { name: tab }).click();
    await expectReadableText(dialog);
  }

  await dialog.getByRole('tab', { name: 'マウス割当', exact: true }).click();
  await dialog
    .getByRole('button', { name: 'ノート入力の左クリックを編集' })
    .click();
  await expectReadableText(page.getByRole('dialog', { name: 'ノート入力' }));
});
