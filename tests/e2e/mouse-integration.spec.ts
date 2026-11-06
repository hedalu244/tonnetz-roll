import { expect, test, type Page } from '@playwright/test';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';
import {
  expectSavedMousePreferencesAccepted,
  installSavedMousePreferences,
} from './mouse-preferences';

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
  await dialog
    .getByRole('button', { name: 'ピアノロールの空白の割当を追加' })
    .click();
  const candidate = page.getByRole('dialog', { name: '割当の候補' });
  await candidate.getByLabel('入力の種類').selectOption('drag');
  await candidate.getByLabel('ボタン').selectOption('left');
  await candidate.getByRole('checkbox', { name: 'Alt' }).check();
  await candidate.getByLabel('操作').selectOption({ label: 'パン（時間）' });
  for (const modifier of ['Ctrl', 'Meta']) {
    const conflicts = candidate.getByRole('checkbox', {
      name: `この割当を削除する: ピアノロールの空白・左ドラッグ・${modifier}・矩形選択`,
    });
    while (true) {
      const count = await conflicts.count();
      let unchecked = -1;
      for (let index = 0; index < count; index += 1) {
        if (!(await conflicts.nth(index).isChecked())) {
          unchecked = index;
          break;
        }
      }
      if (unchecked < 0) break;
      await conflicts.nth(unchecked).check();
    }
  }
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
