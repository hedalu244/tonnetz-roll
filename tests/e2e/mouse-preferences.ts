import { expect, type Locator, type Page } from '@playwright/test';
import type {
  MousePreferences,
  UserPreferences,
} from '../../src/application/config';

export async function choosePointerInput(
  dialog: Locator,
  label: string,
): Promise<void> {
  await dialog.getByRole('radio', { name: label, exact: true }).check();
}

export async function captureKeys(
  page: Page,
  dialog: Locator,
  keys: readonly string[],
  fieldName: '入力' | 'キー',
): Promise<void> {
  const field = dialog.getByRole('group', { name: fieldName, exact: true });
  await field.focus();
  for (const key of keys) await page.keyboard.down(key);
  for (const key of [...keys].reverse()) await page.keyboard.up(key);
}

export async function captureInputButton(
  page: Page,
  dialog: Locator,
  button: 'left' | 'middle' | 'right',
  keys: readonly string[] = [],
): Promise<void> {
  const field = dialog.getByRole('group', { name: '入力', exact: true });
  const bounds = await field.boundingBox();
  if (bounds === null) throw new Error('入力欄の位置を取得できません。');
  for (const key of keys) await page.keyboard.down(key);
  try {
    await page.mouse.move(
      bounds.x + bounds.width / 2,
      bounds.y + bounds.height / 2,
    );
    await page.mouse.down({ button });
    await page.mouse.up({ button });
  } finally {
    for (const key of [...keys].reverse()) await page.keyboard.up(key);
  }
}

export async function installSavedMousePreferences(
  page: Page,
  preferences: UserPreferences,
  mouse: MousePreferences,
): Promise<void> {
  await page.addInitScript(
    ({ appPreferences, mousePreferences }) => {
      localStorage.setItem(
        'tonnetz-roll.settings',
        JSON.stringify({
          version: 0,
          preferences: appPreferences,
          mouse: mousePreferences,
        }),
      );
    },
    { appPreferences: preferences, mousePreferences: mouse },
  );
}

export async function expectSavedMousePreferencesAccepted(
  page: Page,
): Promise<void> {
  await expect(page.locator('.notice--warning')).toHaveCount(0);
}
