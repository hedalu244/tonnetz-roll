import { expect, test, type Locator } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import {
  inspectMouseBindings,
  type MousePreferences,
  type PointerBinding,
  resolvePointerBinding,
} from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';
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

test('previews conflicts and removes their opponents with a pointer candidate', async ({
  page,
}) => {
  await page.goto('/');
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  await installSavedSettings(page, { mouse: mouse, keymap: defaults.keymap });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  const openCandidate = async () => {
    const settings = await openOperationSettings(page, 'マウス割当');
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
  await expectSavedSettingsAccepted(page);
});

test('keeps a conflicting opponent when its place is removed', async ({
  page,
}) => {
  await page.goto('/');
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  const openCandidate = async () => {
    const settings = await openOperationSettings(page, 'マウス割当');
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
  await expectSavedSettingsAccepted(page);
});

test('deletes an existing helper row when every conflicting scope is selected', async ({
  page,
}) => {
  await page.goto('/');
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  await installSavedSettings(page, {
    mouse: { ...defaults.mouse, bindings },
    keymap: defaults.keymap,
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  await installSavedSettings(page, {
    mouse: { ...defaults.mouse, bindings },
    keymap: defaults.keymap,
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  const dialog = await openOperationSettings(page, 'マウス割当');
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
  await expectSavedSettingsAccepted(page);
  const inspection = inspectMouseBindings(
    stored.mouse.bindings,
    stored.mouse.gestureModifiers,
  );
  expect(inspection.unsupportedBindings).toEqual([]);
  expect(inspection.conflicts).toEqual([]);
});
