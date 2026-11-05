import { expect, type Page } from '@playwright/test';
import type {
  MousePreferences,
  UserPreferences,
} from '../../src/application/config';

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
