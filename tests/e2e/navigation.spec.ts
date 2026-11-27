import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import { boundsOf, centerOf } from './layout-geometry';

import { mapPointerContext } from '../fixtures/mouse-bindings';
import {
  installSavedSettings,
  expectSavedSettingsAccepted,
} from './saved-settings';
import { openTimelineDialogAtHead } from './timeline-dialog';

test.afterEach(async ({ page }) => {
  await expectSavedSettingsAccepted(page);
});

async function installMouse(
  page: Page,
  mouse: ReturnType<typeof createDefaultAppConfig>['mouse'],
  velocityLaneVisible = false,
): Promise<void> {
  const config = createDefaultAppConfig();
  await installSavedSettings(page, {
    preferences: {
      ...config.preferences,
      velocityLaneVisible,
      velocityLaneMinimized: false,
    },
    mouse: mouse,
  });
}

test('edits tempo and meter from their lanes and undoes the meter change', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  await openTimelineDialogAtHead(page, 'tempo');
  const tempo = page.getByRole('spinbutton', { name: 'テンポ' });
  await tempo.fill('90');
  await tempo.press('Enter');
  await expect(
    page.getByTestId('time-axis-mark').filter({ hasText: '♩=90' }),
  ).toHaveCount(1);

  const barSpacing = async () =>
    page.locator('.time-axis-bar').evaluateAll((elements) => {
      const positions = elements
        .map((element) => Number(element.getAttribute('x1')))
        .sort((left, right) => left - right);
      return (positions[1] ?? 0) - (positions[0] ?? 0);
    });
  const initialSpacing = await barSpacing();
  await openTimelineDialogAtHead(page, 'meter');
  let numerator = page.getByRole('spinbutton', { name: '拍子の分子' });
  await numerator.fill('3');
  await numerator.press('Enter');
  await expect.poll(barSpacing).toBeLessThan(initialSpacing);
  await openTimelineDialogAtHead(page, 'meter');
  numerator = page.getByRole('spinbutton', { name: '拍子の分子' });
  await expect(numerator).toHaveValue('3');

  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect.poll(barSpacing).toBe(initialSpacing);
  await openTimelineDialogAtHead(page, 'meter');
  await expect(
    page.getByRole('spinbutton', { name: '拍子の分子' }),
  ).toHaveValue('4');
});

test('blurring the unchanged tempo input does not enable Undo', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const undo = page.getByRole('button', { name: '元に戻す', exact: true });
  await expect(undo).toBeDisabled();
  await openTimelineDialogAtHead(page, 'tempo');
  await page.getByRole('spinbutton', { name: 'テンポ' }).press('Tab');
  await expect(undo).toBeDisabled();
});

test('moves the head with Home and the bar navigation buttons', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const roll = page.getByTestId('piano-roll-area');
  await expect
    .poll(async () => (await roll.boundingBox())?.width ?? 0)
    .toBeGreaterThan(0);
  const headStatus = page.locator('.head-status output');
  await expect(headStatus).toHaveText('1.1.0');

  await page.getByRole('button', { name: '次の小節へ' }).click();
  await expect(headStatus).toHaveText('2.1.0');
  await page.getByRole('button', { name: '前の小節へ' }).click();
  await expect(headStatus).toHaveText('1.1.0');
  await page.getByRole('button', { name: '次の小節へ' }).click();
  await expect(headStatus).toHaveText('2.1.0');
  await page.keyboard.press('Home');
  await expect(headStatus).toHaveText('1.1.0');
  await page.getByRole('button', { name: '曲の先頭へ' }).click();
  await expect(headStatus).toHaveText('1.1.0');
});

test('zooms pitch and drags the time and pitch scrollbars', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const pitchSpacing = async () => {
    const c4 = await page
      .locator(
        '[data-testid="keyboard-area"] .keyboard-key-center[data-step="0"]',
      )
      .boundingBox();
    const c5 = await page
      .locator(
        '[data-testid="keyboard-area"] .keyboard-key-center[data-step="7"]',
      )
      .boundingBox();
    if (c4 === null || c5 === null)
      throw new Error('鍵盤の音高位置を取得できません。');
    return Math.abs(c4.y + c4.height / 2 - c5.y - c5.height / 2);
  };
  const beforeSpacing = await pitchSpacing();
  await page.getByRole('button', { name: '音高を拡大' }).click();
  await expect.poll(pitchSpacing).toBeGreaterThan(beforeSpacing);
  await page.getByRole('button', { name: '音高を縮小' }).click();

  const dragScrollbar = async (name: string, dx: number, dy: number) => {
    const scrollbar = page.getByRole('scrollbar', { name });
    const point = await centerOf(scrollbar);
    const before = Number(await scrollbar.getAttribute('aria-valuenow'));
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + dx, point.y + dy, { steps: 3 });
    await page.mouse.up();
    await expect
      .poll(async () => Number(await scrollbar.getAttribute('aria-valuenow')))
      .toBeGreaterThan(before);
  };

  await dragScrollbar('時間のスクロール', 60, 0);
  await dragScrollbar('音高のスクロール', 0, 60);
});

test('fits the song from the toolbar and F shortcut, and pans with the middle button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Tonnetz Roll' }),
  ).toBeVisible();
  await expect(page.locator('.time-axis-bar').nth(1)).toBeAttached();
  const timeSpacing = async () => {
    const bars = await page
      .locator('.time-axis-bar')
      .evaluateAll((elements) =>
        elements
          .map((element) => Number(element.getAttribute('x1')))
          .sort((left, right) => left - right),
      );
    if (bars.length < 2) throw new Error('小節線が2本以上必要です。');
    return (bars[1] ?? 0) - (bars[0] ?? 0);
  };
  const initialSpacing = await timeSpacing();
  await page.getByRole('button', { name: '全体表示' }).click();
  const fittedSpacing = await timeSpacing();
  expect(fittedSpacing).toBeLessThan(initialSpacing);
  await page.getByRole('button', { name: '時間を拡大' }).click();
  await page.keyboard.press('f');
  await expect.poll(timeSpacing).toBeCloseTo(fittedSpacing, 0);

  const timeScrollbar = page.getByRole('scrollbar', {
    name: '時間のスクロール',
  });
  const pitchScrollbar = page.getByRole('scrollbar', {
    name: '音高のスクロール',
  });
  const initialTime = Number(await timeScrollbar.getAttribute('aria-valuenow'));
  const initialPitch = Number(
    await pitchScrollbar.getAttribute('aria-valuenow'),
  );
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('ピアノロールの座標を取得できません。');
  const start = { x: roll.x + roll.width / 2, y: roll.y + roll.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(start.x - 90, start.y - 45, { steps: 4 });
  await page.mouse.up({ button: 'middle' });
  await expect
    .poll(async () => Number(await timeScrollbar.getAttribute('aria-valuenow')))
    .toBeGreaterThan(initialTime);
  await expect
    .poll(async () =>
      Number(await pitchScrollbar.getAttribute('aria-valuenow')),
    )
    .toBeGreaterThan(initialPitch);
});

test('pans the Tonnetz horizontally and vertically with the middle button', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const tonnetz = page.getByTestId('tonnetz-area');
  await expect(tonnetz.locator('.tonnetz-node').first()).toBeVisible();
  const area = await boundsOf(tonnetz);
  const pitch = await tonnetz.locator('.tonnetz-node').evaluateAll(
    (nodes, middle) => {
      const distance = (node: Element) => {
        const rect = node.getBoundingClientRect();
        return Math.hypot(
          rect.x + rect.width / 2 - middle.x,
          rect.y + rect.height / 2 - middle.y,
        );
      };
      const nearest = nodes.reduce((best, node) =>
        distance(node) < distance(best) ? node : best,
      );
      return nearest.getAttribute('data-pitch');
    },
    { x: area.x + area.width / 2, y: area.y + area.height / 2 },
  );
  if (pitch === null) throw new Error('トネッツのノードの音高がありません。');
  const node = tonnetz.locator(
    `.tonnetz-node[data-pitch="${pitch}"] .tonnetz-node-base`,
  );
  const before = await centerOf(node);
  await page.mouse.move(before.x, before.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(before.x + 40, before.y - 30, { steps: 4 });
  await page.mouse.up({ button: 'middle' });
  await expect
    .poll(async () => {
      const after = await centerOf(node);
      return { x: after.x - before.x, y: after.y - before.y };
    })
    .toEqual({ x: 40, y: -30 });
});

test('toggles playback follow mode from the toolbar', async ({ page }) => {
  await page.goto('/');
  const follow = page.getByRole('button', { name: '追従', exact: true });
  await expect(follow).toHaveAttribute('aria-pressed', 'true');
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'false');
});

test('loads direct-input auto-scroll settings and extends a note at the roll edge', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const config = createDefaultAppConfig();
  await installMouse(page, {
    ...config.mouse,
    navigation: {
      ...config.mouse.navigation,
      autoScroll: {
        ...config.mouse.navigation.autoScroll,
        input: true,
      },
    },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="0"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの座標を取得できません。');
  const before = Number(
    await page
      .getByRole('scrollbar', { name: '時間のスクロール' })
      .getAttribute('aria-valuenow'),
  );
  const start = { x: roll.x + roll.width - 100, y: row.y + row.height / 2 };
  const edge = { x: roll.x + roll.width - 1, y: start.y };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(edge.x, edge.y, { steps: 4 });
  await expect
    .poll(
      async () =>
        Number(
          await page
            .getByRole('scrollbar', { name: '時間のスクロール' })
            .getAttribute('aria-valuenow'),
        ),
      { timeout: 4_000 },
    )
    .toBeGreaterThan(before);
  await page.mouse.up();
  await expect(page.locator('.piano-note[data-step="0"]')).toHaveCount(1);
  const note = await page.locator('.piano-note[data-step="0"]').boundingBox();
  if (note === null) throw new Error('入力したノートの座標がありません。');
  expect(note.width).toBeGreaterThan(100);
});

test('wheel pitch scrolling moves C4 equally in all three pitch areas', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');

  const selectors = [
    '[data-testid="tonnetz-area"] .tonnetz-node-base[data-step="0"]',
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="0"]',
    '[data-testid="piano-roll-area"] .piano-row[data-step="0"]',
  ];
  const initialY = await Promise.all(
    selectors.map((selector) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return rect.y + rect.height / 2;
        }),
    ),
  );

  for (const areaId of ['tonnetz-area', 'keyboard-area', 'piano-roll-area']) {
    const point = await centerOf(page.getByTestId(areaId));
    await page.mouse.move(point.x, point.y);
    await page.mouse.wheel(0, 20);
  }

  const finalY = await Promise.all(
    selectors.map((selector) =>
      page
        .locator(selector)
        .first()
        .evaluate((element) => {
          const rect = element.getBoundingClientRect();
          return rect.y + rect.height / 2;
        }),
    ),
  );
  for (let index = 0; index < finalY.length; index += 1) {
    expect(finalY[index]).toBeCloseTo((initialY[index] ?? 0) - 60, 0);
  }
  expect(Math.max(...finalY) - Math.min(...finalY)).toBeLessThanOrEqual(1);
});

test('loads reverse wheel pan settings and scrolls time in the reversed direction', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const config = createDefaultAppConfig();
  await installMouse(page, {
    ...config.mouse,
    navigation: {
      ...config.mouse.navigation,
      scroll: {
        ...config.mouse.navigation.scroll,
        time: { gain: 1, reverse: true },
      },
    },
  });
  await page.goto('/');
  await expect(page.getByTestId('piano-roll-area')).toBeVisible();
  const scrollbar = page.getByRole('scrollbar', { name: '時間のスクロール' });
  const before = Number(await scrollbar.getAttribute('aria-valuenow'));
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('Piano roll geometry is unavailable');
  await page.mouse.move(roll.x + roll.width / 2, roll.y + roll.height / 2);
  await page.mouse.wheel(-80, 0);
  await expect
    .poll(async () => Number(await scrollbar.getAttribute('aria-valuenow')))
    .toBeGreaterThan(before);
});

test('uses the roll center as the saved wheel zoom anchor', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const config = createDefaultAppConfig();
  await installMouse(page, {
    ...config.mouse,
    navigation: { ...config.mouse.navigation, timeZoomAnchor: 'center' },
  });
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="0"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  await page.mouse.click(roll.x + 120, row.y + row.height / 2);
  const note = page.locator('.piano-note-shape').first();
  const before = await note.boundingBox();
  if (before === null) throw new Error('Created note geometry is unavailable');
  const centerX = roll.x + roll.width / 2;
  await page.keyboard.down('Control');
  await page.mouse.move(roll.x + 30, before.y + before.height / 2);
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  const after = await note.boundingBox();
  if (after === null) throw new Error('Zoomed note geometry is unavailable');
  expect(after.width).toBeGreaterThan(before.width);
  expect(
    Math.abs(
      after.x - (centerX + (before.x - centerX) * (after.width / before.width)),
    ),
  ).toBeLessThanOrEqual(3);
});

test('changes a note velocity from its configured wheel binding', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const config = createDefaultAppConfig();
  const bindings = mapPointerContext(
    config.mouse.bindings,
    'note-body',
    (binding) =>
      binding.trigger.kind === 'wheel' &&
      binding.trigger.source === 'y' &&
      binding.modifiers.length === 0
        ? null
        : binding,
  ).concat([
    {
      contexts: ['note-body'] as const,
      trigger: { kind: 'wheel' as const, source: 'y' as const },
      modifiers: [],
      action: { kind: 'velocity-wheel' as const, fine: false },
    },
  ]);
  await installMouse(page, { ...config.mouse, bindings }, true);
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="0"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('Piano roll geometry is unavailable');
  await page.mouse.click(roll.x + 120, row.y + row.height / 2);
  const note = page.locator('.piano-note[data-note-id]').first();
  const noteId = await note.getAttribute('data-note-id');
  if (noteId === null) throw new Error('Created note ID is unavailable');
  const stem = page.locator(`.velocity-stem[data-note-id="${noteId}"]`);
  await expect(stem).toHaveAttribute('data-velocity', '96');
  const initialVelocity = await stem.getAttribute('data-velocity');
  const bounds = await boundsOf(page.locator('.piano-note-shape').first());
  await page.mouse.move(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await page.mouse.wheel(0, -100);
  await expect
    .poll(() => stem.getAttribute('data-velocity'))
    .not.toBe(initialVelocity);
});

test('Ctrl+wheel zooms the roll and prevents page scrolling and browser zoom', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 720 });
  await page.goto('/');
  const zoomOut = page.getByRole('button', { name: '時間を縮小' });
  await zoomOut.click();
  await zoomOut.click();
  await zoomOut.click();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('ピアノロールの座標を取得できません。');
  const point = { x: roll.x + roll.width / 2, y: roll.y + roll.height / 2 };
  const spacing = async () => {
    const bars = await page
      .locator('.time-axis-bar')
      .evaluateAll((elements) =>
        elements
          .map((element) => Number(element.getAttribute('x1')))
          .sort((left, right) => left - right),
      );
    if (bars.length < 2) throw new Error('小節線が2本以上必要です。');
    return (bars[1] ?? 0) - (bars[0] ?? 0);
  };
  const beforeSpacing = await spacing();
  const beforeBrowserState = await page.evaluate(() => ({
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
    pixelRatio: window.devicePixelRatio,
    scale: window.visualViewport?.scale ?? 1,
  }));

  await page.mouse.move(point.x, point.y);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');

  await expect.poll(spacing).toBeGreaterThan(beforeSpacing);
  expect(await spacing()).toBeCloseTo(beforeSpacing * 1.2, 0);
  const afterBrowserState = await page.evaluate(() => ({
    scrollX: window.scrollX,
    scrollY: window.scrollY,
    width: document.documentElement.clientWidth,
    height: document.documentElement.clientHeight,
    pixelRatio: window.devicePixelRatio,
    scale: window.visualViewport?.scale ?? 1,
  }));
  expect(afterBrowserState).toEqual(beforeBrowserState);
});

test('same unsnapped drag creates a shorter note in ticks after zooming in', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1400, height: 720 });
  await page.goto('/');
  await page.getByRole('button', { name: 'スナップ', exact: true }).click();

  const dragKey = async (step: number) => {
    const key = page.locator(
      `[data-testid="keyboard-area"] .keyboard-key-center[data-step="${step}"]`,
    );
    const point = await centerOf(key);
    await page.mouse.move(point.x, point.y);
    await page.mouse.down();
    await page.mouse.move(point.x + 60, point.y);
    await page.mouse.up();
  };

  await dragKey(0);
  const firstNote = page.locator('.piano-note[data-step="0"]');
  await expect(firstNote).toHaveCount(1);
  const firstLabel = await firstNote.getAttribute('aria-label');
  expect(firstLabel).toContain('0.5拍');

  await page.getByRole('button', { name: '時間を拡大' }).click();
  await dragKey(4);
  const secondNote = page.locator('.piano-note[data-step="4"]');
  await expect(secondNote).toHaveCount(1);
  const secondLabel = await secondNote.getAttribute('aria-label');
  expect(secondLabel).toContain('0.4拍');
  expect(firstLabel).toContain('0.5拍');
});

async function createLongNote(page: Page, dragDistance = 240) {
  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="0"]',
  );
  const point = await centerOf(key);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + dragDistance, point.y, { steps: 5 });
  await page.mouse.up();
  const note = page.locator('.piano-note[data-step="0"]');
  await expect(note).toHaveCount(1);
  return note;
}

test('timeline dragging moves the edit head before pointer up', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const ruler = page.getByTestId('time-axis-area');
  const rulerBounds = await ruler.boundingBox();
  if (rulerBounds === null) throw new Error('時間軸の座標を取得できません。');
  const head = page.locator('.head-overlay .edit-head-line');
  const initialX = await head.getAttribute('x1');
  const start = {
    x: rulerBounds.x + 20,
    y: rulerBounds.y + rulerBounds.height / 2,
  };
  const target = { x: start.x + 120, y: start.y };

  await page.mouse.move(start.x, start.y);
  await expect
    .poll(() =>
      page.evaluate(({ x, y }) => {
        const element = document.elementFromPoint(x, y);
        return element === null ? null : getComputedStyle(element).cursor;
      }, start),
    )
    .toBe('ew-resize');
  await page.mouse.down();
  await page.mouse.move(target.x, target.y, { steps: 3 });
  await expect.poll(() => head.getAttribute('x1')).not.toBe(initialX);
  await page.mouse.up();
});

test('moving the head across a note turns its glow on and off during the drag', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const note = await createLongNote(page);
  const noteBounds = await note.boundingBox();
  const rulerBounds = await page.getByTestId('time-axis-area').boundingBox();
  if (noteBounds === null || rulerBounds === null)
    throw new Error('ノートまたは時間軸の座標を取得できません。');

  const activeGlow = page.locator('.tonnetz-node[data-step="0"][data-glow]');
  const point = {
    x: noteBounds.x + noteBounds.width / 2,
    y: rulerBounds.y + rulerBounds.height / 2,
  };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await expect(activeGlow).not.toHaveCount(0);
  await page.mouse.move(noteBounds.x + noteBounds.width + 80, point.y, {
    steps: 3,
  });
  await expect(activeGlow).toHaveCount(0);
  await page.mouse.up();
});

test('Escape restores the head position from before a timeline drag', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (ruler === null) throw new Error('時間軸の座標を取得できません。');
  const head = page.locator('.head-overlay .edit-head-line');
  const originalX = await head.getAttribute('x1');
  const start = { x: ruler.x + 16, y: ruler.y + ruler.height / 2 };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 160, start.y, { steps: 3 });
  await expect.poll(() => head.getAttribute('x1')).not.toBe(originalX);
  await page.keyboard.press('Escape');
  await expect.poll(() => head.getAttribute('x1')).toBe(originalX);
  await page.mouse.up();
});

test('timeline dragging keeps playback running and moves the edit head', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await createLongNote(page, 600);
  const playButton = page.getByRole('button', { name: '再生' });
  await playButton.click();
  await expect(page.getByRole('button', { name: '停止' })).toBeVisible();

  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (ruler === null) throw new Error('時間軸の座標を取得できません。');
  const head = page.locator('.head-overlay .edit-head-line');
  const originalX = await head.getAttribute('x1');
  const start = { x: ruler.x + 140, y: ruler.y + ruler.height / 2 };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await expect(
    page.getByRole('button', { name: '停止', exact: true }),
  ).toBeVisible();
  await page.mouse.move(start.x + 120, start.y, { steps: 3 });
  await expect.poll(() => head.getAttribute('x1')).not.toBe(originalX);
  await expect(
    page.getByRole('button', { name: '停止', exact: true }),
  ).toBeVisible();
  await page.mouse.up();
});
