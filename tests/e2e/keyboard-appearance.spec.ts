import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';

async function centerOf(locator: Locator): Promise<{ x: number; y: number }> {
  const bounds = await locator.boundingBox();
  if (bounds === null) throw new Error('対象要素の位置を取得できません。');
  return { x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2 };
}

async function openMidi(page: Page): Promise<void> {
  const bytes = smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Melody'),
        smfEvent.tempo(0, 500000),
        smfEvent.meter(0, 4, 4),
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.noteOn(0, 0, 61, 96),
        smfEvent.noteOff(960, 0, 60),
        smfEvent.noteOff(960, 0, 61),
      ),
    ],
    { format: 0, ppq: 480 },
  );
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
    name: 'keyboard-appearance.mid',
    mimeType: 'audio/midi',
    buffer: Buffer.from(bytes),
  });
  await expect(page.locator('.piano-note')).toHaveCount(2);
}

async function previewKeyboardMidi(page: Page, midi: number): Promise<void> {
  const key = page.locator(
    `[data-testid="keyboard-area"] .keyboard-key-center[data-midi="${midi}"]`,
  );
  const point = await centerOf(key);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await page.mouse.move(point.x + 40, point.y);
  await expect(page.locator('.piano-preview')).toBeVisible();
}

async function expectBlackKeyBand(
  band: Locator,
  keyShape: Locator,
  row: Locator,
): Promise<void> {
  await expect(band).toHaveCount(1);
  expect(await band.getAttribute('x')).toBe(await keyShape.getAttribute('x'));
  expect(await band.getAttribute('width')).toBe(
    await keyShape.getAttribute('width'),
  );
  expect(await band.getAttribute('height')).toBe(
    await row.getAttribute('height'),
  );
  const bandStroke = await band.evaluate(
    (element) => getComputedStyle(element).stroke,
  );
  expect(bandStroke).not.toBe('none');
  expect(bandStroke).toBe(
    await keyShape.evaluate((element) => getComputedStyle(element).stroke),
  );
}

test('鍵盤の境界と黒鍵発光の幅を鍵の形に合わせる', async ({ page }) => {
  await page.goto('/');
  const blackKey = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key--black[data-midi="61"]',
  );
  await expect(blackKey).toBeVisible();
  const midi = 61;
  const keyShape = blackKey.locator('.keyboard-key-shape');

  expect(
    await blackKey
      .locator('.keyboard-key-center')
      .evaluate((element) => getComputedStyle(element).stroke),
  ).toBe('none');

  await openMidi(page);
  const activeGlow = page
    .locator(
      `[data-testid="tonnetz-area"] .tonnetz-node[data-midi="61"][data-glow="active"] .tonnetz-node-active-glow`,
    )
    .first();
  await expect(activeGlow).toBeVisible();
  const activeOutline = await activeGlow.evaluate((element) => {
    const glow = getComputedStyle(element);
    const base = getComputedStyle(
      element.parentElement?.querySelector(
        '.tonnetz-node-base',
      ) as SVGCircleElement,
    );
    return [glow.stroke, glow.strokeWidth, base.stroke, base.strokeWidth];
  });
  expect(activeOutline[0]).not.toBe('none');
  expect(Number.parseFloat(activeOutline[1] ?? '0')).toBeGreaterThan(0);
  expect(activeOutline[0]).toBe(activeOutline[2]);
  expect(activeOutline[1]).toBe(activeOutline[3]);

  const activeBand = page.locator(
    `[data-testid="keyboard-area"] .pitch-band[data-band-midi="${midi}"][data-glow="active"]`,
  );
  const pitchRow = page.locator(`.piano-row[data-midi="${midi}"]`);
  await expectBlackKeyBand(activeBand, keyShape, pitchRow);

  await previewKeyboardMidi(page, midi);

  const blackBand = page.locator(
    `[data-testid="keyboard-area"] .pitch-band[data-band-midi="${midi}"][data-glow="preview"]`,
  );
  await expectBlackKeyBand(blackBand, keyShape, pitchRow);
  const whiteActiveBand = page.locator(
    '[data-testid="keyboard-area"] .pitch-band[data-band-midi="60"][data-glow="active"]',
  );
  await expect(whiteActiveBand).toHaveCount(1);
  expect(
    await whiteActiveBand.evaluate(
      (element) => getComputedStyle(element).stroke,
    ),
  ).toBe('none');
  expect(
    await whiteActiveBand.evaluate((whiteBand) => {
      const blackBand = document.querySelector(
        '[data-testid="keyboard-area"] .pitch-band[data-band-midi="61"][data-glow="preview"]',
      );
      return (
        blackBand !== null &&
        Boolean(
          whiteBand.compareDocumentPosition(blackBand) &
          Node.DOCUMENT_POSITION_FOLLOWING,
        )
      );
    }),
  ).toBe(true);

  const nodeGlow = page
    .locator(`[data-testid="tonnetz-area"] .tonnetz-node[data-midi="${midi}"]`)
    .first()
    .locator('.tonnetz-node-preview-glow');
  await expect(nodeGlow).toBeVisible();
  const outline = await nodeGlow.evaluate((element) => {
    const glow = getComputedStyle(element);
    const base = getComputedStyle(
      element.parentElement?.querySelector(
        '.tonnetz-node-base',
      ) as SVGCircleElement,
    );
    return {
      glowStroke: glow.stroke,
      glowWidth: glow.strokeWidth,
      baseStroke: base.stroke,
      baseWidth: base.strokeWidth,
    };
  });
  expect(outline.glowStroke).not.toBe('none');
  expect(Number.parseFloat(outline.glowWidth)).toBeGreaterThan(0);
  expect(outline.glowStroke).toBe(outline.baseStroke);
  expect(outline.glowWidth).toBe(outline.baseWidth);

  const whiteKey = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key--white[data-midi="60"]',
  );
  const whiteMidi = 60;
  await page.mouse.up();
  await previewKeyboardMidi(page, whiteMidi);
  const whiteBand = page.locator(
    `[data-testid="keyboard-area"] .pitch-band[data-band-midi="${whiteMidi}"][data-glow="preview"]`,
  );
  const whiteKeyWidth = await whiteKey
    .locator('.keyboard-key-shape')
    .getAttribute('width');
  expect(await whiteBand.getAttribute('width')).toBe(whiteKeyWidth);
  await page.mouse.up();

  const noteShape = page
    .locator('.piano-note[data-midi="61"] .piano-note-shape')
    .first();
  const notePoint = await centerOf(noteShape);
  await page.mouse.click(notePoint.x, notePoint.y);
  const selectedGlow = page
    .locator(
      '[data-testid="tonnetz-area"] .tonnetz-node[data-midi="61"][data-glow="selected"] .tonnetz-node-active-glow',
    )
    .first();
  await expect(selectedGlow).toBeVisible();
  const selectedOutline = await selectedGlow.evaluate((element) => {
    const glow = getComputedStyle(element);
    const base = getComputedStyle(
      element.parentElement?.querySelector(
        '.tonnetz-node-base',
      ) as SVGCircleElement,
    );
    return [glow.stroke, glow.strokeWidth, base.stroke, base.strokeWidth];
  });
  expect(selectedOutline[0]).not.toBe('none');
  expect(Number.parseFloat(selectedOutline[1] ?? '0')).toBeGreaterThan(0);
  expect(selectedOutline[0]).toBe(selectedOutline[2]);
  expect(selectedOutline[1]).toBe(selectedOutline[3]);
  const selectedBand = page.locator(
    `[data-testid="keyboard-area"] .pitch-band[data-band-midi="${midi}"][data-glow="selected"]`,
  );
  await expectBlackKeyBand(selectedBand, keyShape, pitchRow);
});
