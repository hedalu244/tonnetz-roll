import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import type { PointerBinding } from '../../src/application/config';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import {
  installSavedSettings,
  expectSavedSettingsAccepted,
} from './saved-settings';

type Bounds = Readonly<{
  x: number;
  y: number;
  width: number;
  height: number;
}>;

async function boundsOf(locator: Locator): Promise<Bounds> {
  const bounds = await locator.boundingBox();
  if (bounds === null) throw new Error('対象要素の座標を取得できません。');
  return bounds;
}

async function noteBounds(page: Page, index: number): Promise<Bounds> {
  return boundsOf(
    page.locator('.piano-note').nth(index).locator('.piano-note-shape'),
  );
}

test('selects note ranges, extends selection, selects all, and deletes them together', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();

  const roll = await boundsOf(page.getByTestId('piano-roll-area'));
  const row = await boundsOf(page.locator('.piano-row[data-midi="48"]'));
  const y = row.y + row.height / 2;
  for (const offset of [45, 105, 165])
    await page.mouse.click(roll.x + offset, y);
  await expect(page.locator('.piano-note')).toHaveCount(3);

  const first = await noteBounds(page, 0);
  const second = await noteBounds(page, 1);
  await page.mouse.move(first.x - 3, first.y - 3);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(
    second.x + second.width + 3,
    second.y + second.height + 3,
    { steps: 4 },
  );
  await page.mouse.up({ button: 'right' });

  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    2,
  );
  await expect(page.locator('.piano-note').nth(2)).toHaveAttribute(
    'data-selected',
    'false',
  );

  const third = await noteBounds(page, 2);
  await page.keyboard.down('Control');
  await page.mouse.move(third.x - 3, third.y - 3);
  await page.mouse.down();
  await page.mouse.move(third.x + third.width + 3, third.y + third.height + 3, {
    steps: 4,
  });
  await page.mouse.up();
  await page.keyboard.up('Control');

  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    1,
  );
  const firstAfterRange = await noteBounds(page, 0);
  await page.keyboard.down('Shift');
  await page.mouse.click(
    firstAfterRange.x + firstAfterRange.width / 2,
    firstAfterRange.y + firstAfterRange.height / 2,
  );
  await page.keyboard.up('Shift');
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    2,
  );

  await page.keyboard.press('Control+a');
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    3,
  );
  await page.keyboard.press('Delete');
  await expect(page.locator('.piano-note')).toHaveCount(0);
});

test('uses contain for marquee selection', async ({ page }) => {
  const defaults = createDefaultAppConfig();
  await installSavedSettings(page, {
    preferences: defaults.preferences,
    mouse: {
      ...defaults.mouse,
      editing: { ...defaults.mouse.editing, selectionHit: 'contain' },
    },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  const roll = await boundsOf(page.getByTestId('piano-roll-area'));
  const row = await boundsOf(page.locator('.piano-row[data-midi="48"]'));
  const y = row.y + row.height / 2;
  await page.mouse.click(roll.x + 45, y);
  await page.mouse.click(roll.x + 105, y);

  const first = await noteBounds(page, 0);
  const second = await noteBounds(page, 1);
  await page.mouse.move(first.x + first.width / 2, second.y - 2);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(
    second.x + second.width + 2,
    second.y + second.height + 2,
    {
      steps: 4,
    },
  );
  await page.mouse.up({ button: 'right' });

  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    1,
  );
  await expect(page.locator('.piano-note').nth(0)).toHaveAttribute(
    'data-selected',
    'false',
  );
  await expect(page.locator('.piano-note').nth(1)).toHaveAttribute(
    'data-selected',
    'true',
  );
});

test('preserves a multi-selection when clicking one of its selected notes', async ({
  page,
}) => {
  const defaults = createDefaultAppConfig();
  await installSavedSettings(page, {
    preferences: defaults.preferences,
    mouse: {
      ...defaults.mouse,
      editing: { ...defaults.mouse.editing, selectedNoteClick: 'preserve' },
    },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  const roll = await boundsOf(page.getByTestId('piano-roll-area'));
  const row = await boundsOf(page.locator('.piano-row[data-midi="48"]'));
  const y = row.y + row.height / 2;
  await page.mouse.click(roll.x + 45, y);
  await page.mouse.click(roll.x + 105, y);

  const first = await noteBounds(page, 0);
  const second = await noteBounds(page, 1);
  await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
  await page.keyboard.down('Shift');
  await page.mouse.click(
    second.x + second.width / 2,
    second.y + second.height / 2,
  );
  await page.keyboard.up('Shift');
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    2,
  );

  await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    2,
  );
});

test('adds a pointer input note to the existing selection', async ({
  page,
}) => {
  const defaults = createDefaultAppConfig();
  await installSavedSettings(page, {
    preferences: defaults.preferences,
    mouse: {
      ...defaults.mouse,
      editing: { ...defaults.mouse.editing, afterInputSelection: 'add' },
    },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  const roll = await boundsOf(page.getByTestId('piano-roll-area'));
  const row = await boundsOf(page.locator('.piano-row[data-midi="48"]'));
  const y = row.y + row.height / 2;
  await page.mouse.click(roll.x + 45, y);
  const first = await noteBounds(page, 0);
  await page.mouse.click(first.x + first.width / 2, first.y + first.height / 2);
  await page.mouse.click(roll.x + 105, y);

  await expect(page.locator('.piano-note')).toHaveCount(2);
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    2,
  );
});

test('clears selection on a configured velocity background click but not a curve drag', async ({
  page,
}) => {
  const defaults = createDefaultAppConfig();
  const clearSelectionBinding: PointerBinding = {
    contexts: ['velocity-background'],
    trigger: { kind: 'click', button: 'left' },
    modifiers: [],
    action: { kind: 'clear-selection' },
  };
  await installSavedSettings(page, {
    preferences: {
      ...defaults.preferences,
      velocityLaneVisible: true,
      velocityLaneMinimized: false,
    },
    mouse: {
      ...defaults.mouse,
      bindings: [...defaults.mouse.bindings, clearSelectionBinding],
    },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  const roll = await boundsOf(page.getByTestId('piano-roll-area'));
  const row = await boundsOf(page.locator('.piano-row[data-midi="48"]'));
  const y = row.y + row.height / 2;
  await page.mouse.click(roll.x + 45, y);
  await page.mouse.click(roll.x + 105, y);
  await page.keyboard.press('Control+a');
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    2,
  );

  const lane = await boundsOf(page.getByTestId('velocity-lane-area'));
  await page.mouse.click(lane.x + 5, lane.y + 5);
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    0,
  );

  await page.keyboard.press('Control+a');
  await page.mouse.move(lane.x + 5, lane.y + 5);
  await page.mouse.down();
  await page.mouse.move(lane.x + 125, lane.y + 20, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    2,
  );
});
