import { expect, test } from '@playwright/test';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';

function analysisMidi(): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Melody'),
        smfEvent.tempo(0, 500000),
        smfEvent.meter(0, 4, 4),
        {
          deltaTime: 0,
          type: 'controller',
          channel: 0,
          controllerType: 1,
          value: 24,
        },
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.tempo(480, 1000000),
        smfEvent.meter(0, 3, 4),
        smfEvent.noteOff(480, 0, 60),
      ),
      smfTrack(
        smfEvent.trackName(0, 'Harmony'),
        smfEvent.noteOn(0, 1, 64, 84),
        smfEvent.noteOff(960, 1, 64),
      ),
      smfTrack(
        smfEvent.trackName(0, 'Drums'),
        smfEvent.noteOn(0, 9, 36, 110),
        smfEvent.noteOff(960, 9, 36),
      ),
    ],
    { format: 1, ppq: 480 },
  );
}

async function openMidi(
  page: import('@playwright/test').Page,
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
  const openButton = page.getByRole('button', { name: 'MIDI読み込み' });
  await openButton.click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name,
    mimeType: 'audio/midi',
    buffer: Buffer.from(bytes),
  });
}

test('opens a multi-track MIDI and shows track and import diagnostics', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();
  await openMidi(page, 'analysis.mid', analysisMidi());

  await expect(page.locator('.piano-note')).toHaveCount(2);
  await page.getByRole('button', { name: 'Harmony', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Melody をロック' }),
  ).toBeEnabled();
  await expect(
    page.getByRole('button', { name: 'Drums をロック' }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: /Drums \(打楽器: 分析対象外\)/ }),
  ).toBeDisabled();
  await expect(
    page.locator('.notice').filter({ hasText: '打楽器' }),
  ).toBeVisible();
  await expect(
    page.locator('.notice').filter({ hasText: '再生に使わない' }),
  ).toBeVisible();
  await page.screenshot({
    path: 'test-results/t15-analysis.png',
    fullPage: true,
  });
});

test('dismisses all import diagnostics together', async ({ page }) => {
  await page.goto('/');
  await openMidi(page, 'analysis.mid', analysisMidi());
  await expect(page.locator('.notice')).toHaveCount(2);
  await page.getByRole('button', { name: 'すべて閉じる' }).click();
  await expect(page.locator('.notice')).toHaveCount(0);
});

test('keeps every file menu item above import notices', async ({ page }) => {
  await page.goto('/');
  await openMidi(page, 'analysis.mid', analysisMidi());
  await expect(page.locator('.notice')).toHaveCount(2);
  await page.getByText('ファイル', { exact: true }).click();

  for (const name of [
    '新規',
    '開く',
    '保存',
    '別名で保存',
    'MIDI読み込み',
    'MIDI書き出し',
  ]) {
    await page
      .getByRole('button', { name: new RegExp(`^${name}`) })
      .click({ trial: true, timeout: 2000 });
  }
});

test('seeks, filters, scrolls, and returns playback to the edit head', async ({
  page,
}) => {
  await page.goto('/');
  await openMidi(page, 'analysis.mid', analysisMidi());

  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (ruler === null) throw new Error('時間軸の座標を取得できません。');
  await page.mouse.click(ruler.x + 120, ruler.y + ruler.height / 2);
  await expect(page.locator('.piano-note--active[data-midi="60"]')).toHaveCount(
    1,
  );
  await expect(page.locator('.piano-note--active[data-midi="64"]')).toHaveCount(
    1,
  );
  await expect(
    page
      .locator(
        '[data-testid="tonnetz-area"] .tonnetz-node[data-glow="active"][data-midi="60"]',
      )
      .first(),
  ).toBeVisible();
  await expect(
    page.locator(
      '[data-testid="keyboard-area"] [data-band-midi="64"][data-glow="active"]',
    ),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Harmony', exact: true }).click();
  await page
    .getByRole('button', { name: 'Melody を表示' })
    .click({ modifiers: ['Shift'] });
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(page.locator('.piano-note[data-midi="64"]')).toHaveCount(0);
  await expect(
    page.locator(
      '[data-testid="keyboard-area"] [data-band-midi="64"][data-glow="active"]',
    ),
  ).toHaveCount(0);
  await page.locator('.track-panel-header .menu > summary').click();
  await page.getByRole('button', { name: 'すべてのトラックを表示' }).click();
  await expect(page.locator('.piano-note')).toHaveCount(2);

  const pitchSelectors = [
    '[data-testid="tonnetz-area"] .tonnetz-node-base[data-midi="60"]',
    '[data-testid="keyboard-area"] .keyboard-key-center[data-midi="60"]',
    '[data-testid="piano-roll-area"] .piano-row[data-midi="60"]',
  ];
  const pitchCenters = () =>
    Promise.all(
      pitchSelectors.map((selector) =>
        page
          .locator(selector)
          .first()
          .evaluate((element) => {
            const bounds = element.getBoundingClientRect();
            return bounds.y + bounds.height / 2;
          }),
      ),
    );
  const pitchBefore = await pitchCenters();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('ピアノロールの座標を取得できません。');
  await page.mouse.move(roll.x + roll.width / 2, roll.y + roll.height / 2);
  await page.mouse.wheel(0, 20);
  await expect
    .poll(pitchCenters)
    .toEqual(pitchBefore.map((center) => center - 20));
  const pitchAfter = await pitchCenters();
  expect(Math.max(...pitchAfter) - Math.min(...pitchAfter)).toBeLessThanOrEqual(
    1,
  );

  const timeBarPositions = () =>
    page
      .locator('.time-axis-bar')
      .evaluateAll((bars) =>
        bars
          .map((bar) => Number(bar.getAttribute('x1')))
          .sort((left, right) => left - right),
      );
  const timeBarsBefore = await timeBarPositions();
  await page.keyboard.down('Shift');
  await page.mouse.wheel(0, 80);
  await page.keyboard.up('Shift');
  await expect.poll(timeBarPositions).not.toEqual(timeBarsBefore);

  const editHeadX = await page.locator('.edit-head-line').getAttribute('x1');
  await page.getByRole('button', { name: '再生' }).click();
  const playHead = page.locator('.play-head-line');
  await expect(playHead).toHaveCount(1);
  const initialPlayHead = await playHead.getAttribute('x1');
  await expect
    .poll(async () => playHead.getAttribute('x1'), { timeout: 1_500 })
    .not.toBe(initialPlayHead);
  await page.getByRole('button', { name: '停止' }).click();
  await expect(playHead).toHaveCount(0);
  expect(await page.locator('.edit-head-line').getAttribute('x1')).toBe(
    editHeadX,
  );
});

test('keeps the loaded song after malformed input and file-picker cancellation', async ({
  page,
}) => {
  await page.goto('/');
  await openMidi(page, 'analysis.mid', analysisMidi());
  await expect(page.locator('.piano-note')).toHaveCount(2);

  await openMidi(page, 'broken.mid', new Uint8Array([0x4d, 0x54]));
  await expect(
    page.locator('.notice').filter({ hasText: 'MIDI 構文を解析できません' }),
  ).toBeVisible();
  await expect(page.locator('.piano-note')).toHaveCount(2);

  const chooserPromise = page.waitForEvent('filechooser');
  await page.evaluate(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      value: undefined,
      configurable: true,
    });
  });
  await page.getByText('ファイル', { exact: true }).click();
  await page.getByRole('button', { name: 'MIDI読み込み' }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles([]);
  await page.getByText('ファイル', { exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'MIDI読み込み' }),
  ).toBeEnabled();
  await page.getByText('ファイル', { exact: true }).click();
  await expect(page.locator('.piano-note')).toHaveCount(2);
});

test('opens a MIDI with an unterminated note and shows its repair notice', async ({
  page,
}) => {
  await page.goto('/');
  const bytes = smfBytes([
    [
      smfEvent.trackName(0, 'Open Melody'),
      smfEvent.noteOn(0, 0, 60, 96),
      { deltaTime: 480, type: 'endOfTrack' },
    ],
  ]);
  await openMidi(page, 'open-note.mid', bytes);

  await expect(page.locator('.piano-note[data-midi="60"]')).toHaveCount(1);
  await expect(
    page.locator('.notice').filter({ hasText: 'note-off がないノートを 1 件' }),
  ).toBeVisible();
});

test('asks before replacing edits and Escape cancels the replacement', async ({
  page,
}) => {
  await page.goto('/');
  await openMidi(page, 'analysis.mid', analysisMidi());
  await expect(page.locator('.piano-note')).toHaveCount(2);
  const initialNotes = await page.locator('.piano-note').count();
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page.locator('.piano-row[data-midi="62"]').boundingBox();
  if (roll === null || row === null)
    throw new Error('編集入力の座標を取得できません。');
  await page.mouse.click(roll.x + 10, row.y + row.height / 2);
  await expect(page.locator('.piano-note')).toHaveCount(initialNotes + 1);

  await page.getByText('ファイル', { exact: true }).click();
  await page.getByRole('button', { name: 'MIDI読み込み' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toContainText('保存していない変更があります');
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(page.locator('.piano-note')).toHaveCount(initialNotes + 1);
});
