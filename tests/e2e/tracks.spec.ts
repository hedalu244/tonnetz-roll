import { expect, test } from '@playwright/test';
import { openAppearanceDialog, openTrackPanelMenu } from './toolbar';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import {
  isButtonPointerInput,
  type PointerBinding,
} from '../../src/application/config';
import { openFile } from './files';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';

import { mapPointerContext } from '../fixtures/mouse-bindings';
import {
  installSavedSettings,
  expectSavedSettingsAccepted,
} from './saved-settings';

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

async function readSoundSource(
  page: import('@playwright/test').Page,
  targetName: 'keyboard' | 'tonnetz' | 'background' | 'notes' | 'glow',
): Promise<string> {
  return page.evaluate((target) => {
    const settings = JSON.parse(
      localStorage.getItem('tonnetz-roll.settings') ?? '{}',
    ) as Readonly<{
      appearance: Readonly<
        Record<
          'keyboard' | 'tonnetz' | 'background' | 'notes' | 'glow',
          Readonly<{ soundSource: string }>
        >
      >;
    }>;
    return settings.appearance[target].soundSource;
  }, targetName);
}

test('switches track, unlocks notes, toggles visibility, and collapses the list', async ({
  page,
}) => {
  await page.goto('/');
  await openFile(page, 'tracks.mid', tracksMidi());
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
  await expect(melodyLock).toBeHidden();
  await expect(melodyVisibility).toBeHidden();

  const melodyMuteX = await page
    .getByRole('button', { name: 'Melody をミュート' })
    .evaluate((button) => button.getBoundingClientRect().x);
  const harmonyMuteX = await page
    .getByRole('button', { name: 'Harmony をミュート' })
    .evaluate((button) => button.getBoundingClientRect().x);
  expect(melodyMuteX).toBe(harmonyMuteX);

  await harmonyName.click();
  await expect(harmonyName).toHaveAttribute('aria-pressed', 'true');
  await expect(melodyLock).toBeVisible();
  await expect(melodyVisibility).toBeVisible();
  await expect(melodyLock).toBeEnabled();
  await expect(melodyLock).toHaveAttribute('aria-pressed', 'true');
  await expect(melodyLock.locator('[data-icon]')).toHaveAttribute(
    'data-icon',
    'lock',
  );

  await melodyVisibility.click();
  await expect(melodyVisibility).toHaveAttribute('aria-pressed', 'false');
  await expect(page.locator('.piano-note')).toHaveCount(1);
  await melodyName.click();
  await expect(melodyVisibility).toBeHidden();
  await expect(page.locator('.piano-note')).toHaveCount(2);
  await harmonyName.click();
  await expect(melodyVisibility).toBeEnabled();
  await expect(melodyVisibility).toHaveAttribute('aria-pressed', 'false');
  await expect(melodyVisibility.locator('[data-icon]')).toHaveAttribute(
    'data-icon',
    'eye-off',
  );
  await melodyVisibility.click();

  await melodyName.click();
  const harmonyLock = page.getByRole('button', { name: 'Harmony をロック' });
  await expect(harmonyLock).toBeEnabled();
  await expect(harmonyLock).toHaveAttribute('aria-pressed', 'true');
  await expect(harmonyLock.locator('[data-icon]')).toHaveAttribute(
    'data-icon',
    'lock',
  );
  await harmonyLock.click();
  await expect(harmonyLock).toHaveAttribute('aria-pressed', 'false');
  await harmonyName.click();
  await expect(harmonyLock).toBeHidden();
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
  await expect(
    page.getByRole('button', { name: 'Harmony を表示' }),
  ).toBeVisible();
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

  await page.getByRole('button', { name: 'トラック一覧を最小化' }).click();
  await expect(page.locator('.track-panel')).toHaveClass(
    /track-panel--minimized/,
  );
  await expect(page.locator('.track-row-color')).toHaveCount(0);
  await page.getByRole('button', { name: 'トラック一覧を元に戻す' }).click();
  await expect(page.locator('.track-panel')).not.toHaveClass(
    /track-panel--minimized/,
  );
});

test('changes track visibility and mute icons with their states', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'トラックを追加' }).click();
  await page.getByRole('button', { name: 'Track 1', exact: true }).click();

  const visibility = page.getByRole('button', { name: 'Track 2 を表示' });
  const mute = page.getByRole('button', { name: 'Track 2 をミュート' });
  await expect(visibility.locator('[data-icon]')).toHaveAttribute(
    'data-icon',
    'eye',
  );
  await visibility.click();
  await expect(visibility.locator('[data-icon]')).toHaveAttribute(
    'data-icon',
    'eye-off',
  );
  await expect(mute.locator('[data-icon]')).toHaveAttribute(
    'data-icon',
    'speaker',
  );
  await mute.click();
  await expect(mute.locator('[data-icon]')).toHaveAttribute(
    'data-icon',
    'speaker-off',
  );
});

test('aligns one-line track panel header icons at 160 pixels', async ({
  page,
}) => {
  await page.goto('/');
  const panel = page.locator('.track-panel');
  await panel.evaluate((element) => {
    const panelElement = element as HTMLElement;
    panelElement.style.width = '160px';
    panelElement.style.minWidth = '160px';
  });

  const add = page.getByRole('button', { name: 'トラックを追加' });
  const menu = page.locator('.track-panel-header .menu > summary');
  const minimize = page.getByRole('button', { name: 'トラック一覧を最小化' });
  const [panelBox, headerBox, addBox, menuBox, minimizeBox] = await Promise.all(
    [
      panel.boundingBox(),
      page.locator('.track-panel-header').boundingBox(),
      add.boundingBox(),
      menu.boundingBox(),
      minimize.boundingBox(),
    ],
  );
  if (
    panelBox === null ||
    headerBox === null ||
    addBox === null ||
    menuBox === null ||
    minimizeBox === null
  )
    throw new Error('トラック一覧の見出しを表示できません。');

  expect(panelBox.width).toBe(160);
  expect(headerBox.height).toBeLessThan(30);
  expect(addBox.y).toBe(menuBox.y);
  expect(menuBox.y).toBe(minimizeBox.y);
  expect(addBox.height).toBe(minimizeBox.height);
  expect(menuBox.height).toBe(minimizeBox.height);
});

test('keeps the paste-to-source-track menu check after reopening', async ({
  page,
}) => {
  await page.goto('/');
  await openTrackPanelMenu(page);
  const pasteToSource = page.getByRole('button', {
    name: 'コピー元のトラックに貼り付け',
  });
  await expect(pasteToSource).toHaveAttribute('aria-pressed', 'false');
  await pasteToSource.click();

  await openTrackPanelMenu(page);
  await expect(pasteToSource).toHaveAttribute('aria-pressed', 'true');
});

test('captures edit-target and other track rows in both themes', async ({
  page,
}, testInfo) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'トラックを追加' }).click();
  await expect(page.locator('.track-row')).toHaveCount(2);
  await expect(page.locator('.track-row[data-edit-target="true"]')).toHaveCount(
    1,
  );

  for (const theme of ['light', 'dark'] as const) {
    const appearance = await openAppearanceDialog(page);
    await appearance.getByLabel('テーマ').selectOption(theme);
    await appearance.getByRole('button', { name: '閉じる' }).click();
    await page.locator('.track-panel').screenshot({
      path: testInfo.outputPath(`track-rows-${theme}.png`),
    });
  }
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

  const firstName = page
    .locator('.track-row')
    .nth(0)
    .locator('.track-row-name');
  const thirdName = page
    .locator('.track-row')
    .nth(2)
    .locator('.track-row-name');
  const firstBox = await firstName.boundingBox();
  const thirdBox = await thirdName.boundingBox();
  if (firstBox === null || thirdBox === null)
    throw new Error('track name button is not visible');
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
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(page.locator('.track-row')).toHaveCount(3);
  await expect(
    page.getByRole('button', { name: 'Lead', exact: true }),
  ).toBeVisible();
});

test('uses the color handle to select a track and keeps Enter button behavior', async ({
  page,
}) => {
  await page.goto('/');
  const addTrack = page.getByRole('button', { name: 'トラックを追加' });
  await addTrack.click();
  await addTrack.click();

  const firstRow = page.locator('.track-row').nth(0);
  const secondRow = page.locator('.track-row').nth(1);
  const editTargetHandle = secondRow.getByRole('button', {
    name: 'Track 2 を編集対象にする（ドラッグで並べ替え）',
  });
  await editTargetHandle.click();
  await expect(secondRow).toHaveAttribute('data-edit-target', 'true');
  await expect(editTargetHandle).toHaveAttribute('aria-pressed', 'true');

  const firstName = firstRow.getByRole('button', {
    name: 'Track 1',
    exact: true,
  });
  await firstName.focus();
  await page.keyboard.press('Enter');
  await expect(firstRow).toHaveAttribute('data-edit-target', 'true');

  const secondVisibility = page.getByRole('button', {
    name: 'Track 2 を表示',
  });
  await secondVisibility.focus();
  await page.keyboard.press('Enter');
  await expect(secondVisibility).toHaveAttribute('aria-pressed', 'false');

  const secondSolo = page.getByRole('button', { name: 'Track 2 をソロ' });
  await secondSolo.focus();
  await page.keyboard.press('Enter');
  await expect(secondSolo).toHaveAttribute('aria-pressed', 'true');
});

test('cancels a track reorder with Escape or an added right button', async ({
  page,
}) => {
  await page.goto('/');
  const addTrack = page.getByRole('button', { name: 'トラックを追加' });
  await addTrack.click();
  await addTrack.click();
  const originalOrder = await page
    .locator('.track-row')
    .evaluateAll((rows) =>
      rows.map((row) => row.getAttribute('data-track-id')),
    );
  const firstName = page
    .locator('.track-row')
    .nth(0)
    .locator('.track-row-name');
  const thirdName = page
    .locator('.track-row')
    .nth(2)
    .locator('.track-row-name');
  const firstBox = await firstName.boundingBox();
  const thirdBox = await thirdName.boundingBox();
  if (firstBox === null || thirdBox === null)
    throw new Error('track name button is not visible');
  const firstPoint = {
    x: firstBox.x + firstBox.width / 2,
    y: firstBox.y + firstBox.height / 2,
  };
  const thirdPoint = {
    x: thirdBox.x + thirdBox.width / 2,
    y: thirdBox.y + thirdBox.height / 2,
  };

  await page.mouse.move(firstPoint.x, firstPoint.y);
  await page.mouse.down();
  await page.mouse.move(thirdPoint.x, thirdPoint.y, { steps: 4 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect
    .poll(() =>
      page
        .locator('.track-row')
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute('data-track-id')),
        ),
    )
    .toEqual(originalOrder);

  await page.mouse.move(firstPoint.x, firstPoint.y);
  await page.mouse.down();
  await page.mouse.move(thirdPoint.x, thirdPoint.y, { steps: 4 });
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(thirdPoint.x + 2, thirdPoint.y + 2);
  await page.mouse.up();
  await page.mouse.up({ button: 'right' });
  await expect
    .poll(() =>
      page
        .locator('.track-row')
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute('data-track-id')),
        ),
    )
    .toEqual(originalOrder);
});

test('loads changed track bindings from saved settings', async ({ page }) => {
  const defaults = createDefaultAppConfig();
  const bindings = mapPointerContext(
    defaults.mouse.bindings,
    'track-solo',
    (binding) =>
      binding.trigger.kind === 'click' &&
      binding.modifiers.length === 1 &&
      binding.modifiers[0] === 'alt'
        ? null
        : binding,
  );
  const changedBindings: PointerBinding[] = [
    ...bindings,
    {
      contexts: ['track-solo'],
      trigger: { kind: 'click', button: 'left' },
      modifiers: ['ctrl'],
      action: { kind: 'solo-track' },
    },
    {
      contexts: ['track-row'],
      trigger: { kind: 'drag', button: 'middle' },
      modifiers: [],
      action: { kind: 'reorder-track' },
    },
  ];
  await installSavedSettings(page, {
    preferences: defaults.preferences,
    mouse: {
      ...defaults.mouse,
      bindings: changedBindings,
    },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  const addTrack = page.getByRole('button', { name: 'トラックを追加' });
  await addTrack.click();
  await addTrack.click();

  const firstSolo = page.getByRole('button', { name: 'Track 1 をソロ' });
  const secondSolo = page.getByRole('button', { name: 'Track 2 をソロ' });
  const thirdSolo = page.getByRole('button', { name: 'Track 3 をソロ' });
  await firstSolo.click();
  await expect(firstSolo).toHaveAttribute('aria-pressed', 'true');
  await secondSolo.click({ modifiers: ['Control'] });
  await expect(secondSolo).toHaveAttribute('aria-pressed', 'true');
  await expect(firstSolo).toHaveAttribute('aria-pressed', 'false');
  await thirdSolo.click({ modifiers: ['Alt'] });
  await expect(secondSolo).toHaveAttribute('aria-pressed', 'true');
  await expect(thirdSolo).toHaveAttribute('aria-pressed', 'true');

  const firstName = page
    .locator('.track-row')
    .nth(0)
    .locator('.track-row-name');
  const thirdName = page
    .locator('.track-row')
    .nth(2)
    .locator('.track-row-name');
  const firstBox = await firstName.boundingBox();
  const thirdBox = await thirdName.boundingBox();
  if (firstBox === null || thirdBox === null)
    throw new Error('track name button is not visible');
  await page.mouse.move(
    firstBox.x + firstBox.width / 2,
    firstBox.y + firstBox.height / 2,
  );
  await page.mouse.down({ button: 'middle' });
  await page.mouse.move(
    thirdBox.x + thirdBox.width / 2,
    thirdBox.y + thirdBox.height / 2,
    { steps: 4 },
  );
  await page.mouse.up({ button: 'middle' });
  await expect(page.locator('.track-row').nth(2)).toHaveAttribute(
    'data-track-id',
    'track-1',
  );
});

test('edits track color through the shared picker with one undo step', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    let savedText = '';
    const handle = {
      getFile: async () => new File([savedText], 'Untitled.tonnetz.json'),
      createWritable: async () => ({
        write: async (bytes: Uint8Array) => {
          savedText = new TextDecoder().decode(bytes);
          document.documentElement.dataset.savedProject = savedText;
        },
        close: async () => undefined,
      }),
      queryPermission: async () => 'granted',
      requestPermission: async () => 'granted',
    };
    Object.defineProperty(window, 'showSaveFilePicker', {
      configurable: true,
      value: async () => handle,
    });
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: async () => [handle],
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'トラックを追加' }).click();
  const row = page.locator('.track-row').filter({
    has: page.getByRole('button', { name: 'Track 2 の色を選ぶ' }),
  });
  const swatch = row.getByRole('button', { name: 'Track 2 の色を選ぶ' });
  const automatic = row.getByRole('button', {
    name: 'Track 2 の色を既定に戻す',
  });
  const before = await row.evaluate((element) =>
    getComputedStyle(element).getPropertyValue('--note-color'),
  );

  await swatch.click();
  const picker = page.getByRole('dialog', { name: 'Track 2 の色選択' });
  const chroma = picker.getByRole('spinbutton', {
    name: 'Track 2 の C 数値',
  });
  await expect(picker).toBeVisible();
  await page.screenshot({
    path: testInfo.outputPath('p3a-04-review/track-picker.png'),
    fullPage: true,
  });
  await chroma.fill('0.55');
  await page.screenshot({
    path: testInfo.outputPath('p3a-04-review/track-picker-numeric.png'),
    fullPage: true,
  });
  await chroma.press('Enter');
  await expect(automatic).toBeDisabled();
  const hue = picker.getByRole('slider', {
    name: 'Track 2 の H スライダー',
  });
  const hueValue = Number(await hue.inputValue());
  await hue.evaluate((element, value) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    if (setter === undefined) throw new Error('range value setter is missing');
    setter.call(element, String(value));
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }, hueValue + 1);
  await expect(automatic).toBeDisabled();
  await page.getByText('ファイル', { exact: true }).click();
  await expect(automatic).toBeEnabled();
  await expect
    .poll(() =>
      row.evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--note-color'),
      ),
    )
    .not.toBe(before);

  await page.getByRole('button', { name: /^保存/ }).click();
  const serialized = await page
    .locator('html')
    .getAttribute('data-saved-project');
  expect(serialized).not.toBeNull();
  const savedProject = JSON.parse(serialized ?? 'null') as {
    project: {
      tracks: readonly { name: string; color: { c: number } | null }[];
    };
  };
  expect(
    savedProject.project.tracks.find(({ name }) => name === 'Track 2')?.color
      ?.c,
  ).toBe(0.55);

  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(automatic).toBeDisabled();
  expect(
    await row.evaluate((element) =>
      getComputedStyle(element).getPropertyValue('--note-color'),
    ),
  ).toBe(before);
  await page.getByRole('button', { name: 'やり直す', exact: true }).click();
  await expect(automatic).toBeEnabled();
  const redoneColor = await row.evaluate((element) =>
    getComputedStyle(element).getPropertyValue('--note-color'),
  );
  expect(redoneColor).not.toBe(before);
  await swatch.click();
  const updatedChroma = page.getByRole('spinbutton', {
    name: 'Track 2 の C 数値',
  });
  await updatedChroma.fill('0.56');
  await updatedChroma.press('Enter');
  await page
    .locator('.track-panel-header')
    .click({ position: { x: 40, y: 12 } });
  await expect(automatic).toBeEnabled();
  const autosavedColor = await row.evaluate((element) =>
    getComputedStyle(element).getPropertyValue('--note-color'),
  );

  await page.waitForFunction(
    () =>
      new Promise<boolean>((resolve) => {
        const opening = indexedDB.open('tonnetz-roll');
        opening.onerror = () => resolve(false);
        opening.onsuccess = () => {
          const database = opening.result;
          if (!database.objectStoreNames.contains('autosave')) {
            database.close();
            resolve(false);
            return;
          }
          const request = database
            .transaction('autosave', 'readonly')
            .objectStore('autosave')
            .get('current');
          request.onsuccess = () => {
            const record = request.result as { text?: unknown } | undefined;
            if (typeof record?.text !== 'string') {
              database.close();
              resolve(false);
              return;
            }
            const saved = JSON.parse(record.text) as {
              project: {
                tracks: readonly {
                  name: string;
                  color: { c: number } | null;
                }[];
              };
            };
            database.close();
            resolve(
              saved.project.tracks.some(
                ({ name, color }) => name === 'Track 2' && color?.c === 0.56,
              ),
            );
          };
          request.onerror = () => {
            database.close();
            resolve(false);
          };
        };
      }),
  );
  expect(autosavedColor).not.toBe(redoneColor);
  await page.getByText('ファイル', { exact: true }).click();
  await page.getByRole('button', { name: /^開く/ }).click();
  const replaceDialog = page.getByRole('dialog');
  await expect(replaceDialog).toContainText('保存していない変更があります');
  await page.getByRole('button', { name: '続行', exact: true }).click();
  await expect
    .poll(() =>
      row.evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--note-color'),
      ),
    )
    .toBe(redoneColor);
  await page.getByRole('button', { name: 'Track 2 の色を既定に戻す' }).click();
  await expect(
    page.getByRole('button', { name: 'Track 2 の色を既定に戻す' }),
  ).toBeDisabled();
});

test('commits one track color edit when the picker closes', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'トラックを追加' }).click();
  const row = page.locator('.track-row').filter({
    has: page.getByRole('button', { name: 'Track 2 の色を選ぶ' }),
  });
  const swatch = row.getByRole('button', { name: 'Track 2 の色を選ぶ' });
  const before = await row.evaluate((element) =>
    getComputedStyle(element).getPropertyValue('--note-color'),
  );
  await swatch.click();
  const slider = page.getByRole('slider', {
    name: 'Track 2 の L スライダー',
  });
  const bounds = await slider.boundingBox();
  if (bounds === null) throw new Error('track lightness range is not visible');
  await page.mouse.move(bounds.x + 12, bounds.y + bounds.height / 2);
  await page.mouse.down();
  await page.mouse.move(
    bounds.x + bounds.width * 0.85,
    bounds.y + bounds.height / 2,
  );
  await expect
    .poll(() =>
      row.evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--note-color'),
      ),
    )
    .not.toBe(before);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(
    page.getByRole('dialog', { name: 'Track 2 の色選択' }),
  ).toHaveCount(0);
  await expect(swatch).toBeFocused();
  await expect
    .poll(() =>
      row.evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--note-color'),
      ),
    )
    .not.toBe(before);
  await expect(
    page.getByRole('button', { name: 'Track 2 の色を既定に戻す' }),
  ).toBeEnabled();
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Track 2 の色を既定に戻す' }),
  ).toBeDisabled();
  await expect
    .poll(() =>
      row.evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--note-color'),
      ),
    )
    .toBe(before);
  await swatch.click();
  const directSlider = page.getByRole('slider', {
    name: 'Track 2 の H スライダー',
  });
  const directValue = Number(await directSlider.inputValue()) + 1;
  await directSlider.evaluate((element, value) => {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    if (setter === undefined) throw new Error('range value setter is missing');
    setter.call(element, String(value));
    element.dispatchEvent(new Event('input', { bubbles: true }));
  }, directValue);
  const automaticButton = page.getByRole('button', {
    name: 'Track 2 の色を既定に戻す',
  });
  await expect(automaticButton).toBeDisabled();
  await swatch.click();
  await expect(automaticButton).toBeEnabled();
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(automaticButton).toBeDisabled();

  await swatch.click();
  const lightnessNumber = page.getByRole('spinbutton', {
    name: 'Track 2 の L 数値',
  });
  await lightnessNumber.focus();
  await lightnessNumber.fill('0.63');
  await page
    .locator('.track-panel-header')
    .click({ position: { x: 40, y: 12 } });
  await expect(
    page.getByRole('button', { name: 'Track 2 の色を既定に戻す' }),
  ).toBeEnabled();
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'Track 2 の色を既定に戻す' }),
  ).toBeDisabled();

  await swatch.click();
  const keyboardSlider = page.getByRole('slider', {
    name: 'Track 2 の L スライダー',
  });
  await keyboardSlider.focus();
  await page.keyboard.down('ArrowRight');
  await expect
    .poll(() =>
      row.evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--note-color'),
      ),
    )
    .not.toBe(before);
  await page
    .locator('.track-panel-header')
    .click({ position: { x: 40, y: 12 } });
  await page.keyboard.up('ArrowRight');
  await expect(
    page.getByRole('dialog', { name: 'Track 2 の色選択' }),
  ).toHaveCount(0);
  await expect
    .poll(() =>
      row.evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--note-color'),
      ),
    )
    .not.toBe(before);
  await expect(
    page.getByRole('button', { name: 'Track 2 の色を既定に戻す' }),
  ).toBeEnabled();
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await swatch.click();
  const committedSlider = page.getByRole('slider', {
    name: 'Track 2 の L スライダー',
  });
  const committedBounds = await committedSlider.boundingBox();
  if (committedBounds === null)
    throw new Error('track lightness range is not visible');
  await page.mouse.move(
    committedBounds.x + 12,
    committedBounds.y + committedBounds.height / 2,
  );
  await page.mouse.down();
  await page.mouse.move(
    committedBounds.x + committedBounds.width * 0.85,
    committedBounds.y + committedBounds.height / 2,
  );
  await page.mouse.move(20, 20);
  await page.mouse.up();
  await page
    .locator('.track-panel-header')
    .click({ position: { x: 40, y: 12 } });
  const automatic = page.getByRole('button', {
    name: 'Track 2 の色を既定に戻す',
  });
  await expect(automatic).toBeEnabled();
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(automatic).toBeDisabled();
  await page.getByRole('button', { name: 'やり直す', exact: true }).click();
  await expect(automatic).toBeEnabled();
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(automatic).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Track 2 の色を既定に戻す' }),
  ).toBeDisabled();
  await swatch.focus();
  await page.keyboard.press('Space');
  await expect(
    page.getByRole('button', { name: '再生', exact: true }),
  ).toBeVisible();
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(page.locator('.track-row')).toHaveCount(1);
});

test('groups slider and numeric changes into one color history entry', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'トラックを追加' }).click();
  const row = page.locator('.track-row').filter({
    has: page.getByRole('button', { name: 'Track 2 の色を選ぶ' }),
  });
  const swatch = row.getByRole('button', { name: 'Track 2 の色を選ぶ' });
  const automatic = row.getByRole('button', {
    name: 'Track 2 の色を既定に戻す',
  });
  const before = await row.evaluate((element) =>
    getComputedStyle(element).getPropertyValue('--note-color'),
  );

  await swatch.click();
  const picker = page.getByRole('dialog', { name: 'Track 2 の色選択' });
  const chroma = picker.getByRole('spinbutton', {
    name: 'Track 2 の C 数値',
  });
  await chroma.fill('0.55');
  await chroma.press('Enter');
  const hue = picker.getByRole('slider', {
    name: 'Track 2 の H スライダー',
  });
  const hueValue = Number(await hue.inputValue());
  await hue.focus();
  await hue.press('ArrowRight');
  const lightness = picker.getByRole('slider', {
    name: 'Track 2 の L スライダー',
  });
  await lightness.focus();
  await lightness.press('ArrowRight');
  expect(Number(await hue.inputValue())).toBe(hueValue + 1);
  await expect(automatic).toBeDisabled();
  await page
    .locator('.track-panel-header')
    .click({ position: { x: 40, y: 12 } });
  await expect(automatic).toBeEnabled();

  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(automatic).toBeDisabled();
  await expect
    .poll(() =>
      row.evaluate((element) =>
        getComputedStyle(element).getPropertyValue('--note-color'),
      ),
    )
    .toBe(before);
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(page.locator('.track-row')).toHaveCount(1);
});

test('separate picker sessions create separate history entries', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'トラックを追加' }).click();
  const row = page.locator('.track-row').filter({
    has: page.getByRole('button', { name: 'Track 2 の色を選ぶ' }),
  });
  const swatch = row.getByRole('button', { name: 'Track 2 の色を選ぶ' });
  const automatic = row.getByRole('button', {
    name: 'Track 2 の色を既定に戻す',
  });
  const chroma = page.getByRole('spinbutton', {
    name: 'Track 2 の C 数値',
  });

  await swatch.click();
  await chroma.fill('0.4');
  await swatch.click();
  await expect(automatic).toBeEnabled();
  await swatch.click();
  await chroma.fill('0.5');
  await page.keyboard.press('Escape');
  await expect(automatic).toBeEnabled();

  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await swatch.click();
  await expect(chroma).toHaveValue('0.4');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(automatic).toBeDisabled();
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(page.locator('.track-row')).toHaveCount(1);
});

test('unchanged and restored track colors do not create history', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'トラックを追加' }).click();
  const row = page.locator('.track-row').filter({
    has: page.getByRole('button', { name: 'Track 2 の色を選ぶ' }),
  });
  const swatch = row.getByRole('button', { name: 'Track 2 の色を選ぶ' });

  await swatch.click();
  await swatch.click();
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(page.locator('.track-row')).toHaveCount(1);

  await page.getByRole('button', { name: 'トラックを追加' }).click();
  const restoredRow = page.locator('.track-row').filter({
    has: page.getByRole('button', { name: 'Track 2 の色を選ぶ' }),
  });
  const restoredSwatch = restoredRow.getByRole('button', {
    name: 'Track 2 の色を選ぶ',
  });
  await restoredSwatch.click();
  const chroma = page.getByRole('spinbutton', {
    name: 'Track 2 の C 数値',
  });
  const originalChroma = await chroma.inputValue();
  await chroma.fill('0.55');
  await chroma.press('Enter');
  await chroma.fill(originalChroma);
  await page.keyboard.press('Escape');
  await restoredSwatch.click();
  const hue = page.getByRole('spinbutton', {
    name: 'Track 2 の H 数値',
  });
  const originalHue = Number(await hue.inputValue());
  await hue.fill(String(originalHue + 360));
  await page.keyboard.press('Escape');
  await expect(
    restoredRow.getByRole('button', { name: 'Track 2 の色を既定に戻す' }),
  ).toBeDisabled();
  await page.getByRole('button', { name: '元に戻す', exact: true }).click();
  await expect(page.locator('.track-row')).toHaveCount(1);
});

test('keeps playback scene unchanged during a range draft and follows theme only for automatic colors', async ({
  page,
}) => {
  await page.goto('/');
  const appearance = await openAppearanceDialog(page);
  await appearance.getByLabel('音の配色').selectOption('custom');
  await appearance
    .locator('fieldset')
    .filter({ hasText: 'ノート' })
    .getByLabel('ノートの音の色', { exact: true })
    .selectOption('track');
  await appearance
    .locator('fieldset')
    .filter({ hasText: '共通発光' })
    .getByLabel('共通発光の音の色', { exact: true })
    .selectOption('track');
  await expect.poll(() => readSoundSource(page, 'notes')).toBe('track');
  await expect.poll(() => readSoundSource(page, 'glow')).toBe('track');
  await appearance.getByRole('button', { name: '閉じる' }).click();
  await openFile(page, 'tracks.mid', tracksMidi(19200));

  const melodyRow = page.locator('.track-row').filter({
    has: page.getByRole('button', { name: 'Melody', exact: true }),
  });
  const harmonyRow = page.locator('.track-row').filter({
    has: page.getByRole('button', { name: 'Harmony', exact: true }),
  });
  const harmonySwatch = harmonyRow.getByRole('button', {
    name: 'Harmony の色を選ぶ',
  });
  const note = page.locator('.piano-note[data-midi="64"] .piano-note-shape');
  const beforeNote = await note.evaluate(
    (shape) => getComputedStyle(shape).fill,
  );
  const undo = page.getByRole('button', { name: '元に戻す', exact: true });
  await expect(undo).toBeDisabled();
  const play = page.getByRole('button', { name: '再生', exact: true });
  await play.click();
  const stop = page.getByRole('button', { name: '停止', exact: true });
  await expect(stop).toBeVisible();

  await harmonySwatch.click();
  const picker = page.getByRole('dialog', { name: 'Harmony の色選択' });
  const lightness = picker.getByRole('slider', {
    name: 'Harmony の L スライダー',
  });
  await lightness.focus();
  const startValue = Number(await lightness.inputValue());
  const titleBeforeDraft = await page.title();
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await page.keyboard.down('ArrowRight');
  await expect(lightness).not.toHaveValue(String(startValue));
  await expect(undo).toBeDisabled({ timeout: 1000 });
  const playHead = page.locator('.head-overlay .play-head-line');
  const headBefore = await playHead.getAttribute('x1');
  await expect
    .poll(() => playHead.getAttribute('x1'), { timeout: 1500 })
    .not.toBe(headBefore);
  expect(await note.evaluate((shape) => getComputedStyle(shape).fill)).toBe(
    beforeNote,
  );
  expect(await page.title()).toBe(titleBeforeDraft);
  await expect(stop).toBeVisible();
  await page.keyboard.up('ArrowRight');
  await expect(undo).toBeDisabled();
  await expect
    .poll(() => note.evaluate((shape) => getComputedStyle(shape).fill))
    .toBe(beforeNote);
  await harmonySwatch.click();
  await expect(undo).toBeEnabled();
  await expect
    .poll(() => note.evaluate((shape) => getComputedStyle(shape).fill))
    .not.toBe(beforeNote);
  await expect(stop).toBeVisible();

  await undo.click();
  await expect(undo).toBeDisabled();
  await expect
    .poll(() => note.evaluate((shape) => getComputedStyle(shape).fill))
    .toBe(beforeNote);
  await page.getByRole('button', { name: 'やり直す', exact: true }).click();
  await expect
    .poll(() => note.evaluate((shape) => getComputedStyle(shape).fill))
    .not.toBe(beforeNote);
  const customColor = await harmonyRow.evaluate((row) =>
    getComputedStyle(row).getPropertyValue('--note-color'),
  );
  const automaticColor = await melodyRow.evaluate((row) =>
    getComputedStyle(row).getPropertyValue('--note-color'),
  );

  const appearanceAfterColor = await openAppearanceDialog(page);
  await appearanceAfterColor.getByLabel('テーマ').selectOption('light');
  await appearanceAfterColor.getByRole('button', { name: '閉じる' }).click();
  await expect
    .poll(() =>
      harmonyRow.evaluate((row) =>
        getComputedStyle(row).getPropertyValue('--note-color'),
      ),
    )
    .toBe(customColor);
  await expect
    .poll(() =>
      melodyRow.evaluate((row) =>
        getComputedStyle(row).getPropertyValue('--note-color'),
      ),
    )
    .not.toBe(automaticColor);
  await stop.click();
});

test('manages tracks during playback while percussion controls stay disabled', async ({
  page,
}) => {
  await page.goto('/');
  await openFile(page, 'tracks.mid', tracksMidi(19200));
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
  await page.getByRole('img', { name: 'Tonnetz Roll エディタ' }).focus();
  await page.keyboard.press('Space');
  await expect(
    page.getByRole('button', { name: '再生', exact: true }),
  ).toBeVisible();
  await expect(melodyMute).toHaveAttribute('aria-pressed', 'true');
});

test('minimized track list shows track colors aligned with the rows and switches the edit target', async ({
  page,
}) => {
  await page.goto('/');
  await openFile(page, 'tracks.mid', tracksMidi());

  const rowLayout = await page.locator('.track-row').evaluateAll((rows) =>
    rows.map((row) => {
      const rect = row.getBoundingClientRect();
      const colorHandle = row.querySelector('.track-row-color');
      if (colorHandle === null) throw new Error('色の取っ手がありません。');
      return {
        id: row.getAttribute('data-track-id'),
        y: rect.y,
        height: rect.height,
        color: getComputedStyle(colorHandle).backgroundColor,
      };
    }),
  );
  await page.getByRole('button', { name: 'トラック一覧を最小化' }).click();

  const chips = page.locator('.track-panel-chip');
  await expect(chips).toHaveCount(3);
  const chipLayout = await chips.evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return {
        id: element.getAttribute('data-track-id'),
        y: rect.y,
        height: rect.height,
        color: getComputedStyle(element, '::before').backgroundColor,
      };
    }),
  );
  expect(chipLayout.map(({ id }) => id)).toEqual(rowLayout.map(({ id }) => id));
  for (const [index, chip] of chipLayout.entries()) {
    const row = rowLayout[index];
    if (row === undefined) throw new Error('対応するトラック行がありません。');
    expect(Math.abs(chip.y - row.y)).toBeLessThanOrEqual(0.5);
    expect(Math.abs(chip.height - row.height)).toBeLessThanOrEqual(0.5);
    expect(chip.color).toBe(row.color);
  }

  const melodyChip = page.getByRole('button', {
    name: 'Melody を編集対象にする',
  });
  const harmonyChip = page.getByRole('button', {
    name: 'Harmony を編集対象にする',
  });
  const drumsChip = page.getByRole('button', {
    name: 'Drums を編集対象にする',
  });
  await expect(melodyChip).toHaveAttribute('aria-pressed', 'true');
  await expect(harmonyChip).toHaveAttribute('aria-pressed', 'false');
  await expect(drumsChip).toHaveAttribute('aria-pressed', 'false');
  await expect(drumsChip).toBeDisabled();
  await expect(harmonyChip).toHaveAttribute('title', 'Harmony');
  await expect(drumsChip).toHaveAttribute(
    'title',
    'Drums (打楽器: 分析対象外)',
  );
  await expect(page.locator('.track-panel')).toHaveText('');

  await harmonyChip.click();
  await expect(harmonyChip).toHaveAttribute('aria-pressed', 'true');
  await expect(melodyChip).toHaveAttribute('aria-pressed', 'false');
  const chipOrderBeforeDrag = await chips.evaluateAll((elements) =>
    elements.map((element) => element.getAttribute('data-track-id')),
  );
  await harmonyChip.dragTo(drumsChip, { steps: 6 });
  await expect
    .poll(() =>
      chips.evaluateAll((elements) =>
        elements.map((element) => element.getAttribute('data-track-id')),
      ),
    )
    .toEqual(chipOrderBeforeDrag);

  await melodyChip.dblclick({ steps: 2 });
  await page.getByRole('button', { name: 'トラック一覧を元に戻す' }).click();
  await expect(page.locator('.track-row-name-input')).toHaveCount(0);
  await expect
    .poll(() =>
      page
        .locator('.track-row')
        .evaluateAll((rows) =>
          rows.map((row) => row.getAttribute('data-track-id')),
        ),
    )
    .toEqual(rowLayout.map(({ id }) => id));
  await expect(
    page.locator('.track-row[data-edit-target="true"] .track-row-name'),
  ).toHaveText('Melody');

  await page.getByRole('button', { name: 'トラック一覧を最小化' }).click();
  let harmonyFocused = false;
  for (let tab = 0; tab < 80; tab += 1) {
    harmonyFocused = await harmonyChip.evaluate(
      (element) => element === document.activeElement,
    );
    if (harmonyFocused) break;
    await page.keyboard.press('Tab');
  }
  expect(harmonyFocused).toBe(true);
  await expect(harmonyChip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(harmonyChip).toHaveAttribute('aria-pressed', 'true');
  await expect(melodyChip).toHaveAttribute('aria-pressed', 'false');
  await page.screenshot({
    path: 'test-results/track-strip-chips.png',
    fullPage: true,
  });

  const restoreButton = page.getByRole('button', {
    name: 'トラック一覧を元に戻す',
  });
  let restoreFocused = false;
  for (let tab = 0; tab < 80; tab += 1) {
    restoreFocused = await restoreButton.evaluate(
      (element) => element === document.activeElement,
    );
    if (restoreFocused) break;
    await page.keyboard.press('Shift+Tab');
  }
  expect(restoreFocused).toBe(true);
  await expect(restoreButton).toBeFocused();
  await page.screenshot({
    path: 'test-results/track-strip-restore-focus.png',
    fullPage: true,
  });
});

test('minimized track list keeps the vertical position of a scrolled list', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  await page.goto('/');
  const addTrack = page.getByRole('button', { name: 'トラックを追加' });
  for (let track = 0; track < 12; track += 1) await addTrack.click();

  const rows = page.locator('.track-panel-rows');
  await rows.hover();
  await page.mouse.wheel(0, 280);
  await expect
    .poll(() => rows.evaluate((element) => element.scrollTop))
    .toBeGreaterThan(0);

  const track8Row = page.locator('.track-row').filter({
    has: page.getByRole('button', { name: 'Track 8', exact: true }),
  });
  const track8Name = track8Row.getByRole('button', {
    name: 'Track 8',
    exact: true,
  });
  await expect(track8Name).toBeVisible();
  await track8Name.click();
  const track8Id = await track8Row.getAttribute('data-track-id');
  const rowBounds = await track8Row.boundingBox();
  if (track8Id === null || rowBounds === null)
    throw new Error('Track 8 の位置を取得できません。');
  const track8Chip = page.locator(
    `.track-panel-chip[data-track-id="${track8Id}"]`,
  );

  await page.getByRole('button', { name: 'トラック一覧を最小化' }).click();
  const chipBounds = await track8Chip.boundingBox();
  if (chipBounds === null) throw new Error('Track 8 の色見本がありません。');
  expect(Math.abs(chipBounds.y - rowBounds.y)).toBeLessThanOrEqual(0.5);
  await expect(track8Chip).toHaveAttribute('aria-pressed', 'true');
  await page.screenshot({
    path: 'test-results/track-strip-scrolled.png',
    fullPage: true,
  });

  await page.getByRole('button', { name: 'トラック一覧を元に戻す' }).click();
  const restoredRowBounds = await track8Row.boundingBox();
  if (restoredRowBounds === null)
    throw new Error('復元後の Track 8 の位置がありません。');
  expect(Math.abs(restoredRowBounds.y - rowBounds.y)).toBeLessThanOrEqual(0.5);
});

test('minimized track colors follow the track-row bindings', async ({
  page,
}) => {
  const defaults = createDefaultAppConfig();
  const bindings = mapPointerContext(
    defaults.mouse.bindings,
    'track-row',
    (binding) =>
      isButtonPointerInput(binding) &&
      binding.trigger.kind === 'click' &&
      binding.action.kind === 'select-track'
        ? { ...binding, trigger: { kind: 'click', button: 'middle' } }
        : binding,
  );
  await installSavedSettings(page, {
    preferences: defaults.preferences,
    mouse: { ...defaults.mouse, bindings },
  });
  await page.goto('/');
  await expectSavedSettingsAccepted(page);
  await page.getByRole('button', { name: 'トラックを追加' }).click();
  await page
    .getByRole('button', { name: 'Track 1', exact: true })
    .click({ button: 'middle' });
  await page.getByRole('button', { name: 'トラック一覧を最小化' }).click();

  const firstChip = page.getByRole('button', {
    name: 'Track 1 を編集対象にする',
  });
  const secondChip = page.getByRole('button', {
    name: 'Track 2 を編集対象にする',
  });
  await secondChip.click();
  await expect(firstChip).toHaveAttribute('aria-pressed', 'true');
  await expect(secondChip).toHaveAttribute('aria-pressed', 'false');
  await secondChip.click({ button: 'middle' });
  await expect(firstChip).toHaveAttribute('aria-pressed', 'false');
  await expect(secondChip).toHaveAttribute('aria-pressed', 'true');
});
