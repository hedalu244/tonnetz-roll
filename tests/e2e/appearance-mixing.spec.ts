import { expect, test } from '@playwright/test';
import { openAppearanceDialog } from './toolbar';

async function openAppearance(page: import('@playwright/test').Page) {
  await page.goto('/');
  const dialog = await openAppearanceDialog(page);
  await dialog.getByLabel('音の配色').selectOption('custom');
  return dialog;
}

function target(dialog: import('@playwright/test').Locator, label: string) {
  return dialog.getByRole('group', { name: label, exact: true });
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

async function setSliderValue(
  slider: import('@playwright/test').Locator,
  value: number,
) {
  await slider.evaluate((element, next) => {
    const input = element as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      'value',
    )?.set;
    setter?.call(input, String(next));
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }, value);
}

test('base and sound intensity are independent, immediate, persistent, and retain zero', async ({
  page,
}) => {
  const dialog = await openAppearance(page);
  const keyboard = target(dialog, '鍵盤');
  await keyboard
    .getByLabel('鍵盤の音の色', { exact: true })
    .selectOption('pitch-class');
  const base = keyboard.getByRole('slider', {
    name: '鍵盤の基調色の強度（スライダー）',
  });
  const sound = keyboard.getByRole('slider', {
    name: '鍵盤の音の色の強度（スライダー）',
  });
  await setSliderValue(base, 0.73);
  await setSliderValue(sound, 0.41);
  await expect(base).toHaveValue('0.73');
  await expect(sound).toHaveValue('0.41');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"baseIntensity":0.73');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"soundIntensity":0.41');

  await setSliderValue(base, 0);
  await expect(base).toHaveValue('0');
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  const restored = await openAppearance(page);
  const restoredKeyboard = target(restored, '鍵盤');
  await expect(
    restoredKeyboard.getByLabel('鍵盤の音の色', { exact: true }),
  ).toHaveValue('pitch-class');
  await expect(
    restoredKeyboard.getByRole('slider', {
      name: '鍵盤の基調色の強度（スライダー）',
    }),
  ).toHaveValue('0');
  await expect(
    restoredKeyboard.getByRole('slider', {
      name: '鍵盤の音の色の強度（スライダー）',
    }),
  ).toHaveValue('0.41');
});

test('notes and glow persist all four independent velocity checkbox states, including with no sound color', async ({
  page,
}) => {
  const dialog = await openAppearance(page);
  for (const label of ['ノート', '共通発光']) {
    const card = target(dialog, label);
    const base = card.getByRole('checkbox', {
      name: `${label}の基調色をベロシティで弱める`,
    });
    const sound = card.getByRole('checkbox', {
      name: `${label}の音の色をベロシティで弱める`,
    });
    await expect(base).toBeVisible();
    await expect(sound).toBeVisible();
    await base.check();
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
      )
      .toContain('"velocity":{"base":true,"sound":false}');
    await sound.check();
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
      )
      .toContain('"velocity":{"base":true,"sound":true}');
    await base.uncheck();
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
      )
      .toContain('"velocity":{"base":false,"sound":true}');
    await sound.uncheck();
    const soundIntensity = card.getByRole('slider', {
      name: `${label}の音の色の強度（スライダー）`,
    });
    await setSliderValue(soundIntensity, 0.63);
    await card
      .getByLabel(`${label}の音の色`, { exact: true })
      .selectOption('none');
    await sound.check();
    await expect
      .poll(() => readSoundSource(page, label === 'ノート' ? 'notes' : 'glow'))
      .toBe('none');
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
      )
      .toContain('"velocity":{"base":false,"sound":true}');
    await expect(soundIntensity).toHaveValue('0.63');
  }

  await dialog.getByRole('button', { name: '閉じる' }).click();
  await page.reload();
  const restored = await openAppearance(page);
  for (const label of ['ノート', '共通発光']) {
    const card = target(restored, label);
    await expect(
      card.getByLabel(`${label}の音の色`, { exact: true }),
    ).toHaveValue('none');
    await expect(
      card.getByRole('checkbox', {
        name: `${label}の基調色をベロシティで弱める`,
      }),
    ).not.toBeChecked();
    await expect(
      card.getByRole('checkbox', {
        name: `${label}の音の色をベロシティで弱める`,
      }),
    ).toBeChecked();
  }
  for (const label of ['鍵盤', 'トネッツ', '背景']) {
    await expect(
      target(restored, label).getByRole('checkbox', {
        name: new RegExp(`${label}.*ベロシティ`),
      }),
    ).toHaveCount(0);
  }
});

test('theme part colors are editable and custom base color stays selected across theme changes', async ({
  page,
}) => {
  const dialog = await openAppearance(page);
  const keyboard = target(dialog, '鍵盤');
  await dialog.getByLabel('テーマ', { exact: true }).selectOption('custom');
  await dialog
    .getByRole('button', {
      name: '鍵盤のテーマ色 白鍵・スケール内 の色を選ぶ',
    })
    .click();
  const themePicker = dialog.getByRole('dialog', {
    name: '鍵盤のテーマ色 白鍵・スケール内 の色選択',
  });
  const themeLightness = themePicker.getByRole('spinbutton', {
    name: '鍵盤のテーマ色 白鍵・スケール内 の L',
  });
  await themeLightness.fill('0.72');
  await themeLightness.press('Enter');
  await page.keyboard.press('Escape');
  const themed = await page.evaluate(() => {
    const saved = JSON.parse(
      localStorage.getItem('tonnetz-roll.settings') ?? '{}',
    ) as Readonly<{
      appearance: Readonly<{
        keyboard: Readonly<{ baseSource: string }>;
        themeOverrides: Readonly<{
          partColors: Readonly<{
            keyboard: Readonly<{
              white: Readonly<{ inScale: Readonly<{ l: number }> }>;
            }>;
          }>;
        }>;
      }>;
    }>;
    return {
      baseSource: saved.appearance.keyboard.baseSource,
      keyboardThemeLightness:
        saved.appearance.themeOverrides.partColors.keyboard?.white.inScale.l,
    };
  });
  expect(themed.baseSource).toBe('theme');
  expect(themed.keyboardThemeLightness).toBe(0.72);

  const colorValuesBeforeSourceSwitch = await page.evaluate(() => {
    const saved = JSON.parse(
      localStorage.getItem('tonnetz-roll.settings') ?? '{}',
    ) as Readonly<{
      appearance: Readonly<{
        keyboard: Readonly<{ customBaseColor: unknown }>;
        themeOverrides: unknown;
      }>;
    }>;
    return {
      customBaseColor: saved.appearance.keyboard.customBaseColor,
      themeOverrides: saved.appearance.themeOverrides,
    };
  });
  await keyboard
    .getByLabel('鍵盤の基調色', { exact: true })
    .selectOption('custom');
  await expect(
    keyboard.getByRole('button', {
      name: '鍵盤の白鍵・スケール内のカスタム基調色 の色を選ぶ',
    }),
  ).toBeVisible();
  await keyboard
    .getByLabel('鍵盤の基調色', { exact: true })
    .selectOption('theme');
  await expect(
    keyboard.locator('.appearance-base-color-list button'),
  ).toHaveCount(0);
  const colorValuesAfterSourceSwitch = await page.evaluate(() => {
    const saved = JSON.parse(
      localStorage.getItem('tonnetz-roll.settings') ?? '{}',
    ) as Readonly<{
      appearance: Readonly<{
        keyboard: Readonly<{ customBaseColor: unknown }>;
        themeOverrides: unknown;
      }>;
    }>;
    return {
      customBaseColor: saved.appearance.keyboard.customBaseColor,
      themeOverrides: saved.appearance.themeOverrides,
    };
  });
  expect(colorValuesAfterSourceSwitch).toEqual(colorValuesBeforeSourceSwitch);

  await keyboard
    .getByLabel('鍵盤の基調色', { exact: true })
    .selectOption('custom');
  await keyboard
    .getByRole('button', {
      name: '鍵盤の白鍵・スケール内のカスタム基調色 の色を選ぶ',
    })
    .click();
  const picker = dialog.getByRole('dialog', {
    name: '鍵盤の白鍵・スケール内のカスタム基調色 の色選択',
  });
  await expect(picker).toBeVisible();
  const lightness = picker.getByRole('spinbutton', {
    name: '鍵盤の白鍵・スケール内のカスタム基調色 の L',
  });
  await lightness.fill('0.23');
  await lightness.press('Enter');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"l":0.23');
  await page.keyboard.press('Escape');
  await dialog.getByLabel('テーマ', { exact: true }).selectOption('light');
  await expect(
    keyboard.getByLabel('鍵盤の基調色', { exact: true }),
  ).toHaveValue('custom');
  await expect
    .poll(() =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('"customBaseColor"');
  const preserved = await page.evaluate(() => {
    const saved = JSON.parse(
      localStorage.getItem('tonnetz-roll.settings') ?? '{}',
    ) as Readonly<{
      appearance: Readonly<{
        keyboard: Readonly<{
          baseSource: string;
          customBaseColor: Readonly<{
            white: Readonly<{ inScale: Readonly<{ l: number }> }>;
          }>;
        }>;
      }>;
    }>;
    return saved.appearance.keyboard;
  });
  expect(preserved.baseSource).toBe('custom');
  expect(preserved.customBaseColor.white.inScale.l).toBe(0.23);

  await dialog.getByLabel('テーマ', { exact: true }).selectOption('custom');
  for (const label of [
    '鍵盤のテーマ色 白鍵・スケール内',
    '鍵盤のテーマ色 白鍵・スケール外',
    '鍵盤のテーマ色 黒鍵・スケール内',
    '鍵盤のテーマ色 黒鍵・スケール外',
    'トネッツのテーマ色 白鍵・スケール内',
    'トネッツのテーマ色 白鍵・スケール外',
    'トネッツのテーマ色 黒鍵・スケール内',
    'トネッツのテーマ色 黒鍵・スケール外',
    '背景のテーマ色 スケール内',
    '背景のテーマ色 スケール外',
    'ノートのテーマ色',
    '共通発光のテーマ色',
  ]) {
    await expect(
      dialog.getByRole('button', { name: `${label} の色を選ぶ` }),
    ).toBeVisible();
  }
  await dialog
    .getByRole('button', { name: 'ノートのテーマ色 の色を選ぶ' })
    .click();
  await expect(
    dialog.getByRole('dialog', { name: 'ノートのテーマ色 の色選択' }),
  ).toBeVisible();
  await expect(
    dialog.getByRole('button', { name: 'トラック色 1 の色を選ぶ' }),
  ).toBeVisible();
});
