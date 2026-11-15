import { expect, test } from '@playwright/test';
import type { Locator } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import {
  installSavedSettings,
  expectSavedSettingsAccepted,
} from './saved-settings';
import type {
  MousePreferences,
  PointerBinding,
} from '../../src/application/config';

import {
  mapPointerContext,
  withoutPointerContext,
} from '../fixtures/mouse-bindings';
import { recordContextMenus, recordedContextMenus } from './context-menu';
import { openTimelineDialogAtHead } from './timeline-dialog';

const mouse = createDefaultAppConfig().mouse;
const nonNoteBindings = withoutPointerContext(
  withoutPointerContext(
    withoutPointerContext(mouse.bindings, 'note-body'),
    'note-left-edge',
  ),
  'note-right-edge',
);
const noteBodyBindings = (['left', 'middle', 'right'] as const).flatMap(
  (button) => [
    {
      contexts: ['note-body'] as const,
      trigger: { kind: 'double-click' as const, button },
      modifiers: [],
      exact: true,
      action: { kind: 'delete-note' as const },
    },
  ],
);

test.afterEach(async ({ page }) => {
  await expectSavedSettingsAccepted(page);
});

function sameBindingKey(left: PointerBinding, right: PointerBinding): boolean {
  if (
    left.contexts.length !== right.contexts.length ||
    !left.contexts.every((context) => right.contexts.includes(context)) ||
    left.trigger.kind !== right.trigger.kind ||
    left.modifiers.length !== right.modifiers.length ||
    !left.modifiers.every((modifier) => right.modifiers.includes(modifier))
  )
    return false;
  if (left.trigger.kind === 'wheel' && right.trigger.kind === 'wheel')
    return left.trigger.source === right.trigger.source;
  return (
    left.trigger.kind !== 'wheel' &&
    right.trigger.kind !== 'wheel' &&
    left.trigger.button === right.trigger.button
  );
}

async function installMousePreferences(
  page: import('@playwright/test').Page,
  cancelRightPress = true,
  overrides: readonly PointerBinding[] = [],
  showVelocityLane = false,
  editing: Partial<MousePreferences['editing']> = {},
): Promise<void> {
  let bindings: PointerBinding[] = [...nonNoteBindings, ...noteBodyBindings];
  for (const override of overrides)
    for (const context of override.contexts)
      bindings = mapPointerContext(bindings, context, (binding) =>
        sameBindingKey(binding, { ...override, contexts: [context] })
          ? null
          : binding,
      );
  bindings.push(...overrides);
  if (!cancelRightPress) {
    bindings = mapPointerContext(bindings, 'active-gesture', (binding) =>
      binding.trigger.kind === 'press' &&
      binding.trigger.button === 'right' &&
      binding.action.kind === 'cancel'
        ? null
        : binding,
    );
  }
  await installSavedSettings(page, {
    preferences: {
      ...createDefaultAppConfig().preferences,
      velocityLaneVisible: showVelocityLane,
      velocityLaneMinimized: false,
    },
    mouse: {
      ...mouse,
      bindings,
      editing: { ...mouse.editing, ...editing },
    },
  });
}

test('uses the configured fixed length for a piano-roll click', async ({
  page,
}) => {
  await installMousePreferences(page, true, [], false, {
    clickLength: {
      kind: 'fixed',
      beats: { numerator: 1, denominator: 2 },
    },
  });
  await page.goto('/');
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
  const shape = page.locator('.piano-note[data-midi="48"] .piano-note-shape');
  await expect(shape).toHaveCount(1);
  expect(Number(await shape.getAttribute('width'))).toBeCloseTo(
    (nextX - startX) * 2,
    5,
  );
});

test('commits the pitch under the release point when inputPitch is end', async ({
  page,
}) => {
  await installMousePreferences(page, true, [], false, { inputPitch: 'end' });
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const startRow = await page
    .locator('.piano-row[data-midi="48"]')
    .boundingBox();
  const endRow = await page.locator('.piano-row[data-midi="50"]').boundingBox();
  if (roll === null || startRow === null || endRow === null)
    throw new Error('ピアノロールの行を取得できません。');
  const start = { x: roll.x + 64, y: startRow.y + startRow.height / 2 };
  const end = { x: start.x + 60, y: endRow.y + endRow.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up();

  await expect(page.locator('.piano-note[data-midi="50"]')).toHaveCount(1);
  await expect(page.locator('.piano-note[data-midi="48"]')).toHaveCount(0);
});

test('does not commit a backward roll drag when inputDirection is forward', async ({
  page,
}) => {
  await installMousePreferences(page, true, [], false, {
    inputDirection: 'forward',
  });
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの位置を取得できません。');
  const start = { x: roll.x + 160, y: row.y + row.height / 2 };
  const end = { x: start.x - 60, y: start.y };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.piano-note')).toHaveCount(0);
});

for (const button of ['left', 'middle', 'right'] as const) {
  test(`uses Chrome native ${button} double-click detail for a custom binding`, async ({
    page,
  }) => {
    await installMousePreferences(page);
    await page.goto('/');

    const roll = await page.getByTestId('piano-roll-area').boundingBox();
    const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
    if (roll === null || row === null)
      throw new Error('Piano roll geometry is unavailable');
    const point = {
      x: roll.x + 64,
      y: row.y + row.height / 2,
    };
    await page.mouse.click(point.x, point.y);
    const note = page.locator('.piano-note-shape').first();
    await expect(note).toBeVisible();
    const bounds = await note.boundingBox();
    if (bounds === null)
      throw new Error('Created note geometry is unavailable');

    await page.mouse.dblclick(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
      { button },
    );
    await expect(page.locator('.piano-note-shape')).toHaveCount(0);
  });
}

test('does not delete a note on Alt double-click with the default exact binding', async ({
  page,
}) => {
  const defaults = createDefaultAppConfig();
  await installSavedSettings(page, {
    preferences: defaults.preferences,
    mouse: defaults.mouse,
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  await page.mouse.click(roll.x + 64, row.y + row.height / 2);
  const note = page.locator('.piano-note-shape').first();
  await expect(note).toBeVisible();
  const bounds = await note.boundingBox();
  if (bounds === null) throw new Error('Created note geometry is unavailable');

  await page.keyboard.down('Alt');
  await page.mouse.dblclick(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.keyboard.up('Alt');
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
});

test('deletes a note on Alt double-click when exact is disabled', async ({
  page,
}) => {
  const defaults = createDefaultAppConfig();
  const bindings = defaults.mouse.bindings.map((binding): PointerBinding => {
    if (
      binding.trigger.kind !== 'double-click' ||
      binding.trigger.button !== 'left' ||
      binding.action.kind !== 'delete-note'
    )
      return binding;
    return {
      contexts: binding.contexts,
      trigger: binding.trigger,
      modifiers: binding.modifiers,
      action: binding.action,
    };
  });
  await installSavedSettings(page, {
    preferences: defaults.preferences,
    mouse: {
      ...defaults.mouse,
      bindings,
    },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  await page.mouse.click(roll.x + 64, row.y + row.height / 2);
  const note = page.locator('.piano-note-shape').first();
  await expect(note).toBeVisible();
  const bounds = await note.boundingBox();
  if (bounds === null) throw new Error('Created note geometry is unavailable');

  await page.keyboard.down('Alt');
  await page.mouse.dblclick(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.keyboard.up('Alt');
  await expect(page.locator('.piano-note-shape')).toHaveCount(0);
});

test('re-evaluates an active preview from Alt keydown and keyup without pointer motion', async ({
  page,
}) => {
  await installMousePreferences(page);
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  const point = { x: roll.x + 64, y: row.y + row.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 43, point.y, { steps: 3 });
  const preview = page.locator('.piano-preview-shape').first();
  const snapped = await preview.boundingBox();
  if (snapped === null) throw new Error('Note preview is unavailable');

  await page.keyboard.down('Alt');
  const unsnapped = await preview.boundingBox();
  if (unsnapped === null) throw new Error('Unsnapped preview is unavailable');
  expect(unsnapped.width).not.toBe(snapped.width);
  await page.keyboard.up('Alt');
  await expect
    .poll(async () => (await preview.boundingBox())?.width)
    .toBe(snapped.width);
  await page.mouse.up();
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
});

test('does not update the background preview when a range control owns modifier keys', async ({
  page,
}) => {
  await installMousePreferences(page);
  await page.goto('/');
  await page.getByLabel('グリッドの種類').selectOption('swing');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  const point = { x: roll.x + 64, y: row.y + row.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 43, point.y, { steps: 3 });
  const preview = page.locator('.piano-preview-shape').first();
  const before = await preview.boundingBox();
  if (before === null) throw new Error('Note preview is unavailable');

  await page.getByRole('slider', { name: 'スウィング' }).focus();
  await page.keyboard.down('Alt');
  await page.keyboard.up('Alt');
  const after = await preview.boundingBox();
  if (after === null) throw new Error('Focused preview is unavailable');
  expect(after.width).toBe(before.width);
  await page.mouse.up();
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
});

test('a native right-button chord cancels the active left gesture', async ({
  page,
}) => {
  await installMousePreferences(page);
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  const point = { x: roll.x + 64, y: row.y + row.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down({ button: 'left' });
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await page.mouse.up({ button: 'left' });
  await expect(page.locator('.piano-note-shape')).toHaveCount(0);
});

test('owner release ends once when a non-cancelling chord button remains held', async ({
  page,
}) => {
  await installMousePreferences(page, false);
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  const point = { x: roll.x + 64, y: row.y + row.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down({ button: 'left' });
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'left' });
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
  await page.mouse.up({ button: 'right' });
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
  await expect(page.locator('.context-menu')).toHaveCount(0);
});

test('suppresses the browser menu when a lane right click opens the add dialog', async ({
  page,
}) => {
  await page.goto('/');
  await recordContextMenus(page);
  const dialog = await openTimelineDialogAtHead(page, 'tempo');
  await expect(
    dialog.getByRole('heading', { name: 'テンポの変化点を追加' }),
  ).toBeVisible();
  expect(await recordedContextMenus(page)).toEqual([true]);

  await recordContextMenus(page);
  await dialog
    .getByRole('spinbutton', { name: 'テンポ' })
    .click({ button: 'right' });
  expect(await recordedContextMenus(page)).toEqual([false]);
});

test('suppresses the browser menu over the edit menu opened by a right click', async ({
  page,
}) => {
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('ピアノロールの座標がありません。');
  await recordContextMenus(page);
  await page.mouse.click(roll.x + roll.width / 2, roll.y + roll.height / 2, {
    button: 'right',
  });
  const menu = page.getByRole('menu', { name: '編集メニュー' });
  await expect(menu).toBeVisible();
  expect(await recordedContextMenus(page)).toEqual([true]);

  await recordContextMenus(page);
  await menu
    .getByRole('menuitem', { name: 'すべて選択' })
    .click({ button: 'right' });
  expect(await recordedContextMenus(page)).toEqual([true]);
  await expect(menu).toBeVisible();
});

test('suppresses the browser menu when a right press leaves the editor or a track row', async ({
  page,
}) => {
  await page.goto('/');
  const outside = await page
    .getByRole('heading', { name: 'Tonnetz Roll' })
    .boundingBox();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const track = await page.locator('.track-row-color').first().boundingBox();
  if (outside === null || roll === null || track === null)
    throw new Error('右ボタンを押す位置を取得できません。');
  const pressAndLeave = async (start: Readonly<{ x: number; y: number }>) => {
    await recordContextMenus(page);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(
      outside.x + outside.width / 2,
      outside.y + outside.height / 2,
      { steps: 4 },
    );
    await page.mouse.up({ button: 'right' });
    expect(await recordedContextMenus(page)).toEqual([true]);
  };

  await pressAndLeave({
    x: roll.x + roll.width / 2,
    y: roll.y + roll.height / 2,
  });
  await pressAndLeave({
    x: track.x + track.width / 2,
    y: track.y + track.height / 2,
  });
});

test('suppresses the browser menu outside text fields for any press and timing', async ({
  page,
}) => {
  await page.goto('/');
  const play = page.getByRole('button', { name: '再生', exact: true });
  await recordContextMenus(page);
  await play.click({ button: 'right' });
  expect(await recordedContextMenus(page)).toEqual([true]);

  const outside = await play.boundingBox();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (outside === null || roll === null)
    throw new Error('右ボタンを押す位置を取得できません。');
  await recordContextMenus(page);
  await page.mouse.move(roll.x + roll.width / 2, roll.y + roll.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    outside.x + outside.width / 2,
    outside.y + outside.height / 2,
    { steps: 4 },
  );
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await page.mouse.up();
  expect(await recordedContextMenus(page)).toEqual([true]);

  const dialog = await openTimelineDialogAtHead(page, 'tempo');
  const title = dialog.getByRole('heading', { name: 'テンポの変化点を追加' });
  const field = dialog.getByRole('spinbutton', { name: 'テンポ' });
  // Windows の Chromium では contextmenu が離した後に来るので、押した直後に来る
  // macOS の順序は合成イベントで再現する。
  type Press = Readonly<{
    type: 'pointerdown' | 'pointermove';
    button: number;
    buttons: number;
    ctrlKey: boolean;
  }>;
  const right: Press = {
    type: 'pointerdown',
    button: 2,
    buttons: 2,
    ctrlKey: false,
  };
  const ctrlLeft: Press = {
    type: 'pointerdown',
    button: 0,
    buttons: 1,
    ctrlKey: true,
  };
  const chordRight: Press = {
    type: 'pointermove',
    button: 2,
    buttons: 3,
    ctrlKey: false,
  };
  const menuPrevented = async (
    pressed: Locator,
    press: Press,
    menuTarget: Locator,
  ): Promise<boolean> => {
    const target = await menuTarget.elementHandle();
    if (target === null) throw new Error('contextmenu の対象がありません。');
    return pressed.evaluate(
      (element, { press: init, menuTarget: menuElement }) => {
        const eventInit = {
          bubbles: true,
          cancelable: true,
          composed: true,
          button: init.button,
          buttons: init.buttons,
          ctrlKey: init.ctrlKey,
        };
        element.dispatchEvent(
          new PointerEvent(init.type, {
            ...eventInit,
            pointerType: 'mouse',
            isPrimary: true,
          }),
        );
        const menu = new MouseEvent('contextmenu', eventInit);
        menuElement.dispatchEvent(menu);
        return menu.defaultPrevented;
      },
      { press, menuTarget: target },
    );
  };

  expect(await menuPrevented(title, right, title)).toBe(true);
  expect(await menuPrevented(title, ctrlLeft, title)).toBe(true);
  expect(await menuPrevented(field, right, field)).toBe(false);
  expect(await menuPrevented(field, ctrlLeft, field)).toBe(false);
  expect(await menuPrevented(title, chordRight, field)).toBe(true);
  expect(await menuPrevented(title, right, field)).toBe(true);
});

test('loads a custom Ctrl-left drag pan binding from saved mouse preferences', async ({
  page,
}) => {
  await installMousePreferences(page, true, [
    {
      contexts: ['roll-empty'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: ['ctrl'],
      action: { kind: 'pan', axis: 'time' },
    },
    {
      contexts: ['roll-empty'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: ['meta'],
      action: { kind: 'pan', axis: 'time' },
    },
  ]);
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  const notePoint = { x: roll.x + 64, y: row.y + row.height / 2 };
  await page.mouse.click(notePoint.x, notePoint.y);
  const note = page.locator('.piano-note-shape').first();
  const noteRow = page.locator('.piano-note').first();
  const before = await note.boundingBox();
  if (before === null) throw new Error('Created note geometry is unavailable');
  await expect(noteRow).toHaveAttribute('data-selected', 'true');

  await page.keyboard.down('Control');
  await page.mouse.move(roll.x + 300, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(roll.x + 260, row.y + row.height / 2, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  const after = await note.boundingBox();
  if (after === null) throw new Error('Panned note geometry is unavailable');
  expect(Math.abs(after.x - before.x)).toBeCloseTo(40, 0);
  await expect(noteRow).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
  await expect(page.locator('.piano-preview-shape')).toHaveCount(0);
});

test('loads a custom Meta-left drag zoom binding from saved mouse preferences', async ({
  page,
}) => {
  await installMousePreferences(page, true, [
    {
      contexts: ['roll-empty'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: ['meta'],
      action: { kind: 'zoom', axis: 'time', inputAxis: 'x' },
    },
    {
      contexts: ['roll-empty'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: ['ctrl'],
      action: { kind: 'zoom', axis: 'time', inputAxis: 'x' },
    },
  ]);
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  const notePoint = { x: roll.x + 64, y: row.y + row.height / 2 };
  await page.mouse.click(notePoint.x, notePoint.y);
  const note = page.locator('.piano-note-shape').first();
  const noteRow = page.locator('.piano-note').first();
  const before = await note.boundingBox();
  if (before === null) throw new Error('Created note geometry is unavailable');
  await expect(noteRow).toHaveAttribute('data-selected', 'true');

  await page.keyboard.down('Meta');
  await page.mouse.move(roll.x + 220, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(roll.x + 300, row.y + row.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Meta');
  const after = await note.boundingBox();
  if (after === null) throw new Error('Zoomed note geometry is unavailable');
  expect(after.width).not.toBe(before.width);
  await expect(noteRow).toHaveAttribute('data-selected', 'true');
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
  await expect(page.locator('.piano-preview-shape')).toHaveCount(0);
});

test('loads a custom note-body resize binding from saved mouse preferences', async ({
  page,
}) => {
  await installMousePreferences(page, true, [
    {
      contexts: ['note-body'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: [],
      action: { kind: 'resize-right' },
    },
  ]);
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  await page.mouse.click(roll.x + 64, row.y + row.height / 2);
  const note = page.locator('.piano-note-shape').first();
  const before = await note.boundingBox();
  if (before === null) throw new Error('Created note geometry is unavailable');
  await page.mouse.move(
    before.x + before.width / 2,
    before.y + before.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    before.x + before.width / 2 + 36,
    before.y + before.height / 2,
    { steps: 3 },
  );
  await page.mouse.up();
  const after = await note.boundingBox();
  if (after === null) throw new Error('Resized note geometry is unavailable');
  expect(after.width).toBeGreaterThan(before.width);
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
});

test('loads a custom velocity drag binding from saved mouse preferences', async ({
  page,
}) => {
  await installMousePreferences(
    page,
    true,
    [
      {
        contexts: ['note-body'],
        trigger: { kind: 'drag', button: 'left' },
        modifiers: [],
        action: { kind: 'velocity-drag' },
      },
    ],
    true,
  );
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  await page.mouse.click(roll.x + 64, row.y + row.height / 2);
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
  const note = page.locator('.piano-note-shape').first();
  const noteBefore = await note.boundingBox();
  if (noteBefore === null)
    throw new Error('Created note geometry is unavailable');
  const cap = page.locator('.velocity-stem-cap').first();
  const before = await cap.boundingBox();
  if (before === null) throw new Error('Velocity handle is unavailable');
  await page.mouse.move(
    noteBefore.x + noteBefore.width / 2,
    noteBefore.y + noteBefore.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    noteBefore.x + noteBefore.width / 2,
    noteBefore.y + noteBefore.height / 2 - 24,
    { steps: 3 },
  );
  await page.mouse.up();
  const after = await cap.boundingBox();
  if (after === null) throw new Error('Updated velocity handle is unavailable');
  expect(after.y).toBeLessThan(before.y);
  const noteAfter = await note.boundingBox();
  if (noteAfter === null)
    throw new Error('Updated note geometry is unavailable');
  expect(noteAfter.x).toBe(noteBefore.x);
  expect(noteAfter.y).toBe(noteBefore.y);
  expect(noteAfter.width).toBe(noteBefore.width);
});

test('normalizes wheel line and page deltas to CSS pixels', async ({
  page,
}) => {
  await installMousePreferences(page);
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = page.locator('.piano-row[data-midi="48"]');
  const before = await row.boundingBox();
  const svg = await page.locator('.editor-svg').boundingBox();
  if (roll === null || before === null || svg === null)
    throw new Error('Editor geometry is unavailable');

  const dispatchWheel = async (deltaY: number, deltaMode: number) => {
    await page.locator('.editor-svg').evaluate(
      (element, values) => {
        element.dispatchEvent(
          new WheelEvent('wheel', {
            bubbles: true,
            cancelable: true,
            clientX: values.x,
            clientY: values.y,
            deltaY: values.deltaY,
            deltaMode: values.deltaMode,
          }),
        );
      },
      {
        x: roll.x + 120,
        y: roll.y + 100,
        deltaY,
        deltaMode,
      },
    );
  };

  await dispatchWheel(1, 1);
  const afterLine = await row.boundingBox();
  if (afterLine === null) throw new Error('Pitch row left the editor surface');
  expect(Math.abs(afterLine.y - before.y)).toBe(16);

  await dispatchWheel(0.25, 2);
  const afterPage = await row.boundingBox();
  if (afterPage === null) throw new Error('Pitch row left the editor surface');
  expect(Math.abs(afterPage.y - afterLine.y)).toBeCloseTo(svg.height * 0.25, 0);
});

test('ignores a foreign pointer cancel and cancels on actual lost capture', async ({
  page,
}) => {
  await installMousePreferences(page);
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  const point = { x: roll.x + 64, y: row.y + row.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 48, point.y, { steps: 3 });
  const preview = page.locator('.piano-preview-shape');
  await expect(preview).toHaveCount(1);
  await expect
    .poll(() =>
      page
        .locator('.editor-svg')
        .evaluate((element) => element.hasPointerCapture(1)),
    )
    .toBe(true);

  await page.locator('.editor-svg').evaluate((element) => {
    element.dispatchEvent(
      new PointerEvent('pointercancel', { bubbles: true, pointerId: 99 }),
    );
  });
  await expect(preview).toHaveCount(1);
  const hadCapture = await page.locator('.editor-svg').evaluate((element) => {
    const hadCapture = element.hasPointerCapture(1);
    if (hadCapture) element.releasePointerCapture(1);
    return hadCapture;
  });
  expect(hadCapture).toBe(true);
  await page.mouse.move(point.x + 1, point.y);
  await expect(preview).toHaveCount(0);
  await page.mouse.up();
  await expect(page.locator('.piano-note-shape')).toHaveCount(0);
});

test('a fresh down recovers after lost capture and an outside captured drag commits', async ({
  page,
}) => {
  await installMousePreferences(page);
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  const point = { x: roll.x + 64, y: row.y + row.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.locator('.editor-svg').evaluate((element) => {
    if (element.hasPointerCapture(1)) element.releasePointerCapture(1);
  });
  await page.mouse.up();
  await expect(page.locator('.piano-note-shape')).toHaveCount(0);

  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  const svg = await page.locator('.editor-svg').boundingBox();
  if (svg === null) throw new Error('Editor surface geometry is unavailable');
  await page.mouse.move(svg.x + svg.width + 12, point.y, { steps: 3 });
  await page.mouse.up();
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
});
