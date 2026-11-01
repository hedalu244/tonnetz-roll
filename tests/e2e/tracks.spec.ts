import { expect, test } from '@playwright/test';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';

function tracksMidi(duration = 960): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Melody'),
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.noteOff(duration, 0, 60),
      ),
      smfTrack(
        smfEvent.trackName(0, 'Harmony'),
        smfEvent.noteOn(0, 1, 64, 88),
        smfEvent.noteOff(duration, 1, 64),
      ),
      smfTrack(
        smfEvent.trackName(0, 'Drums'),
        smfEvent.noteOn(0, 9, 36, 110),
        smfEvent.noteOff(duration, 9, 36),
      ),
    ],
    { format: 1, ppq: 480 },
  );
}

async function openMidi(
  page: import('@playwright/test').Page,
  bytes = tracksMidi(),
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
    name: 'tracks.mid',
    mimeType: 'audio/midi',
    buffer: Buffer.from(bytes),
  });
}

test('switches track, unlocks notes, toggles visibility, and collapses the list', async ({
  page,
}) => {
  await page.goto('/');
  await openMidi(page);
  await expect(page.locator('.piano-note')).toHaveCount(2);

  const melodyName = page.getByRole('button', { name: 'Melody', exact: true });
  const harmonyName = page.getByRole('button', {
    name: 'Harmony',
    exact: true,
  });
  const melodyLock = page.getByRole('button', { name: 'Melody をロック' });
  const melodyVisibility = page.getByRole('button', {
    name: 'Melody を表示',
  });
  await expect(melodyLock).toBeDisabled();
  await expect(melodyLock).toHaveAttribute('aria-pressed', 'false');
  await expect(melodyLock).toHaveText('🔓');
  await expect(melodyLock).toHaveAttribute(
    'title',
    '編集対象は常に編集できます',
  );
  await expect(melodyVisibility).toBeDisabled();
  await expect(melodyVisibility).toHaveAttribute('aria-pressed', 'true');
  await expect(melodyVisibility).toHaveText('◉');
  await expect(melodyVisibility).toHaveAttribute(
    'title',
    '編集対象は常に表示されます',
  );

  await harmonyName.click();
  await expect(harmonyName).toHaveAttribute('aria-pressed', 'true');
  await expect(melodyLock).toBeEnabled();
  await expect(melodyLock).toHaveAttribute('aria-pressed', 'true');
  await expect(melodyLock).toHaveText('🔒');

  await melodyVisibility.click();
  await expect(melodyVisibility).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await melodyName.click();
  await expect(melodyVisibility).toBeDisabled();
  await expect(melodyVisibility).toHaveAttribute('aria-pressed', 'true');
  await expect(melodyVisibility).toHaveText('◉');
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await harmonyName.click();
  await expect(melodyVisibility).toBeEnabled();
  await expect(melodyVisibility).toHaveAttribute('aria-pressed', 'false');
  await expect(melodyVisibility).toHaveText('○');
  await melodyVisibility.click();

  await melodyName.click();
  const harmonyLock = page.getByRole('button', { name: 'Harmony をロック' });
  await expect(harmonyLock).toBeEnabled();
  await expect(harmonyLock).toHaveAttribute('aria-pressed', 'true');
  await expect(harmonyLock).toHaveText('🔒');
  await harmonyLock.click();
  await expect(harmonyLock).toHaveAttribute('aria-pressed', 'false');
  await harmonyName.click();
  await expect(harmonyLock).toBeDisabled();
  await expect(harmonyLock).toHaveAttribute('aria-pressed', 'false');
  await expect(harmonyLock).toHaveText('🔓');
  await expect(page.locator('.piano-note[data-midi="64"]')).toHaveAttribute(
    'data-editable',
    'true',
  );

  await page.locator('.piano-note[data-midi="64"]').click();
  await expect(page.locator('.piano-note[data-midi="64"]')).toHaveAttribute(
    'data-selected',
    'true',
  );
  await melodyName.click();
  await expect(harmonyLock).toBeEnabled();
  await harmonyLock.click();
  await expect(page.locator('.piano-note[data-midi="64"]')).toHaveAttribute(
    'data-selected',
    'false',
  );

  const harmonyVisibility = page.getByRole('button', {
    name: 'Harmony を表示',
  });
  await harmonyVisibility.click();
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(page.locator('.piano-note[data-midi="64"]')).toHaveCount(0);
  await harmonyVisibility.click();
  await expect(page.locator('.piano-note')).toHaveCount(2);

  await page.getByRole('button', { name: 'トラック一覧を畳む' }).click();
  await expect(page.locator('.track-panel')).toHaveClass(
    /track-panel--collapsed/,
  );
  await page.getByRole('button', { name: 'トラック一覧を広げる' }).click();
  await expect(page.locator('.track-panel')).not.toHaveClass(
    /track-panel--collapsed/,
  );
});

test('adds, renames, reorders, deletes a track, and restores it with undo', async ({
  page,
}) => {
  await page.goto('/');
  const addTrack = page.getByRole('button', { name: 'トラックを追加' });
  await addTrack.click();
  await addTrack.click();
  await expect(page.locator('.track-row')).toHaveCount(3);

  await page.getByRole('button', { name: 'Track 2', exact: true }).dblclick();
  const nameInput = page.getByRole('textbox', { name: 'Track 2 の名前' });
  await nameInput.fill('Lead');
  await nameInput.press('Enter');
  await expect(
    page.getByRole('button', { name: 'Lead', exact: true }),
  ).toBeVisible();

  const firstHandle = page
    .locator('.track-row')
    .nth(0)
    .locator('.track-row-color');
  const thirdHandle = page
    .locator('.track-row')
    .nth(2)
    .locator('.track-row-color');
  const firstBox = await firstHandle.boundingBox();
  const thirdBox = await thirdHandle.boundingBox();
  if (firstBox === null || thirdBox === null)
    throw new Error('track color handle is not visible');
  await page.mouse.move(
    firstBox.x + firstBox.width / 2,
    firstBox.y + firstBox.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    thirdBox.x + thirdBox.width / 2,
    thirdBox.y + thirdBox.height / 2,
    { steps: 4 },
  );
  await page.mouse.up();

  await expect(page.locator('.track-row').nth(2)).toHaveAttribute(
    'data-track-id',
    'track-1',
  );
  await page.getByRole('button', { name: 'Lead を削除' }).click();
  await expect(page.locator('.track-row')).toHaveCount(2);
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.track-row')).toHaveCount(3);
  await expect(
    page.getByRole('button', { name: 'Lead', exact: true }),
  ).toBeVisible();
});

test('manages tracks during playback while percussion controls stay disabled', async ({
  page,
}) => {
  await page.goto('/');
  await openMidi(page, tracksMidi(19200));
  const playButton = page.getByRole('button', { name: '再生', exact: true });
  await playButton.click();
  const stopButton = page.getByRole('button', { name: '停止', exact: true });
  await expect(stopButton).toBeVisible();

  const harmonyRow = page.locator('.track-row').filter({
    has: page.getByRole('button', { name: 'Harmony', exact: true }),
  });
  const harmonyName = page.getByRole('button', {
    name: 'Harmony',
    exact: true,
  });
  const harmonyMute = page.getByRole('button', { name: 'Harmony をミュート' });
  const harmonySolo = page.getByRole('button', { name: 'Harmony をソロ' });
  const harmonyVisibility = page.getByRole('button', {
    name: 'Harmony を表示',
  });
  const harmonyLock = page.getByRole('button', { name: 'Harmony をロック' });

  await expect(harmonyName).toBeEnabled();
  await expect(harmonyRow).toHaveAttribute('data-edit-target', 'false');
  await harmonyMute.click();
  await expect(harmonyMute).toHaveAttribute('aria-pressed', 'true');
  await expect(stopButton).toBeVisible();
  await harmonyMute.click();
  await expect(harmonyMute).toHaveAttribute('aria-pressed', 'false');
  await expect(stopButton).toBeVisible();

  await harmonySolo.click();
  await expect(harmonySolo).toHaveAttribute('aria-pressed', 'true');
  await expect(stopButton).toBeVisible();
  await harmonySolo.click();
  await expect(harmonySolo).toHaveAttribute('aria-pressed', 'false');
  await expect(stopButton).toBeVisible();

  await expect(page.locator('.piano-note')).toHaveCount(2);
  await harmonyVisibility.click();
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await expect(stopButton).toBeVisible();
  await harmonyVisibility.click();
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await expect(stopButton).toBeVisible();

  await harmonyLock.click();
  await expect(harmonyLock).toHaveAttribute('aria-pressed', 'false');
  await expect(stopButton).toBeVisible();
  await harmonyLock.click();
  await expect(harmonyLock).toHaveAttribute('aria-pressed', 'true');
  await expect(stopButton).toBeVisible();

  await harmonyName.click();
  await expect(harmonyName).toHaveAttribute('aria-pressed', 'true');
  await expect(harmonyRow).toHaveAttribute('data-edit-target', 'true');
  await expect(stopButton).toBeVisible();

  const initialTrackIds = await page
    .locator('.track-row')
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-track-id')),
    );
  await page.getByRole('button', { name: 'トラックを追加' }).click();
  await expect(page.locator('.track-row')).toHaveCount(
    initialTrackIds.length + 1,
  );
  const addedTrackId = await page
    .locator('.track-row')
    .evaluateAll(
      (rows, previousIds) =>
        rows
          .map((row) => row.getAttribute('data-track-id'))
          .find((id) => id !== null && !previousIds.includes(id)),
      initialTrackIds,
    );
  if (addedTrackId === undefined)
    throw new Error('追加トラックが見つかりません。');
  const addedRow = page.locator(`.track-row[data-track-id="${addedTrackId}"]`);
  await expect(addedRow.getByRole('button', { name: /を削除$/ })).toBeEnabled();
  await addedRow.getByRole('button', { name: /を削除$/ }).click();
  await expect(page.locator('.track-row')).toHaveCount(initialTrackIds.length);
  await expect(stopButton).toBeVisible();
  await expect(
    page.getByRole('button', { name: 'Drums をミュート' }),
  ).toBeDisabled();
  await expect(stopButton).toBeVisible();

  const melodyMute = page.getByRole('button', { name: 'Melody をミュート' });
  await melodyMute.click();
  await expect(melodyMute).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Space');
  await expect(
    page.getByRole('button', { name: '再生', exact: true }),
  ).toBeVisible();
  await expect(melodyMute).toHaveAttribute('aria-pressed', 'true');
});
