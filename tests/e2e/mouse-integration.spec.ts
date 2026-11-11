import { expect, test, type Locator, type Page } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import type { MousePreferences } from '../../src/application/config';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';
import {
  expectSavedMousePreferencesAccepted,
  installSavedMousePreferences,
} from './mouse-preferences';

async function captureKeys(
  page: Page,
  dialog: Locator,
  keys: readonly string[],
): Promise<void> {
  await dialog.getByRole('group', { name: '入力を取る' }).focus();
  for (const key of keys) await page.keyboard.down(key);
  for (const key of [...keys].reverse()) await page.keyboard.up(key);
}

async function openMidi(
  page: Page,
  name: string,
  bytes: Uint8Array,
): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      value: undefined,
      configurable: true,
    });
  });
  await page.getByText('ファイル', { exact: true }).click();
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'MIDI読み込み' }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name,
    mimeType: 'audio/midi',
    buffer: Buffer.from(bytes),
  });
}

function overlapMidi(): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Overlap'),
        smfEvent.tempo(0, 500000),
        smfEvent.meter(0, 4, 4),
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.noteOff(960, 0, 60),
        smfEvent.noteOn(960, 0, 60, 100),
        smfEvent.noteOff(960, 0, 60),
      ),
      smfTrack(
        smfEvent.trackName(0, 'Unrelated'),
        smfEvent.noteOn(0, 1, 64, 88),
        smfEvent.noteOff(2880, 1, 64),
      ),
    ],
    { format: 1, ppq: 480 },
  );
}

async function readNoteStates(page: Page) {
  return page.locator('.piano-note').evaluateAll((notes) =>
    notes
      .map((note) => {
        const shape = note.querySelector('.piano-note-shape');
        return {
          id: note.getAttribute('data-note-id'),
          midi: note.getAttribute('data-midi'),
          x: shape?.getAttribute('x') ?? null,
          width: shape?.getAttribute('width') ?? null,
        };
      })
      .sort((left, right) => String(left.id).localeCompare(String(right.id))),
  );
}

async function emptyRollPoint(
  page: Page,
): Promise<Readonly<{ x: number; y: number }>> {
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('ピアノロールの位置を取得できません。');
  const noteBoxes = await page
    .locator('.piano-note-shape')
    .evaluateAll((notes) =>
      notes.map((note) => {
        const bounds = note.getBoundingClientRect();
        return {
          left: bounds.left,
          right: bounds.right,
          top: bounds.top,
          bottom: bounds.bottom,
        };
      }),
    );
  const x = roll.x + roll.width * 0.82;
  const centerY = roll.y + roll.height / 2;
  for (let offset = 0; offset < roll.height / 2 - 8; offset += 12) {
    for (const y of [centerY + offset, centerY - offset]) {
      if (
        !noteBoxes.some(
          (bounds) =>
            x >= bounds.left &&
            x <= bounds.right &&
            y >= bounds.top &&
            y <= bounds.bottom,
        )
      )
        return { x, y };
    }
  }
  throw new Error('空いているピアノロールの位置が見つかりません。');
}

async function drawCanvasNote(page: Page): Promise<void> {
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('ノートを入力する位置を取得できません。');
  const start = { x: roll.x + 64, y: row.y + row.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down({ button: 'left' });
  await page.mouse.move(start.x + 80, start.y, { steps: 5 });
  await page.mouse.up({ button: 'left' });
  await expect(
    page.locator('.piano-note[data-midi="48"] .piano-note-shape'),
  ).toHaveCount(1);
}

async function visibleGridPoints(page: Page): Promise<readonly number[]> {
  const grid = await page
    .locator('.roll-grid-line--grid')
    .evaluateAll((lines) =>
      lines
        .map((line) => line.getBoundingClientRect().left)
        .sort((left, right) => left - right),
    );
  const points = grid.length
    ? grid
    : await page
        .locator('.roll-grid-line--beat')
        .evaluateAll((lines) =>
          lines
            .map((line) => line.getBoundingClientRect().left)
            .sort((left, right) => left - right),
        );
  return points.filter(
    (point, index) => index === 0 || point - points[index - 1]! > 1,
  );
}

async function snapGridStep(page: Page): Promise<number> {
  const beatPoints = await page
    .locator('.roll-grid-line--beat')
    .evaluateAll((lines) =>
      lines
        .map((line) => line.getBoundingClientRect().left)
        .sort((left, right) => left - right),
    );
  const uniqueBeatPoints = beatPoints.filter(
    (point, index) => index === 0 || point - beatPoints[index - 1]! > 1,
  );
  const beatStep = Math.min(
    ...uniqueBeatPoints
      .slice(1)
      .map((point, index) => point - uniqueBeatPoints[index]!),
  );
  if (Number.isFinite(beatStep))
    return (
      beatStep * Number(await page.getByLabel('スナップ間隔').inputValue())
    );
  const gridPoints = await visibleGridPoints(page);
  const gridStep = Math.min(
    ...gridPoints.slice(1).map((point, index) => point - gridPoints[index]!),
  );
  if (Number.isFinite(gridStep)) return gridStep;
  throw new Error('スナップ間隔の位置を取得できません。');
}

async function drawNoteAtGrid(
  page: Page,
  startX: number,
  rowY: number,
  width: number,
  modifiers: readonly ('Alt' | 'Shift')[],
): Promise<void> {
  await page.mouse.move(startX, rowY);
  for (const modifier of modifiers) await page.keyboard.down(modifier);
  await page.mouse.down({ button: 'left' });
  await page.mouse.move(startX + width, rowY, { steps: 5 });
  await page.mouse.up({ button: 'left' });
  for (const modifier of [...modifiers].reverse())
    await page.keyboard.up(modifier);
}

async function startOverlapMove(page: Page) {
  const notes = page.locator('.piano-note[data-midi="60"] .piano-note-shape');
  const source = await notes.nth(0).boundingBox();
  const later = await notes.nth(1).boundingBox();
  const sourceId = await page
    .locator('.piano-note[data-midi="60"]')
    .nth(0)
    .getAttribute('data-note-id');
  const laterId = await page
    .locator('.piano-note[data-midi="60"]')
    .nth(1)
    .getAttribute('data-note-id');
  if (source === null || later === null)
    throw new Error('重なりを作るノートの位置を取得できません。');

  const start = {
    x: source.x + source.width / 2,
    y: source.y + source.height / 2,
  };
  const end = {
    x: later.x,
    y: start.y,
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await expect(page.locator('.piano-preview-shape')).toHaveCount(1);
  return { source, later, sourceId, laterId, start, end };
}

test('applies mouse dialog settings to editing and keeps them after reload', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  const candidate = page.getByRole('dialog', { name: '操作を追加' });
  await candidate.getByLabel('操作').selectOption({ label: 'パン（時間）' });
  await candidate.getByLabel('ボタン').selectOption('left');
  await candidate.getByRole('checkbox', { name: 'ピアノロールの空白' }).check();
  await captureKeys(page, candidate, ['Alt']);
  await expect(
    candidate.getByRole('button', { name: '追加', exact: true }),
  ).toBeEnabled();
  await candidate.getByRole('button', { name: '追加', exact: true }).click();

  await dialog.getByRole('tab', { name: '編集動作' }).click();
  await dialog
    .getByLabel('重なりの補正', { exact: true })
    .selectOption('truncate-earlier');
  await dialog
    .getByLabel('クリックの長さ', { exact: true })
    .selectOption('remember');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expectSavedMousePreferencesAccepted(page);

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const svg = await page.locator('.editor-svg').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  if (roll === null || svg === null || row === null)
    throw new Error('ノート入力の位置を取得できません。');
  const gridXs = await page
    .locator('.roll-grid-line--grid')
    .evaluateAll((lines) =>
      lines
        .map((line) => Number(line.getAttribute('x1')))
        .filter(Number.isFinite)
        .sort((left, right) => left - right),
    );
  const firstIndex = gridXs.findIndex((x) => x >= roll.x - svg.x + 64);
  const firstGrid = gridXs[firstIndex];
  const nextGrid = gridXs[firstIndex + 1];
  if (firstGrid === undefined || nextGrid === undefined)
    throw new Error('ノート入力に使うグリッドを取得できません。');
  const gridWidth = nextGrid - firstGrid;
  const firstStartX = svg.x + firstGrid + 1;
  const y = row.y + row.height / 2;

  await page.mouse.move(firstStartX, y);
  await page.mouse.down();
  await page.mouse.move(firstStartX + gridWidth * 4 + 2, y, { steps: 5 });
  await page.mouse.up();
  const firstNote = page.locator(
    '.piano-note[data-midi="60"] .piano-note-shape',
  );
  await expect(firstNote).toHaveCount(1);
  const first = await firstNote.boundingBox();
  if (first === null) throw new Error('最初のノートの位置を取得できません。');
  expect(first.width).toBeGreaterThan(gridWidth * 3);

  await page.mouse.click(first.x - gridWidth * 2 + 1, y);
  const shapes = page.locator('.piano-note[data-midi="60"] .piano-note-shape');
  await expect(shapes).toHaveCount(2);
  const geometry = await shapes.evaluateAll((items) =>
    items
      .map((item) => ({
        x: Number(item.getAttribute('x')),
        width: Number(item.getAttribute('width')),
      }))
      .sort((left, right) => left.x - right.x),
  );
  const earlier = geometry[0];
  const later = geometry[1];
  if (earlier === undefined || later === undefined)
    throw new Error('重なり補正後のノートを取得できません。');
  expect(earlier.width).toBeCloseTo(gridWidth * 2, 0);
  expect(earlier.x + earlier.width).toBeCloseTo(later.x, 0);

  await page.reload();
  await expectSavedMousePreferencesAccepted(page);
  await page.getByTestId('mouse-settings-open').click();
  const restored = page.getByRole('dialog', { name: 'マウス操作' });
  await restored.getByRole('tab', { name: '編集動作' }).click();
  await expect(
    restored.getByLabel('クリックの長さ', { exact: true }),
  ).toHaveValue('remember');
  await expect(
    restored.getByLabel('重なりの補正', { exact: true }),
  ).toHaveValue('truncate-earlier');
  await restored.getByRole('button', { name: '閉じる' }).click();

  const panRoll = await page.getByTestId('piano-roll-area').boundingBox();
  const panRow = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  const timeScrollbar = page.getByRole('scrollbar', {
    name: '時間のスクロール',
  });
  if (panRoll === null || panRow === null)
    throw new Error('時間パンの位置を取得できません。');
  const beforePan = Number(await timeScrollbar.getAttribute('aria-valuenow'));
  const panStart = {
    x: panRoll.x + panRoll.width * 0.7,
    y: panRow.y + panRow.height / 2,
  };
  await page.mouse.move(panStart.x, panStart.y);
  await page.keyboard.down('Alt');
  await page.mouse.down();
  await page.mouse.move(panStart.x - 80, panStart.y, { steps: 4 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  await expect
    .poll(async () => Number(await timeScrollbar.getAttribute('aria-valuenow')))
    .not.toBe(beforePan);
});

test('edits selection onto the keyboard after resolving its click conflict', async ({
  page,
}) => {
  await page.goto('/');
  await openMidi(page, 'keyboard-selection.mid', overlapMidi());
  await expect(page.locator('.piano-note[data-midi="60"]')).toHaveCount(2);
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const initial = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  await dialog
    .getByRole('button', { name: '選択（置換）の左クリックを編集' })
    .click();
  let editor = page.getByRole('dialog', { name: '選択（置換）' });
  await expect(
    editor.getByRole('checkbox', { name: '鍵盤' }),
  ).not.toBeChecked();
  await editor.getByRole('checkbox', { name: '鍵盤' }).check();
  const change = editor.getByRole('button', { name: '変更', exact: true });
  await expect(
    editor.getByLabel('ノート入力の左クリックから鍵盤を外す'),
  ).toBeVisible();
  await expect(change).toBeDisabled();
  await editor.getByRole('button', { name: 'キャンセル' }).click();
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toBe(initial);

  await dialog
    .getByRole('button', { name: '選択（置換）の左クリックを編集' })
    .click();
  editor = page.getByRole('dialog', { name: '選択（置換）' });
  await editor.getByRole('checkbox', { name: '鍵盤' }).check();
  await editor.getByLabel('ノート入力の左クリックから鍵盤を外す').check();
  await expect(
    editor.getByRole('button', { name: '変更', exact: true }),
  ).toBeEnabled();
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      const selection = saved?.mouse?.bindings.find(
        (binding: {
          action: { kind: string };
          trigger: { kind: string; button?: string };
          modifiers: readonly string[];
          contexts: readonly string[];
        }) =>
          binding.action.kind === 'select' &&
          binding.trigger.kind === 'click' &&
          binding.trigger.button === 'left' &&
          binding.modifiers.length === 0,
      );
      const noteInput = saved?.mouse?.bindings.find(
        (binding: {
          action: { kind: string };
          trigger: { kind: string; button?: string };
          modifiers: readonly string[];
          contexts: readonly string[];
        }) =>
          binding.action.kind === 'input-note' &&
          binding.trigger.kind === 'click' &&
          binding.trigger.button === 'left' &&
          binding.modifiers.length === 0,
      );
      return {
        selection: selection?.contexts,
        noteInput: noteInput?.contexts,
      };
    })
    .toEqual({
      selection: ['note-body', 'note-left-edge', 'note-right-edge', 'keyboard'],
      noteInput: ['roll-empty', 'tonnetz-node'],
    });

  await dialog.getByRole('button', { name: '閉じる' }).click();
  const key = page.locator('.keyboard-key-center[data-midi="60"]');
  const bounds = await key.boundingBox();
  if (bounds === null) throw new Error('C4鍵盤の位置を取得できません。');
  await page.mouse.click(
    bounds.x + bounds.width / 2,
    bounds.y + bounds.height / 2,
  );
  await expect(
    page.locator('.piano-note[data-midi="60"][data-selected="true"]'),
  ).toHaveCount(2);
  await expect(page.locator('.piano-note')).toHaveCount(3);
});

test('moves the view and zoom by the edited places with real drag gestures', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  let dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const panRows = dialog
    .getByRole('table', { name: '編集面の開始割当' })
    .locator('tbody')
    .filter({ has: page.getByText('パン（時間と音高）', { exact: true }) })
    .locator('tr')
    .filter({ hasText: '中ドラッグ' });
  await panRows
    .getByRole('button', { name: 'パン（時間と音高）の中ドラッグを編集' })
    .click();
  let editor = page.getByRole('dialog', { name: 'パン（時間と音高）' });
  await captureKeys(page, editor, ['Shift']);
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings.find(
        (binding: {
          action: { kind: string; axis?: string };
          trigger: { kind: string; button?: string };
        }) =>
          binding.action.kind === 'pan' &&
          binding.action.axis === 'both' &&
          binding.trigger.kind === 'drag' &&
          binding.trigger.button === 'middle',
      )?.modifiers;
    })
    .toEqual(['shift']);

  await page.reload();
  await expectSavedMousePreferencesAccepted(page);
  await drawCanvasNote(page);
  const noteShapes = page.locator('.piano-note-shape');
  const timeScroll = page.getByRole('scrollbar', { name: '時間のスクロール' });
  const pitchScroll = page.getByRole('scrollbar', { name: '音高のスクロール' });
  await expect
    .poll(
      async () =>
        Number(await timeScroll.getAttribute('aria-valuemax')) -
        Number(await timeScroll.getAttribute('aria-valuemin')),
    )
    .toBeGreaterThan(0);
  await expect
    .poll(
      async () =>
        Number(await pitchScroll.getAttribute('aria-valuemax')) -
        Number(await pitchScroll.getAttribute('aria-valuemin')),
    )
    .toBeGreaterThan(0);
  const viewport = async () => ({
    time: Number(await timeScroll.getAttribute('aria-valuenow')),
    timeMin: Number(await timeScroll.getAttribute('aria-valuemin')),
    timeMax: Number(await timeScroll.getAttribute('aria-valuemax')),
    pitch: Number(await pitchScroll.getAttribute('aria-valuenow')),
    pitchMin: Number(await pitchScroll.getAttribute('aria-valuemin')),
    pitchMax: Number(await pitchScroll.getAttribute('aria-valuemax')),
  });
  const emptyPoint = await emptyRollPoint(page);
  const drag = async (
    start: Readonly<{ x: number; y: number }>,
    button: 'middle',
    withShift: boolean,
    deltaX: number,
    deltaY: number,
  ) => {
    await page.mouse.move(start.x, start.y);
    if (withShift) await page.keyboard.down('Shift');
    await page.mouse.down({ button });
    await page.mouse.move(start.x + deltaX, start.y + deltaY, { steps: 5 });
    await page.mouse.up({ button });
    if (withShift) await page.keyboard.up('Shift');
  };
  const initialViewport = await viewport();
  const timeDirection =
    initialViewport.time <=
    (initialViewport.timeMin + initialViewport.timeMax) / 2
      ? -1
      : 1;
  const pitchDirection =
    initialViewport.pitch <=
    (initialViewport.pitchMin + initialViewport.pitchMax) / 2
      ? -1
      : 1;
  await drag(
    emptyPoint,
    'middle',
    true,
    70 * timeDirection,
    36 * pitchDirection,
  );
  await expect
    .poll(async () => {
      const next = await viewport();
      return {
        timeMoved: next.time !== initialViewport.time,
        pitchMoved: next.pitch !== initialViewport.pitch,
      };
    })
    .toEqual({ timeMoved: true, pitchMoved: true });

  const beforeUnmodifiedDrag = await viewport();
  await drag(
    emptyPoint,
    'middle',
    false,
    55 * timeDirection,
    30 * pitchDirection,
  );
  await expect.poll(viewport).toEqual(beforeUnmodifiedDrag);

  const noteWithPan = noteShapes.first();
  await expect(noteWithPan).toBeVisible();
  const noteBoxBeforePan = await noteWithPan.boundingBox();
  if (noteBoxBeforePan === null)
    throw new Error('パン確認用のノート位置を取得できません。');
  const beforeNotePan = await viewport();
  await drag(
    {
      x: noteBoxBeforePan.x + noteBoxBeforePan.width / 2,
      y: noteBoxBeforePan.y + noteBoxBeforePan.height / 2,
    },
    'middle',
    true,
    65 * timeDirection,
    28 * pitchDirection,
  );
  await expect
    .poll(async () => {
      const next = await viewport();
      return {
        timeMoved: next.time !== beforeNotePan.time,
        pitchMoved: next.pitch !== beforeNotePan.pitch,
      };
    })
    .toEqual({ timeMoved: true, pitchMoved: true });

  await page.getByTestId('mouse-settings-open').click();
  dialog = page.getByRole('dialog', { name: 'マウス操作' });
  const shiftedPanRows = dialog
    .getByRole('table', { name: '編集面の開始割当' })
    .locator('tbody')
    .filter({ has: page.getByText('パン（時間と音高）', { exact: true }) })
    .locator('tr')
    .filter({ hasText: 'Shift+中ドラッグ' });
  await shiftedPanRows
    .getByRole('button', { name: 'パン（時間と音高）のShift+中ドラッグを編集' })
    .click();
  editor = page.getByRole('dialog', { name: 'パン（時間と音高）' });
  await editor.getByRole('checkbox', { name: 'ノート本体' }).uncheck();
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings.find(
        (binding: {
          action: { kind: string; axis?: string };
          trigger: { kind: string; button?: string };
          contexts: readonly string[];
        }) =>
          binding.action.kind === 'pan' &&
          binding.action.axis === 'both' &&
          binding.trigger.kind === 'drag' &&
          binding.trigger.button === 'middle',
      )?.contexts;
    })
    .toEqual(['roll-empty', 'note-left-edge', 'note-right-edge']);

  await page.reload();
  await expectSavedMousePreferencesAccepted(page);
  await drawCanvasNote(page);

  const noteShape = noteShapes.first();
  await expect(noteShape).toBeVisible();
  const noteBox = await noteShape.boundingBox();
  if (noteBox === null) throw new Error('ノート本体の位置を取得できません。');
  const beforeNoteDrag = await viewport();
  await drag(
    { x: noteBox.x + noteBox.width / 2, y: noteBox.y + noteBox.height / 2 },
    'middle',
    true,
    65,
    -28,
  );
  await expect.poll(viewport).toEqual(beforeNoteDrag);
  const beforeEmptyPan = await viewport();
  await drag(
    await emptyRollPoint(page),
    'middle',
    true,
    55 *
      (beforeEmptyPan.time <=
      (beforeEmptyPan.timeMin + beforeEmptyPan.timeMax) / 2
        ? -1
        : 1),
    24 *
      (beforeEmptyPan.pitch <=
      (beforeEmptyPan.pitchMin + beforeEmptyPan.pitchMax) / 2
        ? -1
        : 1),
  );
  await expect
    .poll(async () => (await viewport()).time)
    .not.toBe(beforeNoteDrag.time);

  await page.getByTestId('mouse-settings-open').click();
  dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('button', { name: '開始割当に操作を追加' }).click();
  editor = page.getByRole('dialog', { name: '操作を追加' });
  await editor.getByLabel('操作').selectOption({ label: 'ズーム（時間）' });
  await editor.getByLabel('入力の種類').selectOption('drag');
  await editor.getByLabel('ボタン').selectOption('middle');
  await captureKeys(page, editor, ['Shift']);
  await editor.getByRole('checkbox', { name: 'ノート本体' }).check();
  await editor.getByRole('button', { name: '追加', exact: true }).click();
  await expect
    .poll(async () => {
      const saved = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return saved?.mouse?.bindings.some(
        (binding: {
          action: { kind: string; axis?: string };
          trigger: { kind: string; button?: string };
          modifiers: readonly string[];
          contexts: readonly string[];
        }) =>
          binding.action.kind === 'zoom' &&
          binding.action.axis === 'time' &&
          binding.trigger.kind === 'drag' &&
          binding.trigger.button === 'middle' &&
          binding.modifiers.length === 1 &&
          binding.modifiers[0] === 'shift' &&
          binding.contexts.includes('note-body'),
      );
    })
    .toBe(true);
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  await expectSavedMousePreferencesAccepted(page);
  const zoomRoll = await page.getByTestId('piano-roll-area').boundingBox();
  const zoomRow = await page
    .locator('.piano-row[data-midi="48"]')
    .boundingBox();
  if (zoomRoll === null || zoomRow === null)
    throw new Error('ズーム確認用のノート入力位置を取得できません。');
  await page.mouse.click(zoomRoll.x + 64, zoomRow.y + zoomRow.height / 2);
  await expect(noteShape).toBeVisible();

  const updatedNoteBox = await noteShape.boundingBox();
  if (updatedNoteBox === null)
    throw new Error('ノート本体の位置を取得できません。');
  const beforeNoteZoom = await viewport();
  await drag(
    {
      x: updatedNoteBox.x + updatedNoteBox.width / 2,
      y: updatedNoteBox.y + updatedNoteBox.height / 2,
    },
    'middle',
    true,
    -74,
    0,
  );
  await expect
    .poll(async () => (await viewport()).timeMax)
    .not.toBe(beforeNoteZoom.timeMax);
  const afterNoteZoom = await viewport();
  await drag(
    await emptyRollPoint(page),
    'middle',
    true,
    48 *
      (afterNoteZoom.time <= (afterNoteZoom.timeMin + afterNoteZoom.timeMax) / 2
        ? -1
        : 1),
    18 *
      (afterNoteZoom.pitch <=
      (afterNoteZoom.pitchMin + afterNoteZoom.pitchMax) / 2
        ? -1
        : 1),
  );
  await expect
    .poll(async () => {
      const next = await viewport();
      return {
        timeMoved: next.time !== afterNoteZoom.time,
        timeZoomStayed: next.timeMax === afterNoteZoom.timeMax,
      };
    })
    .toEqual({ timeMoved: true, timeZoomStayed: true });
});

test('keeps input pitch and all three pitch areas aligned during vertical auto-scroll', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  const config = createDefaultAppConfig();
  const mouse = {
    ...config.mouse,
    editing: { ...config.mouse.editing, inputPitch: 'end' as const },
    navigation: {
      ...config.mouse.navigation,
      autoScroll: { ...config.mouse.navigation.autoScroll, input: true },
    },
  };
  await installSavedMousePreferences(page, config.preferences, mouse);
  await page.goto('/');
  await expectSavedMousePreferencesAccepted(page);

  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const startRow = await page
    .locator('.piano-row[data-midi="60"]')
    .boundingBox();
  const pitchScrollbar = page.getByRole('scrollbar', {
    name: '音高のスクロール',
  });
  if (roll === null || startRow === null)
    throw new Error('音高追従入力の位置を取得できません。');
  const beforeScroll = Number(
    await pitchScrollbar.getAttribute('aria-valuenow'),
  );
  const start = {
    x: roll.x + roll.width * 0.45,
    y: startRow.y + startRow.height / 2,
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 60, roll.y - 2, { steps: 6 });
  const preview = page.locator('.piano-preview');
  await expect(preview).toBeVisible();
  await expect
    .poll(
      async () => Number(await pitchScrollbar.getAttribute('aria-valuenow')),
      {
        timeout: 4_000,
      },
    )
    .not.toBe(beforeScroll);
  await expect
    .poll(async () => Number(await preview.getAttribute('data-midi')))
    .not.toBe(60);
  const previewMidi = Number(await preview.getAttribute('data-midi'));
  expect(Number.isInteger(previewMidi)).toBe(true);
  for (const area of ['tonnetz', 'keyboard', 'roll']) {
    await expect(
      page.locator(
        `.pitch-band[data-band-area="${area}"][data-band-midi="${previewMidi}"][data-glow="preview"]`,
      ),
    ).toBeVisible();
  }
  await expect(
    page
      .locator(
        `.tonnetz-node[data-midi="${previewMidi}"][data-preview-glow="true"]`,
      )
      .first(),
  ).toBeVisible();

  await page.mouse.up();
  const note = page.locator(`.piano-note[data-midi="${previewMidi}"]`);
  await expect(note).toHaveCount(1);
  await expect(
    page.locator(`.piano-row[data-midi="${previewMidi}"]`),
  ).toBeVisible();
  await expect(
    page.locator(
      `.pitch-band[data-band-area="keyboard"][data-band-midi="${previewMidi}"][data-glow="selected"]`,
    ),
  ).toBeVisible();
  await expect(
    page
      .locator(
        `.tonnetz-node[data-midi="${previewMidi}"][data-glow="selected"]`,
      )
      .first(),
  ).toBeVisible();
});

test('cancels overlap movement and replaces only the overlapped note without shifting unrelated NoteOn', async ({
  page,
}) => {
  const config = createDefaultAppConfig();
  const mouse = {
    ...config.mouse,
    editing: { ...config.mouse.editing, overlap: 'truncate-earlier' as const },
  };
  await installSavedMousePreferences(page, config.preferences, mouse);
  await page.goto('/');
  await expectSavedMousePreferencesAccepted(page);
  await openMidi(page, 'mouse-overlap.mid', overlapMidi());
  await expect(page.locator('.piano-note')).toHaveCount(3);
  const original = await readNoteStates(page);

  const cancelledMove = await startOverlapMove(page);
  expect(cancelledMove.end.x).toBeGreaterThan(cancelledMove.start.x);
  const truncatedPreview = await page
    .locator('.piano-preview-shape')
    .boundingBox();
  if (truncatedPreview === null)
    throw new Error('短縮後の移動プレビューがありません。');
  expect(truncatedPreview.width).toBeLessThan(cancelledMove.source.width);
  await page.mouse.down({ button: 'right' });
  await page.mouse.up({ button: 'right' });
  await page.mouse.up({ button: 'left' });
  await expect(page.locator('.piano-preview')).toHaveCount(0);
  expect(await readNoteStates(page)).toEqual(original);

  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog.getByRole('tab', { name: '編集動作' }).click();
  await dialog
    .getByLabel('重なりの補正', { exact: true })
    .selectOption('replace-existing');
  await dialog.getByRole('button', { name: '閉じる' }).click();

  const replacedMove = await startOverlapMove(page);
  const unrelatedBefore = (await readNoteStates(page)).find(
    (note) => note.midi === '64',
  );
  await expect(
    page.locator(`.piano-note[data-note-id="${replacedMove.laterId}"]`),
  ).toHaveCount(0);
  await expect(page.locator('.piano-preview')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.piano-note[data-midi="60"]')).toHaveCount(1);
  const afterReplace = await readNoteStates(page);
  expect(afterReplace).toHaveLength(2);
  expect(afterReplace.some((note) => note.id === replacedMove.sourceId)).toBe(
    true,
  );
  expect(afterReplace.some((note) => note.id === replacedMove.laterId)).toBe(
    false,
  );
  expect(afterReplace.find((note) => note.midi === '64')).toEqual(
    unrelatedBefore,
  );

  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.piano-note')).toHaveCount(3);
  expect(await readNoteStates(page)).toEqual(original);
});

test('keeps editing assignments behind dialogs and text inputs', async ({
  page,
}) => {
  await page.goto('/');
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="60"]').boundingBox();
  const pitchScrollbar = page.getByRole('scrollbar', {
    name: '音高のスクロール',
  });
  if (roll === null || row === null)
    throw new Error('ダイアログ背面の操作位置を取得できません。');
  const beforePitchScroll = await pitchScrollbar.getAttribute('aria-valuenow');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });

  await page.mouse.move(roll.x + roll.width / 2, row.y + row.height / 2);
  await page.mouse.wheel(0, 80);
  await page.mouse.click(roll.x + 80, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(0);
  await expect(pitchScrollbar).toHaveAttribute(
    'aria-valuenow',
    beforePitchScroll ?? '',
  );

  await dialog.getByRole('tab', { name: '編集動作' }).click();
  const edgeWidth = dialog.getByLabel('端の当たり幅 (px)', { exact: true });
  await edgeWidth.fill('24');
  await edgeWidth.focus();
  await page.keyboard.down('Alt');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.up('Alt');
  await expect(edgeWidth).toHaveValue('25');
  await expect(page.locator('.piano-note')).toHaveCount(0);
  await expect(pitchScrollbar).toHaveAttribute(
    'aria-valuenow',
    beforePitchScroll ?? '',
  );
  await dialog.getByRole('button', { name: '閉じる' }).click();

  const addTrack = page.getByRole('button', { name: 'トラックを追加' });
  await addTrack.click();
  const originalName = page.getByRole('button', {
    name: 'Track 2',
    exact: true,
  });
  await originalName.dblclick();
  const nameInput = page.getByRole('textbox', { name: 'Track 2 の名前' });
  await nameInput.fill('一時名');
  await nameInput.press('Escape');
  await expect(
    page.getByRole('button', { name: 'Track 2', exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: 'Track 2 の名前' }),
  ).toHaveCount(0);
  await expect(page.locator('.context-menu')).toHaveCount(0);
  await expect(page.locator('.piano-note')).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Track 2', exact: true }),
  ).toHaveCount(0);
});

test('suspends playback follow while moving a note and resumes after one undo', async ({
  page,
}) => {
  const config = createDefaultAppConfig();
  await installSavedMousePreferences(page, config.preferences, config.mouse);
  await page.goto('/');
  await openMidi(
    page,
    'sustained-note.mid',
    smfBytes(
      [
        smfTrack(
          smfEvent.trackName(0, 'Sustained'),
          smfEvent.tempo(0, 500000),
          smfEvent.meter(0, 4, 4),
          smfEvent.noteOn(0, 0, 60, 96),
          smfEvent.noteOff(384000, 0, 60),
        ),
      ],
      { format: 0, ppq: 480 },
    ),
  );
  await expectSavedMousePreferencesAccepted(page);
  expect(config.mouse.navigation.followResume).toBe('operation');
  const note = page.locator('.piano-note[data-midi="60"] .piano-note-shape');
  await expect(note).toHaveCount(1);
  const original = await note.boundingBox();
  if (original === null)
    throw new Error('移動するノートの位置を取得できません。');
  await expect(
    page.getByRole('button', { name: '追従: ON', exact: true }),
  ).toBeVisible();

  await page.getByRole('button', { name: '再生', exact: true }).click();
  const stopButton = page.getByRole('button', { name: '停止', exact: true });
  await expect(stopButton).toBeVisible();
  const start = { x: original.x + 48, y: original.y + original.height / 2 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y, { steps: 4 });
  const suspended = page.getByRole('button', {
    name: '追従: 一時停止',
    exact: true,
  });
  await expect(suspended).toHaveAttribute('data-follow-state', 'suspended');
  await page.mouse.up();
  await expect(
    page.getByRole('button', { name: '追従: ON', exact: true }),
  ).toBeVisible();

  const moved = await note.boundingBox();
  if (moved === null) throw new Error('移動後のノートの位置を取得できません。');
  expect(moved.x).not.toBeCloseTo(original.x, 0);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  const undone = await note.boundingBox();
  if (undone === null)
    throw new Error('Undo 後のノートの位置を取得できません。');
  expect(Math.abs(undone.x - original.x)).toBeLessThanOrEqual(1);
  await expect(stopButton).toBeVisible();
});

test('applies temporary snap off only to selected move and input scopes', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('table', { name: 'ノートの操作の補助割当' })
    .getByRole('button', { name: '一時スナップ: OFFのAltを編集' })
    .click();
  const editor = page.getByRole('dialog', { name: '一時スナップ: OFF' });
  await editor.getByRole('checkbox', { name: 'ノートのリサイズ' }).uncheck();
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.gestureModifiers.find(
        (binding: MousePreferences['gestureModifiers'][number]) =>
          binding.effect.kind === 'snap' &&
          binding.effect.value === 'off' &&
          binding.modifiers.length === 1 &&
          binding.modifiers[0] === 'alt',
      )?.scopes;
    })
    .toEqual(['input', 'move']);

  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect(dialog).toBeHidden();
  const points = await visibleGridPoints(page);
  const snapStep = await snapGridStep(page);
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (row === null || points.length < 8)
    throw new Error('ノートの入力位置を取得できません。');
  const initial = page.locator('.piano-note[data-midi="48"] .piano-note-shape');
  await expect(initial).toHaveCount(0);
  await drawNoteAtGrid(
    page,
    points[4]!,
    row.y + row.height / 2,
    snapStep * 2,
    [],
  );
  await expect(initial).toHaveCount(1);
  const original = await initial.boundingBox();
  if (original === null)
    throw new Error('リサイズするノートの位置を取得できません。');

  let resizeStartX: number | null = null;
  for (let offset = 1; offset < original.width / 2; offset += 1) {
    const candidateX = original.x + original.width - offset;
    await page.mouse.move(candidateX, original.y + original.height / 2);
    if (
      (await page
        .locator('.editor-svg')
        .evaluate((svg) => svg.style.cursor)) === 'ew-resize'
    ) {
      resizeStartX = candidateX;
      break;
    }
  }
  if (resizeStartX === null)
    throw new Error('ノートのリサイズ位置を取得できません。');
  await expect(page.locator('.editor-svg')).toHaveCSS('cursor', 'ew-resize');
  await page.mouse.down({ button: 'left' });
  await page.keyboard.down('Alt');
  await page.mouse.move(
    resizeStartX + snapStep * 1.35,
    original.y + original.height / 2,
    { steps: 5 },
  );
  await page.mouse.up({ button: 'left' });
  await page.keyboard.up('Alt');
  const resized = await initial.boundingBox();
  if (resized === null)
    throw new Error('リサイズ後のノート位置を取得できません。');
  expect(Math.abs(resized.width - original.width - snapStep)).toBeLessThan(
    snapStep * 0.12,
  );

  await page.mouse.move(
    resized.x + resized.width / 2,
    resized.y + resized.height / 2,
  );
  await page.mouse.down({ button: 'left' });
  await page.keyboard.down('Alt');
  await page.mouse.move(
    resized.x + resized.width / 2 + snapStep * 0.3,
    resized.y + resized.height / 2,
    { steps: 5 },
  );
  await page.mouse.up({ button: 'left' });
  await page.keyboard.up('Alt');
  const moved = await initial.boundingBox();
  if (moved === null) throw new Error('移動後のノート位置を取得できません。');
  const movedBy = moved.x - resized.x;
  expect(movedBy).toBeGreaterThan(snapStep * 0.2);
  expect(movedBy).toBeLessThan(snapStep * 0.45);
});

test('requires Shift with Alt to turn snap off during note input', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByTestId('mouse-settings-open').click();
  const dialog = page.getByRole('dialog', { name: 'マウス操作' });
  await dialog
    .getByRole('table', { name: 'ノートの操作の補助割当' })
    .getByRole('button', { name: '一時スナップ: OFFのAltを編集' })
    .click();
  const editor = page.getByRole('dialog', { name: '一時スナップ: OFF' });
  await captureKeys(page, editor, ['Alt', 'Shift']);
  await editor.getByRole('button', { name: '変更', exact: true }).click();
  await expect
    .poll(async () => {
      const stored = await page.evaluate(() =>
        JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? 'null'),
      );
      return stored?.mouse?.gestureModifiers;
    })
    .toContainEqual({
      scopes: ['input', 'move', 'resize'],
      modifiers: ['shift', 'alt'],
      effect: { kind: 'snap', value: 'off' },
    });

  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect(dialog).toBeHidden();
  const points = await visibleGridPoints(page);
  const snapStep = await snapGridStep(page);
  const row = await page.locator('.piano-row[data-midi="48"]').boundingBox();
  if (row === null || points.length < 16)
    throw new Error('ノートの入力位置を取得できません。');
  const y = row.y + row.height / 2;
  const notes = page.locator('.piano-note[data-midi="48"] .piano-note-shape');
  await expect(notes).toHaveCount(0);
  await drawNoteAtGrid(page, points[4]!, y, snapStep * 2.35, ['Alt']);
  await expect(notes).toHaveCount(1);
  const altOnly = await notes.first().boundingBox();
  if (altOnly === null)
    throw new Error('Alt入力のノート位置を取得できません。');
  await drawNoteAtGrid(page, points[12]!, y, snapStep * 2.35, ['Shift', 'Alt']);
  await expect(notes).toHaveCount(2);
  const shiftAlt = await notes.nth(1).boundingBox();
  if (shiftAlt === null)
    throw new Error('Shift+Alt入力のノート位置を取得できません。');
  const snappedRemainder = Math.abs(
    altOnly.width - Math.round(altOnly.width / snapStep) * snapStep,
  );
  const freeRemainder = Math.abs(
    shiftAlt.width - Math.round(shiftAlt.width / snapStep) * snapStep,
  );
  expect(snappedRemainder).toBeLessThan(snapStep * 0.12);
  expect(freeRemainder).toBeGreaterThan(snapStep * 0.2);
});
