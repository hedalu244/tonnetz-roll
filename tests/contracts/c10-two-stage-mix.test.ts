import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  resolveAppearance,
  resolveNoteStyle,
  resolveConfig,
} from '../../src/application/config';
import type {
  AppearancePatch,
  ConfigPatch,
  OklchValue,
} from '../../src/application/config';
import {
  createDefaultAppConfig,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const gray = (l: number): OklchValue => ({ l, c: 0, h: 0, alpha: 1 });

const grayPalette = [
  gray(0.4),
  gray(0.4),
  gray(0.4),
  gray(0.4),
  gray(0.4),
  gray(0.4),
  gray(0.4),
  gray(0.4),
  gray(0.4),
  gray(0.4),
  gray(0.4),
  gray(0.4),
] as const;

function styleFor(base: boolean, sound: boolean) {
  const patch: AppearancePatch = deepFreeze({
    themeOverrides: {
      colors: { background: gray(0.2) },
      partColors: { notes: gray(0.8) },
    },
    pitchClassColors: grayPalette,
    notes: {
      baseSource: 'theme',
      baseIntensity: 0.5,
      soundSource: 'pitch-class',
      soundIntensity: 0.5,
      velocity: { base, sound },
    },
  });
  const patched = applyConfigPatch(
    createDefaultAppConfig(),
    deepFreeze({ appearance: patch }),
  );
  if (!patched.ok) throw new Error('valid mix test configuration rejected');
  const preferences = patched.value.appearance;
  const before = structuredClone(preferences);
  const appearance = resolveAppearance(preferences, createThemePresets());
  expect(preferences).toEqual(before);
  const result = resolveNoteStyle(
    deepFreeze({
      colorIndex: 0,
      inScale: true,
      trackColor: null,
      velocity: 64,
      selected: false,
      preview: false,
    }),
    appearance,
  );
  if (!result.ok) throw new Error('valid note style input rejected');
  return result.value.fill;
}

describe('C10 two-stage color mixing', () => {
  test.each([
    { base: false, sound: false, expected: 0.45 },
    { base: true, sound: false, expected: 0.3755905512 },
    { base: false, sound: true, expected: 0.4748031496 },
    { base: true, sound: true, expected: 0.36348192696385395 },
  ])(
    'uses independent base and sound velocity flags ($base, $sound)',
    ({ base, sound, expected }) => {
      const fill = styleFor(base, sound);
      expect(fill.l).toBeCloseTo(expected, 5);
      expect(fill.c).toBeCloseTo(0, 7);
      expect(fill.alpha).toBe(1);
    },
  );

  test('does not replace two-stage mixing with a background fade when both flags are on', () => {
    const fill = styleFor(true, true);
    const backgroundFade = 0.2 + (0.45 - 0.2) * (64 / 127);
    expect(fill.l).toBeCloseTo(0.36348192696385395, 10);
    expect(backgroundFade).toBe(0.32598425196850395);
    expect(fill.l).not.toBeCloseTo(backgroundFade, 5);
  });

  test('keeps transparent mixing inputs from leaking hidden color components', () => {
    const patch: AppearancePatch = deepFreeze({
      themeOverrides: {
        colors: { background: { l: 0.2, c: 0.1, h: 80, alpha: 0 } },
      },
      notes: {
        baseSource: 'custom',
        customBaseColor: { l: 0.8, c: 0.2, h: 220, alpha: 0 },
        baseIntensity: 0.5,
        soundSource: 'none',
      },
    });
    const patched = applyConfigPatch(
      createDefaultAppConfig(),
      deepFreeze({ appearance: patch }),
    );
    expect(patched.ok).toBe(true);
    if (!patched.ok) return;
    const appearance = resolveAppearance(
      patched.value.appearance,
      createThemePresets(),
    );
    const result = resolveNoteStyle(
      deepFreeze({
        colorIndex: 0,
        inScale: true,
        trackColor: null,
        velocity: 64,
        selected: false,
        preview: false,
      }),
      appearance,
    );
    expect(result.ok).toBe(true);
    if (result.ok)
      expect(result.value.fill).toEqual({ l: 0, c: 0, h: 0, alpha: 0 });
  });
});

describe('C10 appearance configuration contract', () => {
  test('uses v0 two-source defaults and completes missing fields without migration', () => {
    const defaults = createDefaultAppConfig();
    const appearance = defaults.appearance;
    expect(defaults.version).toBe(0);
    for (const target of [
      appearance.keyboard,
      appearance.tonnetz,
      appearance.background,
      appearance.notes,
      appearance.glow,
    ]) {
      expect(target.baseSource).toBe('theme');
      expect(target.baseIntensity).toBe(1);
    }
    expect(appearance.background.soundSource).toBe('none');
    expect(appearance.notes.soundSource).toBe('track');
    expect(appearance.glow.soundSource).toBe('track');
    expect(appearance.notes.velocity).toEqual({ base: false, sound: false });
    expect(appearance.glow.velocity).toEqual({ base: false, sound: false });

    const resolved = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        appearance: { notes: { velocity: { base: true } } },
      }),
    );
    expect(resolved.config.appearance.notes.velocity).toEqual({
      base: true,
      sound: false,
    });
    expect(resolved.diagnostics).toEqual([]);
  });

  test('patches one velocity flag and one theme part color while retaining siblings', () => {
    const defaults = createDefaultAppConfig();
    const first = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themeOverrides: {
            partColors: {
              keyboard: { white: { inScale: gray(0.3) } },
              notes: gray(0.7),
            },
          },
          notes: { velocity: { base: true } },
        },
      }),
    );
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const second = applyConfigPatch(
      first.value,
      deepFreeze({
        appearance: {
          themeOverrides: { partColors: { notes: gray(0.6) } },
          notes: { velocity: { sound: true } },
        },
      }),
    );
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    expect(second.value.appearance.themeOverrides.partColors).toEqual({
      keyboard: { white: { inScale: gray(0.3) } },
      notes: gray(0.6),
    });
    expect(second.value.appearance.notes.velocity).toEqual({
      base: true,
      sound: true,
    });
  });

  test('preserves stored values when base and sound sources change', () => {
    const defaults = createDefaultAppConfig();
    const initial = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          notes: {
            baseSource: 'custom',
            customBaseColor: { l: 0.56, c: 0.11, h: 125, alpha: 0.75 },
            baseIntensity: 0.37,
            soundSource: 'track',
            soundIntensity: 0.63,
            velocity: { base: true, sound: true },
            outsideScale: {
              enabled: true,
              modulation: { lightnessScale: 0.8, chromaScale: 1.3 },
            },
            opacity: 0.58,
          },
        },
      }),
    );
    expect(initial.ok).toBe(true);
    if (!initial.ok) return;
    const changedSources = applyConfigPatch(
      initial.value,
      deepFreeze({
        appearance: {
          notes: { baseSource: 'theme', soundSource: 'none' },
        },
      }),
    );
    expect(changedSources.ok).toBe(true);
    if (!changedSources.ok) return;
    expect(changedSources.value.appearance.notes).toMatchObject({
      baseSource: 'theme',
      customBaseColor: { l: 0.56, c: 0.11, h: 125, alpha: 0.75 },
      baseIntensity: 0.37,
      soundSource: 'none',
      soundIntensity: 0.63,
      velocity: { base: true, sound: true },
      outsideScale: {
        enabled: true,
        modulation: { lightnessScale: 0.8, chromaScale: 1.3 },
      },
      opacity: 0.58,
    });
  });

  test('records unknown appearance keys and atomically rejects malformed patches', () => {
    const defaults = createDefaultAppConfig();
    const loaded = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        appearance: {
          notes: { baseIntensity: 0.4, mystery: true },
        },
      }),
    );
    expect(loaded.config.appearance.notes.baseIntensity).toBe(0.4);
    expect(loaded.diagnostics).toContainEqual(
      expect.objectContaining({
        path: 'appearance.notes.mystery',
        code: 'UnknownKey',
      }),
    );

    const rejected = applyConfigPatch(
      defaults,
      deepFreeze({
        preferences: { snapEnabled: false },
        appearance: {
          notes: { velocity: { base: true, future: false } },
        },
      }) as unknown as ConfigPatch,
    );
    expect(rejected.ok).toBe(false);
    expect(defaults.preferences.snapEnabled).toBe(true);
  });
});
