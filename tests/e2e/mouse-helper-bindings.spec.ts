import { expect, test } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import {
  type MousePreferences,
  type PointerBinding,
} from '../../src/application/config';
import {
  choosePointerInput,
  captureInputButton,
  captureKeys,
} from './mouse-bindings';
import { openOperationSettings } from './operation-settings';

const defaults = createDefaultAppConfig();

test('edits a helper modifier and scopes together without moving its saved row', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
        ?.closest('.operation-settings-row');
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
    editor.getByRole('checkbox', { name: 'ノート・変化点の移動' }),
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
      .getByRole('button', { name: '一時スナップ: OFFのAlt+Shiftを編集' }),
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
    editor.getByRole('checkbox', { name: 'ノート・変化点の移動' }),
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
  const dialog = await openOperationSettings(page, 'マウス割当');
  await dialog.getByRole('button', { name: '補助割当に効果を追加' }).click();
  const editor = page.getByRole('dialog', { name: '効果を追加' });
  await editor.getByLabel('効果').selectOption({ label: '複製' });
  const scopes = editor.locator('.mouse-binding-selector-tables');
  await expect(scopes.getByRole('checkbox')).toHaveCount(3);
  await expect(
    scopes.locator('td.mouse-binding-selector-cell input:not(:disabled)'),
  ).toHaveCount(1);
  await expect(
    scopes.getByRole('checkbox', { name: 'ノート・変化点の移動' }),
  ).toBeChecked();
});

test('starts selection effect additions with both scopes unselected', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  for (const scope of [
    'ノートのリサイズ',
    'ノート・変化点の移動',
    'ノートの入力',
  ])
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

test('keeps same effect and modifier rows separate until they are integrated', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
  const restoreButton = dialog.getByRole('button', {
    name: '補助割当を既定に戻す',
  });
  await expect(restoreButton).toBeDisabled();
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  const overlap = dialog.getByLabel(
    '同じトラック・同じ音高のノートが重なったとき',
  );
  await overlap.selectOption('truncate-earlier');
  await expect(overlap).toHaveValue('truncate-earlier');
  await dialog.getByRole('tab', { name: 'マウス割当', exact: true }).click();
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
    'すべての補助割当を既定に戻します。キー割当・開始割当・編集動作・視点操作は変わりません。',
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

test('keeps an added helper heading empty until a key is captured', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
