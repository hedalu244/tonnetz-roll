import { expect, test } from '@playwright/test';
import { centerOf } from './layout-geometry';
import { restoreVelocityLane } from './areas';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';
import {
  installSavedSettings,
  expectSavedSettingsAccepted,
} from './saved-settings';
import {
  createDefaultAppConfig,
  createDefaultMousePreferences,
  createDefaultViewConfig,
} from '../../src/composition/defaults';
import { openFile } from './files';
import { openTrackPanelMenu } from './toolbar';
import { TICKS_PER_FOUR_FOUR_BAR } from './timeline-dialog';

async function timeAxisXAtTick(
  page: import('@playwright/test').Page,
  tick: number,
): Promise<number> {
  const bars = await page.locator('.time-axis-bar').evaluateAll((elements) =>
    elements
      .map((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.x + bounds.width / 2;
      })
      .sort((left, right) => left - right),
  );
  const first = bars[0];
  const second = bars[1];
  if (first === undefined || second === undefined)
    throw new Error('小節線からtickの座標を求められません。');
  return first + ((second - first) * tick) / TICKS_PER_FOUR_FOUR_BAR;
}

function noteEditMidi(): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Melody'),
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.noteOff(960, 0, 60),
      ),
      smfTrack(
        smfEvent.trackName(0, 'Harmony'),
        smfEvent.noteOn(0, 1, 64, 88),
        smfEvent.noteOff(960, 1, 64),
      ),
    ],
    { format: 1, ppq: 480 },
  );
}

function noteOverlapMidi(): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Overlap'),
        smfEvent.tempo(0, 500000),
        smfEvent.meter(0, 4, 4),
        smfEvent.noteOn(1920, 0, 60, 96),
        smfEvent.noteOff(1920, 0, 60),
      ),
    ],
    { format: 0, ppq: 480 },
  );
}

async function beginEarlierOverlapInput(
  page: import('@playwright/test').Page,
  truncateEarlier = true,
): Promise<
  Readonly<{
    existing: NonNullable<
      Awaited<ReturnType<import('@playwright/test').Locator['boundingBox']>>
    >;
    startX: number;
    y: number;
  }>
> {
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const existingLocator = page.locator(
    '.piano-note[data-step="0"] .piano-note-shape',
  );
  const existing = await existingLocator.boundingBox();
  if (roll === null || existing === null)
    throw new Error('重なりを作るノートの座標を取得できません。');
  const startX = existing.x - 12;
  if (startX <= roll.x + 4)
    throw new Error('既存ノートの前に入力できる余白がありません。');
  const y = existing.y + existing.height / 2;
  await page.mouse.move(startX, y);
  await page.mouse.down();
  await page.mouse.move(existing.x + 40, y, { steps: 4 });
  await expect(page.locator('.piano-preview-shape')).toHaveCount(1);
  const preview = await page.locator('.piano-preview-shape').boundingBox();
  if (preview === null) throw new Error('入力プレビューがありません。');
  if (truncateEarlier)
    expect(preview.x + preview.width).toBeCloseTo(existing.x, 0);
  else expect(preview.x + preview.width).toBeGreaterThan(existing.x);
  return { existing, startX, y };
}

test('quantizes a selected note with Q and splits it at the edit head', async ({
  page,
}) => {
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの座標を取得できません。');

  const start = { x: roll.x + 67, y: row.y + row.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(start.x + 60, start.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');

  const note = page.locator('.piano-note-shape').first();
  const before = await note.boundingBox();
  if (before === null) throw new Error('ノートを作成できませんでした。');
  await page.keyboard.press('q');
  const quantized = await note.boundingBox();
  if (quantized === null)
    throw new Error('クォンタイズ後のノートがありません。');
  expect(quantized.x).toBeLessThan(before.x);
  expect(quantized.width).toBeCloseTo(before.width, 0);

  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Control+e');
  await expect(page.locator('.piano-note')).toHaveCount(2);
});

test('previews and commits overlap correction, cancellation, rear overlap, undo and redo', async ({
  page,
}) => {
  const appConfig = createDefaultAppConfig();
  const mouse = createDefaultMousePreferences();
  await installSavedSettings(page, {
    preferences: appConfig.preferences,
    mouse: {
      ...mouse,
      editing: { ...mouse.editing, overlap: 'truncate-earlier' },
    },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  await openFile(page, 'note-overlap.mid', noteOverlapMidi());
  const note = page.locator('.piano-note[data-step="0"]');
  await expect(note).toHaveCount(1);

  await beginEarlierOverlapInput(page);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(note).toHaveCount(1);
  await expect(page.locator('.piano-preview-shape')).toHaveCount(0);

  const { existing } = await beginEarlierOverlapInput(page);
  await page.mouse.up();
  await expect(note).toHaveCount(2);
  const shapes = note.locator('.piano-note-shape');
  expect(await shapes.count()).toBe(2);
  const svg = await page.locator('.editor-svg').boundingBox();
  if (svg === null) throw new Error('編集面の座標を取得できません。');
  const existingLocalX = existing.x - svg.x;
  const geometry = await shapes.evaluateAll((items) =>
    items.map((item) => ({
      x: Number(item.getAttribute('x')),
      width: Number(item.getAttribute('width')),
    })),
  );
  const earlier = geometry.find((item) => item.x < existingLocalX);
  expect(earlier).toBeDefined();
  expect(earlier!.x + earlier!.width).toBeCloseTo(existingLocalX, 0);
  await page.keyboard.press('Control+z');
  await expect(note).toHaveCount(1);
  await page.keyboard.press('Control+Shift+z');
  await expect(note).toHaveCount(2);

  const restoredExisting = await page
    .locator('.piano-note[data-step="0"] .piano-note-shape')
    .evaluateAll(
      (items) =>
        items
          .map((item) => ({
            x: Number(item.getAttribute('x')),
            width: Number(item.getAttribute('width')),
          }))
          .sort((left, right) => left.x - right.x)[1],
    );
  if (restoredExisting === undefined)
    throw new Error('後ろから重ねる対象ノートがありません。');
  const timeAxis = await page.getByTestId('time-axis-area').boundingBox();
  const barsRow = await page
    .locator('[data-testid="time-axis-area"] .time-axis-background')
    .last()
    .boundingBox();
  const keyboardKey = await page
    .locator(
      '[data-testid="keyboard-area"] .keyboard-key-center[data-step="0"]',
    )
    .boundingBox();
  const svgBounds = await page.locator('.editor-svg').boundingBox();
  if (
    timeAxis === null ||
    barsRow === null ||
    keyboardKey === null ||
    svgBounds === null
  )
    throw new Error('後ろから重ねる入力位置を取得できません。');
  const rearStartX =
    svgBounds.x + restoredExisting.x + restoredExisting.width / 2;
  const rulerY = barsRow.y + barsRow.height / 2;
  const reachableRearStartX = Math.min(
    rearStartX,
    timeAxis.x + timeAxis.width - 10,
  );
  await page.mouse.move(timeAxis.x + 16, rulerY);
  await page.mouse.down();
  await page.mouse.move(reachableRearStartX, rulerY, { steps: 4 });
  await page.mouse.up();
  const keyPoint = {
    x: keyboardKey.x + keyboardKey.width / 2,
    y: keyboardKey.y + keyboardKey.height / 2,
  };
  await page.mouse.move(keyPoint.x, keyPoint.y);
  await page.mouse.down();
  await expect(page.locator('.piano-preview-shape')).toHaveCount(2);
  await expect(note).toHaveCount(1);
  await page.mouse.up();
  await expect(note).toHaveCount(3);
  await page.keyboard.press('Control+z');
  await expect(note).toHaveCount(2);
  await page.keyboard.press('Control+Shift+z');
  await expect(note).toHaveCount(3);
});

test('replace-existing removes an overlapped note and keeps the new input', async ({
  page,
}) => {
  const appConfig = createDefaultAppConfig();
  const mouse = createDefaultMousePreferences();
  await installSavedSettings(page, {
    preferences: appConfig.preferences,
    mouse: {
      ...mouse,
      editing: { ...mouse.editing, overlap: 'replace-existing' },
    },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  await openFile(page, 'note-overlap.mid', noteOverlapMidi());
  const note = page.locator('.piano-note[data-step="0"]');
  await expect(note).toHaveCount(1);
  await beginEarlierOverlapInput(page, false);
  await expect(note).toHaveCount(0);
  await expect(page.locator('.piano-preview-shape')).toHaveCount(1);
  await page.mouse.up();
  await expect(note).toHaveCount(1);
  await page.keyboard.press('Control+z');
  await expect(note).toHaveCount(1);
  await page.keyboard.press('Control+Shift+z');
  await expect(note).toHaveCount(1);
});

test('moves, resizes, copies, and deletes piano-roll notes', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの座標を取得できません。');
  const y = row.y + row.height / 2;
  await page.mouse.click(roll.x + 60, y);
  const note = page.locator('.piano-note').first().locator('.piano-note-shape');
  await expect(note).toBeVisible();

  const initial = await note.boundingBox();
  if (initial === null) throw new Error('ノートの座標を取得できません。');
  await page.mouse.move(
    initial.x + initial.width / 2,
    initial.y + initial.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    initial.x + initial.width / 2 + 30,
    initial.y + initial.height / 2,
    { steps: 4 },
  );
  await page.mouse.up();
  const moved = await note.boundingBox();
  if (moved === null) throw new Error('移動後のノートがありません。');
  expect(moved.x - initial.x).toBeCloseTo(30, 0);

  const rightHandleX = moved.x + moved.width - 3;
  await page.mouse.move(rightHandleX, moved.y + moved.height / 2);
  await page.mouse.down();
  await page.mouse.move(rightHandleX + 30, moved.y + moved.height / 2, {
    steps: 4,
  });
  await page.mouse.up();
  const extended = await note.boundingBox();
  if (extended === null)
    throw new Error('右端リサイズ後のノートがありません。');
  expect(extended.width - moved.width).toBeCloseTo(30, 0);

  const leftHandleX = extended.x + 3;
  await page.mouse.move(leftHandleX, extended.y + extended.height / 2);
  await page.mouse.down();
  await page.mouse.move(leftHandleX + 30, extended.y + extended.height / 2, {
    steps: 4,
  });
  await page.mouse.up();
  const shortenedFromStart = await note.boundingBox();
  if (shortenedFromStart === null)
    throw new Error('左端リサイズ後のノートがありません。');
  expect(shortenedFromStart.x - extended.x).toBeCloseTo(30, 0);
  expect(shortenedFromStart.x + shortenedFromStart.width).toBeCloseTo(
    extended.x + extended.width,
    0,
  );

  await page.keyboard.down('Control');
  await page.mouse.move(
    shortenedFromStart.x + shortenedFromStart.width / 2,
    shortenedFromStart.y + shortenedFromStart.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    shortenedFromStart.x + shortenedFromStart.width / 2 + 30,
    shortenedFromStart.y + shortenedFromStart.height / 2,
    { steps: 4 },
  );
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect(page.locator('.piano-note')).toHaveCount(2);

  const duplicate = page
    .locator('.piano-note')
    .last()
    .locator('.piano-note-shape');
  const duplicateBounds = await duplicate.boundingBox();
  if (duplicateBounds === null) throw new Error('複製ノートがありません。');
  await page.mouse.dblclick(
    duplicateBounds.x + duplicateBounds.width / 2,
    duplicateBounds.y + duplicateBounds.height / 2,
  );
  await expect(page.locator('.piano-note')).toHaveCount(1);
});

test('moves the edit head to the nearest grid after moving an off-grid note', async ({
  page,
}) => {
  await page.goto('/');
  const snap = page.getByRole('button', { name: 'スナップ', exact: true });
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await snap.click();
  await expect(snap).toHaveAttribute('aria-pressed', 'false');

  const x = await timeAxisXAtTick(page, 850);
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
  if (row === null) throw new Error('ノート入力先の音高行がありません。');
  await page.mouse.click(x, row.y + row.height / 2);
  const note = page.locator('.piano-note[data-step="-12"]');
  await expect(note).toHaveCount(1);
  const headStatus = page.locator('.head-status output');
  await expect(headStatus).toHaveText('1.1.850');

  await snap.click();
  await expect(snap).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Shift+ArrowRight');
  await expect(headStatus).toHaveText('1.2.240');
});

test('moves a note when dragging its left edge with left resizing disabled', async ({
  page,
}) => {
  const appConfig = createDefaultAppConfig();
  const mouse = createDefaultMousePreferences();
  await installSavedSettings(page, {
    preferences: appConfig.preferences,
    mouse: {
      ...mouse,
      editing: { ...mouse.editing, resizeLeftEnabled: false },
    },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの座標を取得できません。');
  await page.mouse.click(roll.x + 60, row.y + row.height / 2);
  const note = page.locator('.piano-note-shape').first();
  const initial = await note.boundingBox();
  if (initial === null) throw new Error('入力したノートがありません。');
  const point = { x: initial.x + 2, y: initial.y + initial.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 30, point.y, { steps: 4 });
  await page.mouse.up();
  const moved = await note.boundingBox();
  if (moved === null) throw new Error('移動後のノートがありません。');
  expect(moved.x - initial.x).toBeCloseTo(30, 0);
  expect(moved.width).toBeCloseTo(initial.width, 0);
});

test('commits a single-note resize after the dragged right edge crosses the left edge', async ({
  page,
}) => {
  const appConfig = createDefaultAppConfig();
  const mouse = createDefaultMousePreferences();
  await installSavedSettings(page, {
    preferences: appConfig.preferences,
    mouse: {
      ...mouse,
      editing: { ...mouse.editing, singleNoteResizeCrossing: 'reverse' },
    },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの座標を取得できません。');
  await page.mouse.click(roll.x + 60, row.y + row.height / 2);
  const note = page.locator('.piano-note-shape').first();
  const initial = await note.boundingBox();
  if (initial === null) throw new Error('入力したノートがありません。');
  const rightEdge = initial.x + initial.width - 2;
  const y = initial.y + initial.height / 2;
  await page.mouse.move(rightEdge, y);
  await page.mouse.down();
  await page.mouse.move(initial.x - 30, y, { steps: 5 });
  await page.mouse.up();
  await expect(page.locator('.piano-note')).toHaveCount(1);
  const reversed = await note.boundingBox();
  if (reversed === null) throw new Error('反転後のノートがありません。');
  expect(reversed.x).toBeLessThan(initial.x);
});

test('duplicates a note from the right-click menu', async ({ page }) => {
  await page.goto('/');
  await openFile(page, 'note-edit.mid', noteEditMidi());
  const note = page
    .locator('.piano-note[data-step="0"] .piano-note-shape')
    .first();
  const center = await centerOf(note);
  await page.mouse.click(center.x, center.y, { button: 'right' });
  const menu = page.getByRole('menu', { name: '編集メニュー' });
  await expect(menu).toBeVisible();
  await menu.getByRole('menuitem', { name: '複製' }).click();
  await expect(page.locator('.piano-note[data-step="0"]')).toHaveCount(2);
  await expect(menu).toBeHidden();
});

test('keeps a note drag active while the pointer passes the roll edge', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await openFile(page, 'note-edit.mid', noteEditMidi());
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const note = await page
    .locator('.piano-note[data-step="0"] .piano-note-shape')
    .boundingBox();
  const scrollbar = page.getByRole('scrollbar', { name: '時間のスクロール' });
  if (roll === null || note === null)
    throw new Error('ドラッグするノートの座標を取得できません。');
  const initialScroll = Number(await scrollbar.getAttribute('aria-valuenow'));
  const point = {
    x: note.x + note.width / 2,
    y: note.y + note.height / 2,
  };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(roll.x + roll.width - 2, point.y, { steps: 8 });
  await expect
    .poll(async () => Number(await scrollbar.getAttribute('aria-valuenow')))
    .toBeGreaterThan(initialScroll);
  await page.mouse.move(roll.x + roll.width + 6, point.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.press('Control+z');
  const scrollbarBounds = await scrollbar.boundingBox();
  if (scrollbarBounds === null)
    throw new Error('時間スクロールバーの座標を取得できません。');
  await page.mouse.click(scrollbarBounds.x + 8, scrollbarBounds.y + 1);
  await expect
    .poll(async () => Number(await scrollbar.getAttribute('aria-valuenow')))
    .toBe(0);
  await expect(page.locator('.piano-note[data-step="0"]')).toHaveCount(1);
});

test('edits notes with shortcuts, copies and duplicates, and confirms source-track unlock', async ({
  page,
}) => {
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの座標を取得できません。');
  await page.mouse.click(roll.x + 60, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  const original = await page.locator('.piano-note').first().boundingBox();
  if (original === null) throw new Error('入力したノートがありません。');

  await page.keyboard.press('ArrowUp');
  await expect(page.locator('.piano-note[data-step="-11"]')).toHaveCount(1);
  await page.keyboard.press('Shift+ArrowLeft');
  const moved = await page
    .locator('.piano-note[data-step="-11"]')
    .boundingBox();
  if (moved === null) throw new Error('移動後のノートがありません。');
  expect(moved.x).toBeCloseTo(original.x - 30, 0);
  await page.getByRole('button', { name: '曲の末尾へ' }).click();
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await page.keyboard.press('Control+d');
  await expect(page.locator('.piano-note')).toHaveCount(3);

  await page.goto('/');
  await openFile(page, 'note-edit.mid', noteEditMidi());
  await expect(page.locator('.piano-note[data-step="4"]')).toHaveCount(1);
  const harmonyLock = page.getByRole('button', { name: 'Harmony をロック' });
  await harmonyLock.click();
  await page.locator('.piano-note[data-step="4"]').click();
  await expect(page.locator('.piano-note[data-step="4"]')).toHaveAttribute(
    'data-selected',
    'true',
  );
  await page.keyboard.press('Control+c');
  await page.getByRole('button', { name: 'Melody', exact: true }).click();
  await harmonyLock.click();
  await page.getByRole('button', { name: 'Harmony を表示' }).click();
  await openTrackPanelMenu(page);
  const pasteToSource = page.getByRole('button', {
    name: 'コピー元のトラックに貼り付け',
  });
  await pasteToSource.click();
  await openTrackPanelMenu(page);
  await expect(pasteToSource).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '曲の末尾へ' }).click();

  await page.keyboard.press('Control+v');
  const dialog = page.getByRole('dialog', {
    name: 'ロックを解除して貼り付けますか？',
  });
  await expect(dialog).toBeVisible();
  await expect(dialog).toContainText('Harmony');
  await dialog.getByRole('button', { name: 'いいえ' }).click();
  await expect(dialog).toBeHidden();
  await page.keyboard.press('Control+v');
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.keyboard.press('Control+v');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'はい' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.piano-note')).toHaveCount(3);
  await expect(harmonyLock).toHaveAttribute('aria-pressed', 'false');
  await expect(
    page.getByRole('button', { name: 'Harmony を表示' }),
  ).toHaveAttribute('aria-pressed', 'true');
});
test('edits velocity by dragging a stem and with Ctrl+ArrowUp', async ({
  page,
}) => {
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの座標を取得できません。');
  await page.mouse.click(roll.x + 60, row.y + row.height / 2);

  await restoreVelocityLane(page);
  const lane = await page.getByTestId('velocity-lane-area').boundingBox();
  const stem = page.getByTestId('velocity-stem').first();
  if (lane === null) throw new Error('ベロシティレーンがありません。');
  await expect(stem).toHaveAttribute('data-velocity', '96');
  const cap = stem.locator('.velocity-stem-cap');
  const capBounds = await cap.boundingBox();
  if (capBounds === null) throw new Error('ベロシティの先端がありません。');
  const x = capBounds.x + capBounds.width / 2;
  const y = capBounds.y + capBounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, lane.y + lane.height + 20, { steps: 4 });
  await page.mouse.up();
  await expect(stem).toHaveAttribute('data-velocity', '1');

  await page.keyboard.press('Control+ArrowUp');
  await expect(stem).toHaveAttribute('data-velocity', '11');
});

test('edits velocity for a note outside the visible pitch rows', async ({
  page,
}) => {
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの座標を取得できません。');
  await page.mouse.click(roll.x + 60, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(1);

  await restoreVelocityLane(page);
  const stem = page.getByTestId('velocity-stem').first();
  await expect(page.getByTestId('velocity-stem')).toHaveCount(1);
  await expect(stem).toHaveAttribute('data-velocity', '96');

  const pitchScrollbar = page.getByRole('scrollbar', {
    name: '音高のスクロール',
  });
  const scrollbarBounds = await pitchScrollbar.boundingBox();
  const initialScrollValue = await pitchScrollbar.getAttribute('aria-valuenow');
  if (scrollbarBounds === null || initialScrollValue === null)
    throw new Error('音高スクロールバーの座標を取得できません。');
  const initialScroll = Number(initialScrollValue);
  await page.mouse.click(
    scrollbarBounds.x + scrollbarBounds.width / 2,
    scrollbarBounds.y + scrollbarBounds.height - 1,
  );
  await expect
    .poll(async () =>
      Number(await pitchScrollbar.getAttribute('aria-valuenow')),
    )
    .toBeGreaterThan(initialScroll);
  await expect(page.locator('.piano-note')).toHaveCount(0);
  await expect(page.getByTestId('velocity-stem')).toHaveCount(1);

  const lane = await page.getByTestId('velocity-lane-area').boundingBox();
  const cap = stem.locator('.velocity-stem-cap');
  const capBounds = await cap.boundingBox();
  if (lane === null || capBounds === null)
    throw new Error('非表示ノートのベロシティ座標を取得できません。');
  const x = capBounds.x + capBounds.width / 2;
  const y = capBounds.y + capBounds.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x, lane.y + lane.height * 0.75, { steps: 4 });
  await page.mouse.up();
  await expect(stem).not.toHaveAttribute('data-velocity', '96');

  await page.keyboard.press('Control+z');
  await expect(stem).toHaveAttribute('data-velocity', '96');
});

test('draws a velocity curve across stems and masks it to selected notes', async ({
  page,
}) => {
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-step="-12"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールの座標を取得できません。');
  for (const offset of [70, 180, 290])
    await page.mouse.click(roll.x + offset, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(page.locator('.piano-note[data-selected="true"]')).toHaveCount(
    0,
  );

  await restoreVelocityLane(page);
  const velocityLaneTopMarginPx =
    createDefaultViewConfig().velocityLaneTopMarginPx;

  async function drawCurve() {
    const lane = await page
      .locator('[data-testid="velocity-lane-area"] .velocity-lane-background')
      .boundingBox();
    const stems = page.getByTestId('velocity-stem');
    await expect(stems).toHaveCount(3);
    const first = await stems
      .nth(0)
      .locator('.velocity-stem-cap')
      .boundingBox();
    const last = await stems.nth(2).locator('.velocity-stem-cap').boundingBox();
    if (lane === null || first === null || last === null)
      throw new Error('ベロシティレーンの座標を取得できません。');
    const valueAreaY = lane.y + velocityLaneTopMarginPx;
    const valueAreaHeight = lane.height - velocityLaneTopMarginPx;
    const y = valueAreaY + valueAreaHeight * 0.9;
    await page.mouse.move(first.x + first.width / 2 - 10, y);
    await page.mouse.down();
    await page.mouse.move(last.x + last.width / 2 + 10, y, { steps: 6 });
    await page.mouse.up();
    return { stems };
  }

  const firstDraw = await drawCurve();
  for (let index = 0; index < 3; index += 1) {
    const velocity = Number(
      await firstDraw.stems.nth(index).getAttribute('data-velocity'),
    );
    expect(velocity).toBeLessThan(96);
    expect(velocity).toBeGreaterThanOrEqual(12);
    expect(velocity).toBeLessThanOrEqual(13);
  }

  await page.keyboard.press('Control+z');
  for (const stem of await page.getByTestId('velocity-stem').all())
    await expect(stem).toHaveAttribute('data-velocity', '96');

  const middleNote = page
    .locator('.piano-note')
    .nth(1)
    .locator('.piano-note-shape');
  await middleNote.click();
  await expect(page.locator('.piano-note').nth(1)).toHaveAttribute(
    'data-selected',
    'true',
  );
  const selectedDraw = await drawCurve();
  await expect(selectedDraw.stems.nth(0)).toHaveAttribute(
    'data-velocity',
    '96',
  );
  const middleVelocity = Number(
    await selectedDraw.stems.nth(1).getAttribute('data-velocity'),
  );
  expect(middleVelocity).toBeLessThan(96);
  expect(middleVelocity).toBeGreaterThanOrEqual(12);
  expect(middleVelocity).toBeLessThanOrEqual(13);
  await expect(selectedDraw.stems.nth(2)).toHaveAttribute(
    'data-velocity',
    '96',
  );
});
