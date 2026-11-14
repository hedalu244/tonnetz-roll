import { expect, test, type Locator } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import {
  inspectMouseBindings,
  type MousePreferences,
  type PointerBinding,
} from '../../src/application/config';
import { withoutPointerContext } from '../fixtures/mouse-bindings';
import { expectWarningColor } from './warning-color';
import {
  choosePointerInput,
  captureInputButton,
  captureKeys,
  SURFACE_TABLE,
  selectLightTheme,
  captureConflictDialog,
} from './mouse-bindings';
import { openOperationSettings } from './operation-settings';
import {
  expectSavedSettingsAccepted,
  installSavedSettings,
} from './saved-settings';

const defaults = createDefaultAppConfig();

test('lists allowed pointer inputs as ordered radio choices', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
      '.mouse-binding-form > .operation-settings-row .operation-settings-row-label',
    ),
  ).toHaveText(['操作', '入力の種類', '入力', '完全一致']);
  const addFormOrder = await candidate
    .locator('.mouse-binding-form')
    .evaluate((form) => {
      const children = Array.from(form.children);
      const operation = form
        .querySelector('[aria-label="操作"]')
        ?.closest('.operation-settings-row');
      const inputType = form
        .querySelector('.mouse-binding-choice-fieldset')
        ?.closest('.operation-settings-row');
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
  const bindings = withoutPointerContext(
    withoutPointerContext(defaults.mouse.bindings, 'timeline-lane'),
    'bar-row',
  );
  bindings.push(
    {
      contexts: ['timeline-lane', 'bar-row'],
      trigger: { kind: 'wheel', source: 'y' },
      modifiers: [],
      action: { kind: 'zoom', axis: 'time' },
    },
    {
      contexts: ['timeline-lane', 'bar-row'],
      trigger: { kind: 'drag', button: 'middle' },
      modifiers: ['ctrl', 'alt'],
      action: { kind: 'zoom', axis: 'time', inputAxis: 'x' },
    },
  );
  expect(
    inspectMouseBindings(bindings, defaults.mouse.gestureModifiers).conflicts,
  ).toEqual([]);
  await installSavedSettings(page, {
    mouse: { ...defaults.mouse, bindings },
    keymap: defaults.keymap,
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  const dialog = await openOperationSettings(page, 'マウス割当');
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
      return saved?.mouse?.bindings.filter(
        (binding: PointerBinding) =>
          binding.action.kind === 'zoom' &&
          binding.action.axis === 'time' &&
          binding.contexts.includes('timeline-lane'),
      );
    })
    .toEqual([
      {
        contexts: ['timeline-lane', 'bar-row'],
        trigger: { kind: 'wheel', source: 'y' },
        modifiers: [],
        action: { kind: 'zoom', axis: 'time' },
      },
      {
        contexts: ['timeline-lane', 'bar-row'],
        trigger: { kind: 'drag', button: 'middle' },
        modifiers: ['ctrl', 'alt'],
        action: { kind: 'zoom', axis: 'time', inputAxis: 'y' },
      },
    ]);
});

test('keeps the mouse input fixed and suppresses the context menu on conflict', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const settings = await openOperationSettings(page, 'マウス割当');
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
  await openOperationSettings(page, 'マウス割当');
  editor = await openEditor();
  await createConflict(editor);
  await captureConflictDialog(page, editor, 'conflict-input', 'light');
  await editor.getByRole('button', { name: 'キャンセル' }).click();
});

test('supports keyboard operation setup and returns focus after cancellation', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  for (let index = 0; index < 14; index += 1) await page.keyboard.press('Tab');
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
  await installSavedSettings(page, {
    mouse: {
      ...defaults.mouse,
      bindings: [...defaults.mouse.bindings, keyedBinding],
      gestureModifiers: [...defaults.mouse.gestureModifiers, keyedGesture],
    },
    keymap: defaults.keymap,
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  await openOperationSettings(page, 'マウス割当');

  const dialog = page.getByRole('dialog', { name: '操作設定' });
  const mousePanel = dialog.getByRole('tabpanel', { name: 'マウス割当' });
  const surface = mousePanel.locator('.mouse-binding-table--surface');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  await expectSavedSettingsAccepted(page);
});

test('starts a pointer assignment empty until a button is pressed', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  await expectSavedSettingsAccepted(page);
  const reloadedDialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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

test('captures the cancel button press in its child modal', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
        ?.closest('.operation-settings-row');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  await expectSavedSettingsAccepted(page);
});
