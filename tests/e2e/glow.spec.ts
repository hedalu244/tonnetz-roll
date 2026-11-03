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

async function setSliderValue(locator: Locator, value: number): Promise<void> {
  await locator.evaluate((element, nextValue) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    if (!setter) throw new Error('range入力を更新できません。');
    setter.call(element, String(nextValue));
    element.dispatchEvent(new Event('input', { bubbles: true }));
    element.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
  await expect(locator).toHaveValue(String(value));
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

async function dragKeyboardPreview(page: Page, midi: number): Promise<void> {
  const start = await centerOf(keyboardMidi(page, midi));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y, { steps: 3 });
  await expect(page.locator('.piano-preview')).toBeVisible();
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
    name: 'glow-tracks.mid',
    mimeType: 'audio/midi',
    buffer: Buffer.from(bytes),
  });
  await expect(page.locator('.piano-note')).toHaveCount(2);
}

async function dragRollPreview(
  page: Page,
  midi: number,
  position: number,
): Promise<void> {
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page
    .locator(`.piano-row[data-midi="${midi}"]`)
    .boundingBox();
  if (roll === null || row === null)
    throw new Error('ピアノロールのセル座標を取得できません。');
  const start = {
    x: roll.x + roll.width * position,
    y: row.y + row.height / 2,
  };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y, { steps: 3 });
  await expect(page.locator('.piano-preview')).toBeVisible();
}

async function seekToStart(page: Page): Promise<void> {
  const axis = await page.getByTestId('time-axis-area').boundingBox();
  if (axis === null) throw new Error('時間軸の座標を取得できません。');
  await page.mouse.click(axis.x + 5, axis.y + axis.height / 2);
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
      '.tonnetz-node[data-midi="60"][data-glow="selected"] .tonnetz-node-active-glow',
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

test('paints matching pitch classes from the Scene styles', async ({
  page,
}) => {
  await ready(page);
  const fill = async (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((shape) => getComputedStyle(shape).fill);
  const cColors = await Promise.all([
    fill('.keyboard-key[data-midi="60"] .keyboard-key-shape'),
    fill('.tonnetz-node[data-midi="60"] .tonnetz-node-base'),
  ]);
  const csColors = await Promise.all([
    fill('.keyboard-key[data-midi="61"] .keyboard-key-shape'),
    fill('.tonnetz-node[data-midi="61"] .tonnetz-node-base'),
  ]);
  const csScaleFlags = await Promise.all([
    page
      .locator('.keyboard-key[data-midi="61"]')
      .first()
      .getAttribute('data-in-scale'),
    page
      .locator('.tonnetz-node[data-midi="61"]')
      .first()
      .getAttribute('data-in-scale'),
  ]);
  const lightness = (color: string | undefined) =>
    Number(color?.match(/^oklch\(([\d.]+)/)?.[1]);

  expect(cColors[0]).toBe(cColors[1]);
  expect(csColors[0]).toBe(csColors[1]);
  expect(csScaleFlags).toEqual(['false', 'false']);
  expect(lightness(csColors[0])).toBeLessThan(lightness(cColors[0]));
});

test('rings every visible same-pitch node in a single-note section', async ({
  page,
}) => {
  await ready(page);
  await clickCenter(page, keyboardMidi(page, 51));
  await seekToStart(page);
  await page.keyboard.press('Escape');

  const notes = page.locator(
    '.tonnetz-node[data-midi="51"][data-glow="active"][data-sub-glow="true"]',
  );
  expect(await notes.count()).toBeGreaterThan(1);
  await expect(
    notes.first().locator('.tonnetz-node-sub-glow-outline'),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/h1-note.png' });
});

test('scales Tonnetz rings, strokes, and labels with the pitch zoom and hides small labels', async ({
  page,
}) => {
  await ready(page);
  await clickCenter(page, keyboardMidi(page, 51));
  await seekToStart(page);
  await page.keyboard.press('Escape');

  const measureTonnetzShape = async () => {
    const node = page.locator('.tonnetz-node[data-sub-glow="true"]').first();
    return node.evaluate((element) => {
      const base = element.querySelector('.tonnetz-node-base');
      const ring = element.querySelector('.tonnetz-node-sub-glow-outline');
      const label = element.querySelector('.tonnetz-node-label');
      const edge = document.querySelector('.tonnetz-edge');
      if (base === null || ring === null || label === null || edge === null)
        throw new Error('トネッツ図の図形を取得できません。');
      return {
        radius: Number(base.getAttribute('r')),
        nodeBorderWidth: Number.parseFloat(getComputedStyle(base).strokeWidth),
        ringRadius: Number(ring.getAttribute('r')),
        ringWidth: Number.parseFloat(getComputedStyle(ring).strokeWidth),
        labelFontSize: Number.parseFloat(getComputedStyle(label).fontSize),
        edgeWidth: Number.parseFloat(getComputedStyle(edge).strokeWidth),
      };
    });
  };

  const defaultShape = await measureTonnetzShape();
  expect(defaultShape).toEqual({
    radius: 28,
    nodeBorderWidth: 1,
    ringRadius: 31,
    ringWidth: 2,
    labelFontSize: 13,
    edgeWidth: 1,
  });

  await page.getByRole('button', { name: '音高を拡大' }).click();
  const pitchRow = page.locator('.piano-row[data-midi="51"]');
  await expect
    .poll(async () => Number(await pitchRow.getAttribute('height')))
    .toBeCloseTo(20);
  const zoomedShape = await measureTonnetzShape();
  expect(zoomedShape.radius).toBeCloseTo(35);
  expect(zoomedShape.ringRadius).toBeCloseTo(38.75);
  expect(zoomedShape.ringWidth).toBeCloseTo(2.5);
  expect(zoomedShape.nodeBorderWidth).toBeCloseTo(1.25);
  expect(zoomedShape.labelFontSize).toBeCloseTo(16.25);
  expect(zoomedShape.edgeWidth).toBeCloseTo(1.25);

  const zoomOut = page.getByRole('button', { name: '音高を縮小' });
  await zoomOut.click();
  await zoomOut.click();
  await expect
    .poll(async () => Number(await pitchRow.getAttribute('height')))
    .toBeCloseTo(12.8);
  await expect(page.locator('.tonnetz-node-label').first()).toBeAttached();

  await zoomOut.click();
  await expect
    .poll(async () => Number(await pitchRow.getAttribute('height')))
    .toBeCloseTo(10.24);
  await expect(page.locator('.tonnetz-node-label')).toHaveCount(0);
  await expect(page.locator('.tonnetz-node-base').first()).toBeAttached();
});

test('shows an unlit pitch preview in every region while dragging in the roll', async ({
  page,
}) => {
  await ready(page);
  await dragRollPreview(page, 51, 0.22);

  await expect(
    page
      .locator(
        '.tonnetz-node[data-midi="51"][data-preview-glow="true"]:not([data-glow])',
      )
      .first(),
  ).toBeVisible();
  for (const area of ['tonnetz', 'keyboard', 'roll']) {
    await expect(
      page.locator(
        `.pitch-band[data-band-area="${area}"][data-band-midi="51"][data-glow="preview"]`,
      ),
    ).toBeVisible();
  }
  await page.screenshot({ path: 'test-results/h1-preview-unlit.png' });
  await page.mouse.up();
});

test('keeps same-color preview over a lit pitch as a separate layer', async ({
  page,
}) => {
  await ready(page);
  await clickCenter(page, keyboardMidi(page, 51));
  await seekToStart(page);
  await page.keyboard.press('Escape');
  await expect(
    page.locator('.tonnetz-node[data-midi="51"][data-glow="active"]').first(),
  ).toBeVisible();
  await dragKeyboardPreview(page, 51);

  const node = page
    .locator(
      '.tonnetz-node[data-midi="51"][data-glow="active"][data-preview-glow="true"]',
    )
    .first();
  await expect(node).toBeVisible();
  await expect(
    page.locator('.pitch-band[data-band-area="tonnetz"][data-band-midi="51"]'),
  ).toHaveCount(2);
  const opacities = await node.evaluate((element) => {
    const base = element.querySelector('.tonnetz-node-base');
    const activeGlow = element.querySelector('.tonnetz-node-active-glow');
    const preview = element.querySelector('.tonnetz-node-preview-glow');
    const label = element.querySelector('.tonnetz-node-label');
    if (
      base === null ||
      activeGlow === null ||
      preview === null ||
      label === null
    )
      throw new Error('ノードの発光層またはラベルがありません。');
    return {
      node: getComputedStyle(element).opacity,
      base: getComputedStyle(base).fillOpacity,
      baseFill: getComputedStyle(base).fill,
      activeGlowFill: getComputedStyle(activeGlow).fill,
      preview: getComputedStyle(preview).fillOpacity,
      previewFill: getComputedStyle(preview).fill,
      label: getComputedStyle(label).fill,
    };
  });
  expect(opacities.node).toBe('1');
  expect(opacities.base).toBe('1');
  expect(opacities.preview).toBe('0.45');
  expect(opacities.label).not.toBe('none');
  expect(opacities.activeGlowFill).toBe(opacities.previewFill);
  expect(opacities.baseFill).not.toBe(opacities.previewFill);
  await expect(node.locator('.tonnetz-node-label')).toBeVisible();
  await page.screenshot({ path: 'test-results/h1-preview-same-color.png' });
  await page.mouse.up();
});

test('shows the roll input anchor and preview bands while nodes glow', async ({
  page,
}) => {
  await ready(page);
  await dragRollPreview(page, 51, 0.72);

  const headX = await page.locator('.edit-head-line').getAttribute('x1');
  const previewX = await page.locator('.piano-preview-shape').getAttribute('x');
  expect(Number(previewX)).toBeCloseTo(Number(headX), 5);
  for (const [area, testId] of [
    ['tonnetz', 'tonnetz-area'],
    ['keyboard', 'keyboard-area'],
    ['roll', 'piano-roll-area'],
  ] as const) {
    await expect(
      page.locator(
        `[data-testid="${testId}"] [data-band-area="${area}"][data-band-midi="51"][data-glow="preview"]`,
      ),
    ).toBeVisible();
  }
  await expect(
    page
      .locator(
        '[data-testid="tonnetz-area"] .tonnetz-node[data-midi="51"][data-preview-glow="true"]',
      )
      .first(),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/h1-preview-far.png' });
  await page.mouse.up();
});

test('keeps track glow colors independent while previewing another track pitch', async ({
  page,
}) => {
  await ready(page);
  await openMidi(page, multiTrackMidi());
  await dragKeyboardPreview(page, 64);

  const node = page
    .locator(
      '.tonnetz-node[data-midi="64"][data-glow="active"][data-preview-glow="true"]',
    )
    .first();
  await expect(node).toBeVisible();
  const colors = await node.evaluate((element) => {
    const base = element.querySelector('.tonnetz-node-base');
    const preview = element.querySelector('.tonnetz-node-preview-glow');
    const ring = element.querySelector('.tonnetz-node-sub-glow-outline');
    const previewRing = element.querySelector(
      '.tonnetz-node-preview-sub-glow-outline',
    );
    if (
      base === null ||
      preview === null ||
      ring === null ||
      previewRing === null
    )
      throw new Error('ノードの音高層またはピッチクラス層がありません。');
    return {
      base: getComputedStyle(base).fill,
      preview: getComputedStyle(preview).fill,
      ring: getComputedStyle(ring).stroke,
      previewRing: getComputedStyle(previewRing).stroke,
    };
  });
  expect(colors.base).not.toBe(colors.preview);
  expect(colors.ring).not.toBe(colors.previewRing);
  await page.screenshot({ path: 'test-results/h1-preview-other-track.png' });
  await page.mouse.up();
});

test('shows octave sub-glow only on Tonnetz nodes and preserves their fill', async ({
  page,
}) => {
  await ready(page);
  for (const midi of [60, 64, 67]) {
    await clickCenter(page, keyboardMidi(page, midi));
  }

  const lowerOctaveMidis = [48, 52, 55];
  for (const lowerMidi of lowerOctaveMidis) {
    await expect(
      page
        .locator(
          `.tonnetz-node[data-midi="${lowerMidi}"][data-sub-glow="true"]`,
        )
        .first(),
    ).toBeVisible();
    for (const area of ['keyboard', 'roll']) {
      await expect(
        page.locator(
          `[data-band-area="${area}"][data-band-midi="${lowerMidi}"]`,
        ),
      ).toHaveCount(0);
    }
  }

  const subGlowNode = page
    .locator('.tonnetz-node[data-midi="48"][data-sub-glow="true"]')
    .first();
  const subGlowFill = await subGlowNode
    .locator('.tonnetz-node-base')
    .evaluate((shape) => getComputedStyle(shape).fill);
  const unlitFill = await page
    .locator(
      '.tonnetz-node[data-midi="62"]:not([data-glow]) .tonnetz-node-base',
    )
    .first()
    .evaluate((shape) => getComputedStyle(shape).fill);
  expect(subGlowFill).toBe(unlitFill);

  const ringColor = await subGlowNode
    .locator('.tonnetz-node-sub-glow-outline')
    .evaluate((ring) => getComputedStyle(ring).stroke);
  const noteColor = await page
    .locator('.piano-note[data-midi="60"]')
    .locator('.piano-note-shape')
    .evaluate((shape) => getComputedStyle(shape).fill);
  expect(ringColor).toBe(noteColor);
  await page.screenshot({ path: 'test-results/g1-sub-glow.png' });

  const start = await centerOf(
    page
      .locator(
        '.tonnetz-node[data-midi="48"][data-sub-glow="true"] .tonnetz-node-base',
      )
      .first(),
  );
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  if (roll === null) throw new Error('ピアノロールの座標を取得できません。');
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(roll.x + 80, roll.y + roll.height / 2, { steps: 5 });
  await expect(page.locator('.piano-preview')).toBeVisible();
  const previewNode = page.locator(
    '.tonnetz-node[data-in-scale="true"][data-preview-glow="true"][data-midi="48"]',
  );
  await expect(previewNode).toBeVisible();
  const previewNodeStyle = await previewNode.evaluate((node) => {
    const base = node.querySelector('.tonnetz-node-base');
    const preview = node.querySelector('.tonnetz-node-preview-glow');
    const label = node.querySelector('.tonnetz-node-label');
    if (base === null || preview === null || label === null)
      throw new Error('プレビューのノード要素がありません。');
    return {
      opacity: getComputedStyle(node).opacity,
      baseOpacity: getComputedStyle(base).fillOpacity,
      previewOpacity: getComputedStyle(preview).fillOpacity,
      labelFill: getComputedStyle(label).fill,
    };
  });
  expect(previewNodeStyle.opacity).toBe('1');
  expect(previewNodeStyle.baseOpacity).toBe('1');
  expect(previewNodeStyle.previewOpacity).toBe('0.45');
  expect(previewNodeStyle.labelFill).not.toBe('none');
  await expect(
    page.locator('.tonnetz-node[data-midi="52"][data-sub-glow="true"]'),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/g1-sub-glow-drag.png' });
  await page.mouse.up();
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

test('selecting an active note changes only its piano body and keeps every shared glow color', async ({
  page,
}) => {
  await ready(page);
  await openMidi(page, multiTrackMidi());

  await page.getByRole('button', { name: '配色' }).click();
  const appearance = page.getByRole('dialog', { name: '配色', exact: true });
  await appearance.getByLabel('音の配色').selectOption('custom');
  const glow = appearance.locator('fieldset').filter({ hasText: '共通発光' });
  await glow.getByText('共通発光の詳細設定', { exact: true }).click();
  for (const kind of ['面', '背景']) {
    await setSliderValue(
      glow.getByRole('slider', {
        name: `共通発光 ${kind} 発光中の不透明度`,
      }),
      0.42,
    );
    await setSliderValue(
      glow.getByRole('slider', {
        name: `共通発光 ${kind} 選択中の不透明度`,
      }),
      0.42,
    );
  }
  await appearance.getByRole('button', { name: '閉じる' }).click();

  const note = page.locator('.piano-note[data-midi="60"]');
  const noteShape = note.locator('.piano-note-shape');
  const noteBounds = await noteShape.boundingBox();
  if (noteBounds === null) throw new Error('ノートの位置がありません。');
  const glowLayers = async () =>
    page.evaluate(() => {
      const elements = [
        ...document.querySelectorAll(
          '.tonnetz-node[data-midi="60"][data-glow] .tonnetz-node-active-glow, [data-band-area="keyboard"][data-band-midi="60"], [data-band-area="roll"][data-band-midi="60"]',
        ),
      ];
      const rings = [
        ...document.querySelectorAll(
          '.tonnetz-node[data-sub-glow="true"] .tonnetz-node-sub-glow-outline',
        ),
      ];
      return {
        fills: elements.map((element) => getComputedStyle(element).fill),
        opacities: elements.map((element) => getComputedStyle(element).opacity),
        rings: rings.map((element) => getComputedStyle(element).stroke).sort(),
      };
    });

  const activeColors = await glowLayers();
  expect(activeColors.fills.length).toBeGreaterThan(2);
  expect(activeColors.rings.length).toBeGreaterThan(0);
  await page.mouse.click(
    noteBounds.x + noteBounds.width / 2,
    noteBounds.y + noteBounds.height / 2,
  );
  await expect(note).toHaveAttribute('data-selected', 'true');
  const selectedColors = await glowLayers();
  expect(selectedColors).toEqual(activeColors);
  await page.keyboard.press('Escape');
  await expect(note).toHaveAttribute('data-selected', 'false');
  await expect.poll(glowLayers).toEqual(activeColors);
});

test('keeps preview bands and the piano ghost translucent while dragging from Tonnetz', async ({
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
    page
      .locator('.tonnetz-node[data-midi="64"][data-preview-glow="true"]')
      .first(),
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
    .locator('.piano-preview-shape')
    .evaluate((shape) => Number(getComputedStyle(shape).fillOpacity));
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
          `.tonnetz-node[data-midi="${midi}"][data-glow="active"] .tonnetz-node-active-glow`,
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
  expect(activeOpacities).toEqual([0.22, 1, 0.22]);
  await page.screenshot({ path: 'test-results/f2-tracks.png' });
});
