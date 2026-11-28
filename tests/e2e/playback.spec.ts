import { expect, test } from '@playwright/test';
import { centerOf } from './layout-geometry';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import { openFile } from './files';
import {
  installSavedSettings,
  expectSavedSettingsAccepted,
} from './saved-settings';

function longNoteMidi(): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Long note'),
        smfEvent.tempo(0, 500000),
        smfEvent.meter(0, 4, 4),
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.noteOff(3840, 0, 60),
      ),
    ],
    { format: 0, ppq: 480 },
  );
}

function sustainedNoteMidi(): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Sustained note'),
        smfEvent.tempo(0, 500000),
        smfEvent.meter(0, 4, 4),
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.noteOff(384000, 0, 60),
      ),
    ],
    { format: 0, ppq: 480 },
  );
}

async function waitForLoopWrap(
  page: import('@playwright/test').Page,
  timeoutMs: number,
): Promise<boolean> {
  return page.evaluate(
    (timeout) =>
      new Promise<boolean>((resolve) => {
        let previousPosition: number | null = null;
        const startedAt = performance.now();
        const sample = () => {
          const head = document.querySelector('.head-overlay .play-head-line');
          const loop = document.querySelector('[data-testid="loop-range"]');
          const headX = head?.getAttribute('x1');
          const loopX = loop?.getAttribute('x');
          const loopWidth = loop?.getAttribute('width');
          if (
            headX === null ||
            headX === undefined ||
            loopX === null ||
            loopX === undefined ||
            loopWidth === null ||
            loopWidth === undefined
          ) {
            resolve(false);
            return;
          }
          const position = Number(headX) - Number(loopX);
          if (
            previousPosition !== null &&
            previousPosition - position > Number(loopWidth) * 0.5
          ) {
            resolve(true);
            return;
          }
          previousPosition = position;
          if (performance.now() - startedAt >= timeout) {
            resolve(false);
            return;
          }
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }),
    timeoutMs,
  );
}

async function waitForUnrangedHeadWrap(
  page: import('@playwright/test').Page,
  timeoutMs: number,
): Promise<boolean> {
  return page.evaluate(
    (timeout) =>
      new Promise<boolean>((resolve) => {
        let previousPosition: number | null = null;
        const startedAt = performance.now();
        const sample = () => {
          const head = document.querySelector('.head-overlay .play-head-line');
          const value = head?.getAttribute('x1');
          if (value === null || value === undefined) {
            resolve(false);
            return;
          }
          const position = Number(value);
          if (previousPosition !== null && previousPosition - position > 40) {
            resolve(true);
            return;
          }
          previousPosition = position;
          if (performance.now() - startedAt >= timeout) {
            resolve(false);
            return;
          }
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }),
    timeoutMs,
  );
}

async function waitForStopAfterLoopEnd(
  page: import('@playwright/test').Page,
  timeoutMs: number,
): Promise<boolean> {
  return page.evaluate(
    (timeout) =>
      new Promise<boolean>((resolve) => {
        let passedEnd = false;
        const startedAt = performance.now();
        const sample = () => {
          const head = document.querySelector('.head-overlay .play-head-line');
          const loop = document.querySelector('[data-testid="loop-range"]');
          if (head === null) {
            resolve(passedEnd);
            return;
          }
          const headX = head.getAttribute('x1');
          const loopX = loop?.getAttribute('x');
          const loopWidth = loop?.getAttribute('width');
          if (
            headX === null ||
            headX === undefined ||
            loopX === null ||
            loopX === undefined ||
            loopWidth === null ||
            loopWidth === undefined
          ) {
            resolve(false);
            return;
          }
          if (Number(headX) - Number(loopX) > Number(loopWidth))
            passedEnd = true;
          if (performance.now() - startedAt >= timeout) {
            resolve(false);
            return;
          }
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      }),
    timeoutMs,
  );
}

test('sets a loop with a ruler right-drag and toggles it with L', async ({
  page,
}) => {
  await page.goto('/');
  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (ruler === null) throw new Error('時間軸の座標を取得できません。');
  const start = { x: ruler.x + 12, y: ruler.y + ruler.height / 2 };
  const end = { x: ruler.x + 160, y: start.y };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up({ button: 'right' });

  const loop = page.getByTestId('loop-range');
  await expect(loop).toBeVisible();
  await expect(loop).toHaveAttribute('data-enabled', 'true');
  const loopButton = page.getByRole('button', { name: 'ループ' });
  await expect(loopButton).toHaveAttribute('aria-pressed', 'true');

  await page.keyboard.press('l');
  await expect(loopButton).toHaveAttribute('aria-pressed', 'false');
  await expect(loop).toBeVisible();
  await expect(loop).toHaveAttribute('data-enabled', 'false');
});

test('resizes the loop end with a left drag while keeping its start fixed', async ({
  page,
}) => {
  await page.goto('/');
  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (ruler === null) throw new Error('時間軸の座標を取得できません。');
  const createY = ruler.y + ruler.height / 2;
  const bars = await page
    .getByTestId('time-axis-area')
    .locator('rect.time-axis-background')
    .last()
    .boundingBox();
  if (bars === null) throw new Error('小節の行の座標を取得できません。');
  const edgeY = bars.y + bars.height / 2;
  const startX = ruler.x + 12;
  const endX = ruler.x + 180;

  await page.mouse.move(startX, createY);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(endX, createY, { steps: 5 });
  await page.mouse.up({ button: 'right' });

  const loop = page.getByTestId('loop-range');
  await expect(loop).toBeVisible();
  const loopStart = page.getByTestId('loop-range-start');
  const loopEnd = page.getByTestId('loop-range-end');
  await expect(loopStart).toHaveCount(1);
  await expect(loopEnd).toHaveCount(1);
  expect(
    await loopStart.evaluate(
      (element) => getComputedStyle(element).strokeWidth,
    ),
  ).toBe('2px');
  expect(
    await loopEnd.evaluate((element) => getComputedStyle(element).strokeWidth),
  ).toBe('2px');
  const initial = await loop.evaluate((element) => ({
    x: Number(element.getAttribute('x')),
    width: Number(element.getAttribute('width')),
  }));
  const svg = await page.locator('.editor-svg').boundingBox();
  if (svg === null) throw new Error('エディターの座標を取得できません。');

  await page.mouse.move(svg.x + initial.x + initial.width, edgeY);
  await expect
    .poll(() =>
      page
        .locator('.editor-svg')
        .evaluate((element) => getComputedStyle(element).cursor),
    )
    .toBe('col-resize');
  await page.mouse.down({ button: 'left' });
  await page.mouse.move(svg.x + initial.x + initial.width + 80, edgeY, {
    steps: 5,
  });
  await page.mouse.up({ button: 'left' });

  await expect
    .poll(async () => Number(await loop.getAttribute('width')))
    .not.toBe(initial.width);
  const resized = await loop.evaluate((element) => ({
    x: Number(element.getAttribute('x')),
    width: Number(element.getAttribute('width')),
  }));
  expect(resized.x).toBe(initial.x);
});

test('keeps the loop on when the range is cleared', async ({ page }) => {
  await page.goto('/');
  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (ruler === null) throw new Error('時間軸の座標を取得できません。');
  const barRow = await page
    .getByTestId('time-axis-area')
    .locator('rect.time-axis-background')
    .last()
    .boundingBox();
  if (barRow === null) throw new Error('小節の行の座標を取得できません。');
  const start = { x: ruler.x + 12, y: barRow.y + barRow.height / 2 };
  const end = { x: ruler.x + 160, y: start.y };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await page.mouse.up({ button: 'right' });

  const loop = page.getByTestId('loop-range');
  const loopButton = page.getByRole('button', { name: 'ループ', exact: true });
  await expect(loop).toBeVisible();
  await expect(loopButton).toHaveAttribute('aria-pressed', 'true');

  await page.mouse.click(start.x, start.y, { button: 'right' });

  await expect(loop).toHaveCount(0);
  await expect(loopButton).toHaveAttribute('aria-pressed', 'true');
});

test('applies loop changes during playback', async ({ page }) => {
  await page.goto('/');
  await openFile(page, 'long.mid', longNoteMidi());
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await page.getByRole('button', { name: '全体表示', exact: true }).click();

  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (ruler === null) throw new Error('時間軸の座標を取得できません。');
  const barXs = await page
    .locator('.time-axis-bar')
    .evaluateAll((lines) =>
      lines.map((line) => Number(line.getAttribute('x1'))),
    );
  const barWidth = (barXs[1] ?? 0) - (barXs[0] ?? 0);
  if (barWidth <= 0) throw new Error('小節線の間隔を取得できません。');
  const initialStart = { x: ruler.x + 12, y: ruler.y + ruler.height / 2 };
  const initialEnd = {
    x: initialStart.x + barWidth / 2,
    y: initialStart.y,
  };
  await page.mouse.move(initialStart.x, initialStart.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(initialEnd.x, initialEnd.y, { steps: 5 });
  await page.mouse.up({ button: 'right' });

  const loop = page.getByTestId('loop-range');
  const loopButton = page.getByRole('button', { name: 'ループ', exact: true });
  await expect(loop).toHaveAttribute('data-enabled', 'true');
  await loopButton.click();
  await expect(loopButton).toHaveAttribute('aria-pressed', 'false');

  const playButton = page.getByRole('button', { name: '再生', exact: true });
  const stopButton = page.getByRole('button', { name: '停止', exact: true });
  await playButton.click();
  await expect(stopButton).toBeVisible();
  await loopButton.click();
  await expect(loopButton).toHaveAttribute('aria-pressed', 'true');
  expect(await waitForLoopWrap(page, 8_000)).toBe(true);

  const beforeRange = {
    x: Number(await loop.getAttribute('x')),
    width: Number(await loop.getAttribute('width')),
  };
  const dragStart = { x: ruler.x + 12, y: ruler.y + ruler.height / 2 };
  const dragEnd = {
    x: dragStart.x + barWidth / 4,
    y: dragStart.y,
  };
  await page.mouse.move(dragStart.x, dragStart.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(dragEnd.x, dragEnd.y, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  await expect
    .poll(async () => ({
      x: Number(await loop.getAttribute('x')),
      width: Number(await loop.getAttribute('width')),
    }))
    .not.toEqual(beforeRange);

  await loopButton.click();
  await expect(loopButton).toHaveAttribute('aria-pressed', 'false');
  expect(await waitForStopAfterLoopEnd(page, 8_000)).toBe(true);
  await expect(playButton).toBeVisible();
  await expect(page.locator('.head-overlay .play-head-line')).toHaveCount(0);
});

test('turns the loop on with the button when no range is set', async ({
  page,
}) => {
  await page.goto('/');
  await openFile(page, 'long.mid', longNoteMidi());
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await page.getByRole('button', { name: '全体表示', exact: true }).click();

  const loopButton = page.getByRole('button', { name: 'ループ', exact: true });
  const loop = page.getByTestId('loop-range');
  await loopButton.click();
  await expect(loopButton).toHaveAttribute('aria-pressed', 'true');
  await expect(loop).toHaveCount(0);

  const follow = page.getByRole('button', { name: '追従', exact: true });
  await follow.click();
  await expect(follow).toHaveAttribute('aria-pressed', 'false');
  const playButton = page.getByRole('button', { name: '再生' });
  const stopButton = page.getByRole('button', { name: '停止' });
  await playButton.click();
  await expect(stopButton).toBeVisible();
  expect(await waitForUnrangedHeadWrap(page, 8_000)).toBe(true);
  await expect(loop).toHaveCount(0);
  await expect(stopButton).toBeVisible();

  await loopButton.click();
  await expect(loopButton).toHaveAttribute('aria-pressed', 'false');
  await expect(loop).toHaveCount(0);
  await stopButton.click();
});

test('extends an unranged whole-song loop when a note is added after its old end', async ({
  page,
}) => {
  await page.goto('/');
  await openFile(page, 'long.mid', longNoteMidi());
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await page.getByRole('button', { name: '全体表示', exact: true }).click();
  for (let zoomOut = 0; zoomOut < 6; zoomOut += 1)
    await page.getByRole('button', { name: '時間を縮小' }).click();
  const loopButton = page.getByRole('button', { name: 'ループ', exact: true });
  const loop = page.getByTestId('loop-range');
  await loopButton.click();
  await expect(loopButton).toHaveAttribute('aria-pressed', 'true');
  await expect(loop).toHaveCount(0);
  await page.getByRole('button', { name: '追従', exact: true }).click();

  const playButton = page.getByRole('button', { name: '再生' });
  const stopButton = page.getByRole('button', { name: '停止' });
  await playButton.click();
  await expect(stopButton).toBeVisible();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const originalNote = await page
    .locator('.piano-note-shape')
    .first()
    .boundingBox();
  if (roll === null || originalNote === null)
    throw new Error('曲の終端より後の入力位置を取得できません。');
  const notePoint = {
    x: originalNote.x + originalNote.width * 1.05,
    y: originalNote.y + originalNote.height / 2,
  };
  const oldEndX = originalNote.x + originalNote.width;
  const barWidth = originalNote.width / 2;
  if (barWidth <= 0 || notePoint.x >= roll.x + roll.width)
    throw new Error('曲の終端より後の入力位置が表示範囲外です。');
  await page.mouse.click(notePoint.x, notePoint.y);
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await expect(loop).toHaveCount(0);
  const addedNote = await page
    .locator('.piano-note-shape')
    .nth(1)
    .boundingBox();
  if (addedNote === null || addedNote.x < oldEndX)
    throw new Error('追加ノートが元の曲の終端より後ろにありません。');

  const playHead = page.locator('.head-overlay .play-head-line');
  await expect
    .poll(
      async () => playHead.evaluate((head) => head.getBoundingClientRect().x),
      {
        timeout: 8_000,
      },
    )
    .toBeGreaterThan(oldEndX + barWidth * 0.4);
  await expect(stopButton).toBeVisible();
  await expect(loop).toHaveCount(0);
  await stopButton.click();
});

test('seeks to the inserted note start while the edit head follows its end', async ({
  page,
}) => {
  const config = createDefaultAppConfig();
  await installSavedSettings(page, {
    preferences: {
      ...config.preferences,
      headAfterInsert: 'drag-end',
      seekPlaybackOnHeadMove: true,
      playFromInsertedNotes: true,
    },
  });
  await page.goto('/');
  await openFile(page, 'long.mid', longNoteMidi());
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await page.getByRole('button', { name: '全体表示', exact: true }).click();

  await page.getByRole('button', { name: '再生', exact: true }).click();
  const stopButton = page.getByRole('button', { name: '停止', exact: true });
  await expect(stopButton).toBeVisible();
  const playHead = page.locator('.head-overlay .play-head-line');
  await page.keyboard.press('Home');
  const initialPlayHeadX = Number(await playHead.getAttribute('x1'));
  const original = await page
    .locator('.piano-note-shape')
    .first()
    .boundingBox();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="4"]').boundingBox();
  if (original === null || roll === null || row === null)
    throw new Error('ノート入力位置を取得できません。');
  const point = {
    x: original.x + original.width / 2,
    y: row.y + row.height / 2,
  };
  if (point.x >= roll.x + roll.width || point.x <= roll.x)
    throw new Error('追加ノートの入力位置が表示範囲外です。');
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + original.width / 4, point.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.locator('.piano-note')).toHaveCount(2);

  const editHead = page.locator('.head-overlay .edit-head-line');
  const currentPlayHeadX = Number(await playHead.getAttribute('x1'));
  expect(Math.abs(currentPlayHeadX - initialPlayHeadX)).toBeGreaterThan(50);
  const playHeadX = Number(await playHead.getAttribute('x1'));
  const editHeadX = Number(await editHead.getAttribute('x1'));
  expect(editHeadX).toBeGreaterThan(playHeadX + 5);
  if (await stopButton.isVisible()) await stopButton.click();
});

test('plays notes with a moving playhead, stops by Space, and stops at the natural end', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();

  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="0"]',
  );
  const start = await centerOf(key);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 300, start.y, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator('.piano-note[data-step="0"]')).toHaveCount(1);

  const editHeadX = await page
    .locator('.head-overlay .edit-head-line')
    .getAttribute('x1');
  const playButton = page.getByRole('button', { name: '再生' });
  await playButton.click();
  await expect(page.getByRole('button', { name: '停止' })).toBeVisible();
  await expect(
    page.getByRole('button', { name: '元に戻す', exact: true }),
  ).toBeEnabled();
  const playHead = page.locator('.head-overlay .play-head-line');
  await expect(playHead).toHaveCount(1);
  const initialPlayHeadX = await playHead.getAttribute('x1');
  await expect
    .poll(async () => playHead.getAttribute('x1'), { timeout: 1_000 })
    .not.toBe(initialPlayHeadX);

  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: '再生' })).toBeVisible();
  await expect(playHead).toHaveCount(0);
  expect(
    await page.locator('.head-overlay .edit-head-line').getAttribute('x1'),
  ).toBe(editHeadX);
  await expect(page.locator('.head-status output')).toHaveText('1.1.0');

  await page.getByRole('button', { name: '再生' }).click();
  await expect(page.getByRole('button', { name: '停止' })).toBeVisible();
  await page.keyboard.down('Space');
  await page.waitForTimeout(800);
  await expect(page.getByRole('button', { name: '再生' })).toBeVisible();
  await expect(playHead).toHaveCount(0);
  await page.keyboard.up('Space');
  await expect(page.getByRole('button', { name: '再生' })).toBeVisible();

  await page.getByRole('button', { name: '再生' }).click();
  await expect(page.getByRole('button', { name: '停止' })).toBeVisible();
  await expect(page.getByRole('button', { name: '再生' })).toBeVisible({
    timeout: 2_000,
  });
  await expect(playHead).toHaveCount(0);
  expect(
    await page.locator('.head-overlay .edit-head-line').getAttribute('x1'),
  ).toBe(editHeadX);
});

test('keeps playback running when timeline and Home move the edit head', async ({
  page,
}) => {
  await page.goto('/');
  await openFile(page, 'long.mid', longNoteMidi());
  await expect(page.locator('.piano-note')).toHaveCount(1);

  const playButton = page.getByRole('button', { name: '再生', exact: true });
  const stopButton = page.getByRole('button', { name: '停止', exact: true });
  await playButton.click();
  await expect(stopButton).toBeVisible();

  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (ruler === null) throw new Error('時間軸の座標を取得できません。');
  const editHead = page.locator('.head-overlay .edit-head-line');
  const playHead = page.locator('.head-overlay .play-head-line');
  const initialEditHeadX = await editHead.getAttribute('x1');
  const playHeadBeforeClick = await playHead.getAttribute('x1');
  await page.mouse.click(ruler.x + 140, ruler.y + ruler.height / 2);

  await expect
    .poll(() => editHead.getAttribute('x1'))
    .not.toBe(initialEditHeadX);
  await expect(stopButton).toBeVisible();
  await expect
    .poll(() => playHead.getAttribute('x1'), { timeout: 1_000 })
    .not.toBe(playHeadBeforeClick);

  const editHeadAfterClick = await editHead.getAttribute('x1');
  const playHeadBeforeHome = await playHead.getAttribute('x1');
  await page.keyboard.press('Home');

  await expect(stopButton).toBeVisible();
  await expect
    .poll(() => editHead.getAttribute('x1'))
    .not.toBe(editHeadAfterClick);
  await expect
    .poll(() => playHead.getAttribute('x1'), { timeout: 1_000 })
    .not.toBe(playHeadBeforeHome);
});

test('seeks to the next bar while playback continues when both navigation settings are enabled', async ({
  page,
}) => {
  const config = createDefaultAppConfig();
  await installSavedSettings(page, {
    preferences: {
      ...config.preferences,
      barNavigationFromPlaybackHead: true,
      seekPlaybackOnHeadMove: true,
    },
  });
  await page.goto('/');
  await openFile(page, 'sustained.mid', sustainedNoteMidi());
  await expectSavedSettingsAccepted(page);
  await expect(page.locator('.piano-note')).toHaveCount(1);

  await page.getByRole('button', { name: '再生', exact: true }).click();
  const stopButton = page.getByRole('button', { name: '停止', exact: true });
  await expect(stopButton).toBeVisible();
  const editHead = page.locator('.head-overlay .edit-head-line');
  const playHead = page.locator('.head-overlay .play-head-line');
  const initialEditHeadX = Number(await editHead.getAttribute('x1'));
  const initialPlayHeadX = Number(await playHead.getAttribute('x1'));
  await page.getByRole('button', { name: '次の小節へ', exact: true }).click();

  await expect(page.locator('.head-status output')).toHaveText('2.1.0');
  const newEditHeadX = Number(await editHead.getAttribute('x1'));
  expect(newEditHeadX).not.toBe(initialEditHeadX);
  await expect
    .poll(async () => Number(await playHead.getAttribute('x1')), {
      timeout: 1_000,
    })
    .toBeGreaterThanOrEqual(newEditHeadX);
  expect(Number(await playHead.getAttribute('x1'))).not.toBe(initialPlayHeadX);
  await expect(stopButton).toBeVisible();
});

test('the first previous-bar action returns to the prior bar from just after a bar line', async ({
  page,
}) => {
  const config = createDefaultAppConfig();
  await installSavedSettings(page, {
    preferences: {
      ...config.preferences,
      barNavigationFromPlaybackHead: true,
      seekPlaybackOnHeadMove: true,
    },
  });
  await page.goto('/');
  await openFile(page, 'sustained.mid', sustainedNoteMidi());
  await expectSavedSettingsAccepted(page);
  await expect(page.locator('.piano-note')).toHaveCount(1);

  await page.getByRole('button', { name: '次の小節へ', exact: true }).click();
  await expect(page.locator('.head-status output')).toHaveText('2.1.0');
  await page.getByRole('button', { name: '再生', exact: true }).click();
  const stopButton = page.getByRole('button', { name: '停止', exact: true });
  await expect(stopButton).toBeVisible();
  const editHead = page.locator('.head-overlay .edit-head-line');
  const playHead = page.locator('.head-overlay .play-head-line');
  const editX = Number(await editHead.getAttribute('x1'));
  await expect
    .poll(async () => Number(await playHead.getAttribute('x1')) - editX, {
      timeout: 1_000,
    })
    .toBeGreaterThan(3);
  await page.getByRole('button', { name: '前の小節へ', exact: true }).click();

  await expect(page.locator('.head-status output')).toHaveText('1.1.0');
  await expect
    .poll(async () => Number(await playHead.getAttribute('x1')), {
      timeout: 1_000,
    })
    .toBeLessThan(editX);
  await expect(stopButton).toBeVisible();
});

test('pauses playback follow during pan and resumes it from the toolbar', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const config = createDefaultAppConfig();
  const mouse = {
    ...config.mouse,
    navigation: {
      ...config.mouse.navigation,
      followResume: 'manual' as const,
    },
  };
  await installSavedSettings(page, {
    preferences: config.preferences,
    mouse: mouse,
  });
  await page.goto('/');
  await openFile(page, 'sustained.mid', sustainedNoteMidi());
  await expectSavedSettingsAccepted(page);
  await expect(page.locator('.piano-note')).toHaveCount(1);

  await page.getByRole('button', { name: '再生', exact: true }).click();
  const stopButton = page.getByRole('button', { name: '停止', exact: true });
  await expect(stopButton).toBeVisible();
  const row = await page.locator('.piano-row[data-step="1"]').boundingBox();
  if (row === null) throw new Error('ピアノロールの座標を取得できません。');
  const scrollbar = page.getByRole('scrollbar', { name: '時間のスクロール' });
  const initialPosition = Number(await scrollbar.getAttribute('aria-valuenow'));
  const start = {
    x: row.x + row.width * 0.7,
    y: row.y + row.height / 2,
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(start.x - 450, start.y, { steps: 6 });
  const suspended = page.getByRole('button', { name: '追従を再開' });
  await expect(suspended).toHaveAttribute('data-follow-state', 'suspended');
  await page.mouse.up({ button: 'middle' });

  await expect
    .poll(async () => Number(await scrollbar.getAttribute('aria-valuenow')))
    .toBeGreaterThan(initialPosition);
  await expect(suspended).toHaveAttribute('data-follow-state', 'suspended');
  await expect(suspended).toHaveAttribute('aria-pressed', 'true');
  const suspendedPosition = Number(
    await scrollbar.getAttribute('aria-valuenow'),
  );

  await suspended.click();
  const followOn = page.getByRole('button', { name: '追従', exact: true });
  await expect(followOn).toHaveAttribute('data-follow-state', 'on');
  await expect(followOn).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(async () => Number(await scrollbar.getAttribute('aria-valuenow')))
    .toBeLessThan(suspendedPosition);
  await stopButton.click();
});

test('edits with the keyboard during playback and undoes without stopping', async ({
  page,
}) => {
  await page.goto('/');
  await openFile(page, 'long.mid', longNoteMidi());
  await expect(page.locator('.piano-note')).toHaveCount(1);

  await page.getByRole('button', { name: '再生', exact: true }).click();
  const stopButton = page.getByRole('button', { name: '停止', exact: true });
  await expect(stopButton).toBeVisible();

  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="4"]',
  );
  const start = await centerOf(key);
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 120, start.y, { steps: 5 });
  await page.mouse.up();

  await expect(page.locator('.piano-note')).toHaveCount(2);
  await expect(stopButton).toBeVisible();
  const undo = page.getByRole('button', { name: '元に戻す', exact: true });
  await expect(undo).toBeEnabled();
  await undo.click();
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(stopButton).toBeVisible();
});

test('keeps context-menu focus on the second item during playback', async ({
  page,
}) => {
  await page.goto('/');
  await openFile(page, 'long.mid', longNoteMidi());
  const note = page.locator('.piano-note[data-step="0"] .piano-note-shape');
  await expect(note).toBeVisible();
  await note.click();
  await expect(page.locator('.piano-note--selected')).toHaveCount(1);

  await page.getByRole('button', { name: '再生', exact: true }).click();
  await expect(
    page.getByRole('button', { name: '停止', exact: true }),
  ).toBeVisible();
  const center = await centerOf(note);
  await page.mouse.click(center.x, center.y, { button: 'right' });

  const menu = page.getByRole('menu', { name: '編集メニュー' });
  const secondItem = menu.getByRole('menuitem', { name: 'コピー' });
  await expect(menu).toBeVisible();
  await page.keyboard.press('Tab');
  await page.waitForTimeout(250);
  await expect(secondItem).toBeFocused();
  const focusedMenuItem = await secondItem.evaluate((button) => {
    const style = getComputedStyle(button);
    return {
      focusVisible: button.matches(':focus-visible'),
      background: style.backgroundColor,
      outline: style.outlineStyle,
      borderWidth: style.borderTopWidth,
    };
  });
  const menuFocusBackground = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.backgroundColor = 'var(--color-background)';
    document.body.append(probe);
    const background = getComputedStyle(probe).backgroundColor;
    probe.remove();
    return background;
  });
  expect(focusedMenuItem.focusVisible).toBe(true);
  expect(focusedMenuItem.background).toBe(menuFocusBackground);
  expect(focusedMenuItem.outline).toBe('none');
  expect(focusedMenuItem.borderWidth).toBe('0px');
  await expect(
    page.getByRole('button', { name: '停止', exact: true }),
  ).toBeVisible();
});

test('continues playback when the main thread stalls beyond the scheduling horizon', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();
  await openFile(page, 'long-note.mid', longNoteMidi());
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(page.locator('.notice')).toHaveCount(0);

  const playhead = page.locator('.head-overlay .play-head-line');
  await page.getByRole('button', { name: '再生' }).click();
  await expect(page.getByRole('button', { name: '停止' })).toBeVisible();
  const beforeStall = await playhead.getAttribute('x1');

  await page.evaluate(() => {
    const until = performance.now() + 700;
    while (performance.now() < until) {
      // メインスレッドの停滞を再現する。
    }
  });

  await expect(page.getByRole('button', { name: '停止' })).toBeVisible();
  await expect(page.locator('.notice')).toHaveCount(0);
  await expect
    .poll(() => playhead.getAttribute('x1'), { timeout: 1_000 })
    .not.toBe(beforeStall);
  const afterStall = await playhead.getAttribute('x1');
  await expect
    .poll(() => playhead.getAttribute('x1'), { timeout: 1_000 })
    .not.toBe(afterStall);
  await page.getByRole('button', { name: '停止' }).click();
  await expect(page.getByRole('button', { name: '再生' })).toBeVisible();
});

test('shows preview glow, keeps audition separate, and seeks to active notes', async ({
  page,
}) => {
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await page.addInitScript(() => {
    const contexts: AudioContext[] = [];
    const NativeAudioContext = window.AudioContext;
    window.AudioContext = class extends NativeAudioContext {
      constructor(options?: AudioContextOptions) {
        super(options);
        contexts.push(this);
      }
    };
    Object.defineProperty(window, '__auditionAudioContexts', {
      value: contexts,
    });
  });
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();

  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="0"]',
  );
  const keyPoint = await centerOf(key);
  await page.mouse.move(keyPoint.x, keyPoint.y);
  await page.mouse.down();
  await expect(
    page.locator(
      '[data-testid="keyboard-area"] [data-band-step="0"][data-glow="preview"]',
    ),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const contexts = (
          window as Window & { __auditionAudioContexts?: AudioContext[] }
        ).__auditionAudioContexts;
        return contexts?.at(-1)?.state ?? null;
      }),
    )
    .toBe('running');
  await page.mouse.up();
  await page.waitForTimeout(350);
  expect(pageErrors).toEqual([]);

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="0"]').boundingBox();
  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (roll === null || row === null || ruler === null)
    throw new Error('シーク位置の座標を取得できません。');
  const notePoint = { x: roll.x + 80, y: row.y + row.height / 2 };
  await page.mouse.click(notePoint.x, notePoint.y);
  await expect(page.locator('.piano-note[data-step="0"]')).toHaveCount(2);

  await page.mouse.click(roll.x + 60, ruler.y + ruler.height / 2);
  await expect(page.locator('.head-status output')).toHaveText('1.1.480');
  const loopButton = page.getByRole('button', { name: 'ループ', exact: true });
  await loopButton.click();
  await expect(loopButton).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '再生' }).click();
  const stopButton = page.getByRole('button', { name: '停止' });
  await expect(stopButton).toBeVisible();
  await expect(page.locator('.piano-note--active[data-step="0"]')).toHaveCount(
    1,
  );
  await stopButton.click();
});
