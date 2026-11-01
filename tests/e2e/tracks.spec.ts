import { expect, test } from '@playwright/test';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';

function tracksMidi(): Uint8Array {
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
      smfTrack(
        smfEvent.trackName(0, 'Drums'),
        smfEvent.noteOn(0, 9, 36, 110),
        smfEvent.noteOff(960, 9, 36),
      ),
    ],
    { format: 1, ppq: 480 },
  );
}

async function openMidi(page: import('@playwright/test').Page): Promise<void> {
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
    buffer: Buffer.from(tracksMidi()),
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
