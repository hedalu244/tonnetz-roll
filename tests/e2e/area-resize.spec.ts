import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { centerY } from './layout-geometry';
import { installSavedSettings, readSavedSettings } from './saved-settings';
import { createDefaultViewConfig } from '../../src/composition/defaults';
import { restoreVelocityLane } from './areas';
import { toggleViewMenuItem } from './toolbar';

type ResizeFrameSample = Readonly<{
  frameRight: number;
  scrollbarRight: number;
  trackPanelRight: number;
  splitterCenterX: number;
}>;

type ResizeFrameSamplerWindow = Window & {
  __resizeFrameSampler?: Readonly<{
    peek: () => Readonly<{
      sampleCount: number;
      trackPanelRightCount: number;
    }>;
    stop: () => readonly ResizeFrameSample[];
  }>;
};

async function readSettings(page: Page): Promise<string | null> {
  return page.evaluate(() => localStorage.getItem('tonnetz-roll.settings'));
}

async function readLayout(page: Page) {
  return (await readSavedSettings(page))?.layout ?? null;
}

async function readVelocityLaneVisible(
  page: Page,
): Promise<boolean | undefined> {
  return (await readSavedSettings(page))?.preferences?.velocityLaneVisible;
}

function splitter(
  page: Page,
  area: 'trackPanel' | 'tonnetz' | 'keyboard' | 'velocity',
) {
  return page.getByTestId(`layout-splitter-${area}`);
}

async function bounds(locator: Locator) {
  const rect = await locator.boundingBox();
  if (rect === null) throw new Error('対象要素の座標を取得できません。');
  return rect;
}

async function rollAreaWidth(page: Page): Promise<number> {
  const width = await page.locator('.piano-row').first().getAttribute('width');
  if (width === null) throw new Error('ピアノロールの幅を取得できません。');
  return Number(width);
}

async function rollAreaLeft(page: Page): Promise<number> {
  const left = await page.locator('.piano-row').first().getAttribute('x');
  if (left === null) throw new Error('ピアノロールの左端を取得できません。');
  return Number(left);
}

async function clickAtCenter(page: Page, locator: Locator): Promise<void> {
  const rect = await bounds(locator);
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
}

async function dragBy(
  page: Page,
  locator: Locator,
  dx: number,
  dy = 0,
): Promise<void> {
  const rect = await bounds(locator);
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 5 });
  await page.mouse.up();
}

async function showVelocityLane(page: Page): Promise<Locator> {
  await restoreVelocityLane(page);
  const boundary = splitter(page, 'velocity');
  await expect(boundary).toBeVisible();
  await expect.poll(() => readVelocityLaneVisible(page)).toBe(true);
  return boundary;
}

async function prepareVelocityStems(page: Page) {
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ノートを入力する位置を取得できません。');
  await page.mouse.click(roll.x + 60, row.y + row.height / 2);
  await page.mouse.click(roll.x + 180, row.y + row.height / 2);
  const boundary = await showVelocityLane(page);
  const stems = page.getByTestId('velocity-stem');
  await expect(stems).toHaveCount(2);
  const background = page.locator(
    '[data-testid="velocity-lane-area"] .velocity-lane-background',
  );
  const lane = await background.boundingBox();
  if (lane === null) throw new Error('ベロシティレーンがありません。');
  return {
    boundary,
    stem: stems.nth(0),
    middleStem: stems.nth(1),
    lane,
  };
}

async function velocityGeometry(page: Page) {
  const background = page.locator(
    '[data-testid="velocity-lane-area"] .velocity-lane-background',
  );
  const [height, y] = await Promise.all([
    background.getAttribute('height'),
    background.getAttribute('y'),
  ]);
  if (height === null || y === null)
    throw new Error('ベロシティレーンの寸法を取得できません。');
  return { height: Number(height), y: Number(y) };
}

async function rollTop(page: Page): Promise<number> {
  const top = await page.locator('#roll-clip rect').getAttribute('y');
  if (top === null) throw new Error('ピアノロールの上端を取得できません。');
  return Number(top);
}

async function rollHeight(page: Page): Promise<number> {
  const velocity = await velocityGeometry(page);
  return velocity.y - (await rollTop(page));
}

async function openLayoutMenu(page: Page): Promise<Locator> {
  const menu = page
    .locator('.menu')
    .filter({ has: page.locator('summary', { hasText: /^表示$/ }) });
  await menu.locator('summary').click();
  return menu;
}

async function ready(page: Page, width = 1280, height = 720): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto('/');
  await expect(page.locator('.editor-svg')).toBeVisible();
  await expect.poll(() => rollAreaWidth(page)).toBeGreaterThan(0);
}

test('content stays at its final position while a boundary is held', async ({
  page,
}) => {
  await ready(page, 1600, 900);
  const { boundary: velocityBoundary } = await prepareVelocityStems(page);
  const samples = [
    {
      area: 'trackPanel',
      dx: -40,
      dy: 0,
      delta: -40,
      layoutKey: 'trackPanelWidthPx',
      screenshot: 'test-results/track-panel-held.png',
    },
    {
      area: 'tonnetz',
      dx: 40,
      dy: 0,
      delta: 40,
      layoutKey: 'tonnetzWidthPx',
      screenshot: 'test-results/tonnetz-held.png',
    },
    {
      area: 'keyboard',
      dx: 40,
      dy: 0,
      delta: 40,
      layoutKey: 'keyboardWidthPx',
      screenshot: 'test-results/keyboard-held.png',
    },
    {
      area: 'velocity',
      dx: 0,
      dy: -40,
      delta: 40,
      layoutKey: 'velocityLaneHeightPx',
      screenshot: 'test-results/velocity-held.png',
    },
  ] as const;
  const targets = [
    page.locator('.tonnetz-node-base[data-midi="60"]').first(),
    page.locator('.keyboard-key-shape[data-midi="60"]'),
    page.locator('.piano-note-shape').first(),
    page.locator('.time-axis-bar').nth(1),
    page.locator('.velocity-stem-cap').first(),
    page.locator('.edit-head-handle'),
  ];

  for (const sample of samples) {
    const boundary =
      sample.area === 'velocity'
        ? velocityBoundary
        : splitter(page, sample.area);
    const currentValue = Number(await boundary.getAttribute('aria-valuenow'));
    const expectedValue = currentValue + sample.delta;
    const rect = await bounds(boundary);
    const x = rect.x + rect.width / 2;
    const y = rect.y + rect.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + sample.dx, y + sample.dy, { steps: 4 });
    await expect(boundary).toHaveAttribute(
      'aria-valuenow',
      String(expectedValue),
    );
    await page.screenshot({ path: sample.screenshot });
    const heldBounds = await Promise.all(
      targets.map((target) => bounds(target)),
    );

    await page.mouse.up();
    await expect(boundary).toHaveAttribute(
      'aria-valuenow',
      String(expectedValue),
    );
    await expect
      .poll(async () => (await readLayout(page))?.[sample.layoutKey])
      .toBe(expectedValue);
    const settledBounds = await Promise.all(
      targets.map((target) => bounds(target)),
    );

    heldBounds.forEach((held, index) => {
      const settled = settledBounds[index];
      if (settled === undefined) throw new Error('描画位置を取得できません。');
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(held[key] - settled[key])).toBeLessThanOrEqual(0.5);
      }
    });
  }
});

test('Tonnetz splitter previews, preserves row alignment, and saves its width', async ({
  page,
}) => {
  await ready(page);
  const tonnetzSplitter = splitter(page, 'tonnetz');
  const keyboardSplitter = splitter(page, 'keyboard');
  const keyboardX = (await bounds(keyboardSplitter)).x;
  const rollWidth = await rollAreaWidth(page);

  await tonnetzSplitter.hover();
  await page.screenshot({ path: 'test-results/area-resize-1280-boundary.png' });
  await dragBy(page, tonnetzSplitter, 60);

  await expect(tonnetzSplitter).toHaveAttribute('aria-valuenow', '500');
  await expect(keyboardSplitter).toHaveAttribute('aria-valuenow', '96');
  await expect
    .poll(async () => (await bounds(keyboardSplitter)).x)
    .toBeCloseTo(keyboardX + 60, 1);
  await expect.poll(() => rollAreaWidth(page)).toBe(rollWidth - 60);

  for (const midi of [60, 64, 67]) {
    const node = page
      .locator(
        `[data-testid="tonnetz-area"] .tonnetz-node-base[data-midi="${midi}"]`,
      )
      .first();
    const key = page.locator(
      `[data-testid="keyboard-area"] .keyboard-key-center[data-midi="${midi}"]`,
    );
    const row = page.locator(
      `[data-testid="piano-roll-area"] .piano-row[data-midi="${midi}"]`,
    );
    const centers = await Promise.all([
      centerY(node),
      centerY(key),
      centerY(row),
    ]);
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(1);
  }

  await expect
    .poll(async () => (await readLayout(page))?.tonnetzWidthPx)
    .toBe(500);
  await page.reload();
  await expect(splitter(page, 'tonnetz')).toHaveAttribute(
    'aria-valuenow',
    '500',
  );
});

test('track panel boundary drag keeps the right-edge controls on the editor frame in every frame', async ({
  page,
}) => {
  await ready(page, 1600, 900);
  const boundary = splitter(page, 'trackPanel');
  await dragBy(page, boundary, 200);
  await expect
    .poll(async () => (await readLayout(page))?.trackPanelWidthPx)
    .toBe(400);

  const baselineGap = await page.evaluate(() => {
    const frame = document
      .querySelector('.editor-frame')
      ?.getBoundingClientRect();
    const scrollbar = document
      .querySelector('.editor-scrollbar--pitch')
      ?.getBoundingClientRect();
    if (frame === undefined || scrollbar === undefined)
      throw new Error('編集面または音高スクロールバーがありません。');
    return frame.right - scrollbar.right;
  });

  await page.evaluate(() => {
    const samples: ResizeFrameSample[] = [];
    const channel = new MessageChannel();
    let animationFrame = 0;
    let active = true;
    let pointerMoveCount = 0;
    const countPointerMove = () => {
      pointerMoveCount += 1;
    };
    window.addEventListener('pointermove', countPointerMove, true);
    channel.port1.onmessage = (event) => {
      const capturedPointerMoveCount = event.data as number;
      // 描画の後で標本の前に処理された移動は、まだ描かれていない状態を作るため。
      if (capturedPointerMoveCount !== pointerMoveCount) return;
      const frame = document
        .querySelector('.editor-frame')
        ?.getBoundingClientRect();
      const scrollbar = document
        .querySelector('.editor-scrollbar--pitch')
        ?.getBoundingClientRect();
      const trackPanel = document
        .querySelector('.track-panel')
        ?.getBoundingClientRect();
      const splitterRect = document
        .querySelector('[data-testid="layout-splitter-trackPanel"]')
        ?.getBoundingClientRect();
      if (
        frame === undefined ||
        scrollbar === undefined ||
        trackPanel === undefined ||
        splitterRect === undefined
      )
        return;
      samples.push({
        frameRight: frame.right,
        scrollbarRight: scrollbar.right,
        trackPanelRight: trackPanel.right,
        splitterCenterX: splitterRect.left + splitterRect.width / 2,
      });
    };
    const sampleAfterFrame = () => {
      if (!active) return;
      const capturedPointerMoveCount = pointerMoveCount;
      channel.port2.postMessage(capturedPointerMoveCount);
      animationFrame = requestAnimationFrame(sampleAfterFrame);
    };
    animationFrame = requestAnimationFrame(sampleAfterFrame);
    (window as ResizeFrameSamplerWindow).__resizeFrameSampler = {
      peek: () => ({
        sampleCount: samples.length,
        trackPanelRightCount: new Set(
          samples.map(({ trackPanelRight }) => trackPanelRight),
        ).size,
      }),
      stop: () => {
        active = false;
        cancelAnimationFrame(animationFrame);
        window.removeEventListener('pointermove', countPointerMove, true);
        channel.port1.close();
        channel.port2.close();
        return samples;
      },
    };
  });

  const rect = await bounds(boundary);
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  const session = await page.context().newCDPSession(page);
  const dispatches: Promise<unknown>[] = [];
  for (let moveCount = 0; moveCount < 400; moveCount += 1) {
    const cyclePosition = moveCount % 80;
    const targetX =
      cyclePosition < 40
        ? x - 3 * (cyclePosition + 1)
        : x - 120 + 3 * (cyclePosition - 39);
    dispatches.push(
      session.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: targetX,
        y,
        button: 'left',
        buttons: 1,
      }),
    );
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    if ((moveCount + 1) % 20 !== 0) continue;
    await Promise.all(dispatches);
    dispatches.length = 0;
    const progress = await page.evaluate(() => {
      const sampler = (window as ResizeFrameSamplerWindow).__resizeFrameSampler;
      if (sampler === undefined)
        throw new Error('描画計測が開始されていません。');
      return sampler.peek();
    });
    if (
      moveCount + 1 >= 80 &&
      progress.sampleCount >= 10 &&
      progress.trackPanelRightCount >= 5
    )
      break;
  }
  await page.mouse.up();
  const samples = await page.evaluate(() => {
    const sampler = (window as ResizeFrameSamplerWindow).__resizeFrameSampler;
    if (sampler === undefined)
      throw new Error('描画計測が開始されていません。');
    const collected = sampler.stop();
    delete (window as ResizeFrameSamplerWindow).__resizeFrameSampler;
    return collected;
  });

  expect(samples.length).toBeGreaterThanOrEqual(10);
  expect(
    new Set(samples.map(({ trackPanelRight }) => trackPanelRight)).size,
  ).toBeGreaterThanOrEqual(5);
  for (const sample of samples) {
    expect(
      Math.abs(sample.frameRight - sample.scrollbarRight - baselineGap),
    ).toBeLessThanOrEqual(0.5);
    expect(
      Math.abs(sample.splitterCenterX - sample.trackPanelRight),
    ).toBeLessThanOrEqual(0.5);
  }
});

test('Escape and window blur cancel a layout preview without saving it', async ({
  page,
}) => {
  await ready(page);
  const savedBefore = await readSettings(page);
  const boundary = splitter(page, 'tonnetz');
  let rect = await bounds(boundary);
  let x = rect.x + rect.width / 2;
  let y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y, { steps: 4 });
  await expect(boundary).toHaveAttribute('aria-valuenow', '520');
  await page.keyboard.press('Escape');
  await page.mouse.move(x + 120, y, { steps: 2 });
  await page.mouse.up();
  await expect(boundary).toHaveAttribute('aria-valuenow', '440');
  await expect.poll(() => readSettings(page)).toBe(savedBefore);

  rect = await bounds(boundary);
  x = rect.x + rect.width / 2;
  y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + 80, y, { steps: 4 });
  await expect(boundary).toHaveAttribute('aria-valuenow', '520');
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.mouse.move(x + 120, y, { steps: 2 });
  await page.mouse.up();
  await expect(boundary).toHaveAttribute('aria-valuenow', '440');
  await expect.poll(() => readSettings(page)).toBe(savedBefore);
});

test('keyboard boundary input does not create notes in the piano roll', async ({
  page,
}) => {
  await ready(page);
  const keyboardBoundary = splitter(page, 'keyboard');
  const noteCount = await page.locator('.piano-note[data-note-id]').count();
  await dragBy(page, keyboardBoundary, 100);
  await expect(keyboardBoundary).toHaveAttribute('aria-valuenow', '144');
  await expect(page.locator('.piano-note[data-note-id]')).toHaveCount(
    noteCount,
  );
});

test('Tonnetz boundary stops at the minimum piano-roll width', async ({
  page,
}) => {
  await ready(page);
  const keyboardWidth = await splitter(page, 'keyboard').getAttribute(
    'aria-valuenow',
  );
  await dragBy(page, splitter(page, 'tonnetz'), 2000);
  await expect.poll(() => rollAreaWidth(page)).toBe(160);
  await expect(splitter(page, 'keyboard')).toHaveAttribute(
    'aria-valuenow',
    keyboardWidth ?? '',
  );
});

test('keyboard boundary stops at its maximum width', async ({ page }) => {
  await ready(page);
  const boundary = splitter(page, 'keyboard');
  await expect(boundary).toHaveAttribute('aria-valuemax', '144');
  await dragBy(page, boundary, 200);
  await expect(boundary).toHaveAttribute('aria-valuenow', '144');
  await expect
    .poll(async () => (await readLayout(page))?.keyboardWidthPx)
    .toBe(144);
  await boundary.focus();
  await page.keyboard.press('ArrowRight');
  await expect(boundary).toHaveAttribute('aria-valuenow', '144');
  await expect
    .poll(async () => (await readLayout(page))?.keyboardWidthPx)
    .toBe(144);
});

test('keyboard width above maximum is displayed at maximum without rewriting settings', async ({
  page,
}) => {
  await installSavedSettings(page, { layout: { keyboardWidthPx: 300 } });
  await ready(page);
  const boundary = splitter(page, 'keyboard');
  await expect(boundary).toHaveAttribute('aria-valuenow', '144');
  await expect
    .poll(async () => (await readLayout(page))?.keyboardWidthPx)
    .toBe(300);
});

test('splitter keyboard steps save widths and do not move a selected note', async ({
  page,
}) => {
  await ready(page);
  const boundary = splitter(page, 'keyboard');
  await expect(boundary).toHaveAttribute('tabindex', '0');
  const savedBeforeClick = await readSettings(page);
  await boundary.click();
  await expect(boundary).toBeFocused();
  await expect(boundary).toHaveAttribute('aria-valuenow', '96');
  await expect.poll(() => readSettings(page)).toBe(savedBeforeClick);

  await clickAtCenter(
    page,
    page
      .getByTestId('keyboard-area')
      .locator('.keyboard-key-shape[data-midi="60"]'),
  );
  const note = page.locator('.piano-note[data-midi="60"]');
  await expect(note).toHaveAttribute('data-selected', 'true');
  const shape = note.locator('.piano-note-shape');
  const initialX = await shape.getAttribute('x');
  if (initialX === null) throw new Error('ノートの位置を取得できません。');
  const initialRollOffset = Number(initialX) - (await rollAreaLeft(page));
  await boundary.focus();
  await page.keyboard.press('ArrowRight');
  await expect(boundary).toHaveAttribute('aria-valuenow', '112');
  await expect
    .poll(async () => (await readLayout(page))?.keyboardWidthPx)
    .toBe(112);
  await page.keyboard.press('ArrowLeft');
  await expect(boundary).toHaveAttribute('aria-valuenow', '96');
  await expect
    .poll(async () => (await readLayout(page))?.keyboardWidthPx)
    .toBe(96);
  await page.keyboard.press('ArrowLeft');
  await expect(boundary).toHaveAttribute('aria-valuenow', '80');
  await expect
    .poll(async () => (await readLayout(page))?.keyboardWidthPx)
    .toBe(80);
  const resizedX = Number(await shape.getAttribute('x'));
  expect(resizedX - (await rollAreaLeft(page))).toBe(initialRollOffset);
});

test('track panel boundary resizes, disappears when collapsed, and restores its width', async ({
  page,
}) => {
  await ready(page);
  const boundary = splitter(page, 'trackPanel');
  const svgWidth = (await bounds(page.locator('.editor-svg'))).width;
  await dragBy(page, boundary, 40);
  await expect(boundary).toHaveAttribute('aria-valuenow', '240');
  await expect
    .poll(async () => (await bounds(page.locator('.editor-svg'))).width)
    .toBeCloseTo(svgWidth - 40, 1);
  await expect
    .poll(async () => (await readLayout(page))?.trackPanelWidthPx)
    .toBe(240);

  await page.getByRole('button', { name: 'トラック一覧を最小化' }).click();
  await expect(boundary).toHaveCount(0);
  await page.getByRole('button', { name: 'トラック一覧を元に戻す' }).click();
  await expect(splitter(page, 'trackPanel')).toHaveAttribute(
    'aria-valuenow',
    '240',
  );
});

test('visibility menu removes regions and boundaries while retaining widths', async ({
  page,
}) => {
  await ready(page);
  const rollWidth = await rollAreaWidth(page);
  await toggleViewMenuItem(page, 'トネッツ図');
  await expect(page.locator('.menu[open]')).toHaveCount(0);
  await expect(page.getByTestId('tonnetz-area')).toHaveCount(0);
  await expect(splitter(page, 'tonnetz')).toHaveCount(0);
  await expect.poll(() => rollAreaWidth(page)).toBe(rollWidth + 440);
  const svg = await bounds(page.locator('.editor-svg'));
  const keyboardKey = await bounds(
    page.getByTestId('keyboard-area').locator('.keyboard-key-center').first(),
  );
  expect(keyboardKey.x).toBeCloseTo(svg.x, 1);
  await page.screenshot({
    path: 'test-results/area-resize-tonnetz-hidden.png',
  });
  await expect
    .poll(async () => (await readLayout(page))?.tonnetzVisible)
    .toBe(false);

  await toggleViewMenuItem(page, 'トネッツ図');
  await expect(page.getByTestId('tonnetz-area')).toBeVisible();
  await dragBy(page, splitter(page, 'tonnetz'), -40);
  await expect(splitter(page, 'tonnetz')).toHaveAttribute(
    'aria-valuenow',
    '400',
  );
  await toggleViewMenuItem(page, 'トネッツ図');
  await expect(page.getByTestId('tonnetz-area')).toHaveCount(0);
  await toggleViewMenuItem(page, 'トネッツ図');
  await expect(splitter(page, 'tonnetz')).toHaveAttribute(
    'aria-valuenow',
    '400',
  );
  await toggleViewMenuItem(page, 'トネッツ図');
  await expect(page.getByTestId('tonnetz-area')).toHaveCount(0);

  await clickAtCenter(
    page,
    page
      .getByTestId('keyboard-area')
      .locator('.keyboard-key-shape[data-midi="64"]'),
  );
  await expect(page.locator('.piano-note[data-midi="64"]')).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(page.locator('.piano-note[data-note-id]')).toHaveCount(0);

  await toggleViewMenuItem(page, '鍵盤');
  await expect(page.getByTestId('keyboard-area')).toHaveCount(0);
  await expect(splitter(page, 'keyboard')).toHaveCount(0);
  await expect(splitter(page, 'trackPanel')).toHaveCount(1);
  expect(await rollAreaLeft(page)).toBe(0);
  await expect
    .poll(async () => (await readLayout(page))?.keyboardVisible)
    .toBe(false);
  await page.reload();
  await expect(page.getByTestId('tonnetz-area')).toHaveCount(0);
  await expect(page.getByTestId('keyboard-area')).toHaveCount(0);
  await expect(splitter(page, 'trackPanel')).toHaveCount(1);
});

test('restore sizes resets widths and velocity height without hiding the lane', async ({
  page,
}) => {
  await ready(page);
  const velocityBoundary = await showVelocityLane(page);
  await dragBy(page, velocityBoundary, 0, -16);
  await expect(velocityBoundary).toHaveAttribute('aria-valuenow', '112');
  const trackPanelBoundary = splitter(page, 'trackPanel');
  await dragBy(page, trackPanelBoundary, 40);
  await expect(trackPanelBoundary).toHaveAttribute('aria-valuenow', '240');
  const tonnetzBoundary = splitter(page, 'tonnetz');
  await dragBy(page, tonnetzBoundary, 60);
  await expect(tonnetzBoundary).toHaveAttribute('aria-valuenow', '500');
  const keyboardBoundary = splitter(page, 'keyboard');
  await dragBy(page, keyboardBoundary, 16);
  await expect(keyboardBoundary).toHaveAttribute('aria-valuenow', '112');
  const menu = await openLayoutMenu(page);
  await menu.getByRole('button', { name: 'トネッツ図' }).click();
  await expect(page.getByTestId('tonnetz-area')).toHaveCount(0);
  await openLayoutMenu(page);
  await menu.getByRole('button', { name: '領域の大きさを既定に戻す' }).click();
  await expect(menu).not.toHaveAttribute('open', '');
  await expect(splitter(page, 'trackPanel')).toHaveAttribute(
    'aria-valuenow',
    '200',
  );
  await expect(splitter(page, 'keyboard')).toHaveAttribute(
    'aria-valuenow',
    '96',
  );
  await expect
    .poll(async () => readLayout(page))
    .toMatchObject({
      trackPanelWidthPx: 200,
      tonnetzWidthPx: 440,
      keyboardWidthPx: 96,
      velocityLaneHeightPx: 96,
      tonnetzVisible: false,
      keyboardVisible: true,
    });
  await expect(velocityBoundary).toHaveAttribute('aria-valuenow', '96');
  await expect(page.getByTestId('velocity-lane-area')).toBeVisible();
});

test('velocity boundary is absent while minimized and appears when restored', async ({
  page,
}) => {
  await ready(page);
  const boundary = splitter(page, 'velocity');
  await expect(boundary).toHaveCount(0);
  await expect(page.getByTestId('area-strip-velocity')).toBeVisible();

  await showVelocityLane(page);
  await expect(boundary).toHaveAttribute('aria-orientation', 'horizontal');
  await expect(boundary).toHaveAttribute(
    'aria-label',
    'ベロシティレーンの高さ',
  );
  await expect(boundary).toHaveAttribute('aria-valuenow', '96');
  await expect(boundary).toHaveAttribute('aria-valuemin', '48');

  const layoutBeforeClick = await readLayout(page);
  const noteCount = await page.locator('.piano-note[data-note-id]').count();
  await clickAtCenter(page, boundary);
  await expect(boundary).toBeFocused();
  await expect(page.locator('.piano-note[data-note-id]')).toHaveCount(
    noteCount,
  );
  expect(await readLayout(page)).toEqual(layoutBeforeClick);

  await toggleViewMenuItem(page, 'ベロシティレーン');
  await expect(boundary).toHaveCount(0);
});

test('velocity boundary previews, preserves scroll position, and saves its height', async ({
  page,
}) => {
  await ready(page);
  const boundary = await showVelocityLane(page);
  const scroll = page.getByRole('scrollbar', { name: '時間のスクロール' });
  const initialScroll = await scroll.getAttribute('aria-valuenow');
  if (initialScroll === null)
    throw new Error('時間スクロールの位置を取得できません。');
  const initial = await velocityGeometry(page);
  const initialRollHeight = await rollHeight(page);
  await boundary.hover();
  await page.screenshot({
    path: 'test-results/area-resize-velocity-boundary.png',
  });
  const rect = await bounds(boundary);
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 20, { steps: 2 });
  await expect(boundary).toHaveAttribute('aria-valuenow', '116');
  await expect
    .poll(async () => (await readLayout(page))?.velocityLaneHeightPx)
    .toBe(96);
  await page.mouse.move(x, y - 40, { steps: 3 });
  await page.mouse.up();

  await expect(boundary).toHaveAttribute('aria-valuenow', '136');
  await expect
    .poll(async () => (await velocityGeometry(page)).height)
    .toBe(136);
  const final = await velocityGeometry(page);
  expect(final.y).toBe(initial.y - 40);
  expect(await rollHeight(page)).toBe(initialRollHeight - 40);
  await expect(scroll).toHaveAttribute('aria-valuenow', initialScroll);
  await expect
    .poll(async () => (await readLayout(page))?.velocityLaneHeightPx)
    .toBe(136);

  await page.reload();
  await expect(page.getByTestId('velocity-lane-area')).toBeVisible();
  await expect(splitter(page, 'velocity')).toHaveAttribute(
    'aria-valuenow',
    '136',
  );
});

test('velocity boundary cancels with Escape and respects both size limits', async ({
  page,
}) => {
  await ready(page);
  const boundary = await showVelocityLane(page);
  const rect = await bounds(boundary);
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y - 20, { steps: 2 });
  await expect(boundary).toHaveAttribute('aria-valuenow', '116');
  await page.keyboard.press('Escape');
  await page.mouse.move(x, y - 40, { steps: 2 });
  await page.mouse.up();
  await expect(boundary).toHaveAttribute('aria-valuenow', '96');
  await expect
    .poll(async () => (await readLayout(page))?.velocityLaneHeightPx)
    .toBe(96);

  await dragBy(page, boundary, 0, 200);
  await expect(boundary).toHaveAttribute('aria-valuenow', '48');
  const minBounds = await bounds(boundary);
  const minCenterY = minBounds.y + minBounds.height / 2;
  const maxHeight = await boundary.getAttribute('aria-valuemax');
  if (maxHeight === null) throw new Error('境界の上限を取得できません。');
  await dragBy(page, boundary, 0, 5 - minCenterY);
  await expect(boundary).toHaveAttribute('aria-valuenow', maxHeight);
  await expect.poll(() => rollHeight(page)).toBe(96);
});

test('velocity boundary arrow keys save height without moving the selected note', async ({
  page,
}) => {
  await ready(page);
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ノートを入力する位置を取得できません。');
  await page.mouse.click(roll.x + 60, row.y + row.height / 2);
  const note = page.locator('.piano-note[data-midi="48"]');
  await expect(note).toHaveCount(1);
  await expect(note).toHaveAttribute('data-selected', 'true');
  const shape = note.locator('.piano-note-shape');
  const initialX = await shape.getAttribute('x');
  const initialY = await shape.getAttribute('y');
  if (initialX === null || initialY === null)
    throw new Error('ノートの位置を取得できません。');

  const boundary = await showVelocityLane(page);
  await boundary.click();
  await expect(boundary).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(boundary).toHaveAttribute('aria-valuenow', '112');
  await expect
    .poll(async () => (await readLayout(page))?.velocityLaneHeightPx)
    .toBe(112);
  await page.keyboard.press('ArrowDown');
  await expect(boundary).toHaveAttribute('aria-valuenow', '96');
  await expect
    .poll(async () => (await readLayout(page))?.velocityLaneHeightPx)
    .toBe(96);
  await page.keyboard.press('ArrowDown');
  await expect(boundary).toHaveAttribute('aria-valuenow', '80');
  await expect
    .poll(async () => (await readLayout(page))?.velocityLaneHeightPx)
    .toBe(80);
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(boundary).toHaveAttribute('aria-valuenow', '80');
  await expect(note).toHaveCount(1);
  expect(await shape.getAttribute('x')).toBe(initialX);
  expect(await shape.getAttribute('y')).toBe(initialY);
});

test('centers the velocity splitter on the lane top', async ({ page }) => {
  await ready(page);
  const { boundary, stem, middleStem, lane } = await prepareVelocityStems(page);
  await expect(stem).toHaveAttribute('data-velocity', '96');
  await expect(middleStem).toHaveAttribute('data-velocity', '96');
  const rect = await bounds(boundary);
  expect(Math.abs(rect.y + rect.height / 2 - lane.y)).toBeLessThanOrEqual(1);
  expect(rect.height).toBe(6);
});

test('extends roll grid lines and velocity value lines through the lane', async ({
  page,
}) => {
  await ready(page);
  const { lane } = await prepareVelocityStems(page);
  const velocityLaneTopMarginPx =
    createDefaultViewConfig().velocityLaneTopMarginPx;
  const rollGridLines = await page
    .locator('[data-testid="piano-roll-area"] .roll-grid-line')
    .evaluateAll((lines) =>
      lines.map((line) => {
        const kind = Array.from(line.classList).find((name) =>
          name.startsWith('roll-grid-line--'),
        );
        return `${kind?.slice('roll-grid-line--'.length)}:${Number(
          line.getAttribute('x1'),
        )}`;
      }),
    );
  const velocityLines = page.locator('.velocity-grid-line');
  await expect(velocityLines).not.toHaveCount(0);
  const velocityGridLines = await velocityLines.evaluateAll((lines) =>
    lines.map((line) => {
      const kind = Array.from(line.classList).find((name) =>
        name.startsWith('velocity-grid-line--'),
      );
      return `${kind?.slice('velocity-grid-line--'.length)}:${Number(
        line.getAttribute('x1'),
      )}`;
    }),
  );
  expect(velocityGridLines).toEqual(rollGridLines);
  expect(velocityGridLines.some((line) => line.startsWith('bar:'))).toBe(true);

  const velocityGridBounds = await velocityLines.evaluateAll((lines) =>
    lines.map((line) => {
      const rect = line.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom };
    }),
  );
  for (const rect of velocityGridBounds) {
    expect(Math.abs(rect.top - lane.y)).toBeLessThanOrEqual(1);
    expect(Math.abs(rect.bottom - (lane.y + lane.height))).toBeLessThanOrEqual(
      1,
    );
  }

  const valueLines = page.locator('.velocity-value-line');
  await expect(valueLines).toHaveCount(4);
  const valueLineValues = await valueLines.evaluateAll((lines) =>
    lines.map((line) => line.getAttribute('data-value')),
  );
  expect(valueLineValues).toEqual(['31', '63', '95', '127']);
  const line127 = page.locator('.velocity-value-line[data-value="127"]');
  const line127Bounds = await bounds(line127);
  expect(
    Math.abs(
      line127Bounds.y +
        line127Bounds.height / 2 -
        (lane.y + velocityLaneTopMarginPx),
    ),
  ).toBeLessThanOrEqual(1);
  expect(Math.abs(line127Bounds.x - lane.x)).toBeLessThanOrEqual(1);
  expect(
    Math.abs(line127Bounds.x + line127Bounds.width - (lane.x + lane.width)),
  ).toBeLessThanOrEqual(1);

  await page.screenshot({
    path: 'test-results/velocity-lane-lines.png',
    fullPage: true,
  });
});

test('keeps maximum tips below the velocity splitter', async ({ page }) => {
  await ready(page);
  const { boundary, stem, lane } = await prepareVelocityStems(page);
  const velocityLaneTopMarginPx =
    createDefaultViewConfig().velocityLaneTopMarginPx;

  const cap = stem.locator('.velocity-stem-cap');
  const capBounds = await cap.boundingBox();
  if (capBounds === null) throw new Error('ベロシティの先端がありません。');
  let x = capBounds.x + capBounds.width / 2;
  let y = capBounds.y + capBounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, lane.y - 10, { steps: 5 });
  await page.mouse.up();
  await expect(stem).toHaveAttribute('data-velocity', '127');

  const topCapBounds = await cap.boundingBox();
  if (topCapBounds === null) throw new Error('ベロシティの先端がありません。');
  expect(
    Math.abs(
      topCapBounds.y +
        topCapBounds.height / 2 -
        (lane.y + velocityLaneTopMarginPx),
    ),
  ).toBeLessThanOrEqual(1);
  const hoverRect = await bounds(boundary);
  await page.mouse.move(
    hoverRect.x + hoverRect.width / 2,
    hoverRect.y + hoverRect.height / 2,
  );
  await page.screenshot({ path: 'test-results/velocity-lane-margin.png' });

  const savedHeight = await boundary.getAttribute('aria-valuenow');
  if (savedHeight === null)
    throw new Error('ベロシティレーン境界の値を取得できません。');
  const savedHeightValue = Number(savedHeight);
  await expect
    .poll(async () => (await readLayout(page))?.velocityLaneHeightPx)
    .toBe(savedHeightValue);

  const settledCapBounds = await cap.boundingBox();
  if (settledCapBounds === null)
    throw new Error('ベロシティの先端がありません。');
  x = settledCapBounds.x + settledCapBounds.width / 2;
  y = settledCapBounds.y + settledCapBounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + 30, { steps: 4 });
  await page.mouse.up();
  await expect
    .poll(async () => {
      const velocity = await stem.getAttribute('data-velocity');
      if (velocity === null) throw new Error('ベロシティ値を取得できません。');
      return Number(velocity);
    })
    .toBeLessThan(127);
  await expect(boundary).toHaveAttribute('aria-valuenow', savedHeight);
  await expect
    .poll(async () => (await readLayout(page))?.velocityLaneHeightPx)
    .toBe(savedHeightValue);
});

test('maps tip drags through the velocity value area', async ({ page }) => {
  await ready(page);
  const { middleStem, lane } = await prepareVelocityStems(page);
  const velocityLaneTopMarginPx =
    createDefaultViewConfig().velocityLaneTopMarginPx;
  const middleCap = middleStem.locator('.velocity-stem-cap');
  const middleCapBounds = await middleCap.boundingBox();
  if (middleCapBounds === null)
    throw new Error('ベロシティの先端がありません。');
  const x = middleCapBounds.x + middleCapBounds.width / 2;
  const y = middleCapBounds.y + middleCapBounds.height / 2;
  const valueAreaHeight = lane.height - velocityLaneTopMarginPx;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, y + (valueAreaHeight * 32) / 127, { steps: 4 });
  await page.mouse.up();
  await expect(middleStem).toHaveAttribute('data-velocity', '64');
});

test('resizes the lane from just below its top and keeps velocities', async ({
  page,
}) => {
  await ready(page);
  const { boundary, stem, middleStem, lane } = await prepareVelocityStems(page);
  const stemVelocityBeforeResize = await stem.getAttribute('data-velocity');
  const middleVelocityBeforeResize =
    await middleStem.getAttribute('data-velocity');
  if (stemVelocityBeforeResize === null || middleVelocityBeforeResize === null)
    throw new Error('ベロシティ値を取得できません。');
  const resizeStart = await bounds(boundary);
  const previousHeightAttribute = await boundary.getAttribute('aria-valuenow');
  if (previousHeightAttribute === null)
    throw new Error('ベロシティレーン境界の値を取得できません。');
  const previousHeight = Number(previousHeightAttribute);
  const resizeX = resizeStart.x + resizeStart.width / 2;
  const resizeY = lane.y + 2;
  await page.mouse.move(resizeX, resizeY);
  await page.mouse.down();
  await page.mouse.move(resizeX, resizeY - 20, { steps: 5 });
  await page.mouse.up();
  await expect(boundary).toHaveAttribute(
    'aria-valuenow',
    String(previousHeight + 20),
  );
  await expect(stem).toHaveAttribute('data-velocity', stemVelocityBeforeResize);
  await expect(middleStem).toHaveAttribute(
    'data-velocity',
    middleVelocityBeforeResize,
  );
  await expect
    .poll(async () => (await readLayout(page))?.velocityLaneHeightPx)
    .toBe(previousHeight + 20);
});

test('low windows shrink the velocity lane temporarily and restore its preferred height', async ({
  page,
}) => {
  await ready(page);
  const boundary = await showVelocityLane(page);
  await dragBy(page, boundary, 0, -104);
  await expect(boundary).toHaveAttribute('aria-valuenow', '200');
  await page.setViewportSize({ width: 1280, height: 400 });
  await expect.poll(() => rollHeight(page)).toBe(96);
  const lowHeight = (await velocityGeometry(page)).height;
  expect(lowHeight).toBeLessThan(200);
  expect(lowHeight).toBeGreaterThanOrEqual(48);
  await expect
    .poll(async () => (await readLayout(page))?.velocityLaneHeightPx)
    .toBe(200);
  await page.screenshot({ path: 'test-results/area-resize-velocity-low.png' });

  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(boundary).toHaveAttribute('aria-valuenow', '200');
  await expect
    .poll(() => velocityGeometry(page))
    .toMatchObject({ height: 200 });
});

test('700 pixel window shrinks display widths first and keeps the saved widths', async ({
  page,
}) => {
  await ready(page, 700, 600);
  const savedBeforeResize = await readSettings(page);
  await expect(splitter(page, 'trackPanel')).toHaveAttribute(
    'aria-valuenow',
    '200',
  );
  await expect(splitter(page, 'tonnetz')).toHaveAttribute(
    'aria-valuenow',
    '280',
  );
  await expect(splitter(page, 'keyboard')).toHaveAttribute(
    'aria-valuenow',
    '48',
  );
  await expect.poll(() => rollAreaWidth(page)).toBe(160);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(700);
  await expect
    .poll(() =>
      page
        .locator('.editor-workspace')
        .evaluate((element) => element.scrollWidth - element.clientWidth),
    )
    .toBe(0);
  await page.screenshot({ path: 'test-results/area-resize-700.png' });
  await expect.poll(() => readSettings(page)).toBe(savedBeforeResize);

  const tonnetzBoundary = splitter(page, 'tonnetz');
  await dragBy(page, tonnetzBoundary, 50);
  await expect(tonnetzBoundary).toHaveAttribute('aria-valuenow', '280');
  const beforeDragX = (await bounds(tonnetzBoundary)).x;
  await dragBy(page, tonnetzBoundary, -40);
  await expect(tonnetzBoundary).toHaveAttribute('aria-valuenow', '240');
  await expect(splitter(page, 'keyboard')).toHaveAttribute(
    'aria-valuenow',
    '88',
  );
  await expect
    .poll(async () => (await bounds(tonnetzBoundary)).x)
    .toBeCloseTo(beforeDragX - 40, 1);
  await expect
    .poll(async () => (await readLayout(page))?.tonnetzWidthPx)
    .toBe(240);

  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(splitter(page, 'tonnetz')).toHaveAttribute(
    'aria-valuenow',
    '240',
  );
  await expect(splitter(page, 'keyboard')).toHaveAttribute(
    'aria-valuenow',
    '96',
  );
});

test('400 pixel window scrolls the workspace to reveal the piano-roll end', async ({
  page,
}) => {
  await ready(page, 400, 600);
  const savedBeforeResize = await readSettings(page);
  await expect(splitter(page, 'trackPanel')).toHaveAttribute(
    'aria-valuenow',
    '160',
  );
  await expect(splitter(page, 'tonnetz')).toHaveAttribute(
    'aria-valuenow',
    '120',
  );
  await expect(splitter(page, 'keyboard')).toHaveAttribute(
    'aria-valuenow',
    '48',
  );
  expect(await rollAreaWidth(page)).toBe(160);
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
    .toBeLessThanOrEqual(400);
  const workspace = page.locator('.editor-workspace');
  await expect
    .poll(() =>
      workspace.evaluate(
        (element) => element.scrollWidth > element.clientWidth,
      ),
    )
    .toBe(true);
  await expect.poll(() => readSettings(page)).toBe(savedBeforeResize);
  await page.screenshot({ path: 'test-results/area-resize-400.png' });
  await workspace.evaluate((element) => {
    element.scrollLeft = element.scrollWidth;
  });
  const roll = await bounds(page.getByTestId('piano-roll-area'));
  const rightEdge = await workspace.evaluate(
    (element) => element.getBoundingClientRect().right,
  );
  expect(roll.x + roll.width).toBeLessThanOrEqual(rightEdge + 1);

  await page.setViewportSize({ width: 1280, height: 720 });
  await expect(splitter(page, 'trackPanel')).toHaveAttribute(
    'aria-valuenow',
    '200',
  );
  await expect(splitter(page, 'tonnetz')).toHaveAttribute(
    'aria-valuenow',
    '440',
  );
  await expect(splitter(page, 'keyboard')).toHaveAttribute(
    'aria-valuenow',
    '96',
  );
  await expect
    .poll(() =>
      workspace.evaluate(
        (element) => element.scrollWidth - element.clientWidth,
      ),
    )
    .toBe(0);
});

test('tonnetz width changes keep ruler timing and roll input aligned to a bar', async ({
  page,
}) => {
  await ready(page);
  const rollLeft = await rollAreaLeft(page);
  const secondBar = Number(
    await page.locator('.time-axis-bar').nth(1).getAttribute('x1'),
  );
  const initialDistance = secondBar - rollLeft;
  await dragBy(page, splitter(page, 'tonnetz'), 20);
  await expect(splitter(page, 'tonnetz')).toHaveAttribute(
    'aria-valuenow',
    '460',
  );
  const resizedRollLeft = await rollAreaLeft(page);
  const resizedSecondBar = Number(
    await page.locator('.time-axis-bar').nth(1).getAttribute('x1'),
  );
  expect(resizedSecondBar - resizedRollLeft).toBeCloseTo(initialDistance, 5);

  const row = await bounds(page.locator('.piano-row[data-midi="48"]'));
  const svg = await bounds(page.locator('.editor-svg'));
  await page.mouse.click(svg.x + resizedSecondBar + 1, row.y + row.height / 2);
  const noteShape = page.locator(
    '.piano-note[data-midi="48"] .piano-note-shape',
  );
  await expect(noteShape).toHaveCount(1);
  await expect(noteShape).toHaveAttribute('x', String(resizedSecondBar));
});
