import { expect, test } from '@playwright/test';
import { openAppearanceDialog } from './toolbar';
import type { Locator, Page } from '@playwright/test';
import { centerOf } from './layout-geometry';
import { colorHueDifference } from './color-hue';
import { openFile } from './files';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';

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

function keyboardStep(page: Page, step: number): Locator {
  return page.locator(
    `[data-testid="keyboard-area"] .keyboard-key-center[data-step="${step}"]`,
  );
}

async function dragKeyboardPreview(page: Page, step: number): Promise<void> {
  const start = await centerOf(keyboardStep(page, step));
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(start.x + 40, start.y, { steps: 3 });
  await expect(page.locator('.piano-preview')).toBeVisible();
}

function tonnetzStep(page: Page, step: number): Locator {
  return page
    .locator(
      `[data-testid="tonnetz-area"] .tonnetz-node-base[data-step="${step}"]`,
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

async function dragRollPreview(
  page: Page,
  step: number,
  position: number,
): Promise<void> {
  const roll = await page.getByTestId('piano-roll-area').boundingBox();
  const row = await page
    .locator(`.piano-row[data-step="${step}"]`)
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
  await clickCenter(page, keyboardStep(page, 0));

  const bandGeometry = await Promise.all(
    ['tonnetz', 'keyboard', 'roll'].map(async (area) => {
      const band = page.locator(
        `[data-band-area="${area}"][data-band-step="0"]`,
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
      '.tonnetz-node[data-step="0"][data-glow="selected"] .tonnetz-node-active-glow',
    )
    .first()
    .evaluate((shape) => getComputedStyle(shape).fill);
  const selectedBandFills = await Promise.all(
    ['tonnetz', 'keyboard', 'roll'].map((area) =>
      page
        .locator(`[data-band-area="${area}"][data-band-step="0"]`)
        .evaluate((band) => getComputedStyle(band).fill),
    ),
  );
  expect(selectedBandFills).toEqual([
    selectedNodeFill,
    selectedNodeFill,
    selectedNodeFill,
  ]);

  const row = page.locator('.piano-row[data-step="0"]');
  const rowHeight = Number(await row.getAttribute('height'));
  const whiteKey = await page
    .locator('.keyboard-key--white[data-step="0"] .keyboard-key-shape')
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
    fill('.keyboard-key[data-step="0"] .keyboard-key-shape'),
    fill('.tonnetz-node[data-step="0"] .tonnetz-node-base'),
  ]);
  const csColors = await Promise.all([
    fill('.keyboard-key[data-step="1"] .keyboard-key-shape'),
    fill('.tonnetz-node[data-step="1"] .tonnetz-node-base'),
  ]);
  const csScaleFlags = await Promise.all([
    page
      .locator('.keyboard-key[data-step="1"]')
      .first()
      .getAttribute('data-in-scale'),
    page
      .locator('.tonnetz-node[data-step="1"]')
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
  await clickCenter(page, keyboardStep(page, -9));
  await seekToStart(page);
  await page.keyboard.press('Escape');

  const notes = page.locator(
    '.tonnetz-node[data-step="-9"][data-glow="active"][data-sub-glow="true"]',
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
  await clickCenter(page, keyboardStep(page, -9));
  await seekToStart(page);
  await page.keyboard.press('Escape');

  const measureTonnetzShape = async () => {
    const node = page.locator('.tonnetz-node[data-sub-glow="true"]').first();
    return node.evaluate((element) => {
      const base = element.querySelector('.tonnetz-node-base');
      const ring = element.querySelector('.tonnetz-node-sub-glow-outline');
      const label = element.querySelector('.tonnetz-node-label');
      const edge = document.querySelector('.tonnetz-edge');
      if (base === null || ring === null || edge === null)
        throw new Error('トネッツ図の図形を取得できません。');
      return {
        radius: Number(base.getAttribute('r')),
        nodeBorderWidth: Number.parseFloat(getComputedStyle(base).strokeWidth),
        ringRadius: Number(ring.getAttribute('r')),
        ringWidth: Number.parseFloat(getComputedStyle(ring).strokeWidth),
        labelFontSize:
          label === null
            ? null
            : Number.parseFloat(getComputedStyle(label).fontSize),
        edgeWidth: Number.parseFloat(getComputedStyle(edge).strokeWidth),
      };
    });
  };

  const defaultShape = await measureTonnetzShape();
  expect(defaultShape).toEqual({
    radius: 28,
    nodeBorderWidth: 1,
    ringRadius: 31.4,
    ringWidth: 2.8,
    labelFontSize: 13,
    edgeWidth: 1,
  });

  await page.getByRole('button', { name: '音高を拡大' }).click();
  const pitchRow = page.locator('.piano-row[data-step="-9"]');
  await expect
    .poll(async () => Number(await pitchRow.getAttribute('height')))
    .toBeCloseTo(20);
  const compactShape = await measureTonnetzShape();
  expect(compactShape.radius).toBeCloseTo(35);
  expect(compactShape.ringRadius).toBeCloseTo(39.25);
  expect(compactShape.ringWidth).toBeCloseTo(3.5);
  expect(compactShape.nodeBorderWidth).toBeCloseTo(1.25);
  expect(compactShape.labelFontSize).toBeCloseTo(16.25);
  expect(compactShape.edgeWidth).toBeCloseTo(1.25);

  await page.getByRole('button', { name: '音高を拡大' }).click();
  await expect
    .poll(async () => Number(await pitchRow.getAttribute('height')))
    .toBeCloseTo(25);
  const zoomedShape = await measureTonnetzShape();
  expect(zoomedShape.radius).toBeCloseTo(43.75);
  expect(zoomedShape.ringRadius).toBeCloseTo(49.0625);
  expect(zoomedShape.ringWidth).toBeCloseTo(4.375);
  expect(zoomedShape.nodeBorderWidth).toBeCloseTo(1.5625);
  expect(zoomedShape.labelFontSize).toBeCloseTo(20.3125);
  expect(zoomedShape.edgeWidth).toBeCloseTo(1.5625);

  const zoomOut = page.getByRole('button', { name: '音高を縮小' });
  await zoomOut.click();
  await expect
    .poll(async () => Number(await pitchRow.getAttribute('height')))
    .toBeCloseTo(20);
  await expect(page.locator('.tonnetz-node-label')).not.toHaveCount(0);
  for (let index = 0; index < 4; index += 1) await zoomOut.click();
  await expect(page.locator('.tonnetz-node-label')).toHaveCount(0);
  await expect(page.locator('.tonnetz-node-base').first()).toBeAttached();
});

test('shows an unlit pitch preview in every region while dragging in the roll', async ({
  page,
}) => {
  await ready(page);
  await dragRollPreview(page, -9, 0.22);

  await expect(
    page
      .locator(
        '.tonnetz-node[data-step="-9"][data-preview-glow="true"]:not([data-glow])',
      )
      .first(),
  ).toBeVisible();
  for (const area of ['tonnetz', 'keyboard', 'roll']) {
    await expect(
      page.locator(
        `.pitch-band[data-band-area="${area}"][data-band-step="-9"][data-glow="preview"]`,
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
  await page.getByRole('button', { name: '音高を拡大' }).click();
  await page.getByRole('button', { name: '音高を拡大' }).click();
  await clickCenter(page, keyboardStep(page, 4));
  await seekToStart(page);
  await page.keyboard.press('Escape');
  await expect(
    page.locator('.tonnetz-node[data-step="4"][data-glow="active"]').first(),
  ).toBeVisible();
  await dragKeyboardPreview(page, 4);

  const node = page
    .locator(
      '.tonnetz-node[data-step="4"][data-glow="active"][data-preview-glow="true"]',
    )
    .first();
  await expect(node).toBeVisible();
  await expect(
    page.locator('.pitch-band[data-band-area="tonnetz"][data-band-step="4"]'),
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
  await dragRollPreview(page, -9, 0.72);

  const headX = await page
    .locator('.head-overlay .edit-head-line')
    .getAttribute('x1');
  const previewX = await page.locator('.piano-preview-shape').getAttribute('x');
  expect(Number(previewX)).toBeCloseTo(Number(headX), 5);
  for (const [area, testId] of [
    ['tonnetz', 'tonnetz-area'],
    ['keyboard', 'keyboard-area'],
    ['roll', 'piano-roll-area'],
  ] as const) {
    await expect(
      page.locator(
        `[data-testid="${testId}"] [data-band-area="${area}"][data-band-step="-9"][data-glow="preview"]`,
      ),
    ).toBeVisible();
  }
  await expect(
    page
      .locator(
        '[data-testid="tonnetz-area"] .tonnetz-node[data-step="-9"][data-preview-glow="true"]',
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
  await openFile(page, 'glow-tracks.mid', multiTrackMidi());
  await dragKeyboardPreview(page, 4);

  const node = page
    .locator(
      '.tonnetz-node[data-step="4"][data-glow="active"][data-preview-glow="true"]',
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
  for (const step of [0, 4, 7]) {
    await clickCenter(page, keyboardStep(page, step));
  }
  await page.getByRole('button', { name: '音高を拡大' }).click();
  await page.getByRole('button', { name: '音高を拡大' }).click();

  const lowerOctaveSteps = [-12, -8, -5];
  for (const lowerStep of lowerOctaveSteps) {
    await expect(
      page
        .locator(
          `.tonnetz-node[data-step="${lowerStep}"][data-sub-glow="true"]`,
        )
        .first(),
    ).toBeVisible();
    for (const area of ['keyboard', 'roll']) {
      await expect(
        page.locator(
          `[data-band-area="${area}"][data-band-step="${lowerStep}"]`,
        ),
      ).toHaveCount(0);
    }
  }

  const subGlowNode = page
    .locator('.tonnetz-node[data-step="-12"][data-sub-glow="true"]')
    .first();
  const subGlowFill = await subGlowNode
    .locator('.tonnetz-node-base')
    .evaluate((shape) => getComputedStyle(shape).fill);
  const unlitFill = await page
    .locator('.tonnetz-node:not([data-glow]) .tonnetz-node-base')
    .first()
    .evaluate((shape) => getComputedStyle(shape).fill);
  expect(subGlowFill).toBe(unlitFill);

  const ringColor = await subGlowNode
    .locator('.tonnetz-node-sub-glow-outline')
    .evaluate((ring) => getComputedStyle(ring).stroke);
  const noteColor = await page
    .locator('.piano-note[data-step="0"]')
    .locator('.piano-note-shape')
    .evaluate((shape) => getComputedStyle(shape).fill);
  expect(ringColor).toBe(noteColor);
  await page.screenshot({ path: 'test-results/g1-sub-glow.png' });

  const start = await centerOf(
    page
      .locator(
        '.tonnetz-node[data-step="-12"][data-sub-glow="true"] .tonnetz-node-base',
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
    '.tonnetz-node[data-in-scale="true"][data-preview-glow="true"][data-pitch="-39,24"]',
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
    page.locator('.tonnetz-node[data-pitch="-26,16"][data-sub-glow="true"]'),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/g1-sub-glow-drag.png' });
  await page.mouse.up();
});
test('keeps selected piano notes selected away from the head and clears scene glow', async ({
  page,
}) => {
  await ready(page);
  for (const step of [0, 4, 7]) {
    await clickCenter(page, keyboardStep(page, step));
  }

  const selectedNote = page.locator('.piano-note[data-step="0"]');
  await clickCenter(page, selectedNote.locator('.piano-note-shape'));
  await expect(selectedNote).toHaveAttribute('data-selected', 'true');
  await expect(
    page.locator('.tonnetz-node[data-step="0"][data-glow="selected"]').first(),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/f2-selected.png' });
  const selectedFill = await selectedNote
    .locator('.piano-note-shape')
    .evaluate((shape) => getComputedStyle(shape).fill);
  const ordinaryNote = page.locator(
    '.piano-note[data-step="4"] .piano-note-shape',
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
    page.locator('.tonnetz-node[data-step="0"][data-glow]'),
  ).toHaveCount(0);
  await expect(page.locator('[data-band-step="0"]')).toHaveCount(0);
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
    page.locator('.tonnetz-node[data-step="0"][data-glow="selected"]').first(),
  ).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(selectedNote).toHaveAttribute('data-selected', 'false');
  await expect(
    page.locator('.tonnetz-node[data-step="0"][data-glow="active"]').first(),
  ).toBeVisible();
});

test('selecting an active note changes only its piano body and keeps every shared glow color', async ({
  page,
}) => {
  await ready(page);
  await openFile(page, 'glow-tracks.mid', multiTrackMidi());

  const appearance = await openAppearanceDialog(page);
  await appearance.getByLabel('音の配色').selectOption('custom');
  const glow = appearance.locator('fieldset').filter({ hasText: '共通発光' });
  await glow.getByText('共通発光の詳細設定', { exact: true }).click();
  for (const kind of ['面', '背景']) {
    await setSliderValue(
      glow.getByRole('slider', {
        name: `共通発光 ${kind} 発光中の不透明度（スライダー）`,
      }),
      0.42,
    );
    await setSliderValue(
      glow.getByRole('slider', {
        name: `共通発光 ${kind} 選択中の不透明度（スライダー）`,
      }),
      0.42,
    );
  }
  await appearance.getByRole('button', { name: '閉じる' }).click();

  const note = page.locator('.piano-note[data-step="0"]');
  const noteShape = note.locator('.piano-note-shape');
  const noteBounds = await noteShape.boundingBox();
  if (noteBounds === null) throw new Error('ノートの位置がありません。');
  const glowLayers = async () =>
    page.evaluate(() => {
      const elements = [
        ...document.querySelectorAll(
          '.tonnetz-node[data-step="0"][data-glow] .tonnetz-node-active-glow, [data-band-area="keyboard"][data-band-step="0"], [data-band-area="roll"][data-band-step="0"]',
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
  const start = await centerOf(tonnetzStep(page, 4));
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
      .locator('.tonnetz-node[data-step="4"][data-preview-glow="true"]')
      .first(),
  ).toBeVisible();
  await expect(
    page.locator('[data-band-area="tonnetz"][data-band-step="4"]'),
  ).toHaveAttribute('data-glow', 'preview');
  const previewOpacities = await Promise.all(
    ['tonnetz', 'keyboard', 'roll'].map((area) =>
      page
        .locator(`[data-band-area="${area}"][data-band-step="4"]`)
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
  await openFile(page, 'glow-tracks.mid', multiTrackMidi());

  const fills = await Promise.all(
    [0, 4].map(async (step) => {
      const node = page
        .locator(
          `.tonnetz-node[data-step="${step}"][data-glow="active"] .tonnetz-node-active-glow`,
        )
        .first();
      const note = page.locator(
        `.piano-note[data-step="${step}"] .piano-note-shape`,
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
        .locator(`[data-band-area="${area}"][data-band-step="0"]`)
        .evaluate((band) => Number(getComputedStyle(band).opacity)),
    ),
  );
  expect(activeOpacities).toEqual([0.22, 1, 0.22]);
  await page.screenshot({ path: 'test-results/f2-tracks.png' });
});
