import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  normalizeKeyChord,
  resolveConfig,
  sameKeyChord,
} from '../../src/application/config';
import type {
  ConfigPatch,
  PitchClassPalette,
} from '../../src/application/config';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import { startupConfigNotices } from '../../src/composition/startup-notices';
import { deepFreeze } from '../fixtures/project';

const defaults = createDefaultAppConfig();
function keyColors(
  color: Readonly<{ l: number; c: number; h: number; alpha: number }>,
) {
  return {
    white: { inScale: color, outsideScale: color },
    black: { inScale: color, outsideScale: color },
  };
}
function palette(length = 12) {
  return Array.from({ length }, (_, index) => ({
    l: 0.5,
    c: 0.1,
    h: index * 30,
    alpha: 1,
  }));
}

function validPalette(): PitchClassPalette {
  return [
    { l: 0.5, c: 0.1, h: 0, alpha: 1 },
    { l: 0.5, c: 0.1, h: 30, alpha: 1 },
    { l: 0.5, c: 0.1, h: 60, alpha: 1 },
    { l: 0.5, c: 0.1, h: 90, alpha: 1 },
    { l: 0.5, c: 0.1, h: 120, alpha: 1 },
    { l: 0.5, c: 0.1, h: 150, alpha: 1 },
    { l: 0.5, c: 0.1, h: 180, alpha: 1 },
    { l: 0.5, c: 0.1, h: 210, alpha: 1 },
    { l: 0.5, c: 0.1, h: 240, alpha: 1 },
    { l: 0.5, c: 0.1, h: 270, alpha: 1 },
    { l: 0.5, c: 0.1, h: 300, alpha: 1 },
    { l: 0.5, c: 0.1, h: 330, alpha: 1 },
  ];
}

describe('C10 config resolution', () => {
  test.each([null, undefined])(
    'uses defaults without diagnostics for %s',
    (input) => {
      const result = resolveConfig(defaults, input);
      expect(result.config).toBe(defaults);
      expect(result.diagnostics).toEqual([]);
    },
  );

  test('rejects non-object configuration and unknown versions', () => {
    expect(resolveConfig(defaults, 'settings').diagnostics[0]).toMatchObject({
      code: 'InvalidConfig',
    });
    for (const version of [undefined, 1, 2, 3, 4, 5, 6, 7]) {
      const input = deepFreeze({
        ...(version === undefined ? {} : { version }),
      });
      const result = resolveConfig(defaults, input);
      expect(result.config).toBe(defaults);
      expect(result.diagnostics).toEqual([
        expect.objectContaining({ path: 'version', code: 'UnknownVersion' }),
      ]);
      expect(input).toEqual(version === undefined ? {} : { version });
    }
  });

  test('resolves a complete v0 configuration without changes', () => {
    const input = deepFreeze(structuredClone(defaults));
    const result = resolveConfig(defaults, input);
    expect(result.config).toEqual(defaults);
    expect(result.diagnostics).toEqual([]);
  });

  test('fills missing current fields while preserving other v0 settings', () => {
    const partialNotes: Record<string, unknown> = {
      ...defaults.appearance.notes,
    };
    delete partialNotes['selectionMixRatio'];
    const input = deepFreeze({
      ...defaults,
      version: 0,
      preferences: { ...defaults.preferences, snapEnabled: false },
      appearance: {
        ...defaults.appearance,
        notes: { ...partialNotes, baseIntensity: 0.63 },
      },
    });
    const result = resolveConfig(defaults, input);
    expect(result.config.appearance.notes.selectionMixRatio).toBe(0.4);
    expect(result.config.appearance.notes.baseIntensity).toBe(0.63);
    expect(result.config.preferences.snapEnabled).toBe(false);
    expect(result.diagnostics).toEqual([]);
    expect(input.appearance.notes).not.toHaveProperty('selectionMixRatio');
  });

  test('defaults missing playback navigation preferences and diagnoses invalid types', () => {
    const preferences: Record<string, unknown> = {
      ...defaults.preferences,
      seekPlaybackOnHeadMove: 'yes',
    };
    delete preferences.barNavigationFromPlaybackHead;
    delete preferences.playFromInsertedNotes;
    const input = deepFreeze({
      ...defaults,
      preferences,
    });
    const result = resolveConfig(defaults, input);
    expect(result.config.preferences.barNavigationFromPlaybackHead).toBe(
      defaults.preferences.barNavigationFromPlaybackHead,
    );
    expect(result.config.preferences.seekPlaybackOnHeadMove).toBe(
      defaults.preferences.seekPlaybackOnHeadMove,
    );
    expect(result.config.preferences.playFromInsertedNotes).toBe(
      defaults.preferences.playFromInsertedNotes,
    );
    expect(result.diagnostics).toEqual([
      expect.objectContaining({
        path: 'preferences.seekPlaybackOnHeadMove',
        code: 'InvalidValue',
      }),
    ]);
    expect(input.preferences).not.toHaveProperty(
      'barNavigationFromPlaybackHead',
    );
    expect(input.preferences).not.toHaveProperty('playFromInsertedNotes');
  });

  test('falls back from non-finite startup values without changing the input', () => {
    const input = deepFreeze({
      version: 0,
      preferences: { snapEnabled: false },
      appearance: {
        keyboard: { baseIntensity: Number.NaN },
        tonnetz: { soundIntensity: Number.POSITIVE_INFINITY },
        background: { baseIntensity: Number.NEGATIVE_INFINITY },
        notes: { baseIntensity: 0.63 },
      },
    });
    const before = structuredClone(input);
    const result = resolveConfig(defaults, input);
    expect(result.config.appearance.keyboard.baseIntensity).toBe(
      defaults.appearance.keyboard.baseIntensity,
    );
    expect(result.config.appearance.tonnetz.soundIntensity).toBe(
      defaults.appearance.tonnetz.soundIntensity,
    );
    expect(result.config.appearance.background.baseIntensity).toBe(
      defaults.appearance.background.baseIntensity,
    );
    expect(result.config.appearance.notes.baseIntensity).toBe(0.63);
    expect(result.config.preferences.snapEnabled).toBe(false);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'appearance.keyboard.baseIntensity',
          code: 'InvalidValue',
        }),
        expect.objectContaining({
          path: 'appearance.tonnetz.soundIntensity',
          code: 'InvalidValue',
        }),
        expect.objectContaining({
          path: 'appearance.background.baseIntensity',
          code: 'InvalidValue',
        }),
      ]),
    );
    expect(input).toEqual(before);
  });

  test('validates selection mix ratio atomically as a note-only preference', () => {
    for (const selectionMixRatio of [-0.01, 1.01, Number.NaN]) {
      const result = applyConfigPatch(
        defaults,
        deepFreeze({ appearance: { notes: { selectionMixRatio } } }),
      );
      expect(result).toMatchObject({
        ok: false,
        error: expect.arrayContaining([
          expect.objectContaining({
            path: 'appearance.notes.selectionMixRatio',
            code: 'InvalidValue',
          }),
        ]),
      });
    }
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          appearance: { glow: { selectionMixRatio: 0.2 } },
        }) as unknown as ConfigPatch,
      ),
    ).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'appearance.glow.selectionMixRatio',
          code: 'UnknownKey',
        }),
      ]),
    });
  });

  test('reports unknown nested appearance keys while retaining valid values', () => {
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        appearance: {
          keyboard: {
            baseIntensity: 0.4,
            outsideScale: {
              enabled: true,
              future: true,
              modulation: {
                lightnessScale: 0.2,
                chromaScale: 1,
              },
            },
          },
        },
      }),
    );
    expect(result.config.appearance.keyboard.baseIntensity).toBe(0.4);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({
        path: 'appearance.keyboard.outsideScale.future',
        code: 'UnknownKey',
      }),
    );
  });

  test('resolves v0 palette, theme overrides, preferences, and keymap', () => {
    const colors = palette();
    const input = deepFreeze({
      version: 0,
      preferences: { snapEnabled: false },
      keymap: {
        undo: [{ key: 'q', ctrl: true, shift: false, alt: false, meta: false }],
      },
      appearance: {
        pitchClassColors: colors,
        notes: {
          soundSource: 'pitch-class',
          outsideScale: {
            enabled: true,
            modulation: {
              lightnessScale: 0.45,
              chromaScale: 1,
            },
          },
          velocity: { base: true, sound: false },
        },
        themePreset: 'light',
        themeOverrides: {
          colors: { text: { l: 0.3, c: 0.02, h: 260, alpha: 1 } },
        },
      },
    });
    const before = structuredClone(input);
    const result = resolveConfig(defaults, input);
    expect(result.config.version).toBe(0);
    expect(result.config.preferences.snapEnabled).toBe(false);
    expect(result.config.keymap.undo).toEqual(input.keymap.undo);
    expect(result.config.appearance.pitchClassColors).toEqual(colors);
    expect(result.config.appearance.themePreset).toBe('light');
    expect(result.config.appearance.themeOverrides).toEqual(
      input.appearance.themeOverrides,
    );
    expect(result.config.appearance.notes.soundSource).toBe('pitch-class');
    expect(result.diagnostics).toEqual([]);
    expect(input).toEqual(before);
  });

  test('restores and saves independent black-key adjustments in v0 settings', () => {
    const older = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        preferences: { snapEnabled: false },
        keymap: defaults.keymap,
        appearance: {
          keyboard: { baseSource: 'custom' },
          tonnetz: { opacity: 0.7 },
        },
      }),
    );
    expect(older.config.preferences.snapEnabled).toBe(false);
    expect(older.config.keymap).toEqual(defaults.keymap);
    expect(older.config.appearance.keyboard.blackKey).toEqual(
      defaults.appearance.keyboard.blackKey,
    );
    expect(older.diagnostics).toEqual([]);

    const saved = applyConfigPatch(
      older.config,
      deepFreeze({
        appearance: {
          keyboard: {
            blackKey: {
              enabled: true,
              modulation: {
                lightnessScale: 0.45,
                chromaScale: 1,
              },
            },
          },
          tonnetz: { blackKey: { enabled: false } },
        },
      }),
    );
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const restored = resolveConfig(defaults, deepFreeze(saved.value));
    expect(restored.config.appearance.keyboard.blackKey.enabled).toBe(true);
    expect(
      restored.config.appearance.keyboard.blackKey.modulation.lightnessScale,
    ).toBe(0.45);
    expect(restored.config.appearance.tonnetz.blackKey.enabled).toBe(false);
    expect(restored.diagnostics).toEqual([]);
  });

  test('rejects chroma overflow from sequential scale and black-key adjustments', () => {
    const result = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: {
            baseSource: 'custom',
            customBaseColor: keyColors({ l: 0.5, c: 8e307, h: 30, alpha: 1 }),
            outsideScale: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                chromaScale: 1.5,
              },
            },
            blackKey: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                chromaScale: 1.5,
              },
            },
          },
        },
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error).toContainEqual(
      expect.objectContaining({ code: 'InvalidValue' }),
    );
  });

  test('rejects chroma modulation beyond the documented bound', () => {
    const result = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: {
            baseSource: 'custom',
            customBaseColor: keyColors({ l: 0.5, c: 0.1, h: 30, alpha: 1 }),
            outsideScale: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                chromaScale: 2.1,
              },
            },
            blackKey: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                chromaScale: 2,
              },
            },
          },
        },
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.map(({ path }) => path)).toContain(
      'appearance.keyboard.outsideScale.modulation',
    );
  });

  test('rejects output overflow and preserves unreferenced custom colors', () => {
    const overflow = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: {
            baseSource: 'custom',
            customBaseColor: keyColors({ l: 0.5, c: 1e308, h: 30, alpha: 1 }),
            baseIntensity: 1,
            outsideScale: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                chromaScale: 1.5,
              },
            },
            blackKey: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                chromaScale: 2,
              },
            },
          },
        },
      }),
    );
    expect(overflow).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'appearance.keyboard.blackKey.modulation',
          code: 'InvalidValue',
        }),
      ]),
    });

    const unusedSource = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: {
            baseSource: 'custom',
            customBaseColor: keyColors({
              l: 0.5,
              c: Number.MAX_VALUE,
              h: 30,
              alpha: 1,
            }),
            baseIntensity: 0,
            outsideScale: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                chromaScale: 2,
              },
            },
            blackKey: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                chromaScale: 2,
              },
            },
          },
        },
      }),
    );
    expect(unusedSource.ok).toBe(true);

    const baseColorOverflow = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: {
            baseSource: 'custom',
            customBaseColor: keyColors({ l: 0.5, c: 1e308, h: 30, alpha: 1 }),
            baseIntensity: 1,
            outsideScale: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                chromaScale: 1.5,
              },
            },
            blackKey: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                chromaScale: 2,
              },
            },
          },
        },
      }),
    );
    expect(baseColorOverflow).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'appearance.keyboard.blackKey.modulation',
          code: 'InvalidValue',
        }),
      ]),
    });
  });

  test('ignores unknown keys and reports their paths', () => {
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        extra: true,
        preferences: { extra: true },
        keymap: { 'unknown-command': [] },
        appearance: { extra: true },
      }),
    );
    expect(result.config.preferences).toEqual(defaults.preferences);
    expect(result.diagnostics.map(({ path, code }) => [path, code])).toEqual([
      ['extra', 'UnknownKey'],
      ['preferences.extra', 'UnknownKey'],
      ['keymap.unknown-command', 'UnknownKey'],
      ['appearance.extra', 'UnknownKey'],
    ]);
  });

  test('falls back only for invalid preference values and completes nested defaults', () => {
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        preferences: {
          headAfterInsert: 'drag-end',
          snapEnabled: 'yes',
          grid: { noteQuarters: 0.5 },
        },
      }),
    );
    expect(result.config.preferences).toEqual({
      ...defaults.preferences,
      headAfterInsert: 'drag-end',
      grid: { ...defaults.preferences.grid, noteQuarters: 0.5 },
    });
    expect(result.diagnostics).toMatchObject([
      { path: 'preferences.snapEnabled', code: 'InvalidValue' },
    ]);
    expect(result.diagnostics).toHaveLength(1);
  });

  test('validates grids and fills omitted configuration fields silently', () => {
    const partial = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        preferences: { grid: { kind: 'swing', swing: 0.5 } },
      }),
    );
    expect(partial.config.preferences.grid).toEqual({
      noteQuarters: defaults.preferences.grid.noteQuarters,
      kind: 'swing',
      swing: 0.5,
    });
    expect(partial.config.preferences.snapEnabled).toBe(
      defaults.preferences.snapEnabled,
    );
    expect(partial.config.keymap).toEqual(defaults.keymap);
    expect(partial.diagnostics).toEqual([]);

    const invalid = resolveConfig(
      defaults,
      deepFreeze({ version: 0, preferences: { grid: { noteQuarters: 0 } } }),
    );
    expect(invalid.config.preferences.grid).toEqual(defaults.preferences.grid);
    expect(invalid.diagnostics).toMatchObject([
      { path: 'preferences.grid', code: 'InvalidValue' },
    ]);

    const invalidKind = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        preferences: {
          grid: { noteQuarters: 0.5, kind: 'dotted', swing: 0.75 },
        },
      }),
    );
    expect(invalidKind.config.preferences.grid).toEqual(
      defaults.preferences.grid,
    );
    expect(invalidKind.diagnostics).toMatchObject([
      { path: 'preferences.grid', code: 'InvalidValue' },
    ]);
    expect(startupConfigNotices(invalidKind.diagnostics)).toEqual([
      '保存した設定のグリッドを既定値に戻しました。 グリッド設定が不正です。',
    ]);
  });

  test('validates all twelve pitch-class colors as a group and normalizes hues', () => {
    const invalidPalettes = [
      palette(11),
      palette(13),
      palette().map((color, index) =>
        index === 5 ? { ...color, l: Number.NaN } : color,
      ),
      palette().map((color, index) =>
        index === 5 ? { ...color, c: Number.POSITIVE_INFINITY } : color,
      ),
      palette().map((color, index) =>
        index === 5 ? { ...color, l: 1.1 } : color,
      ),
      palette().map((color, index) =>
        index === 5 ? { ...color, c: -0.1 } : color,
      ),
      palette().map((color, index) =>
        index === 5 ? { ...color, alpha: 2 } : color,
      ),
      palette().map((color, index) =>
        index === 5 ? { ...color, extra: true } : color,
      ),
    ];

    for (const pitchClassColors of invalidPalettes) {
      const input = deepFreeze({
        version: 0,
        appearance: { pitchClassColors },
      });
      const result = resolveConfig(defaults, input);
      expect(result.config.appearance.pitchClassColors).toEqual(
        defaults.appearance.pitchClassColors,
      );
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({
          path: 'appearance.pitchClassColors',
          code: 'InvalidValue',
        }),
      );
      expect(input.appearance.pitchClassColors).toEqual(pitchClassColors);
    }

    const hueInput = deepFreeze({
      version: 0,
      appearance: {
        pitchClassColors: palette().map((color, index) =>
          index === 0
            ? { ...color, h: -30 }
            : index === 1
              ? { ...color, h: 720 }
              : color,
        ),
      },
    });
    const normalized = resolveConfig(defaults, hueInput);
    expect(normalized.config.appearance.pitchClassColors[0].h).toBe(330);
    expect(normalized.config.appearance.pitchClassColors[1].h).toBe(0);
    expect(normalized.diagnostics).toEqual([]);
  });

  test('drops only invalid theme color overrides and reports unknown tokens', () => {
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        appearance: {
          themeOverrides: {
            colors: {
              background: { l: 0.25, c: 0.02, h: 260, alpha: 1 },
              text: { l: 1.5, c: 0.02, h: 260, alpha: 1 },
              mystery: { l: 0.5, c: 0.1, h: 0, alpha: 1 },
            },
          },
        },
      }),
    );
    expect(result.config.appearance.themeOverrides.colors).toEqual({
      background: { l: 0.25, c: 0.02, h: 260, alpha: 1 },
    });
    expect(
      result.diagnostics.map(({ path, code }) => [path, code]).sort(),
    ).toEqual(
      [
        ['appearance.themeOverrides.colors.text', 'InvalidValue'],
        ['appearance.themeOverrides.colors.mystery', 'UnknownKey'],
      ].sort(),
    );
  });

  test('accepts an eight-color theme palette and rejects an incomplete one', () => {
    const valid = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        appearance: {
          themeOverrides: { trackPalette: palette(8) },
        },
      }),
    );
    expect(valid.config.appearance.themeOverrides.trackPalette).toHaveLength(8);
    expect(valid.config.appearance.themeOverrides.trackPalette?.[7]?.h).toBe(
      210,
    );
    expect(valid.diagnostics).toEqual([]);

    const invalid = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        appearance: {
          themeOverrides: { trackPalette: palette(7) },
        },
      }),
    );
    expect(invalid.config.appearance.themeOverrides).toEqual({});
    expect(invalid.diagnostics).toContainEqual(
      expect.objectContaining({
        path: 'appearance.themeOverrides.trackPalette',
        code: 'InvalidValue',
      }),
    );
  });

  test('validates source enums, boolean flags, and modulation boundaries', () => {
    const input = deepFreeze({
      version: 0,
      appearance: {
        notes: {
          soundSource: 'invalid',
          velocity: { base: 'invalid', sound: false },
          outsideScale: { enabled: 'invalid' },
        },
      },
    });
    const invalid = resolveConfig(defaults, input);
    expect(invalid.diagnostics.map(({ path }) => path).sort()).toEqual(
      [
        'appearance.notes.soundSource',
        'appearance.notes.velocity.base',
        'appearance.notes.outsideScale.enabled',
      ].sort(),
    );
    expect(invalid.config.appearance.notes.outsideScale).toEqual(
      defaults.appearance.notes.outsideScale,
    );

    const valid = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        appearance: {
          keyboard: {
            outsideScale: {
              modulation: {
                lightnessScale: 0.5,
                chromaScale: 1,
              },
            },
          },
          notes: { velocity: { sound: true } },
        },
      }),
    );
    expect(
      valid.config.appearance.keyboard.outsideScale.modulation.lightnessScale,
    ).toBe(0.5);
    expect(valid.config.appearance.notes.velocity).toEqual({
      base: false,
      sound: true,
    });
    expect(valid.diagnostics).toEqual([]);

    const partialVelocity = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        appearance: { notes: { velocity: { base: true } } },
      }),
    );
    expect(partialVelocity.config.appearance.notes.velocity).toEqual({
      base: true,
      sound: defaults.appearance.notes.velocity.sound,
    });
    expect(partialVelocity.diagnostics).toEqual([]);

    const outsideScaleBoundary = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        appearance: {
          keyboard: {
            outsideScale: {
              modulation: {
                lightnessScale: 2.1,
                chromaScale: 1,
              },
            },
          },
        },
      }),
    );
    expect(
      outsideScaleBoundary.config.appearance.keyboard.outsideScale.modulation,
    ).toEqual(defaults.appearance.keyboard.outsideScale.modulation);
    expect(outsideScaleBoundary.diagnostics).toContainEqual(
      expect.objectContaining({
        path: 'appearance.keyboard.outsideScale.modulation',
        code: 'InvalidValue',
      }),
    );
  });

  test('persists the metronome preference without including project loop state', () => {
    const changed = applyConfigPatch(
      defaults,
      deepFreeze({ preferences: { metronomeEnabled: true } }),
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) throw new Error('metronome preference patch is invalid');
    expect(changed.value.preferences.metronomeEnabled).toBe(true);

    const loaded = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        preferences: {
          metronomeEnabled: true,
          loop: { start: 0, end: 960 },
          loopEnabled: true,
        },
      }),
    );
    expect(loaded.config.preferences.metronomeEnabled).toBe(true);
    expect(loaded.diagnostics.map(({ path }) => path)).toEqual([
      'preferences.loop',
      'preferences.loopEnabled',
    ]);
  });

  test('resets an invalid key combination for its command', () => {
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        keymap: { undo: [{ key: 'z', ctrl: true, shift: 'yes' }] },
      }),
    );
    expect(result.config.keymap.undo).toEqual(defaults.keymap.undo);
    expect(result.diagnostics).toMatchObject([
      { path: 'keymap.undo', code: 'InvalidValue' },
    ]);
  });

  test('resets a later command when key combinations conflict', () => {
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        keymap: {
          'save-project': [
            { key: 'q', ctrl: true, shift: false, alt: false, meta: false },
          ],
          undo: [
            { key: 'Q', ctrl: true, shift: false, alt: false, meta: false },
          ],
        },
      }),
    );
    expect(result.config.keymap['save-project'][0]?.key).toBe('q');
    expect(result.config.keymap.undo).toEqual(defaults.keymap.undo);
    expect(result.diagnostics).toMatchObject([
      { path: 'keymap.undo', code: 'ConflictingKey' },
    ]);
  });

  test('does not leave a conflict with another command default', () => {
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        keymap: {
          'save-project': [
            {
              key: 'Delete',
              ctrl: false,
              shift: false,
              alt: false,
              meta: false,
            },
          ],
        },
      }),
    );
    expect(result.config.keymap['save-project']).toEqual(
      defaults.keymap['save-project'],
    );
    expect(result.config.keymap['delete-selection']).toEqual(
      defaults.keymap['delete-selection'],
    );
    expect(result.diagnostics).toMatchObject([
      { path: 'keymap.save-project', code: 'ConflictingKey' },
    ]);
  });

  test('does not mutate deeply frozen input', () => {
    const input = deepFreeze({
      version: 0,
      appearance: { pitchClassColors: palette() },
      preferences: { grid: { noteQuarters: 0.5 } },
      keymap: {
        undo: [{ key: 'q', ctrl: true, shift: false, alt: false, meta: false }],
      },
    });
    const before = structuredClone(input);
    resolveConfig(defaults, input);
    expect(input).toEqual(before);
  });
});

describe('C10 config patches', () => {
  test('normalizes logical keys and rejects keys that cannot be assigned', () => {
    const spaceInput = deepFreeze({
      key: ' ',
      ctrl: false,
      shift: false,
      alt: false,
      meta: false,
    });
    const spaceBefore = structuredClone(spaceInput);
    const space = normalizeKeyChord(spaceInput);
    expect(spaceInput).toEqual(spaceBefore);
    expect(space).toMatchObject({ ok: true, value: { key: 'Space' } });
    const letterInput = deepFreeze({
      key: 'Q',
      ctrl: true,
      shift: false,
      alt: false,
      meta: false,
    });
    const letterBefore = structuredClone(letterInput);
    const letter = normalizeKeyChord(letterInput);
    expect(letterInput).toEqual(letterBefore);
    expect(letter).toMatchObject({ ok: true, value: { key: 'Q' } });
    for (const key of [
      '',
      'Control',
      'sHiFt',
      'ALT',
      'Meta',
      'Dead',
      'Process',
      'Unidentified',
    ]) {
      expect(
        normalizeKeyChord(
          deepFreeze({
            key,
            ctrl: false,
            shift: false,
            alt: false,
            meta: false,
          }),
        ),
      ).toMatchObject({ ok: false, error: { code: 'InvalidValue' } });
    }
  });

  test('compares normalized chords and removes duplicates within a command', () => {
    const spaceLeft = deepFreeze({
      key: ' ',
      ctrl: false,
      shift: false,
      alt: false,
      meta: false,
    });
    const spaceRight = deepFreeze({
      key: 'Space',
      ctrl: false,
      shift: false,
      alt: false,
      meta: false,
    });
    const spaceLeftBefore = structuredClone(spaceLeft);
    const spaceRightBefore = structuredClone(spaceRight);
    expect(sameKeyChord(spaceLeft, spaceRight)).toBe(true);
    expect(spaceLeft).toEqual(spaceLeftBefore);
    expect(spaceRight).toEqual(spaceRightBefore);
    expect(
      sameKeyChord(
        deepFreeze({
          key: 'Q',
          ctrl: true,
          shift: false,
          alt: false,
          meta: false,
        }),
        deepFreeze({
          key: 'q',
          ctrl: true,
          shift: false,
          alt: false,
          meta: false,
        }),
      ),
    ).toBe(true);
    expect(
      sameKeyChord(
        deepFreeze({
          key: '!',
          ctrl: false,
          shift: true,
          alt: false,
          meta: false,
        }),
        deepFreeze({
          key: '!',
          ctrl: false,
          shift: false,
          alt: false,
          meta: false,
        }),
      ),
    ).toBe(false);
    expect(
      sameKeyChord(
        deepFreeze({
          key: '!',
          ctrl: true,
          shift: true,
          alt: true,
          meta: false,
        }),
        deepFreeze({
          key: '!',
          ctrl: true,
          shift: true,
          alt: true,
          meta: true,
        }),
      ),
    ).toBe(false);
    const loaded = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        keymap: {
          undo: [
            { key: 'Z', ctrl: true, shift: false, alt: false, meta: false },
            { key: 'z', ctrl: true, shift: false, alt: false, meta: false },
          ],
        },
      }),
    );
    expect(loaded.config.keymap.undo).toEqual([
      { key: 'Z', ctrl: true, shift: false, alt: false, meta: false },
    ]);
  });

  test('rejects invalid chord patches atomically', () => {
    const patch: ConfigPatch = deepFreeze({
      preferences: { snapEnabled: false },
      keymap: {
        undo: [
          { key: 'Dead', ctrl: false, shift: false, alt: false, meta: false },
        ],
      },
    });
    const result = applyConfigPatch(defaults, patch);
    expect(result).toMatchObject({
      ok: false,
      error: [{ path: 'keymap.undo', code: 'InvalidValue' }],
    });
    expect(defaults.preferences.snapEnabled).toBe(true);
  });

  test('applies valid changes as one frozen configuration', () => {
    const patch: ConfigPatch = deepFreeze({
      preferences: { snapEnabled: false },
    });
    const result = applyConfigPatch(defaults, patch);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.value.preferences.snapEnabled).toBe(false);
      expect(result.value.preferences.grid).toEqual(defaults.preferences.grid);
      expect(Object.isFrozen(result.value.preferences)).toBe(true);
    }
    expect(defaults.preferences.snapEnabled).toBe(true);
  });

  test('rejects the whole patch when one value is invalid and retains the original reference', () => {
    const patch: ConfigPatch = deepFreeze({
      preferences: {
        snapEnabled: false,
        grid: { noteQuarters: 0, kind: 'straight', swing: 0 },
      },
      appearance: {
        pitchClassColors: palette(11) as unknown as PitchClassPalette,
      },
    });
    const before = defaults;
    const result = applyConfigPatch(defaults, patch);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.error).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: 'preferences.grid',
            code: 'InvalidValue',
          }),
          expect.objectContaining({
            path: 'appearance.pitchClassColors',
            code: 'InvalidValue',
          }),
        ]),
      );
    expect(defaults).toBe(before);
  });

  test('persists base intensity and rejects invalid values in patches', () => {
    const changed = applyConfigPatch(
      defaults,
      deepFreeze({ appearance: { keyboard: { baseIntensity: 0.35 } } }),
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    expect(changed.value.appearance.keyboard.baseIntensity).toBe(0.35);
    expect(changed.value.appearance.tonnetz.baseIntensity).toBe(
      defaults.appearance.tonnetz.baseIntensity,
    );
    expect(defaults.appearance.keyboard.baseIntensity).toBe(1);
    const enabled = applyConfigPatch(
      changed.value,
      deepFreeze({ appearance: { keyboard: { baseIntensity: 0.8 } } }),
    );
    expect(enabled.ok).toBe(true);
    if (enabled.ok)
      expect(enabled.value.appearance.keyboard.baseIntensity).toBe(0.8);
    const invalid = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: { keyboard: { baseIntensity: 1.1 } },
      }) as unknown as ConfigPatch,
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok)
      expect(invalid.error).toContainEqual(
        expect.objectContaining({
          path: 'appearance.keyboard.baseIntensity',
          code: 'InvalidValue',
          message: '基調色強度が不正です。',
        }),
      );
  });

  test('validates nested theme override leaves after patch merge', () => {
    const invalid = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themeOverrides: {
            colors: { text: { l: 1.5, c: 0.02, h: 260, alpha: 1 } },
          },
        },
      }),
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok)
      expect(invalid.error).toContainEqual(
        expect.objectContaining({
          path: 'appearance.themeOverrides.colors.text',
          code: 'InvalidValue',
          message: 'テーマ色が不正です。',
        }),
      );
  });

  test('rejects unknown nested keys atomically', () => {
    const patch = deepFreeze({
      preferences: { snapEnabled: false },
      appearance: {
        glow: {
          soundIntensity: 0.5,
          outsideScale: { future: true },
        },
      },
    }) as unknown as ConfigPatch;
    const result = applyConfigPatch(defaults, patch);
    expect(result).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'appearance.glow.outsideScale.future',
          code: 'UnknownKey',
        }),
      ]),
    });
    expect(defaults.preferences.snapEnabled).toBe(true);
  });

  test('rejects conflicting keymap changes atomically', () => {
    const patch: ConfigPatch = deepFreeze({
      keymap: {
        undo: [{ key: 's', ctrl: true, shift: false, alt: false, meta: false }],
      },
    });
    const result = applyConfigPatch(defaults, patch);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.error).toMatchObject([
        { path: 'keymap.undo', code: 'ConflictingKey' },
      ]);
  });

  test('uses normalized Space conflicts and accepts a patch that clears the other assignment', () => {
    const conflicting = applyConfigPatch(
      defaults,
      deepFreeze({
        keymap: {
          undo: [
            { key: ' ', ctrl: false, shift: false, alt: false, meta: false },
          ],
        },
      }),
    );
    expect(conflicting.ok).toBe(false);
    if (!conflicting.ok)
      expect(conflicting.error).toContainEqual(
        expect.objectContaining({
          path: 'keymap.undo',
          code: 'ConflictingKey',
        }),
      );

    const exchanged = applyConfigPatch(
      defaults,
      deepFreeze({
        keymap: {
          undo: [
            { key: ' ', ctrl: false, shift: false, alt: false, meta: false },
          ],
          'toggle-playback': [],
        },
      }),
    );
    expect(exchanged.ok).toBe(true);
    if (exchanged.ok) {
      expect(exchanged.value.keymap.undo).toEqual([
        { key: 'Space', ctrl: false, shift: false, alt: false, meta: false },
      ]);
      expect(exchanged.value.keymap['toggle-playback']).toEqual([]);
      expect(exchanged.value.keymap['toggle-snap']).toEqual(
        defaults.keymap['toggle-snap'],
      );
    }
  });

  test('preserves explicit empty key assignments during load and patch', () => {
    const loaded = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        keymap: { undo: [] },
      }),
    );
    expect(loaded.config.keymap.undo).toEqual([]);
    const patched = applyConfigPatch(
      defaults,
      deepFreeze({ keymap: { undo: [] } }),
    );
    expect(patched.ok).toBe(true);
    if (patched.ok) expect(patched.value.keymap.undo).toEqual([]);
  });

  test('merges one theme token while preserving other overrides and appearance choices', () => {
    const initial = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themeOverrides: {
            colors: { text: { l: 0.3, c: 0.02, h: 260, alpha: 1 } },
          },
          pitchClassColors: validPalette(),
          notes: { soundSource: 'pitch-class' },
        },
      }),
    );
    expect(initial.ok).toBe(true);
    if (!initial.ok) throw new Error('initial appearance patch is invalid');

    const patch = deepFreeze({
      appearance: {
        themeOverrides: {
          colors: { background: { l: 0.2, c: 0.03, h: 250, alpha: 1 } },
        },
      },
    });
    const changed = applyConfigPatch(initial.value, patch);
    expect(changed.ok).toBe(true);
    if (!changed.ok) throw new Error('theme color patch is invalid');
    expect(changed.value.appearance.themeOverrides.colors).toEqual({
      text: { l: 0.3, c: 0.02, h: 260, alpha: 1 },
      background: { l: 0.2, c: 0.03, h: 250, alpha: 1 },
    });
    expect(changed.value.appearance.pitchClassColors).toEqual(validPalette());
    expect(changed.value.appearance.notes.soundSource).toBe('pitch-class');
  });

  test('changing presets clears overrides but retains palette and color source', () => {
    const configured = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themeOverrides: {
            colors: { text: { l: 0.3, c: 0.02, h: 260, alpha: 1 } },
          },
          pitchClassColors: validPalette(),
          notes: { soundSource: 'pitch-class' },
        },
      }),
    );
    expect(configured.ok).toBe(true);
    if (!configured.ok) throw new Error('appearance patch is invalid');
    const changed = applyConfigPatch(
      configured.value,
      deepFreeze({ appearance: { themePreset: 'light' } }),
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) throw new Error('preset patch is invalid');
    expect(changed.value.appearance.themeOverrides).toEqual({});
    expect(changed.value.appearance.pitchClassColors).toEqual(validPalette());
    expect(changed.value.appearance.notes.soundSource).toBe('pitch-class');
  });

  test('reselecting the current preset clears custom overrides', () => {
    const configured = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themeOverrides: {
            colors: { text: { l: 0.3, c: 0.02, h: 260, alpha: 1 } },
          },
        },
      }),
    );
    expect(configured.ok).toBe(true);
    if (!configured.ok) throw new Error('appearance patch is invalid');
    const changed = applyConfigPatch(
      configured.value,
      deepFreeze({ appearance: { themePreset: 'dark' } }),
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) throw new Error('preset patch is invalid');
    expect(changed.value.appearance.themeOverrides).toEqual({});
  });

  test('selected theme saves without copied preset colors', () => {
    const configured = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themeOverrides: {
            colors: { text: { l: 0.3, c: 0.02, h: 260, alpha: 1 } },
          },
        },
      }),
    );
    expect(configured.ok).toBe(true);
    if (!configured.ok) throw new Error('appearance patch is invalid');

    const selected = applyConfigPatch(
      configured.value,
      deepFreeze({ appearance: { themePreset: 'light' } }),
    );
    expect(selected.ok).toBe(true);
    if (!selected.ok) throw new Error('theme selection is invalid');
    expect(selected.value.appearance.themePreset).toBe('light');
    expect(selected.value.appearance.themeOverrides).toEqual({});
  });

  test('theme selection applies only explicitly supplied overrides after clearing', () => {
    const configured = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themeOverrides: {
            colors: { text: { l: 0.3, c: 0.02, h: 260, alpha: 1 } },
          },
        },
      }),
    );
    expect(configured.ok).toBe(true);
    if (!configured.ok) throw new Error('appearance patch is invalid');

    const selected = applyConfigPatch(
      configured.value,
      deepFreeze({
        appearance: {
          themePreset: 'light',
          themeOverrides: {
            colors: { background: { l: 0.91, c: 0.01, h: 250, alpha: 1 } },
          },
        },
      }),
    );
    expect(selected.ok).toBe(true);
    if (!selected.ok) throw new Error('theme selection is invalid');
    expect(selected.value.appearance.themeOverrides).toEqual({
      colors: { background: { l: 0.91, c: 0.01, h: 250, alpha: 1 } },
    });
  });
});
