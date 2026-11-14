import { expect, test } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import {
  installSavedSettings,
  expectSavedSettingsAccepted,
} from './saved-settings';
import { openTimelineDialogAtHead } from './timeline-dialog';
import type {
  KeyChord,
  Keymap,
  MousePreferences,
  PointerBinding,
} from '../../src/application/config';

const defaults = createDefaultAppConfig();

function mouseWithBindings(
  bindings: readonly PointerBinding[],
  gestureModifiers: MousePreferences['gestureModifiers'] = defaults.mouse
    .gestureModifiers,
): MousePreferences {
  return {
    ...defaults.mouse,
    bindings: [...defaults.mouse.bindings, ...bindings],
    gestureModifiers,
  };
}

function chord(key: string): KeyChord {
  return { key, ctrl: false, shift: false, alt: false, meta: false };
}

async function createRollNote(
  page: import('@playwright/test').Page,
  midi: number,
): Promise<void> {
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page
    .locator(`.piano-row[data-midi="${midi}"]`)
    .boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの位置を取得できません。');
  await page.mouse.click(roll.x + 64, row.y + row.height / 2);
}

test('defers Space playback for a keyed pan and wheel, then runs on keyup alone', async ({
  page,
}) => {
  const mouse = mouseWithBindings([
    {
      contexts: ['roll-empty'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: [],
      key: 'Space',
      action: { kind: 'pan', axis: 'time' },
    },
  ]);
  await installSavedSettings(page, { mouse: mouse, keymap: defaults.keymap });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの位置を取得できません。');
  const loopButton = page.getByRole('button', { name: 'ループ', exact: true });
  await loopButton.click();
  await expect(loopButton).toHaveAttribute('aria-pressed', 'true');
  await page.mouse.click(roll.x + 64, row.y + row.height / 2);
  const note = page.locator('.piano-note[data-midi="48"] .piano-note-shape');
  await expect(note).toHaveCount(1);
  const before = await note.boundingBox();
  if (before === null) throw new Error('ノートの位置を取得できません。');

  const playButton = page.getByRole('button', { name: '再生', exact: true });
  const stopButton = page.getByRole('button', { name: '停止', exact: true });
  const start = { x: roll.x + 300, y: row.y + row.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.keyboard.down('Space');
  await expect(playButton).toBeVisible();
  await expect(stopButton).toHaveCount(0);
  await page.mouse.down();
  await page.mouse.move(start.x - 40, start.y, { steps: 4 });
  await page.mouse.up();
  await expect(playButton).toBeVisible();
  await expect(stopButton).toHaveCount(0);
  await page.keyboard.up('Space');
  await expect(playButton).toBeVisible();
  await expect(stopButton).toHaveCount(0);
  const after = await note.boundingBox();
  if (after === null) throw new Error('パン後のノート位置がありません。');
  expect(Math.abs(after.x - before.x)).toBeCloseTo(40, 0);

  await page.keyboard.down('Space');
  await expect(playButton).toBeVisible();
  await expect(stopButton).toHaveCount(0);
  await page.mouse.move(roll.x + roll.width / 2, roll.y + roll.height / 2);
  await page.mouse.wheel(0, 80);
  await expect(playButton).toBeVisible();
  await expect(stopButton).toHaveCount(0);
  await page.keyboard.up('Space');
  await expect(playButton).toBeVisible();
  await expect(stopButton).toHaveCount(0);

  await page.keyboard.down('Space');
  await expect(playButton).toBeVisible();
  await expect(stopButton).toHaveCount(0);
  await page.keyboard.up('Space');
  await expect(stopButton).toBeVisible();
  await expect(playButton).toHaveCount(0);
  await page.keyboard.down('Space');
  await expect(stopButton).toBeVisible();
  await expect(playButton).toHaveCount(0);
  await page.keyboard.up('Space');
  await expect(playButton).toBeVisible();
  await expect(stopButton).toHaveCount(0);
});

test('defers Escape deselection for a keyed pan, then runs on keyup alone', async ({
  page,
}) => {
  const mouse = mouseWithBindings([
    {
      contexts: ['roll-empty'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: [],
      key: 'Escape',
      action: { kind: 'pan', axis: 'time' },
    },
  ]);
  await installSavedSettings(page, { mouse: mouse, keymap: defaults.keymap });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの位置を取得できません。');
  await createRollNote(page, 48);
  const note = page.locator('.piano-note[data-midi="48"]');
  const noteShape = note.locator('.piano-note-shape');
  await expect(note).toHaveAttribute('data-selected', 'true');
  const before = await noteShape.boundingBox();
  if (before === null) throw new Error('ノートの位置を取得できません。');

  const start = { x: roll.x + 300, y: row.y + row.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.keyboard.down('Escape');
  await expect(note).toHaveAttribute('data-selected', 'true');
  await page.mouse.down();
  await page.mouse.move(start.x - 40, start.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Escape');
  await expect(note).toHaveAttribute('data-selected', 'true');
  const after = await noteShape.boundingBox();
  if (after === null) throw new Error('パン後のノート位置がありません。');
  expect(Math.abs(after.x - before.x)).toBeCloseTo(40, 0);

  await page.keyboard.down('Escape');
  await expect(note).toHaveAttribute('data-selected', 'true');
  await page.keyboard.up('Escape');
  await expect(note).not.toHaveAttribute('data-selected', 'true');
});

test('clears held keys on blur and does not track keys typed in an input', async ({
  page,
}) => {
  const mouse = mouseWithBindings([
    {
      contexts: ['roll-empty'],
      trigger: { kind: 'drag', button: 'left' },
      modifiers: [],
      key: 'Space',
      action: { kind: 'pan', axis: 'time' },
    },
  ]);
  await installSavedSettings(page, { mouse: mouse, keymap: defaults.keymap });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの位置を取得できません。');
  const start = { x: roll.x + 240, y: row.y + row.height / 2 };

  await page.keyboard.down('Space');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.keyboard.up('Space');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 48, start.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('.piano-note')).toHaveCount(1);

  await openTimelineDialogAtHead(page, 'tempo');
  await page.getByRole('button', { name: '追加', exact: true }).click();
  await openTimelineDialogAtHead(page, 'tempo');
  await expect(page.getByRole('spinbutton', { name: 'テンポ' })).toBeFocused();
  await page.keyboard.down('Space');
  const inputStart = { x: roll.x + roll.width - 96, y: start.y };
  await page.mouse.move(inputStart.x, inputStart.y);
  await page.mouse.down();
  await page.mouse.move(inputStart.x + 48, inputStart.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Space');
  await expect(page.locator('.piano-note')).toHaveCount(2);
});

test('updates a keyed gesture while moving without running its shortcut', async ({
  page,
}) => {
  const gestureModifiers: MousePreferences['gestureModifiers'] = [
    ...defaults.mouse.gestureModifiers,
    {
      scopes: ['move'],
      modifiers: [],
      key: 'r',
      effect: { kind: 'duplicate' },
    },
  ];
  const mouse = mouseWithBindings([], gestureModifiers);
  const keymap: Keymap = {
    ...defaults.keymap,
    undo: [...defaults.keymap.undo, chord('r')],
  };
  await installSavedSettings(page, { mouse: mouse, keymap: keymap });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);

  await createRollNote(page, 60);
  const note = page.locator('.piano-note[data-midi="60"]');
  await expect(note).toHaveCount(1);
  const bounds = await note.boundingBox();
  if (bounds === null) throw new Error('ノートの位置を取得できません。');
  const center = {
    x: bounds.x + bounds.width / 2,
    y: bounds.y + bounds.height / 2,
  };
  await page.mouse.move(center.x, center.y);
  await page.mouse.down();
  await page.mouse.move(center.x + 30, center.y, { steps: 3 });
  await expect(note).toHaveCount(0);

  await page.keyboard.down('r');
  await expect(note).toHaveCount(1);
  await page.keyboard.up('r');
  await expect(note).toHaveCount(0);
  await page.mouse.move(center.x + 60, center.y, { steps: 3 });
  await page.mouse.up();
  await expect(page.locator('.piano-note[data-midi="60"]')).toHaveCount(1);
});

test('uses an assigned key in the track list and cancels its held shortcut', async ({
  page,
}) => {
  const mouse = mouseWithBindings([
    {
      contexts: ['track-solo'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: [],
      key: 'r',
      action: { kind: 'solo-track' },
    },
  ]);
  const keymap: Keymap = {
    ...defaults.keymap,
    undo: [...defaults.keymap.undo, chord('r')],
  };
  await installSavedSettings(page, { mouse: mouse, keymap: keymap });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);

  await createRollNote(page, 60);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await page.getByRole('button', { name: 'トラックを追加' }).click();
  const rows = page.locator('.track-row');
  await expect(rows).toHaveCount(2);
  const firstSolo = rows.nth(0).getByRole('button', { name: /をソロ$/ });
  const secondSolo = rows.nth(1).getByRole('button', { name: /をソロ$/ });
  await firstSolo.click();
  await expect(firstSolo).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.down('r');
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await secondSolo.click();
  await page.keyboard.up('r');
  await expect(secondSolo).toHaveAttribute('aria-pressed', 'true');
  await expect(firstSolo).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.piano-note')).toHaveCount(1);
});

test('keeps the default Space shortcut on keydown when no mouse binding uses it', async ({
  page,
}) => {
  await page.goto('/');
  await createRollNote(page, 60);
  const loopButton = page.getByRole('button', { name: 'ループ', exact: true });
  await loopButton.click();
  await expect(loopButton).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('img', { name: 'Tonnetz Roll エディタ' }).focus();
  const playButton = page.getByRole('button', { name: '再生', exact: true });
  const stopButton = page.getByRole('button', { name: '停止', exact: true });
  await page.keyboard.down('Space');
  await expect(stopButton).toBeVisible();
  await page.keyboard.up('Space');
  await expect(stopButton).toBeVisible();
  await page.keyboard.down('Space');
  await expect(playButton).toBeVisible();
  await page.keyboard.up('Space');
});
