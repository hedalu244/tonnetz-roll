import { expect, test } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import type { PointerBinding } from '../../src/application/config';

const mouse = createDefaultAppConfig().mouse;
const nonNoteBindings = mouse.bindings.filter(
  ({ context }) =>
    context !== 'note-body' &&
    context !== 'note-left-edge' &&
    context !== 'note-right-edge',
);
const noteBodyBindings = (['left', 'middle', 'right'] as const).flatMap(
  (button) => [
    {
      context: 'note-body' as const,
      trigger: { kind: 'click' as const, button },
      modifiers: [],
      action: { kind: 'none' as const },
    },
    {
      context: 'note-body' as const,
      trigger: { kind: 'drag' as const, button },
      modifiers: [],
      action: { kind: 'none' as const },
    },
    {
      context: 'note-body' as const,
      trigger: { kind: 'double-click' as const, button },
      modifiers: [],
      action: { kind: 'delete-note' as const },
    },
  ],
);

function sameBindingKey(left: PointerBinding, right: PointerBinding): boolean {
  if (
    left.context !== right.context ||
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
): Promise<void> {
  const bindings = [
    ...nonNoteBindings.filter(
      (binding) =>
        !overrides.some((override) => sameBindingKey(binding, override)) &&
        !(
          !cancelRightPress &&
          binding.context === 'active-gesture' &&
          binding.trigger.kind === 'press' &&
          binding.trigger.button === 'right' &&
          binding.action.kind === 'cancel'
        ),
    ),
    ...overrides,
    ...noteBodyBindings.filter(
      (binding) =>
        !overrides.some((override) => sameBindingKey(binding, override)),
    ),
  ];
  if (!cancelRightPress)
    bindings.push({
      context: 'active-gesture',
      trigger: { kind: 'press', button: 'right' },
      modifiers: [],
      action: { kind: 'none' },
    } as (typeof mouse.bindings)[number]);
  await page.addInitScript(
    ({ appPreferences, preferences, bindings }) => {
      localStorage.setItem(
        'tonnetz-roll.settings',
        JSON.stringify({
          version: 0,
          preferences: appPreferences,
          mouse: { ...preferences, bindings },
        }),
      );
    },
    {
      preferences: mouse,
      appPreferences: {
        ...createDefaultAppConfig().preferences,
        velocityLaneVisible: showVelocityLane,
      },
      bindings,
    },
  );
}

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

test('does not update the background preview when a text field owns modifier keys', async ({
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
  const before = await preview.boundingBox();
  if (before === null) throw new Error('Note preview is unavailable');

  await page.getByRole('spinbutton').first().focus();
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

test('loads a custom Ctrl-left drag pan binding from saved mouse preferences', async ({
  page,
}) => {
  await installMousePreferences(page, true, [
    {
      context: 'roll-empty',
      trigger: { kind: 'drag', button: 'left' },
      modifiers: ['ctrl'],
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
  const before = await note.boundingBox();
  if (before === null) throw new Error('Created note geometry is unavailable');

  await page.keyboard.down('Control');
  await page.mouse.move(roll.x + 300, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(roll.x + 260, row.y + row.height / 2, { steps: 3 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  const after = await note.boundingBox();
  if (after === null) throw new Error('Panned note geometry is unavailable');
  expect(after.x).not.toBe(before.x);
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
  await expect(page.locator('.piano-preview-shape')).toHaveCount(0);
});

test('loads a custom Meta-left drag zoom binding from saved mouse preferences', async ({
  page,
}) => {
  await installMousePreferences(page, true, [
    {
      context: 'roll-empty',
      trigger: { kind: 'drag', button: 'left' },
      modifiers: ['meta'],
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
  const before = await note.boundingBox();
  if (before === null) throw new Error('Created note geometry is unavailable');

  await page.keyboard.down('Meta');
  await page.mouse.move(roll.x + 220, row.y + row.height / 2);
  await page.mouse.down();
  await page.mouse.move(roll.x + 300, row.y + row.height / 2, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Meta');
  const after = await note.boundingBox();
  if (after === null) throw new Error('Zoomed note geometry is unavailable');
  expect(after.width).not.toBe(before.width);
  await expect(page.locator('.piano-note-shape')).toHaveCount(1);
  await expect(page.locator('.piano-preview-shape')).toHaveCount(0);
});

test('loads a custom note-body resize binding from saved mouse preferences', async ({
  page,
}) => {
  await installMousePreferences(page, true, [
    {
      context: 'note-body',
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
        context: 'note-body',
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
