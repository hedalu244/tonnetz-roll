import { expect, test } from '@playwright/test';
import type { Page } from '@playwright/test';
import { centerOf } from './layout-geometry';

async function openShape(page: Page) {
  await page.getByText('表示', { exact: true }).click();
  await page
    .getByRole('button', { name: 'トネッツ図の形…', exact: true })
    .click();
  const dialog = page.getByRole('dialog', {
    name: 'トネッツ図の形',
    exact: true,
  });
  await expect(dialog).toBeVisible();
  return dialog;
}

test('changes geometry immediately, preserves row alignment and restores settings after reload', async ({
  page,
}) => {
  await page.goto('/');
  const node = page.locator(
    '.tonnetz-node[data-pitch="-6,4"] .tonnetz-node-base',
  );
  const before = await node.getAttribute('cx');
  const y = await node.getAttribute('cy');
  const dialog = await openShape(page);
  const preset = dialog.getByLabel('トネッツ図のプリセット');
  for (const id of [
    'orthogonal',
    'orthogonal-compact',
    'triangular',
    'triangular-compact',
    'wicki-hayden',
    'janko',
  ]) {
    await preset.selectOption(id);
    await expect(preset).toHaveValue(id);
  }
  await preset.selectOption('triangular');
  await expect(node).not.toHaveAttribute('cx', before!);
  await expect(node).toHaveAttribute('cy', y!);
  const triangularX = await node.getAttribute('cx');
  const mirror = dialog.getByRole('button', { name: '左右反転' });
  await mirror.click();
  await expect(preset).toHaveValue('custom');
  const mirroredX = await node.getAttribute('cx');
  const mirroredTriangular = {
    axes: [
      {
        interval: { two: -1, three: 1 },
        horizontalLength: -1 / Math.sqrt(3),
      },
      {
        interval: { two: -6, three: 4 },
        horizontalLength: 10 / Math.sqrt(3),
      },
    ],
    edges: [
      { two: -1, three: 1 },
      { two: -6, three: 4 },
      { two: 5, three: -3 },
    ],
    nodeScale: Math.sqrt(37 / 3) / 5,
  };
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(mirroredTriangular);
  await expect(page).toHaveTitle('Untitled - Tonnetz Roll');
  await page.reload();
  await expect(node).toHaveAttribute('cx', mirroredX!);
  const restored = await openShape(page);
  const restoredPreset = restored.getByLabel('トネッツ図のプリセット');
  await expect(restoredPreset).toHaveValue('custom');
  await expect(node).toHaveAttribute('cx', mirroredX!);
  await restored.getByRole('button', { name: '左右反転' }).click();
  await expect(restoredPreset).toHaveValue('triangular');
  await expect(node).toHaveAttribute('cx', triangularX!);
  await restoredPreset.selectOption('janko');
  await expect(restoredPreset).toHaveValue('janko');
  await expect(page.locator('.tonnetz-node-label')).toHaveCount(0);
  await restored.getByRole('button', { name: '既定に戻す' }).click();
  await expect(node).toHaveAttribute('cx', before!);
  await restored.getByRole('button', { name: '閉じる' }).click();
  await expect(restored).toHaveCount(0);
});

test('switches Tonnetz node labels to spelled pitch classes and restores the setting', async ({
  page,
}) => {
  await page.goto('/');
  const shape = await openShape(page);
  await shape.getByLabel('トネッツ図のプリセット').selectOption('wicki-hayden');
  const label = page.locator(
    '.tonnetz-node[data-pitch="4,-2"] .tonnetz-node-label',
  );
  await expect(label).toHaveText('A#');
  await shape.getByRole('button', { name: '閉じる' }).click();

  await page.getByText('表示', { exact: true }).click();
  const spellingCheck = page.getByRole('button', {
    name: 'トネッツ図の音名で異名同音を区別',
    exact: true,
  });
  await expect(spellingCheck).toHaveAttribute('aria-pressed', 'false');
  await spellingCheck.click();
  await expect(label).toHaveText('B♭');

  await page.getByText('表示', { exact: true }).click();
  await expect(spellingCheck).toHaveAttribute('aria-pressed', 'true');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .layout?.tonnetzSpelledLabels,
      ),
    )
    .toBe(true);
  await page.reload();
  await expect(label).toHaveText('B♭');

  await page.getByText('表示', { exact: true }).click();
  const restoredCheck = page.getByRole('button', {
    name: 'トネッツ図の音名で異名同音を区別',
    exact: true,
  });
  await expect(restoredCheck).toHaveAttribute('aria-pressed', 'true');
  await restoredCheck.click();
  await expect(label).toHaveText('A#');
});

test('keeps existing note coordinates while keyboard input uses the selected shape', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => ({
        createWritable: async () => ({
          write: async (bytes: Uint8Array) => {
            document.documentElement.dataset.savedProject =
              new TextDecoder().decode(bytes);
          },
          close: async () => undefined,
        }),
      }),
    });
  });
  await page.goto('/');
  const key = page.locator('.keyboard-key-center[data-step="4"]');
  const point = await centerOf(key);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  const dialog = await openShape(page);
  await dialog.getByLabel('トネッツ図のプリセット').selectOption('janko');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  const jankoKey = page.locator('.keyboard-key-center[data-step="-1"]');
  const jankoPoint = await centerOf(jankoKey);
  await page.mouse.click(jankoPoint.x, jankoPoint.y);
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await page.keyboard.press('Control+s');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-project',
    /formatVersion/,
  );
  const saved = JSON.parse(
    (await page.locator('html').getAttribute('data-saved-project'))!,
  );
  expect(
    saved.project.notes.map(
      (note: { pitch: { two: number; three: number } }) => note.pitch,
    ),
  ).toEqual([
    { two: -6, three: 4 },
    { two: 11, three: -7 },
  ]);
});

test('edits a custom axis length, changes new keyboard pitches, and restores the shape', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => ({
        createWritable: async () => ({
          write: async (bytes: Uint8Array) => {
            document.documentElement.dataset.savedProject =
              new TextDecoder().decode(bytes);
          },
          close: async () => undefined,
        }),
      }),
    });
  });
  await page.goto('/');
  const node = page.locator(
    '.tonnetz-node[data-pitch="-6,4"] .tonnetz-node-base',
  );
  const beforeX = Number(await node.getAttribute('cx'));
  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="8"]',
  );
  await expect(key).toBeVisible();
  const keyPoint = await centerOf(key);
  await page.mouse.click(keyPoint.x, keyPoint.y);
  await expect(page.locator('.piano-note')).toHaveCount(1);

  const dialog = await openShape(page);
  const preset = dialog.getByLabel('トネッツ図のプリセット');
  await preset.selectOption('custom');
  const axisLength = dialog.getByLabel('軸2の横の長さ');
  await expect(axisLength).toHaveValue('-3');
  await axisLength.fill('-4');
  await axisLength.press('Enter');
  await expect(preset).toHaveValue('custom');
  await expect(node).not.toHaveAttribute('cx', String(beforeX));
  const afterX = Number(await node.getAttribute('cx'));
  expect(beforeX - afterX).toBeCloseTo(16, 1);

  await dialog.getByRole('button', { name: '閉じる' }).click();
  const head = page.locator('.head-overlay .edit-head-line');
  const oldHeadX = Number(await head.getAttribute('x1'));
  const timeAxis = await page.getByTestId('time-axis-area').boundingBox();
  if (timeAxis === null) throw new Error('時間軸を取得できません。');
  await page.mouse.click(
    timeAxis.x + timeAxis.width * 0.65,
    timeAxis.y + timeAxis.height / 2,
  );
  await expect
    .poll(async () => Number(await head.getAttribute('x1')))
    .not.toBe(oldHeadX);
  await page.mouse.click(keyPoint.x, keyPoint.y);
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await page.keyboard.press('Control+s');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-project',
    /formatVersion/,
  );
  const saved = JSON.parse(
    (await page.locator('html').getAttribute('data-saved-project'))!,
  ) as {
    project: {
      notes: readonly { pitch: Readonly<{ two: number; three: number }> }[];
    };
  };
  expect(saved.project.notes.map(({ pitch }) => pitch)).toEqual([
    { two: -12, three: 8 },
    { two: 7, three: -4 },
  ]);

  const customShape = {
    axes: [
      { interval: { two: 5, three: -3 }, horizontalLength: 4 },
      { interval: { two: -6, three: 4 }, horizontalLength: -4 },
    ],
    edges: [
      { two: 5, three: -3 },
      { two: -6, three: 4 },
      { two: -1, three: 1 },
    ],
    nodeScale: 0.5,
  };
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(customShape);
  await page.reload();
  const restored = await openShape(page);
  await expect(restored.getByLabel('トネッツ図のプリセット')).toHaveValue(
    'custom',
  );
  await expect(restored.getByLabel('軸2の横の長さ')).toHaveValue('-4');
});

test('edits axis intervals and edges, and rejects non-three-limit input', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => ({
        createWritable: async () => ({
          write: async (bytes: Uint8Array) => {
            document.documentElement.dataset.savedProject =
              new TextDecoder().decode(bytes);
          },
          close: async () => undefined,
        }),
      }),
    });
  });
  await page.goto('/');
  const dialog = await openShape(page);
  await dialog.getByRole('button', { name: '既定に戻す' }).click();
  await dialog.getByLabel('トネッツ図のプリセット').selectOption('custom');
  const axisInterval = dialog.getByLabel('軸2の音程');
  await axisInterval.fill('8192/6561');
  await axisInterval.press('Enter');
  await expect(axisInterval).toHaveValue('8192/6561');
  await dialog.getByRole('button', { name: '閉じる' }).click();

  const key = page.locator(
    '[data-testid="keyboard-area"] .keyboard-key-center[data-step="4"]',
  );
  await expect(key).toBeVisible();
  const point = await centerOf(key);
  await page.mouse.click(point.x, point.y);
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await page.keyboard.press('Control+s');
  await expect(page.locator('html')).toHaveAttribute(
    'data-saved-project',
    /formatVersion/,
  );
  const saved = JSON.parse(
    (await page.locator('html').getAttribute('data-saved-project'))!,
  ) as {
    project: {
      notes: readonly { pitch: Readonly<{ two: number; three: number }> }[];
    };
  };
  expect(saved.project.notes.map(({ pitch }) => pitch)).toEqual([
    { two: 13, three: -8 },
  ]);

  const shapeDialog = await openShape(page);
  const addInput = shapeDialog.getByLabel('追加する辺の音程');
  const shapeBeforeEdge = {
    axes: [
      { interval: { two: 5, three: -3 }, horizontalLength: 4 },
      { interval: { two: 13, three: -8 }, horizontalLength: -3 },
    ],
    edges: [
      { two: 5, three: -3 },
      { two: -6, three: 4 },
      { two: -1, three: 1 },
    ],
    nodeScale: 0.5,
  };
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(shapeBeforeEdge);
  const edgeCountBeforeDraft = await page.locator('.tonnetz-edge').count();
  await addInput.fill('9/8');
  await shapeDialog.getByRole('heading', { name: '辺', exact: true }).click();
  await expect(addInput).toHaveValue('9/8');
  await expect(page.locator('.tonnetz-edge')).toHaveCount(edgeCountBeforeDraft);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(shapeBeforeEdge);
  await addInput.press('Enter');
  const fourthEdge = page.locator('.tonnetz-edge--3');
  await expect(fourthEdge.first()).toBeVisible();
  await expect(addInput).toHaveValue('');
  const withAddedEdge = {
    axes: [
      { interval: { two: 5, three: -3 }, horizontalLength: 4 },
      { interval: { two: 13, three: -8 }, horizontalLength: -3 },
    ],
    edges: [
      { two: 5, three: -3 },
      { two: -6, three: 4 },
      { two: -1, three: 1 },
      { two: -3, three: 2 },
    ],
    nodeScale: 0.5,
  };
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(withAddedEdge);

  await shapeDialog.getByRole('button', { name: '辺4を削除' }).click();
  await expect(fourthEdge).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(shapeBeforeEdge);
  await addInput.fill('9/8');
  await shapeDialog.getByRole('button', { name: '辺を追加' }).click();
  await expect(fourthEdge.first()).toBeVisible();
  await expect(addInput).toHaveValue('');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(withAddedEdge);

  const edgeCountBeforeDelete = await page.locator('.tonnetz-edge').count();
  await shapeDialog.getByRole('button', { name: '辺3を削除' }).click();
  await expect(fourthEdge).toHaveCount(0);
  await expect
    .poll(async () => page.locator('.tonnetz-edge').count())
    .toBeLessThan(edgeCountBeforeDelete);

  const afterDelete = {
    ...withAddedEdge,
    edges: [
      { two: 5, three: -3 },
      { two: -6, three: 4 },
      { two: -3, three: 2 },
    ],
  };
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(afterDelete);

  const edgeCountBeforeInvalid = await page.locator('.tonnetz-edge').count();
  await addInput.fill('5/4');
  await shapeDialog.getByRole('button', { name: '辺を追加' }).click();
  await expect(addInput).toHaveValue('5/4');
  await expect(addInput).toHaveAttribute('aria-invalid', 'true');
  await expect(page.locator('.tonnetz-edge')).toHaveCount(
    edgeCountBeforeInvalid,
  );
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(afterDelete);

  const firstEdge = shapeDialog.getByLabel('辺1の音程');
  await firstEdge.fill('81/64');
  await firstEdge.press('Enter');
  await expect(page.getByRole('alert')).toContainText(
    'トネッツ図の形の設定が無効です。',
  );
  await expect(firstEdge).toHaveValue('32/27');
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          JSON.parse(localStorage.getItem('tonnetz-roll.settings') ?? '{}')
            .tonnetzShape,
      ),
    )
    .toEqual(afterDelete);

  await page.reload();
  const restored = await openShape(page);
  await expect(restored.getByLabel('トネッツ図のプリセット')).toHaveValue(
    'custom',
  );
  await expect(restored.getByLabel('軸2の音程')).toHaveValue('8192/6561');
  await expect(restored.getByLabel('辺3の音程')).toHaveValue('9/8');
});

test('keeps the nonmodal panel beside the diagram at a narrow width and supports Escape and outside dismissal', async ({
  page,
}) => {
  await page.setViewportSize({ width: 960, height: 720 });
  await page.goto('/');
  const dialog = await openShape(page);
  const panel = await dialog.boundingBox();
  const diagram = await page.getByTestId('tonnetz-area').boundingBox();
  if (panel === null || diagram === null)
    throw new Error('形のパネルと図がありません。');
  expect(panel.x).toBeGreaterThanOrEqual(diagram.x + diagram.width);
  expect(panel.x + panel.width).toBeLessThanOrEqual(960);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await openShape(page);
  const key = await centerOf(
    page.locator('.keyboard-key-center[data-step="0"]'),
  );
  await page.mouse.click(key.x, key.y);
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.piano-note')).toHaveCount(1);
});

test('keeps the custom shape editor inside the viewport and allows scrolling to reset', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const dialog = await openShape(page);
  const preset = dialog.getByLabel('トネッツ図のプリセット');
  await preset.selectOption('custom');
  await expect(dialog.getByLabel('追加する辺の音程')).toBeVisible();
  const ratioField = dialog.getByLabel('軸1の音程');
  const numericField = dialog.getByLabel('軸1の横の長さ');
  const ratioStyle = await ratioField.evaluate((input) => {
    const style = getComputedStyle(input);
    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor,
      borderStyle: style.borderStyle,
      borderWidth: style.borderWidth,
      color: style.color,
      height: style.height,
    };
  });
  const numericStyle = await numericField.evaluate((input) => {
    const style = getComputedStyle(input);
    return {
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor,
      borderStyle: style.borderStyle,
      borderWidth: style.borderWidth,
      color: style.color,
      height: style.height,
    };
  });
  expect(ratioStyle).toEqual(numericStyle);

  const bounds = await dialog.boundingBox();
  if (bounds === null) throw new Error('形のパネルがありません。');
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(800);
  await page.screenshot({
    path: 'test-results/tonnetz-shape-custom-dialog.png',
  });

  const reset = dialog.getByRole('button', { name: '既定に戻す' });
  await reset.scrollIntoViewIfNeeded();
  const headerBounds = await dialog
    .locator('.tonnetz-shape-header')
    .boundingBox();
  if (headerBounds === null)
    throw new Error('形のパネルの見出しがありません。');
  expect(headerBounds.y).toBeGreaterThanOrEqual(bounds.y);
  expect(headerBounds.y + headerBounds.height).toBeLessThanOrEqual(
    bounds.y + bounds.height,
  );
  await reset.click();
  await expect(preset).toHaveValue('orthogonal');
});

test('resets the previous stored shape format and shows a settings notice', async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem(
      'tonnetz-roll.settings',
      JSON.stringify({
        version: 0,
        tonnetzShape: {
          preset: 'triangular',
          shear: 0.5,
          mirrored: true,
        },
      }),
    );
  });
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText(
    '保存した設定のトネッツ図の形に未知の項目があり、無視しました。',
  );
  const dialog = await openShape(page);
  await expect(dialog.getByLabel('トネッツ図のプリセット')).toHaveValue(
    'orthogonal',
  );
  await expect(
    dialog.getByLabel('トネッツ図のプリセット').locator('option:checked'),
  ).toHaveText('直交トネッツ(綴りどおり)');
});
