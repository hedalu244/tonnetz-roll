import { describe, expect, test } from 'vitest';
import type { ConfigIssue } from '../../src/application/config';
import { startupConfigNotices } from '../../src/composition/startup-notices';
import { deepFreeze } from '../fixtures/project';

describe('C10 startup configuration notices', () => {
  test('names sound and MIDI devices when restoring an invalid saved field', () => {
    const issues = deepFreeze([
      {
        path: 'sound.recordingLatencyMs',
        code: 'InvalidValue',
        message: '設定値が不正です。',
      },
    ] satisfies readonly ConfigIssue[]);
    expect(startupConfigNotices(issues)).toEqual([
      '保存した設定の音とMIDI機器の一部を既定値に戻しました。 設定値が不正です。',
    ]);
  });
  test('names the Tonnetz display when restoring an invalid saved field', () => {
    const issues = deepFreeze([
      {
        path: 'tonnetzDisplay.nodeSize',
        code: 'InvalidValue',
        message: '設定値が不正です。',
      },
    ] satisfies readonly ConfigIssue[]);
    expect(startupConfigNotices(issues)).toEqual([
      '保存した設定のトネッツ図の表示の一部を既定値に戻しました。 設定値が不正です。',
    ]);
  });
  test('names the Tonnetz deformation when restoring an invalid saved field', () => {
    const issues = deepFreeze([
      {
        path: 'tonnetzDeformation.shear',
        code: 'InvalidValue',
        message: '設定値が不正です。',
      },
    ] satisfies readonly ConfigIssue[]);
    expect(startupConfigNotices(issues)).toEqual([
      '保存した設定のトネッツ図の変形の一部を既定値に戻しました。 設定値が不正です。',
    ]);
  });
  test('names Tonnetz spelling when restoring an invalid fifth-chain start', () => {
    const issues = deepFreeze([
      {
        path: 'layout.tonnetzFifthsStart',
        code: 'InvalidValue',
        message: '設定値が不正です。',
      },
    ] satisfies readonly ConfigIssue[]);
    expect(startupConfigNotices(issues)).toEqual([
      '保存した設定のトネッツ図の綴りを既定値に戻しました。 設定値が不正です。',
    ]);
  });
  test.each([
    {
      code: 'InvalidConfig',
      message: '設定の形式が不正です。',
    },
    {
      code: 'UnknownVersion',
      message: '設定のバージョンに対応していません。',
    },
  ] as const)('explains a full configuration fallback for $code', (issue) => {
    const issues = deepFreeze([
      { path: '', ...issue },
    ]) satisfies readonly ConfigIssue[];
    expect(startupConfigNotices(issues)).toEqual([
      `保存した設定を読み込めないため、すべて既定値で起動しました。 ${issue.message}`,
    ]);
    expect(issues).toEqual([{ path: '', ...issue }]);
  });

  test('explains that an unknown top-level key is ignored', () => {
    const issues = deepFreeze([
      {
        path: 'futureSetting',
        code: 'UnknownKey',
        message: '未知の設定項目を無視しました。',
      },
    ] satisfies readonly ConfigIssue[]);
    const before = structuredClone(issues);
    expect(startupConfigNotices(issues)).toEqual([
      '保存した設定に未知の項目があり、無視しました。',
    ]);
    expect(issues).toEqual(before);
  });

  test('uses target names for an exact path and a deeper path', () => {
    const issues = deepFreeze([
      {
        path: 'mouse.bindings',
        code: 'ConflictingPointerBinding',
        message: '割当が競合しています。',
      },
      {
        path: 'keymap.save-project',
        code: 'InvalidValue',
        message: 'キー割当が不正です。',
      },
    ] satisfies readonly ConfigIssue[]);
    const before = structuredClone(issues);
    expect(startupConfigNotices(issues)).toEqual([
      '保存した設定の操作設定のマウス割当を既定値に戻しました。 割当が競合しています。',
      '保存した設定の操作設定のキー割当の一部を既定値に戻しました。 キー割当が不正です。',
    ]);
    expect(issues).toEqual(before);
  });

  test('groups issues with the same target and removes duplicate messages', () => {
    const issues = deepFreeze([
      {
        path: 'appearance.notes.baseSource',
        code: 'InvalidValue',
        message: '配色設定が不正です。',
      },
      {
        path: 'appearance.notes.soundSource',
        code: 'InvalidValue',
        message: '配色設定が不正です。',
      },
      {
        path: 'appearance.glow.opacity',
        code: 'InvalidValue',
        message: '透明度が不正です。',
      },
    ] satisfies readonly ConfigIssue[]);
    const before = structuredClone(issues);
    expect(startupConfigNotices(issues)).toEqual([
      '保存した設定の配色の一部を既定値に戻しました。 配色設定が不正です。 透明度が不正です。',
    ]);
    expect(issues).toEqual(before);
  });

  test('uses toolbar labels for preference keys', () => {
    const issues = deepFreeze([
      {
        path: 'preferences.snapEnabled',
        code: 'InvalidValue',
        message: '設定値が不正です。',
      },
      {
        path: 'preferences.grid.kind',
        code: 'InvalidValue',
        message: 'グリッド設定が不正です。',
      },
    ] satisfies readonly ConfigIssue[]);
    const before = structuredClone(issues);
    expect(startupConfigNotices(issues)).toEqual([
      '保存した設定のスナップを既定値に戻しました。 設定値が不正です。',
      '保存した設定のグリッドの一部を既定値に戻しました。 グリッド設定が不正です。',
    ]);
    expect(issues).toEqual(before);
  });
});
