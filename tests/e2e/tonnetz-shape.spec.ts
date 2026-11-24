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
