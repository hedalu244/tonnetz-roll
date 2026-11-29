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
  SURFACE_TABLE,
} from './mouse-bindings';
import { openOperationSettings } from './operation-settings';
import {
  expectSavedSettingsAccepted,
  installSavedSettings,
} from './saved-settings';

const defaults = createDefaultAppConfig();

test('shows the timeline columns and their default right-click assignments', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
  const surface = dialog.getByRole('table', { name: SURFACE_TABLE });
  await page.screenshot({ path: 'test-results/assignment-list-1280.png' });
  await page.setViewportSize({ width: 960, height: 900 });
  await page.screenshot({ path: 'test-results/assignment-list-960.png' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(
    surface.locator('thead th[data-context="timeline-lane"]'),
  ).toHaveText('レーン');
  await expect(
    surface.locator('thead th[data-context="time-marker"]'),
  ).toHaveText('変化点');
  await expect(surface.locator('thead th[data-context="bar-row"]')).toHaveText(
    '小節の行',
  );
  await expect(
    surface.locator('thead th[data-context="loop-edge"]'),
  ).toHaveText('ループの端');
  const timelineEdit = surface
    .locator('tbody')
    .filter({ hasText: 'テンポ・拍子・調の編集' })
    .locator('tr')
    .filter({ hasText: '右クリック' });
  await expect(
    timelineEdit.locator('td[data-context="timeline-lane"]'),
  ).toHaveAttribute('data-state', 'used');
  await expect(
    timelineEdit.locator('td[data-context="time-marker"]'),
  ).toHaveAttribute('data-state', 'used');
  await expect(
    timelineEdit.locator('td[data-context="bar-row"]'),
  ).toHaveAttribute('data-state', 'unavailable');
  const clearLoop = surface
    .locator('tbody')
    .filter({ hasText: 'ループ解除' })
    .locator('tr')
    .filter({ hasText: '右クリック' });
  await expect(
    clearLoop.locator('td[data-context="timeline-lane"]'),
  ).toHaveAttribute('data-state', 'available');
  await expect(
    clearLoop.locator('td[data-context="time-marker"]'),
  ).toHaveAttribute('data-state', 'available');
  await expect(clearLoop.locator('td[data-context="bar-row"]')).toHaveAttribute(
    'data-state',
    'used',
  );
  await expect(
    clearLoop.locator('td[data-context="loop-edge"]'),
  ).toHaveAttribute('data-state', 'used');
  const defaultLoopRange = surface
    .locator('tbody')
    .filter({ hasText: 'ループ範囲選択' })
    .first()
    .locator('tr')
    .first();
  await expect(
    defaultLoopRange.locator('td[data-context="loop-edge"]'),
  ).toHaveAttribute('data-state', 'used');
});

test('resets saved time-axis bindings and helper bindings with a notice', async ({
  page,
}) => {
  await page.addInitScript(
    (saved) => {
      localStorage.setItem('tonnetz-roll.settings', JSON.stringify(saved));
    },
    {
      version: 1,
      mouse: {
        bindings: [
          {
            contexts: ['time-axis'],
            trigger: { kind: 'click', button: 'left' },
            modifiers: [],
            action: { kind: 'head-scrub' },
          },
        ],
        gestureModifiers: defaults.mouse.gestureModifiers.slice(1),
      },
    },
  );
  await page.goto('/');
  await expect(page.locator('.notice--warning')).toContainText(
    'マウス割当を既定値に戻しました。',
  );

  const dialog = await openOperationSettings(page, 'マウス割当');
  const surface = dialog.getByRole('table', { name: SURFACE_TABLE });
  const timelineEdit = surface
    .locator('tbody')
    .filter({ hasText: 'テンポ・拍子・調の編集' })
    .locator('tr')
    .filter({ hasText: '右クリック' });
  await expect(
    timelineEdit.locator('td[data-context="timeline-lane"]'),
  ).toHaveAttribute('data-state', 'used');
  await expect(
    dialog.getByRole('button', { name: '補助割当を既定に戻す' }),
  ).toBeDisabled();
});

test('shows, edits, and adds exact start bindings', async ({ page }) => {
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  await installSavedSettings(page, {
    mouse: {
      ...defaults.mouse,
      bindings: [
        ...bindings,
        inputClick,
        { ...inputClick, exact: true },
        { ...inputClick, exact: true },
      ],
    },
    keymap: defaults.keymap,
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  await openOperationSettings(page, 'マウス割当');
  const surface = page
    .getByRole('dialog', { name: '操作設定' })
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
  await installSavedSettings(page, {
    mouse: {
      ...defaults.mouse,
      bindings: [...bindings, inputClick, { ...inputClick, exact: true }],
    },
    keymap: defaults.keymap,
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  await openOperationSettings(page, 'マウス割当');
  const surface = page
    .getByRole('dialog', { name: '操作設定' })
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
        ?.closest('.operation-settings-row');
      const exact = form
        .querySelector('.mouse-binding-exact-field')
        ?.closest('.operation-settings-row');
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
  for (const context of [
    'timeline-lane',
    'time-marker',
    'bar-row',
    'loop-edge',
  ]) {
    const unavailablePlace = selectionTable.locator(
      `tbody[data-action="candidate"] td[data-context="${context}"]`,
    );
    await expect(unavailablePlace).toHaveAttribute('data-state', 'unavailable');
    await expect(unavailablePlace.locator('input')).toBeDisabled();
  }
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
    .getByLabel('クリックで作成するノートの長さ', { exact: true })
    .selectOption('remember');
  await dialog.getByRole('tab', { name: 'マウス割当', exact: true }).click();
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
    '場所と操作中の取消を含む、すべての開始割当を既定に戻します。キー割当・補助割当・編集動作・視点操作は変わりません。',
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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

test('adds Alt-right-drag time pan and uses it after reload', async ({
  page,
}) => {
  await page.goto('/');
  const opener = page.getByText('設定', { exact: true });
  const dialog = await openOperationSettings(page, 'マウス割当');
  const mousePanel = dialog.getByRole('tabpanel', { name: 'マウス割当' });
  const add = mousePanel.getByRole('button', {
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
  await expect(page.locator('.piano-row[data-step="-12"]')).toBeVisible();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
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

test('deletes an edited pointer binding and restores all start bindings', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  await installSavedSettings(page, {
    mouse: { ...defaults.mouse, bindings },
    keymap: defaults.keymap,
  });
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  for (const context of [
    'timeline-lane',
    'time-marker',
    'bar-row',
    'loop-edge',
  ])
    await expect(
      pitchWheel.locator(`td[data-context="${context}"]`),
    ).toHaveAttribute('data-state', 'unavailable');
  await expect(
    pitchWheel.locator('td[data-context="timeline-lane"]'),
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
    'timeline-lane',
    'bar-row',
    'time-marker',
    'loop-edge',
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const restored = await openOperationSettings(page, 'マウス割当');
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
  await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  let editor = page.getByRole('dialog', { name: '操作を追加' });
  await editor.getByLabel('操作').selectOption({ label: '再生位置を移動' });
  await choosePointerInput(editor, 'ダブルクリック');
  await captureInputButton(page, editor, 'left', ['Shift']);
  await editor
    .getByRole('checkbox', { name: '時間軸のレーンの空白', exact: true })
    .check();
  await editor.getByRole('checkbox', { name: '時間軸の変化点' }).check();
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
          binding.contexts.includes('timeline-lane') &&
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
    editor.getByRole('checkbox', {
      name: '時間軸のレーンの空白',
      exact: true,
    }),
  ).toBeChecked();
  await expect(
    editor.getByRole('checkbox', { name: '時間軸の変化点' }),
  ).toBeChecked();
  await choosePointerInput(editor, 'クリック');
  await expect(
    editor.getByRole('checkbox', { name: '時間軸の変化点' }),
  ).toBeChecked();
  await expect(
    editor.getByRole('checkbox', {
      name: '時間軸のレーンの空白',
      exact: true,
    }),
  ).toBeChecked();
  await editor.getByRole('checkbox', { name: '時間軸の変化点' }).uncheck();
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
    .toEqual([['timeline-lane']]);
});

test('keeps press cancellations in a location-free list', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
  const mousePanel = dialog.getByRole('tabpanel', { name: 'マウス割当' });
  const startSection = mousePanel
    .locator('.operation-settings-section')
    .first();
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
        ?.closest('.operation-settings-row');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
  const mousePanel = dialog.getByRole('tabpanel', { name: 'マウス割当' });
  const pointerSection = mousePanel
    .locator('.operation-settings-section')
    .first();
  const surface = pointerSection.getByRole('table', {
    name: SURFACE_TABLE,
  });
  const tracks = pointerSection.getByRole('table', {
    name: 'トラック一覧の開始割当',
  });
  const helperSection = mousePanel
    .locator('.operation-settings-section')
    .nth(1);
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
  await expect(surface.locator('thead th[data-place="true"]')).toHaveCount(12);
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

  const content = dialog.locator('.operation-settings-content');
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
    const contentElement = element.closest('.operation-settings-content');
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
        .locator('.operation-settings-content')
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
  ).toHaveText('ノートの入力、ノート・変化点の移動、ノートのリサイズ');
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

test('uses shared assignment tables in child editors at wide and narrow widths', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/');
  const settings = await openOperationSettings(page, 'マウス割当');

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
  for (const context of [
    'timeline-lane',
    'time-marker',
    'bar-row',
    'loop-edge',
  ]) {
    const unavailablePlace = startTable.locator(
      `tbody[data-action="candidate"] td[data-context="${context}"]`,
    );
    await expect(unavailablePlace).toHaveAttribute('data-state', 'unavailable');
    await expect(unavailablePlace.locator('input')).toBeDisabled();
  }
  const unavailablePlace = startTable.locator(
    'tbody[data-action="candidate"] td[data-context="timeline-lane"]',
  );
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
        form.querySelectorAll<HTMLElement>(':scope > .operation-settings-row'),
      )
        .map((row) => {
          const label = row.querySelector<HTMLElement>(
            '.operation-settings-row-label',
          );
          const control = row.querySelector<HTMLElement>(
            '.operation-settings-row-control',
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

  await page.setViewportSize({ width: 960, height: 900 });
  await page.screenshot({ path: 'test-results/child-start-edit-960.png' });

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
  ).toHaveText('ノートの入力、ノート・変化点の移動、ノートのリサイズ');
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
