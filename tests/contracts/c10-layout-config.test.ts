import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  applyLayoutPatch,
  resolveConfig,
} from '../../src/application/config';
import type {
  ConfigPatch,
  LayoutPreferences,
} from '../../src/application/config';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const DEFAULTS = deepFreeze(createDefaultAppConfig());
const DIAGNOSTIC_MESSAGE = '設定値が不正です。';

function applyRawPatch(patch: unknown) {
  return applyConfigPatch(DEFAULTS, patch as ConfigPatch);
}

function applyRawLayoutPatch(layout: LayoutPreferences, patch: unknown) {
  return applyLayoutPatch(layout, patch as Partial<LayoutPreferences>);
}

describe('C10 layout configuration', () => {
  test('uses shown defaults and minimizes the velocity lane', () => {
    expect(DEFAULTS.layout).toMatchObject({
      trackPanelVisible: true,
      trackPanelMinimized: false,
      tonnetzVisible: true,
      tonnetzMinimized: false,
      keyboardVisible: true,
      keyboardMinimized: false,
      tonnetzSpelledLabels: false,
      tempoLaneVisible: true,
      meterLaneVisible: true,
      scaleLaneVisible: true,
    });
    expect(DEFAULTS.preferences).toMatchObject({
      velocityLaneVisible: true,
      velocityLaneMinimized: true,
    });
  });

  test('fills absent layout values from defaults and freezes the result', () => {
    const resolved = resolveConfig(DEFAULTS, deepFreeze({ version: 0 }));
    expect(resolved.diagnostics).toEqual([]);
    expect(resolved.config.layout).toEqual(DEFAULTS.layout);
    expect(Object.isFrozen(resolved.config.layout)).toBe(true);

    const partial = resolveConfig(
      DEFAULTS,
      deepFreeze({
        version: 0,
        layout: {
          tonnetzWidthPx: 250.5,
          keyboardVisible: false,
          velocityLaneHeightPx: 140.5,
        },
      }),
    );
    expect(partial.diagnostics).toEqual([]);
    expect(partial.config.layout).toEqual({
      ...DEFAULTS.layout,
      tonnetzWidthPx: 250.5,
      keyboardVisible: false,
      velocityLaneHeightPx: 140.5,
    });
    expect(Object.isFrozen(partial.config.layout)).toBe(true);
  });

  test('defaults, repairs, and patches the Tonnetz fifth-chain start independently', () => {
    const missing = resolveConfig(
      DEFAULTS,
      deepFreeze({ version: 0, layout: { tonnetzWidthPx: 260 } }),
    );
    expect(missing.config.layout.tonnetzFifthsStart).toBe(-1);
    expect(missing.diagnostics).toEqual([]);

    const invalid = resolveConfig(
      DEFAULTS,
      deepFreeze({
        version: 0,
        layout: { tonnetzFifthsStart: 1.5, keyboardVisible: false },
      }),
    );
    expect(invalid.config.layout.tonnetzFifthsStart).toBe(-1);
    expect(invalid.config.layout.keyboardVisible).toBe(false);
    expect(invalid.diagnostics).toEqual([
      {
        path: 'layout.tonnetzFifthsStart',
        code: 'InvalidValue',
        message: DIAGNOSTIC_MESSAGE,
      },
    ]);

    const patched = applyConfigPatch(
      DEFAULTS,
      deepFreeze({ layout: { tonnetzFifthsStart: -3 } }),
    );
    expect(patched.ok).toBe(true);
    if (!patched.ok) return;
    expect(patched.value.layout.tonnetzFifthsStart).toBe(-3);
    expect(patched.value.layout.tonnetzWidthPx).toBe(
      DEFAULTS.layout.tonnetzWidthPx,
    );

    for (const value of [1.5, Number.NaN, Number.POSITIVE_INFINITY, '0']) {
      const rejected = applyRawPatch(
        deepFreeze({ layout: { tonnetzFifthsStart: value } }),
      );
      expect(rejected.ok).toBe(false);
    }
  });

  test('fills the velocity lane height when reading the P3C layout shape', () => {
    const resolved = resolveConfig(
      DEFAULTS,
      deepFreeze({
        version: 0,
        layout: {
          trackPanelWidthPx: DEFAULTS.layout.trackPanelWidthPx,
          tonnetzWidthPx: DEFAULTS.layout.tonnetzWidthPx,
          keyboardWidthPx: DEFAULTS.layout.keyboardWidthPx,
          tonnetzVisible: DEFAULTS.layout.tonnetzVisible,
          keyboardVisible: DEFAULTS.layout.keyboardVisible,
        },
      }),
    );
    expect(resolved.diagnostics).toEqual([]);
    expect(resolved.config.layout.velocityLaneHeightPx).toBe(96);
    expect(resolved.config.layout).toEqual(DEFAULTS.layout);
  });

  test('fills all absent timeline lane visibility flags without diagnostics', () => {
    const resolved = resolveConfig(
      DEFAULTS,
      deepFreeze({
        version: 0,
        layout: {
          trackPanelWidthPx: DEFAULTS.layout.trackPanelWidthPx,
          tonnetzWidthPx: DEFAULTS.layout.tonnetzWidthPx,
          keyboardWidthPx: DEFAULTS.layout.keyboardWidthPx,
          velocityLaneHeightPx: DEFAULTS.layout.velocityLaneHeightPx,
          trackPanelVisible: DEFAULTS.layout.trackPanelVisible,
          trackPanelMinimized: DEFAULTS.layout.trackPanelMinimized,
          tonnetzVisible: DEFAULTS.layout.tonnetzVisible,
          tonnetzMinimized: DEFAULTS.layout.tonnetzMinimized,
          keyboardVisible: DEFAULTS.layout.keyboardVisible,
          keyboardMinimized: DEFAULTS.layout.keyboardMinimized,
        },
      }),
    );
    expect(resolved.diagnostics).toEqual([]);
    expect(resolved.config.layout).toMatchObject({
      tempoLaneVisible: true,
      meterLaneVisible: true,
      scaleLaneVisible: true,
      tonnetzSpelledLabels: false,
    });
  });

  test('repairs an invalid timeline lane visibility flag independently', () => {
    const resolved = resolveConfig(
      DEFAULTS,
      deepFreeze({
        version: 0,
        layout: {
          tempoLaneVisible: 'no',
          meterLaneVisible: false,
          scaleLaneVisible: false,
        },
      }),
    );
    expect(resolved.config.layout.tempoLaneVisible).toBe(true);
    expect(resolved.config.layout.meterLaneVisible).toBe(false);
    expect(resolved.config.layout.scaleLaneVisible).toBe(false);
    expect(resolved.diagnostics).toEqual([
      {
        path: 'layout.tempoLaneVisible',
        code: 'InvalidValue',
        message: DIAGNOSTIC_MESSAGE,
      },
    ]);
  });

  test('fills new layout and velocity flags without diagnostics', () => {
    const resolved = resolveConfig(
      DEFAULTS,
      deepFreeze({
        version: 0,
        preferences: { velocityLaneVisible: false },
        layout: {
          trackPanelWidthPx: DEFAULTS.layout.trackPanelWidthPx,
          tonnetzWidthPx: DEFAULTS.layout.tonnetzWidthPx,
          keyboardWidthPx: DEFAULTS.layout.keyboardWidthPx,
          velocityLaneHeightPx: DEFAULTS.layout.velocityLaneHeightPx,
          tonnetzVisible: true,
          keyboardVisible: true,
        },
      }),
    );
    expect(resolved.diagnostics).toEqual([]);
    expect(resolved.config.layout).toEqual(DEFAULTS.layout);
    expect(resolved.config.preferences.velocityLaneVisible).toBe(false);
    expect(resolved.config.preferences.velocityLaneMinimized).toBe(
      DEFAULTS.preferences.velocityLaneMinimized,
    );
  });

  test.each([null, 'wide', [], 10])(
    'replaces a non-record layout with defaults (%s)',
    (layout) => {
      const resolved = resolveConfig(
        DEFAULTS,
        deepFreeze({ version: 0, layout }),
      );
      expect(resolved.config.layout).toEqual(DEFAULTS.layout);
      expect(resolved.diagnostics).toEqual([
        {
          path: 'layout',
          code: 'InvalidValue',
          message: '領域の大きさと表示の設定が不正です。',
        },
      ]);
    },
  );

  test('ignores unknown stored keys and repairs invalid leaves independently', () => {
    const resolved = resolveConfig(
      DEFAULTS,
      deepFreeze({
        version: 0,
        layout: {
          trackPanelWidthPx: Number.NaN,
          tonnetzWidthPx: Number.POSITIVE_INFINITY,
          keyboardWidthPx: 0,
          velocityLaneHeightPx: 0,
          tonnetzVisible: 'yes',
          trackPanelVisible: 1,
          trackPanelMinimized: 'no',
          tonnetzMinimized: 'yes',
          keyboardMinimized: 1,
          keyboardVisible: false,
          futureWidth: 500,
        },
      }),
    );
    expect(resolved.config.layout).toEqual({
      ...DEFAULTS.layout,
      keyboardVisible: false,
    });
    expect(resolved.diagnostics).toEqual([
      {
        path: 'layout.futureWidth',
        code: 'UnknownKey',
        message: '未知の設定項目を無視しました。',
      },
      ...[
        'trackPanelWidthPx',
        'tonnetzWidthPx',
        'keyboardWidthPx',
        'velocityLaneHeightPx',
        'trackPanelVisible',
        'trackPanelMinimized',
        'tonnetzVisible',
        'tonnetzMinimized',
        'keyboardMinimized',
      ].map((key) => ({
        path: `layout.${key}`,
        code: 'InvalidValue',
        message: DIAGNOSTIC_MESSAGE,
      })),
    ]);
  });

  test.each([
    ['negative width', { trackPanelWidthPx: -1 }, 'trackPanelWidthPx'],
    ['string width', { tonnetzWidthPx: 'wide' }, 'tonnetzWidthPx'],
  ] as const)('replaces a stored %s with its default', (_name, layout, key) => {
    const resolved = resolveConfig(
      DEFAULTS,
      deepFreeze({ version: 0, layout }),
    );
    expect(resolved.config.layout).toEqual(DEFAULTS.layout);
    expect(resolved.diagnostics).toEqual([
      {
        path: `layout.${key}`,
        code: 'InvalidValue',
        message: DIAGNOSTIC_MESSAGE,
      },
    ]);
  });

  test('preserves version 0 sibling settings when layout is loaded', () => {
    const resolved = resolveConfig(
      DEFAULTS,
      deepFreeze({
        version: 0,
        preferences: { snapEnabled: false },
        layout: { keyboardWidthPx: 72 },
      }),
    );
    expect(resolved.config.preferences.snapEnabled).toBe(false);
    expect(resolved.config.layout.keyboardWidthPx).toBe(72);
    expect(resolved.config.keymap).toBe(DEFAULTS.keymap);
    expect(resolved.config.appearance).toBe(DEFAULTS.appearance);
    expect(resolved.config.mouse).toBe(DEFAULTS.mouse);
  });

  test.each([
    ['track panel width', { trackPanelWidthPx: 240 }],
    ['Tonnetz width', { tonnetzWidthPx: 500 }],
    ['keyboard width', { keyboardWidthPx: 110 }],
    ['velocity lane height', { velocityLaneHeightPx: 150 }],
    ['Tonnetz visibility', { tonnetzVisible: false }],
    ['Tonnetz spelled labels', { tonnetzSpelledLabels: true }],
    ['track panel visibility', { trackPanelVisible: false }],
    ['track panel minimized state', { trackPanelMinimized: true }],
    ['Tonnetz minimized state', { tonnetzMinimized: true }],
    ['keyboard visibility', { keyboardVisible: false }],
    ['keyboard minimized state', { keyboardMinimized: true }],
    ['meter lane visibility', { meterLaneVisible: false }],
  ] as const)('patches only %s', (_name, layoutPatch) => {
    const patched = applyConfigPatch(
      DEFAULTS,
      deepFreeze({ layout: layoutPatch }),
    );
    expect(patched.ok).toBe(true);
    if (!patched.ok) return;
    expect(patched.value.layout).toEqual({
      ...DEFAULTS.layout,
      ...layoutPatch,
    });
    expect(patched.value.preferences).toEqual(DEFAULTS.preferences);
    expect(patched.value.keymap).toEqual(DEFAULTS.keymap);
    expect(patched.value.appearance).toEqual(DEFAULTS.appearance);
    expect(patched.value.mouse).toBe(DEFAULTS.mouse);
    expect(Object.isFrozen(patched.value)).toBe(true);
    expect(Object.isFrozen(patched.value.layout)).toBe(true);
  });

  test('rejects malformed layout patches without changing the original config', () => {
    const invalidPatches: readonly unknown[] = [
      { layout: { trackPanelWidthPx: Number.NaN } },
      { layout: { tonnetzWidthPx: Number.POSITIVE_INFINITY } },
      { layout: { keyboardWidthPx: 0 } },
      { layout: { velocityLaneHeightPx: 0 } },
      { layout: { trackPanelWidthPx: -1 } },
      { layout: { tonnetzWidthPx: 'wide' } },
      { layout: { keyboardVisible: 1 } },
      { layout: { trackPanelVisible: 1 } },
      { layout: { trackPanelMinimized: 'yes' } },
      { layout: { tonnetzMinimized: 1 } },
      { layout: { keyboardMinimized: 'no' } },
      { layout: { meterLaneVisible: 'false' } },
      { layout: { tonnetzSpelledLabels: 1 } },
      { preferences: { velocityLaneMinimized: 1 } },
      { layout: { futureWidth: 500 } },
      { layout: null },
    ];

    for (const patch of invalidPatches) {
      const before = structuredClone(DEFAULTS);
      const rejected = applyRawPatch(deepFreeze(patch));
      expect(rejected.ok).toBe(false);
      expect(DEFAULTS).toEqual(before);
    }
  });

  test('repairs invalid velocity lane flags independently', () => {
    const resolved = resolveConfig(
      DEFAULTS,
      deepFreeze({
        version: 0,
        preferences: { velocityLaneVisible: false, velocityLaneMinimized: 1 },
      }),
    );
    expect(resolved.config.preferences.velocityLaneVisible).toBe(false);
    expect(resolved.config.preferences.velocityLaneMinimized).toBe(
      DEFAULTS.preferences.velocityLaneMinimized,
    );
    expect(resolved.diagnostics).toEqual([
      {
        path: 'preferences.velocityLaneMinimized',
        code: 'InvalidValue',
        message: DIAGNOSTIC_MESSAGE,
      },
    ]);

    const patched = applyConfigPatch(
      DEFAULTS,
      deepFreeze({ preferences: { velocityLaneMinimized: true } }),
    );
    expect(patched.ok).toBe(true);
    if (!patched.ok) return;
    expect(patched.value.preferences.velocityLaneMinimized).toBe(true);
    expect(patched.value.preferences.velocityLaneVisible).toBe(
      DEFAULTS.preferences.velocityLaneVisible,
    );
  });

  test('retains layout identity when a patch resolves to the same value', () => {
    const patched = applyConfigPatch(
      DEFAULTS,
      deepFreeze({ layout: { ...DEFAULTS.layout } }),
    );
    expect(patched.ok).toBe(true);
    if (!patched.ok) return;
    expect(patched.value.layout).toBe(DEFAULTS.layout);
  });

  test.each([
    { patch: { tonnetzWidthPx: 300 }, ok: true },
    { patch: {}, ok: true, same: true },
    { patch: { ...DEFAULTS.layout }, ok: true, same: true },
    { patch: { trackPanelWidthPx: 0 }, ok: false },
    { patch: { tonnetzWidthPx: -1 }, ok: false },
    { patch: { keyboardWidthPx: Number.NaN }, ok: false },
    { patch: { velocityLaneHeightPx: Number.POSITIVE_INFINITY }, ok: false },
    { patch: { trackPanelWidthPx: 'wide' }, ok: false },
    { patch: { keyboardVisible: 1 }, ok: false },
    { patch: { futureWidthPx: 500 }, ok: false },
    { patch: null, ok: false },
    { patch: [], ok: false },
    { patch: 10, ok: false },
  ] as const)(
    'validates layout-only patch $patch',
    ({ patch, ok: expectedOk, ...expectations }) => {
      const frozenPatch = deepFreeze(patch);
      const before = structuredClone(DEFAULTS.layout);
      const layoutResult = applyRawLayoutPatch(DEFAULTS.layout, frozenPatch);
      const configResult = applyRawPatch(deepFreeze({ layout: frozenPatch }));

      expect(layoutResult.ok).toBe(expectedOk);
      expect(configResult.ok).toBe(expectedOk);
      expect(configResult.ok).toBe(layoutResult.ok);
      expect(DEFAULTS.layout).toEqual(before);

      if (!layoutResult.ok || !configResult.ok) return;
      expect(configResult.value.layout).toEqual(layoutResult.value);
      expect(layoutResult.value).toEqual({
        ...DEFAULTS.layout,
        ...(frozenPatch as Partial<LayoutPreferences>),
      });
      expect(Object.isFrozen(layoutResult.value)).toBe(true);
      if (expectations.same) expect(layoutResult.value).toBe(DEFAULTS.layout);
    },
  );
});
