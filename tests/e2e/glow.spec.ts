import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { colorHueDifference } from './color-hue';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';

type Point = Readonly<{ x: number; y: number }>;

async function centerOf(locator: Locator): Promise<Point> {
  const bounds = await locator.boundingBox();
  if (bounds === null) throw new Error('対象要素の座標を取得できません。');
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

async function clickCenter(page: Page, locator: Locator): Promise<void> {
  const point = await centerOf(locator);
  await page.mouse.click(point.x, point.y);
}

async function ready(page: Page): Promise<void> {
  await page.goto('/');
  await expect(page.locator('.tonnetz-node').first()).toBeVisible();
}

function keyboardMidi(page: Page, midi: number): Locator {
  return page.locator(
    `[data-testid="keyboard-area"] .keyboard-key-center[data-midi="${midi}"]`,
  );
}

function tonnetzMidi(page: Page, midi: number): Locator {
  return page
    .locator(
      `[data-testid="tonnetz-area"] .tonnetz-node-base[data-midi="${midi}"]`,
    )
    .first();
}

function multiTrackMidi(): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Melody'),
        smfEvent.tempo(0, 500000),
        smfEvent.meter(0, 4, 4),
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.noteOff(960, 0, 60),
      ),
      smfTrack(
        smfEvent.trackName(0, 'Harmony'),
        smfEvent.noteOn(0, 1, 64, 84),
        smfEvent.noteOff(960, 1, 64),
      ),
    ],
    { format: 1, ppq: 480 },
  );
}

async function openMidi(page: Page, bytes: Uint8Array): Promise<void> {
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'MIDI を開く' }).click();
  const chooser = await chooserPromise;
  await chooser.setFiles({
    name: 'glow-tracks.mid',
    mimeType: 'audio/midi',
    buffer: Buffer.from(bytes),
  });
  await expect(page.locator('.piano-note')).toHaveCount(2);
}

test('draws matching pitch bands across all regions without changing white keys', async ({
  page,
}) => {
  await ready(page);
  await clickCenter(page, keyboardMidi(page, 60));

  const bandGeometry = await Promise.all(
    ['tonnetz', 'keyboard', 'roll'].map(async (area) => {
      const band = page.locator(
        `[data-band-area="${area}"][data-band-midi="60"]`,
      );
      await expect(band).toHaveAttribute('data-glow', 'selected');
      return band.evaluate((element) => ({
        y: Number(element.getAttribute('y')),
        height: Number(element.getAttribute('height')),
        opacity: Number(getComputedStyle(element).opacity),
      }));
    }),
  );
  const reference = bandGeometry[0];
  if (reference === undefined)
    throw new Error('音高帯の座標を取得できません。');
  for (const geometry of bandGeometry) {
    expect(geometry.y).toBe(reference.y);
    expect(geometry.height).toBe(reference.height);
  }
  expect(bandGeometry.map(({ opacity }) => opacity)).toEqual([0.34, 1, 0.34]);
  const selectedNodeFill = await page
    .locator(
      '.tonnetz-node[data-midi="60"][data-glow="selected"] .tonnetz-node-base',
    )
    .first()
    .evaluate((shape) => getComputedStyle(shape).fill);
  const selectedBandFills = await Promise.all(
    ['tonnetz', 'keyboard', 'roll'].map((area) =>
      page
        .locator(`[data-band-area="${area}"][data-band-midi="60"]`)
        .evaluate((band) => getComputedStyle(band).fill),
    ),
  );
  expect(selectedBandFills).toEqual([
    selectedNodeFill,
    selectedNodeFill,
    selectedNodeFill,
  ]);

  const row = page.locator('.piano-row[data-midi="60"]');
  const rowHeight = Number(await row.getAttribute('height'));
  const whiteKey = await page
    .locator('.keyboard-key--white[data-midi="60"] .keyboard-key-shape')
    .boundingBox();
  if (whiteKey === null || !Number.isFinite(rowHeight))
    throw new Error('鍵盤とピアノロールの高さを取得できません。');
  expect(reference.height).toBe(rowHeight);
  expect(whiteKey.height).toBeGreaterThan(rowHeight);
});

test('keeps selected piano notes selected away from the head and clears scene glow', async ({
  page,
}) => {
  await ready(page);
  for (const midi of [60, 64, 67]) {
    await clickCenter(page, keyboardMidi(page, midi));
  }

  const selectedNote = page.locator('.piano-note[data-midi="60"]');
  await clickCenter(page, selectedNote.locator('.piano-note-shape'));
  await expect(selectedNote).toHaveAttribute('data-selected', 'true');
  await expect(
    page.locator('.tonnetz-node[data-midi="60"][data-glow="selected"]').first(),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/f2-selected.png' });
  const selectedFill = await selectedNote
    .locator('.piano-note-shape')
    .evaluate((shape) => getComputedStyle(shape).fill);
  const ordinaryNote = page.locator(
    '.piano-note[data-midi="64"] .piano-note-shape',
  );
  await expect(ordinaryNote).toBeVisible();
  const ordinaryFill = await ordinaryNote.evaluate(
    (shape) => getComputedStyle(shape).fill,
  );
  expect(colorHueDifference(selectedFill, ordinaryFill)).toBeLessThanOrEqual(
    15,
  );

  const ruler = await page.getByTestId('time-axis-area').boundingBox();
  if (ruler === null) throw new Error('時間軸の座標を取得できません。');
  await page.mouse.click(ruler.x + 100, ruler.y + ruler.height / 2);
  await expect(
    page.locator('.tonnetz-node[data-midi="60"][data-glow]'),
  ).toHaveCount(0);
  await expect(page.locator('[data-band-midi="60"]')).toHaveCount(0);
  await expect(selectedNote).toHaveAttribute('data-selected', 'true');
  await expect
    .poll(() =>
      selectedNote
        .locator('.piano-note-shape')
        .evaluate((shape) => getComputedStyle(shape).fill),
    )
    .toBe(selectedFill);
  await expect
    .poll(() =>
      selectedNote
        .locator('.piano-note-shape')
        .evaluate((shape) => getComputedStyle(shape).strokeDasharray),
    )
    .toBe('none');

  await page.mouse.click(ruler.x + 10, ruler.y + ruler.height / 2);
  await expect(page.locator('.head-status output')).toHaveText('1.1.0');
  await expect(
    page.locator('.tonnetz-node[data-midi="60"][data-glow="selected"]').first(),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(selectedNote).toHaveAttribute('data-selected', 'false');
  await expect(
    page.locator('.tonnetz-node[data-midi="60"][data-glow="active"]').first(),
  ).toBeVisible();
});

test('shows a translucent solid preview glow while dragging from Tonnetz', async ({
  page,
}) => {
  await ready(page);
  const start = await centerOf(tonnetzMidi(page, 64));
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('ピアノロールの座標を取得できません。');
  const end = { x: roll.x + 80, y: roll.y + roll.height / 2 };

  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 5 });
  await expect(page.locator('.piano-preview')).toBeVisible();
  const previewLabelX = Number(
    await page.locator('.piano-preview-label').getAttribute('x'),
  );
  expect(previewLabelX).toBeLessThan(start.x);
  await expect(
    page.locator('.tonnetz-node[data-midi="64"][data-glow="preview"]').first(),
  ).toBeVisible();
  await expect(
    page.locator('[data-band-area="tonnetz"][data-band-midi="64"]'),
  ).toHaveAttribute('data-glow', 'preview');
  const previewOpacities = await Promise.all(
    ['tonnetz', 'keyboard', 'roll'].map((area) =>
      page
        .locator(`[data-band-area="${area}"][data-band-midi="64"]`)
        .evaluate((band) => Number(getComputedStyle(band).opacity)),
    ),
  );
  expect(previewOpacities).toEqual([0.12, 0.45, 0.12]);
  const ghostOpacity = await page
    .locator('.piano-preview')
    .evaluate((ghost) => Number(getComputedStyle(ghost).opacity));
  expect(ghostOpacity).toBeLessThan(1);
  await expect
    .poll(() =>
      page
        .locator('.piano-preview-shape')
        .evaluate((shape) => getComputedStyle(shape).strokeDasharray),
    )
    .toBe('none');
  await page.screenshot({ path: 'test-results/f2-drag.png' });
  await page.mouse.up();
});

test('uses matching per-track colors for node glow and notes', async ({
  page,
}) => {
  await ready(page);
  await openMidi(page, multiTrackMidi());

  const fills = await Promise.all(
    [60, 64].map(async (midi) => {
      const node = page
        .locator(
          `.tonnetz-node[data-midi="${midi}"][data-glow="active"] .tonnetz-node-base`,
        )
        .first();
      const note = page.locator(
        `.piano-note[data-midi="${midi}"] .piano-note-shape`,
      );
      await expect(node).toBeVisible();
      await expect(note).toBeVisible();
      return Promise.all([
        node.evaluate((shape) => getComputedStyle(shape).fill),
        note.evaluate((shape) => getComputedStyle(shape).fill),
      ]);
    }),
  );
  expect(fills[0]?.[0]).toBe(fills[0]?.[1]);
  expect(fills[1]?.[0]).toBe(fills[1]?.[1]);
  expect(fills[0]?.[0]).not.toBe(fills[1]?.[0]);
  const activeOpacities = await Promise.all(
    ['tonnetz', 'keyboard', 'roll'].map((area) =>
      page
        .locator(`[data-band-area="${area}"][data-band-midi="60"]`)
        .evaluate((band) => Number(getComputedStyle(band).opacity)),
    ),
  );
  expect(activeOpacities).toEqual([0.22, 0.85, 0.22]);
  await page.screenshot({ path: 'test-results/f2-tracks.png' });
});
