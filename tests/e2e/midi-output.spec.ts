import { expect, test } from '@playwright/test';
import type { Locator, Page } from '@playwright/test';
import { centerOf } from './layout-geometry';
import { openFile } from './files';
import { smfBytes, smfEvent, smfTrack } from '../fixtures/smf';
import { soundfontFixtureCopy } from '../fixtures/soundfont';

type MidiOutputMessage = Readonly<{
  data: readonly number[];
  timestamp: number | null;
}>;

declare global {
  interface Window {
    __midiOutputMessages?: MidiOutputMessage[];
    __requestMIDIAccessCount?: number;
  }
}

async function installFakeMidi(
  page: Page,
  inputName = 'Fake Keyboard',
): Promise<void> {
  await page.addInitScript((name) => {
    window.__midiOutputMessages = [];
    window.__requestMIDIAccessCount = 0;
    const input = Object.assign(new EventTarget(), {
      id: 'fake-keyboard',
      name,
      state: 'connected',
      open: async () => input,
      close: async () => input,
    }) as unknown as MIDIInput;
    const output = Object.assign(new EventTarget(), {
      id: 'fake-output',
      name: 'Fake Output',
      state: 'connected',
      open: async () => output,
      close: async () => output,
      send(data: number[], timestamp?: number) {
        window.__midiOutputMessages?.push({
          data: [...data],
          timestamp: timestamp ?? null,
        });
      },
    }) as unknown as MIDIOutput;
    const inputs = {
      get: (id: string) => (id === input.id ? input : undefined),
      forEach: (
        callback: (value: MIDIInput, key: string, parent: MIDIInputMap) => void,
      ) => {
        callback(input, input.id, inputs as unknown as MIDIInputMap);
      },
    };
    const outputs = {
      get: (id: string) => (id === output.id ? output : undefined),
      forEach: (
        callback: (
          value: MIDIOutput,
          key: string,
          parent: MIDIOutputMap,
        ) => void,
      ) => {
        callback(output, output.id, outputs as unknown as MIDIOutputMap);
      },
    };
    const access = Object.assign(new EventTarget(), {
      inputs,
      outputs,
    }) as unknown as MIDIAccess;
    Object.defineProperty(navigator, 'requestMIDIAccess', {
      configurable: true,
      value: async () => {
        window.__requestMIDIAccessCount =
          (window.__requestMIDIAccessCount ?? 0) + 1;
        return access;
      },
    });
  }, inputName);
}

function notesMidi(): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Melody'),
        smfEvent.tempo(0, 500000),
        smfEvent.meter(0, 4, 4),
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.noteOff(3840, 0, 60),
      ),
    ],
    { format: 0, ppq: 480 },
  );
}

function percussionMidi(): Uint8Array {
  return smfBytes(
    [
      smfTrack(
        smfEvent.trackName(0, 'Melody'),
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.noteOff(960, 0, 60),
      ),
      smfTrack(
        smfEvent.trackName(0, 'Drums'),
        smfEvent.noteOn(0, 9, 36, 110),
        smfEvent.noteOff(960, 9, 36),
      ),
    ],
    { format: 1, ppq: 480 },
  );
}

async function openDeviceMenu(page: Page): Promise<void> {
  await page.locator('.device-menu-summary').click();
}

function deviceMenuHeader(page: Page): Locator {
  return page.locator('.device-menu-summary').locator('..');
}

async function connectOutput(page: Page): Promise<void> {
  await openDeviceMenu(page);
  const outputSection = page.locator('.device-menu-section').nth(1);
  const output = outputSection.getByRole('button', {
    name: 'Fake Output',
    exact: true,
  });
  await expect(output).toBeVisible();
  await output.click();
  await expect(deviceMenuHeader(page)).toHaveAttribute(
    'aria-label',
    /(?:^|・)出力: Fake Output/,
  );
}

async function selectMidiOutput(page: Page): Promise<void> {
  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '音とMIDI機器' }).click();
  await page.getByRole('radio', { name: 'MIDI機器' }).check();
  await page.getByRole('button', { name: '閉じる', exact: true }).click();
}

async function openSoundDialog(page: Page): Promise<Locator> {
  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '音とMIDI機器' }).click();
  return page.getByRole('dialog', { name: '音とMIDI機器' });
}

async function textNodeLeft(locator: Locator): Promise<number> {
  return locator.evaluate((element) => {
    const textNode = Array.from(element.childNodes).find(
      (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
    );
    if (textNode === undefined) throw new Error('文字ノードが見つかりません。');
    const range = document.createRange();
    range.selectNodeContents(textNode);
    return range.getBoundingClientRect().left;
  });
}

async function toolbarRowCount(page: Page): Promise<number> {
  return page
    .locator('.toolbar-group')
    .evaluateAll(
      (groups) =>
        new Set(
          groups.map((group) => Math.round(group.getBoundingClientRect().top)),
        ).size,
    );
}

test('shows only the fields for the selected sound destination', async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto('/');
  const dialog = await openSoundDialog(page);
  const soundFontRadio = dialog.getByRole('radio', { name: 'SoundFont' });
  const midiRadio = dialog.getByRole('radio', { name: 'MIDI機器' });
  const chooser = dialog.getByRole('button', { name: 'SF2を選ぶ' });
  const output = dialog.getByRole('combobox', { name: '出力機器' });
  const outputLatency = dialog.getByRole('spinbutton', {
    name: 'MIDI機器へ送る時刻の補正',
  });

  await expect(dialog.getByRole('radio', { name: '内蔵音源' })).toBeChecked();
  await expect(chooser).toHaveCount(0);
  await expect(output).toHaveCount(0);
  await expect(outputLatency).toHaveCount(0);

  await soundFontRadio.check();
  await expect(chooser).toBeVisible();
  await expect(output).toHaveCount(0);
  await expect(dialog.getByRole('status')).toHaveText(
    '読み込むまで内蔵音源で鳴らします。',
  );
  await expect(dialog.getByRole('button', { name: '解除' })).toHaveCount(0);

  await midiRadio.check();
  await expect(chooser).toHaveCount(0);
  await expect(output).toBeVisible();
  await expect(dialog.getByRole('status')).toHaveText(
    '出力機器に接続するまで内蔵音源で鳴らします。',
  );
  await expect(outputLatency).toHaveCount(0);

  await output.selectOption({ label: 'Fake Output' });
  await expect(outputLatency).toBeVisible();
  await expect(dialog.getByRole('status')).toHaveCount(0);
  await expect(deviceMenuHeader(page)).toHaveAttribute(
    'aria-label',
    '出力: Fake Output',
  );

  await output.selectOption({ label: '接続しない' });
  await expect(outputLatency).toHaveCount(0);
  await expect(deviceMenuHeader(page)).toHaveAttribute(
    'aria-label',
    '機器を接続 (出力なし: 内蔵音源)',
  );
});

test('shows recording latency correction only while an input device is connected', async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto('/');
  const dialog = await openSoundDialog(page);
  const input = dialog.getByRole('combobox', { name: '入力機器' });
  const latency = dialog.getByRole('spinbutton', {
    name: '録音の遅延の補正',
  });

  await expect(input).toHaveValue('');
  await expect(input.locator('option:checked')).toHaveText('接続しない');
  await expect(latency).toHaveCount(0);

  await input.selectOption({ label: 'Fake Keyboard' });
  await expect(latency).toBeVisible();
  await expect(deviceMenuHeader(page)).toHaveAttribute(
    'aria-label',
    '入力: Fake Keyboard',
  );

  await input.selectOption({ label: '接続しない' });
  await expect(latency).toHaveCount(0);
  await expect(deviceMenuHeader(page)).toHaveAttribute(
    'aria-label',
    '機器を接続',
  );
});

test('keeps the sound dialog top edge fixed when the selected destination changes', async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const dialog = await openSoundDialog(page);

  async function bounds(): Promise<Readonly<{ y: number; bottom: number }>> {
    const box = await dialog.boundingBox();
    if (box === null) throw new Error('ダイアログの位置が見つかりません。');
    return { y: box.y, bottom: box.y + box.height };
  }

  const positions = [await bounds()];
  await dialog.getByRole('radio', { name: 'SoundFont' }).check();
  positions.push(await bounds());
  await dialog.getByRole('radio', { name: 'MIDI機器' }).check();
  const output = dialog.getByRole('combobox', { name: '出力機器' });
  await output.selectOption({ label: 'Fake Output' });
  await expect(
    dialog.getByRole('spinbutton', {
      name: 'MIDI機器へ送る時刻の補正',
    }),
  ).toBeVisible();
  positions.push(await bounds());

  expect(
    Math.max(...positions.map(({ y }) => y)) -
      Math.min(...positions.map(({ y }) => y)),
  ).toBeLessThanOrEqual(0.5);
  for (const position of positions) {
    expect(position.bottom).toBeLessThanOrEqual(800);
  }
});

test('aligns sound destination child labels and control columns', async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/');
  const dialog = await openSoundDialog(page);
  const soundFontRadio = dialog.getByRole('radio', { name: 'SoundFont' });
  await soundFontRadio.check();

  const sf2Label = dialog
    .locator('.operation-settings-row-label')
    .filter({ hasText: 'SF2ファイル' });
  const soundFontText = dialog
    .locator('.sound-dialog-choice-label span')
    .filter({ hasText: /^SoundFont$/ });
  expect(
    Math.abs(
      (await textNodeLeft(soundFontText)) - (await textNodeLeft(sf2Label)),
    ),
  ).toBeLessThanOrEqual(1);

  const sf2Button = dialog.getByRole('button', { name: 'SF2を選ぶ' });
  const sf2ButtonBox = await sf2Button.boundingBox();
  if (sf2ButtonBox === null)
    throw new Error('SF2ボタンの位置が見つかりません。');
  const controlsLeft = [sf2ButtonBox.x];

  const midiRadio = dialog.getByRole('radio', { name: 'MIDI機器' });
  await midiRadio.check();
  const output = dialog.getByRole('combobox', { name: '出力機器' });
  const outputLabel = dialog
    .locator('.operation-settings-row-label')
    .filter({ hasText: '出力機器' });
  const midiText = dialog
    .locator('.sound-dialog-choice-label span')
    .filter({ hasText: /^MIDI機器$/ });
  const outputControlBox = await output.boundingBox();
  if (outputControlBox === null)
    throw new Error('出力機器欄の位置が見つかりません。');
  controlsLeft.push(outputControlBox.x);
  expect(
    Math.abs(
      (await textNodeLeft(midiText)) - (await textNodeLeft(outputLabel)),
    ),
  ).toBeLessThanOrEqual(1);

  await output.selectOption({ label: 'Fake Output' });
  const outputLatencyLabel = dialog
    .locator('.operation-settings-row-label')
    .filter({ hasText: '送る時刻の補正' });
  const input = dialog.getByRole('combobox', { name: '入力機器' });
  const recordingLatencyLabel = dialog
    .locator('.operation-settings-row-label')
    .filter({ hasText: '録音の遅延の補正' });
  const inputLabel = dialog
    .locator('.operation-settings-row-label')
    .filter({ hasText: '入力機器' });
  const builtInRadio = dialog.getByRole('radio', { name: '内蔵音源' });
  const builtInBox = await builtInRadio.boundingBox();
  if (builtInBox === null)
    throw new Error('内蔵音源ラジオボタンの位置が見つかりません。');
  expect(
    Math.abs((await textNodeLeft(inputLabel)) - builtInBox.x),
  ).toBeLessThanOrEqual(1);

  await input.selectOption({ label: 'Fake Keyboard' });
  const recordingLatency = dialog.getByRole('spinbutton', {
    name: '録音の遅延の補正',
  });
  const inputControlBox = await input.boundingBox();
  const recordingLatencyBox = await recordingLatency.boundingBox();
  if (inputControlBox === null || recordingLatencyBox === null)
    throw new Error('MIDI入力欄の位置が見つかりません。');
  controlsLeft.push(inputControlBox.x, recordingLatencyBox.x);
  expect(
    Math.max(...controlsLeft) - Math.min(...controlsLeft),
  ).toBeLessThanOrEqual(1);

  const outputLabelBox = await outputLatencyLabel.boundingBox();
  const recordingLabelBox = await recordingLatencyLabel.boundingBox();
  if (outputLabelBox === null || recordingLabelBox === null)
    throw new Error('遅延補正の項目名が見つかりません。');
  expect(
    Math.abs(outputLabelBox.height - recordingLabelBox.height),
  ).toBeLessThanOrEqual(0.5);
  const lineHeight = await outputLatencyLabel.evaluate((element) =>
    Number.parseFloat(getComputedStyle(element).lineHeight),
  );
  expect(outputLabelBox.height).toBeLessThan(lineHeight * 2);
  for (const label of [outputLatencyLabel, recordingLatencyLabel]) {
    expect(
      await label.evaluate((element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return range.getClientRects().length;
      }),
    ).toBe(1);
  }
});

test('shows input and output device sections and connects the selected output', async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto('/');
  await expect(page.locator('.toolbar-group').first()).toBeVisible();
  const initialRows = await toolbarRowCount(page);
  await openDeviceMenu(page);

  const sections = page.locator('.device-menu-section');
  await expect(sections).toHaveCount(2);
  await expect(
    sections.nth(0).getByRole('heading', { name: '入力' }),
  ).toBeVisible();
  await expect(
    sections.nth(0).getByRole('button', { name: 'Fake Keyboard' }),
  ).toBeVisible();
  await expect(
    sections.nth(1).getByRole('heading', { name: '出力' }),
  ).toBeVisible();
  await expect(
    sections.nth(1).getByRole('button', { name: 'Fake Output' }),
  ).toBeVisible();
  await page.screenshot({ path: 'test-results/device-menu.png' });

  await sections.nth(0).getByRole('button', { name: 'Fake Keyboard' }).click();
  await expect(deviceMenuHeader(page)).toHaveAttribute(
    'aria-label',
    '入力: Fake Keyboard',
  );
  await connectOutput(page);
  await expect(deviceMenuHeader(page)).toHaveAttribute(
    'aria-label',
    '入力: Fake Keyboard・出力: Fake Output',
  );
  expect(await toolbarRowCount(page)).toBeLessThanOrEqual(initialRows);
});

test('sends playback notes and clears all MIDI channels when stopped', async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto('/');
  await connectOutput(page);
  await selectMidiOutput(page);
  await openFile(page, 'notes.mid', notesMidi());

  await page.getByRole('button', { name: '再生', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__midiOutputMessages?.some(
            ({ data }) =>
              data[0] === 0x90 &&
              data[1] === 60 &&
              data[2] !== undefined &&
              data[2] > 0,
          ) ?? false,
      ),
    )
    .toBe(true);

  await page.getByRole('button', { name: '停止', exact: true }).click();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const messages = window.__midiOutputMessages ?? [];
        return Array.from({ length: 16 }, (_, channel) =>
          [123, 64].every((controller) =>
            messages.some(
              ({ data }) =>
                data[0] === (0xb0 | channel) &&
                data[1] === controller &&
                data[2] === 0,
            ),
          ),
        ).every(Boolean);
      }),
    )
    .toBe(true);
});

test('continues MIDI playback after window blur and while the page is hidden', async ({
  page,
}) => {
  let clockWorkerStarted = false;
  page.on('worker', () => {
    clockWorkerStarted = true;
  });
  await installFakeMidi(page);
  await page.goto('/');
  await connectOutput(page);
  await selectMidiOutput(page);
  await openFile(
    page,
    'sustained.mid',
    smfBytes([
      // 4秒(7680 tick)のノートは、非表示にした後の先読みで送られる。
      smfTrack(
        smfEvent.noteOn(0, 0, 60, 96),
        smfEvent.noteOff(960, 0, 60),
        smfEvent.noteOn(6720, 0, 67, 96),
        smfEvent.noteOff(11520, 0, 67),
      ),
    ]),
  );
  await page.getByRole('button', { name: '再生', exact: true }).click();
  await expect(
    page.getByRole('button', { name: '停止', exact: true }),
  ).toBeVisible();
  await expect.poll(() => clockWorkerStarted).toBe(true);

  await page.evaluate(() => {
    window.__midiOutputMessages = [];
    window.dispatchEvent(new Event('blur'));
  });

  await expect(
    page.getByRole('button', { name: '停止', exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() =>
      window.__midiOutputMessages?.some(
        ({ data }) => data[0] === 0xb0 && data[1] === 123,
      ),
    ),
  ).toBe(false);

  await page.evaluate(() => {
    window.__midiOutputMessages = [];
    Object.defineProperty(document, 'hidden', {
      configurable: true,
      get: () => true,
    });
    document.dispatchEvent(new Event('visibilitychange'));
  });

  await expect(
    page.getByRole('button', { name: '停止', exact: true }),
  ).toBeVisible();
  await expect
    .poll(
      () =>
        page.evaluate(() =>
          window.__midiOutputMessages?.some(
            ({ data }) =>
              data[0] === 0x90 &&
              data[1] === 67 &&
              data[2] !== undefined &&
              data[2] > 0,
          ),
        ),
      { timeout: 10_000 },
    )
    .toBe(true);
  expect(
    await page.evaluate(() =>
      window.__midiOutputMessages?.some(
        ({ data }) => data[0] === 0xb0 && data[1] === 123,
      ),
    ),
  ).toBe(false);
});

test('sends note on and note off while previewing a piano roll pitch', async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto('/');
  await connectOutput(page);
  await selectMidiOutput(page);

  const row = page.locator(
    '[data-testid="piano-roll-area"] .piano-row[data-step="0"]',
  );
  const point = await centerOf(row);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__midiOutputMessages?.some(
            ({ data }) =>
              data[0] === 0x90 && data[2] !== undefined && data[2] > 0,
          ) ?? false,
      ),
    )
    .toBe(true);
  await page.mouse.up();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          window.__midiOutputMessages?.some(
            ({ data }) =>
              data[0] === 0x80 || (data[0] === 0x90 && data[2] === 0),
          ) ?? false,
      ),
    )
    .toBe(true);
});

test('shows the built-in fallback warning only while MIDI output is preferred', async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto('/');
  await selectMidiOutput(page);
  await expect(deviceMenuHeader(page)).toHaveAttribute(
    'aria-label',
    '機器を接続 (出力なし: 内蔵音源)',
  );
  const warningColor = await page.evaluate(() => {
    const probe = document.createElement('span');
    probe.style.color = 'var(--color-warning)';
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  await expect(page.locator('.device-menu-warning')).toHaveCSS(
    'color',
    warningColor,
  );
  await connectOutput(page);
  await openDeviceMenu(page);
  const outputSection = page.locator('.device-menu-section').nth(1);
  await outputSection.getByRole('button', { name: '切断' }).click();
  await expect(deviceMenuHeader(page)).toHaveAttribute(
    'aria-label',
    '機器を接続 (出力なし: 内蔵音源)',
  );
  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '音とMIDI機器' }).click();
  await page.getByRole('radio', { name: '内蔵音源' }).check();
  await page.getByRole('button', { name: '閉じる', exact: true }).click();
  await expect(page.locator('.device-menu-summary')).toHaveText('機器を接続');
  await expect(page.locator('.device-menu-warning')).toHaveCount(0);
});

test('keeps the MIDI fallback warning visible beside a long input name', async ({
  page,
}) => {
  const inputName = 'Fake Keyboard With a Long Device Name';
  await installFakeMidi(page, inputName);
  await page.goto('/');
  await openDeviceMenu(page);
  await page
    .locator('.device-menu-section')
    .nth(0)
    .getByRole('button', { name: inputName, exact: true })
    .click();
  await selectMidiOutput(page);

  const warning = page.locator('.device-menu-warning');
  await expect(warning).toBeVisible();
  await expect(warning).toHaveText(/出力なし: 内蔵音源/);
  await expect(deviceMenuHeader(page)).toHaveAttribute(
    'aria-label',
    '入力: Fake Keyboard With a Long Device Name (出力なし: 内蔵音源)',
  );
  const nameMetrics = await page
    .locator('.device-menu-name')
    .evaluate((element) => ({
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    }));
  expect(nameMetrics.scrollWidth).toBeGreaterThan(nameMetrics.clientWidth);

  const bounds = await warning.evaluate((element) => {
    const warningRect = element.getBoundingClientRect();
    const summaryRect = element.closest('summary')?.getBoundingClientRect();
    if (summaryRect === undefined)
      throw new Error('機器メニューの見出しが見つかりません。');
    return {
      warningRight: warningRect.right,
      summaryRight: summaryRect.right,
      warningWidth: warningRect.width,
    };
  });
  expect(bounds.warningWidth).toBeGreaterThan(0);
  expect(bounds.warningRight).toBeLessThanOrEqual(bounds.summaryRight);

  await openDeviceMenu(page);
  await page.screenshot({ path: 'test-results/device-menu-warning.png' });
});

test('reconnects a remembered output only after opening the device menu', async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto('/');
  await connectOutput(page);
  await page.reload();
  await expect
    .poll(() => page.evaluate(() => window.__requestMIDIAccessCount))
    .toBe(0);

  await openDeviceMenu(page);
  await expect(deviceMenuHeader(page)).toHaveAttribute(
    'aria-label',
    '出力: Fake Output',
  );
  await expect
    .poll(() => page.evaluate(() => window.__requestMIDIAccessCount))
    .toBeGreaterThan(0);
  await expect(
    page
      .locator('.device-menu-section')
      .nth(1)
      .getByRole('button', { name: 'Fake Output' }),
  ).toHaveAttribute('aria-pressed', 'true');
});

test('enables percussion mute and solo for MIDI output', async ({ page }) => {
  await installFakeMidi(page);
  await page.goto('/');
  await openFile(page, 'percussion.mid', percussionMidi());
  const mute = page.getByRole('button', { name: 'Drums をミュート' });
  const solo = page.getByRole('button', { name: 'Drums をソロ' });
  await expect(mute).toBeDisabled();
  await expect(solo).toBeDisabled();

  await connectOutput(page);
  await selectMidiOutput(page);
  await expect(mute).toBeEnabled();
  await expect(solo).toBeEnabled();
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await solo.click();
  await expect(solo).toHaveAttribute('aria-pressed', 'true');

  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '音とMIDI機器' }).click();
  await page.getByRole('radio', { name: '内蔵音源' }).check();
  await page.getByRole('button', { name: '閉じる', exact: true }).click();
  await expect(mute).toBeDisabled();
  await expect(solo).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Drums をロック' }),
  ).toBeDisabled();
  await expect(
    page.getByRole('button', { name: 'Drums を表示' }),
  ).toBeDisabled();
});

test('enables percussion mute and solo while SoundFont is ready', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: undefined,
    });
  });
  await page.goto('/');
  await openFile(page, 'percussion.mid', percussionMidi());

  const drums = page.locator('.track-row').filter({ hasText: 'Drums' });
  const mute = drums.getByRole('button', { name: 'Drums をミュート' });
  const solo = drums.getByRole('button', { name: 'Drums をソロ' });
  await expect(mute).toBeDisabled();
  await expect(solo).toBeDisabled();

  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '音とMIDI機器' }).click();
  const dialog = page.getByRole('dialog', { name: '音とMIDI機器' });
  await dialog.getByRole('radio', { name: 'SoundFont' }).check();
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'SF2を選ぶ' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'fixture.sf2',
    mimeType: 'audio/sf2',
    buffer: Buffer.from(soundfontFixtureCopy()),
  });
  await expect(dialog.getByText('fixture.sf2', { exact: true })).toBeVisible({
    timeout: 15000,
  });
  await dialog.getByRole('button', { name: '閉じる', exact: true }).click();

  await expect(mute).toBeEnabled();
  await expect(solo).toBeEnabled();
  await mute.click();
  await expect(mute).toHaveAttribute('aria-pressed', 'true');
  await solo.click();
  await expect(solo).toHaveAttribute('aria-pressed', 'true');

  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '音とMIDI機器' }).click();
  const soundDialog = page.getByRole('dialog', { name: '音とMIDI機器' });
  await soundDialog.getByRole('button', { name: '解除' }).click();
  const builtInRadio = soundDialog.getByRole('radio', { name: '内蔵音源' });
  await expect(builtInRadio).toBeChecked();
  await expect(builtInRadio).toBeFocused();
  await expect(
    soundDialog.getByRole('button', { name: 'SF2を選ぶ' }),
  ).toHaveCount(0);
  await page
    .getByRole('dialog', { name: '音とMIDI機器' })
    .getByRole('button', { name: '閉じる', exact: true })
    .click();
  await expect(mute).toBeDisabled();
  await expect(solo).toBeDisabled();
});

test('saves MIDI output latency correction across reloads', async ({
  page,
}) => {
  await installFakeMidi(page);
  await page.goto('/');
  const dialog = await openSoundDialog(page);
  await dialog.getByRole('radio', { name: 'MIDI機器' }).check();
  const output = dialog.getByRole('combobox', { name: '出力機器' });
  await output.selectOption({ label: 'Fake Output' });
  const latency = dialog.getByRole('spinbutton', {
    name: 'MIDI機器へ送る時刻の補正',
  });
  await latency.fill('30');
  await latency.press('Enter');
  await expect(latency).toHaveValue('30');
  await dialog.screenshot({ path: 'test-results/sound-dialog-output.png' });
  await dialog.getByRole('button', { name: '閉じる' }).click();

  await expect
    .poll(() =>
      page.evaluate(() => {
        const saved = localStorage.getItem('tonnetz-roll.settings');
        if (saved === null) return null;
        const settings = JSON.parse(saved) as {
          sound?: { outputLatencyMs?: unknown };
        };
        return settings.sound?.outputLatencyMs ?? null;
      }),
    )
    .toBe(30);

  await page.reload();
  await expect
    .poll(() => page.evaluate(() => window.__requestMIDIAccessCount))
    .toBe(0);
  const reloadedDialog = await openSoundDialog(page);
  await expect
    .poll(() => page.evaluate(() => window.__requestMIDIAccessCount))
    .toBeGreaterThan(0);
  await expect(
    reloadedDialog.getByRole('radio', { name: 'MIDI機器' }),
  ).toBeChecked();
  await expect(
    reloadedDialog.getByRole('combobox', { name: '出力機器' }),
  ).toHaveValue('fake-output');
  await expect(
    reloadedDialog.getByRole('spinbutton', {
      name: 'MIDI機器へ送る時刻の補正',
    }),
  ).toHaveValue('30');
});

test('falls back to built-in audio and keeps the prior selection when an SF2 file is invalid', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: undefined,
    });
  });
  await page.goto('/');
  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '音とMIDI機器' }).click();
  const dialog = page.getByRole('dialog', { name: '音とMIDI機器' });
  await dialog.getByRole('radio', { name: 'SoundFont' }).check();
  await expect(dialog.getByRole('status')).toContainText('内蔵音源');
  const chooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'SF2を選ぶ' }).click();
  await (
    await chooser
  ).setFiles({
    name: 'invalid.sf2',
    mimeType: 'audio/sf2',
    buffer: Buffer.from([1, 2, 3, 4]),
  });
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByRole('radio', { name: 'SoundFont' })).toBeChecked();
  await expect(dialog.getByRole('status')).toContainText('内蔵音源');
});

test('loads an SF2 through the sound dialog, preserves a ready bank on failure, and requests it again after reload', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript(() => {
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: undefined,
    });
  });
  await page.goto('/');
  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '音とMIDI機器' }).click();
  const dialog = page.getByRole('dialog', { name: '音とMIDI機器' });
  await dialog.getByRole('radio', { name: 'SoundFont' }).check();

  const firstChooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'SF2を選ぶ' }).click();
  await (
    await firstChooser
  ).setFiles({
    name: 'fixture.sf2',
    mimeType: 'audio/sf2',
    buffer: Buffer.from(soundfontFixtureCopy()),
  });
  await expect(dialog.getByText('fixture.sf2', { exact: true })).toBeVisible({
    timeout: 15000,
  });
  await expect(dialog.getByRole('radio', { name: 'SoundFont' })).toBeChecked();
  await dialog.screenshot({ path: 'test-results/soundfont-ready-dialog.png' });

  const secondChooser = page.waitForEvent('filechooser');
  await dialog.getByRole('button', { name: 'SF2を選ぶ' }).click();
  await (
    await secondChooser
  ).setFiles({
    name: 'broken.sf2',
    mimeType: 'audio/sf2',
    buffer: Buffer.from([1, 2, 3, 4]),
  });
  await expect(dialog.getByRole('alert')).toBeVisible({ timeout: 15000 });
  await expect(dialog.getByText('fixture.sf2', { exact: true })).toBeVisible();
  await expect(dialog.getByRole('radio', { name: 'SoundFont' })).toBeChecked();
  await dialog.getByRole('button', { name: '閉じる' }).click();
  await expect
    .poll(async () =>
      page.evaluate(() => localStorage.getItem('tonnetz-roll.settings')),
    )
    .toContain('fixture.sf2');

  await page.reload();
  await page.getByText('設定', { exact: true }).click();
  await page.getByRole('button', { name: '音とMIDI機器' }).click();
  const reloadedDialog = page.getByRole('dialog', { name: '音とMIDI機器' });
  await expect(
    reloadedDialog.getByText('未選択（前回: fixture.sf2）', { exact: true }),
  ).toBeVisible();
  await expect(reloadedDialog.getByRole('status')).toContainText('内蔵音源');
  await reloadedDialog.screenshot({
    path: 'test-results/soundfont-reselect-dialog.png',
  });
});
