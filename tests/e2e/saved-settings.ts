import { expect, type Page } from '@playwright/test';
import type {
  LayoutPreferences,
  Keymap,
  MousePreferences,
  UserPreferences,
} from '../../src/application/config';

export type SavedSettings = Readonly<{
  layout?: Partial<LayoutPreferences>;
  preferences?: UserPreferences;
  mouse?: MousePreferences;
  keymap?: Readonly<Partial<Keymap>>;
}>;

export async function installSavedSettings(
  page: Page,
  saved: SavedSettings,
): Promise<void> {
  await page.addInitScript(
    (settings) => {
      localStorage.setItem('tonnetz-roll.settings', JSON.stringify(settings));
    },
    { version: 0, ...saved },
  );
}

export async function readSavedSettings(
  page: Page,
): Promise<SavedSettings | null> {
  const serialized = await page.evaluate(() =>
    localStorage.getItem('tonnetz-roll.settings'),
  );
  if (serialized === null) return null;
  return JSON.parse(serialized) as SavedSettings;
}

export async function expectSavedSettingsAccepted(page: Page): Promise<void> {
  await expect(page.locator('.notice--warning')).toHaveCount(0);
}
