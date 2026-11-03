import { describe, expect, test } from 'vitest';
import { applyConfigPatch, resolveConfig } from '../../src/application/config';
import type {
  ConfigPatch,
  PitchClassPalette,
} from '../../src/application/config';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const defaults = createDefaultAppConfig();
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
    expect(
      resolveConfig(defaults, deepFreeze({ version: 7 })).diagnostics[0],
    ).toMatchObject({
      path: 'version',
      code: 'UnknownVersion',
    });
  });

  test('migrates v1 while preserving preferences and keymap and resetting appearance', () => {
    const input = deepFreeze({
      version: 1,
      preferences: { snapEnabled: false },
      keymap: {
        undo: [{ key: 'q', ctrl: true, shift: false, alt: false, meta: false }],
      },
    });
    const before = structuredClone(input);
    const result = resolveConfig(defaults, input);
    expect(result.config.version).toBe(6);
    expect(result.config.appearance).toEqual(defaults.appearance);
    expect(result.config.preferences.snapEnabled).toBe(false);
    expect(result.config.keymap.undo).toEqual(input.keymap.undo);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'AppearanceReset' }),
    );
    expect(input).toEqual(before);
  });

  test('resolves a complete v6 configuration without changes', () => {
    const input = deepFreeze(structuredClone(defaults));
    const result = resolveConfig(defaults, input);
    expect(result.config).toEqual(defaults);
    expect(result.diagnostics).toEqual([]);
  });

  test('fills missing current fields while preserving other v6 settings', () => {
    const partialNotes: Record<string, unknown> = {
      ...defaults.appearance.notes,
    };
    delete partialNotes['selectionMixRatio'];
    const input = deepFreeze({
      ...defaults,
      version: 6,
      preferences: { ...defaults.preferences, snapEnabled: false },
      appearance: {
        ...defaults.appearance,
        notes: { ...partialNotes, intensity: 0.63 },
      },
    });
    const result = resolveConfig(defaults, input);
    expect(result.config.appearance.notes.selectionMixRatio).toBe(0.4);
    expect(result.config.appearance.notes.intensity).toBe(0.63);
    expect(result.config.preferences.snapEnabled).toBe(false);
    expect(result.diagnostics).toEqual([]);
    expect(input.appearance.notes).not.toHaveProperty('selectionMixRatio');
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

  test('treats legacy normal adjustment fields as unknown in v6 input', () => {
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 6,
        appearance: {
          keyboard: {
            intensity: 0.4,
            modulationEnabled: false,
            modulation: {
              lightnessScale: 0.2,
              lightnessOffset: 0,
              chromaScale: 1,
            },
          },
        },
      }),
    );
    expect(result.config.appearance.keyboard.intensity).toBe(0.4);
    expect(result.diagnostics).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          path: 'appearance.keyboard.modulationEnabled',
          code: 'UnknownKey',
        }),
        expect.objectContaining({
          path: 'appearance.keyboard.modulation',
          code: 'UnknownKey',
        }),
      ]),
    );
  });

  test('migrates v5 normal adjustment to intensity and preserves other appearance settings', () => {
    const legacyTarget = (
      target: object,
      enabled: boolean,
      lightnessScale = 0.72,
    ) => {
      const rest = Object.fromEntries(
        Object.entries(target).filter(([key]) => key !== 'intensity'),
      );
      return {
        ...rest,
        modulationEnabled: enabled,
        modulation: { lightnessScale, lightnessOffset: 0.1, chromaScale: 0.7 },
      };
    };
    const input = deepFreeze({
      version: 5,
      preferences: { snapEnabled: false, metronomeEnabled: true },
      keymap: {
        undo: [{ key: 'q', ctrl: true, shift: false, alt: false, meta: false }],
      },
      appearance: {
        ...defaults.appearance,
        themePreset: 'light',
        pitchClassColors: validPalette(),
        keyboard: legacyTarget(defaults.appearance.keyboard, true, 0.55),
        tonnetz: legacyTarget(defaults.appearance.tonnetz, false),
        background: legacyTarget(defaults.appearance.background, false),
        notes: legacyTarget(defaults.appearance.notes, true),
        glow: legacyTarget(defaults.appearance.glow, true),
      },
    });
    const before = structuredClone(input);
    const migrationDefaults = {
      ...defaults,
      appearance: {
        ...defaults.appearance,
        keyboard: {
          ...defaults.appearance.keyboard,
          modulationEnabled: false,
        },
      },
    };
    const result = resolveConfig(migrationDefaults, input);
    expect(result.config.version).toBe(6);
    expect(result.config.preferences.snapEnabled).toBe(false);
    expect(result.config.preferences.metronomeEnabled).toBe(true);
    expect(result.config.keymap.undo).toEqual(input.keymap.undo);
    expect(result.config.appearance.themePreset).toBe('light');
    expect(result.config.appearance.pitchClassColors).toEqual(validPalette());
    expect(result.config.appearance.keyboard.intensity).toBe(0.55);
    expect(result.config.appearance.tonnetz.intensity).toBe(1);
    expect(result.config.appearance.background.intensity).toBe(1);
    expect(result.config.appearance.notes.intensity).toBe(0.72);
    expect(result.config.appearance.glow.intensity).toBe(0.72);
    expect(result.diagnostics).toEqual([
      expect.objectContaining({ code: 'AppearanceMigrated' }),
    ]);
    expect(input).toEqual(before);
  });

  test('migrates v4 missing enabled flag as enabled and clamps its lightness scale', () => {
    const oldTarget = (target: object, lightnessScale: number) => {
      const rest = Object.fromEntries(
        Object.entries(target).filter(([key]) => key !== 'intensity'),
      );
      return {
        ...rest,
        modulation: { lightnessScale, lightnessOffset: 0.2, chromaScale: 1.8 },
      };
    };
    const input = deepFreeze({
      version: 4,
      appearance: {
        ...defaults.appearance,
        keyboard: oldTarget(defaults.appearance.keyboard, 1.7),
        tonnetz: oldTarget(defaults.appearance.tonnetz, 0.7),
        background: oldTarget(defaults.appearance.background, 0.7),
        notes: oldTarget(defaults.appearance.notes, 0.7),
        glow: oldTarget(defaults.appearance.glow, 0.7),
      },
    });
    const result = resolveConfig(defaults, input);
    expect(result.config.version).toBe(6);
    expect(result.config.appearance.keyboard.intensity).toBe(1);
    expect(result.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'AppearanceMigrated' }),
    );
    expect(result.config.appearance.keyboard).not.toHaveProperty('modulation');
    expect(result.config.appearance.keyboard).not.toHaveProperty(
      'modulationEnabled',
    );
    const malformed = resolveConfig(
      defaults,
      deepFreeze({
        ...input,
        appearance: {
          ...input.appearance,
          keyboard: {
            ...input.appearance.keyboard,
            modulationEnabled: 'false',
            modulation: {
              lightnessScale: 0.2,
              lightnessOffset: 0,
              chromaScale: 1,
            },
          },
        },
      }),
    );
    expect(malformed.config.appearance.keyboard.intensity).toBe(
      defaults.appearance.keyboard.intensity,
    );
    expect(malformed.diagnostics).toContainEqual(
      expect.objectContaining({
        path: 'appearance.keyboard.modulationEnabled',
        code: 'InvalidValue',
      }),
    );
  });

  test.each([2, 3])(
    'migrates v%s by resetting appearance and retaining other settings',
    (version) => {
      const input = deepFreeze({
        version,
        appearance:
          version === 1
            ? undefined
            : { dimOutOfScaleNotes: true, outsideScaleLightnessRatio: 0.4 },
      });
      const result = resolveConfig(defaults, input);
      expect(result.config.version).toBe(6);
      expect(result.config.appearance).toEqual(defaults.appearance);
      expect(result.diagnostics).toContainEqual(
        expect.objectContaining({ code: 'AppearanceReset' }),
      );
    },
  );

  test('validates modulation as a complete replacement and falls back on invalid startup values', () => {
    const valid = resolveConfig(
      defaults,
      deepFreeze({
        version: 4,
        appearance: {
          keyboard: {
            modulation: {
              lightnessScale: 0,
              lightnessOffset: -1,
              chromaScale: 2,
            },
          },
        },
      }),
    );
    expect(valid.config.appearance.keyboard.intensity).toBe(0);
    expect(valid.diagnostics).toContainEqual(
      expect.objectContaining({ code: 'AppearanceMigrated' }),
    );
    const invalid = resolveConfig(
      defaults,
      deepFreeze({
        version: 4,
        appearance: {
          keyboard: { modulation: { lightnessScale: 1, lightnessOffset: 0 } },
        },
      }),
    );
    expect(invalid.config.appearance.keyboard.intensity).toBe(
      defaults.appearance.keyboard.intensity,
    );
    expect(invalid.diagnostics).toContainEqual(
      expect.objectContaining({
        path: 'appearance.keyboard.modulation',
        code: 'InvalidValue',
      }),
    );
  });

  test('resolves v6 palette, theme overrides, preferences, and keymap', () => {
    const colors = palette();
    const input = deepFreeze({
      version: 6,
      preferences: { snapEnabled: false },
      keymap: {
        undo: [{ key: 'q', ctrl: true, shift: false, alt: false, meta: false }],
      },
      appearance: {
        pitchClassColors: colors,
        notes: {
          source: 'pitch-class',
          outsideScale: {
            enabled: true,
            modulation: {
              lightnessScale: 0.45,
              lightnessOffset: 0,
              chromaScale: 1,
            },
          },
          velocity: { mode: 'lightness', minLightnessRatio: 0.4 },
        },
        themePreset: 'light',
        themeOverrides: {
          colors: { text: { l: 0.3, c: 0.02, h: 260, alpha: 1 } },
        },
      },
    });
    const before = structuredClone(input);
    const result = resolveConfig(defaults, input);
    expect(result.config.version).toBe(6);
    expect(result.config.preferences.snapEnabled).toBe(false);
    expect(result.config.keymap.undo).toEqual(input.keymap.undo);
    expect(result.config.appearance.pitchClassColors).toEqual(colors);
    expect(result.config.appearance.themePreset).toBe('light');
    expect(result.config.appearance.themeOverrides).toEqual(
      input.appearance.themeOverrides,
    );
    expect(result.config.appearance.notes.source).toBe('pitch-class');
    expect(result.diagnostics).toEqual([]);
    expect(input).toEqual(before);
  });

  test('restores and saves independent black-key adjustments in v6 settings', () => {
    const older = resolveConfig(
      defaults,
      deepFreeze({
        version: 6,
        preferences: { snapEnabled: false },
        keymap: defaults.keymap,
        appearance: {
          keyboard: { source: 'solid' },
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
                lightnessOffset: 0,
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
            solidColor: { l: 0.5, c: 8e307, h: 30, alpha: 1 },
            outsideScale: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                lightnessOffset: 0,
                chromaScale: 1.5,
              },
            },
            blackKey: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                lightnessOffset: 0,
                chromaScale: 1.5,
              },
            },
          },
        },
      }),
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.map(({ path }) => path)).toContain(
      'appearance.keyboard.blackKey.modulation',
    );
  });

  test('checks black-key chroma both before and after the optional scale adjustment', () => {
    const result = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          keyboard: {
            solidColor: { l: 0.5, c: 1e308, h: 30, alpha: 1 },
            outsideScale: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                lightnessOffset: 0,
                chromaScale: 0.5,
              },
            },
            blackKey: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                lightnessOffset: 0,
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
      'appearance.keyboard.blackKey.modulation',
    );
  });

  test('checks overflow after intensity mixing and preserves unused source chroma at intensity zero', () => {
    const overflow = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themeOverrides: {
            colors: { intensityBase: { l: 0.5, c: 1e308, h: 30, alpha: 1 } },
          },
          keyboard: {
            source: 'solid',
            solidColor: { l: 0.5, c: 0, h: 30, alpha: 1 },
            intensity: 0.25,
            outsideScale: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                lightnessOffset: 0,
                chromaScale: 1.5,
              },
            },
            blackKey: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                lightnessOffset: 0,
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
          themeOverrides: {
            colors: { intensityBase: { l: 0.5, c: 0, h: 30, alpha: 1 } },
          },
          keyboard: {
            source: 'solid',
            solidColor: { l: 0.5, c: Number.MAX_VALUE, h: 30, alpha: 1 },
            intensity: 0,
            outsideScale: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                lightnessOffset: 0,
                chromaScale: 2,
              },
            },
            blackKey: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                lightnessOffset: 0,
                chromaScale: 2,
              },
            },
          },
        },
      }),
    );
    expect(unusedSource.ok).toBe(true);

    const baseOnlyOverflow = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themeOverrides: {
            colors: { intensityBase: { l: 0.5, c: 1e308, h: 30, alpha: 1 } },
          },
          keyboard: {
            source: 'solid',
            solidColor: null,
            intensity: 0.25,
            outsideScale: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                lightnessOffset: 0,
                chromaScale: 1.5,
              },
            },
            blackKey: {
              enabled: true,
              modulation: {
                lightnessScale: 1,
                lightnessOffset: 0,
                chromaScale: 2,
              },
            },
          },
        },
      }),
    );
    expect(baseOnlyOverflow).toMatchObject({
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
        version: 6,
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
        version: 6,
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
        version: 6,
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
      deepFreeze({ version: 6, preferences: { grid: { noteQuarters: 0 } } }),
    );
    expect(invalid.config.preferences.grid).toEqual(defaults.preferences.grid);
    expect(invalid.diagnostics).toMatchObject([
      { path: 'preferences.grid', code: 'InvalidValue' },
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
        version: 6,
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
      version: 6,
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
        version: 6,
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
        version: 6,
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
        version: 6,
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

  test('validates appearance enums, booleans, and ratio boundaries', () => {
    const input = deepFreeze({
      version: 6,
      appearance: {
        notes: {
          source: 'invalid',
          velocity: { mode: 'invalid', minLightnessRatio: 0 },
          outsideScale: { enabled: 'invalid' },
        },
      },
    });
    const invalid = resolveConfig(defaults, input);
    expect(invalid.diagnostics.map(({ path }) => path).sort()).toEqual(
      [
        'appearance.notes.source',
        'appearance.notes.velocity.mode',
        'appearance.notes.velocity.minLightnessRatio',
        'appearance.notes.outsideScale.enabled',
      ].sort(),
    );
    expect(invalid.config.appearance.notes.outsideScale).toEqual(
      defaults.appearance.notes.outsideScale,
    );

    const valid = resolveConfig(
      defaults,
      deepFreeze({
        version: 6,
        appearance: {
          keyboard: {
            outsideScale: {
              modulation: {
                lightnessScale: 0.5,
                lightnessOffset: 0,
                chromaScale: 1,
              },
            },
          },
          notes: { velocity: { minLightnessRatio: 1 } },
        },
      }),
    );
    expect(
      valid.config.appearance.keyboard.outsideScale.modulation.lightnessScale,
    ).toBe(0.5);
    expect(valid.config.appearance.notes.velocity.minLightnessRatio).toBe(1);
    expect(valid.diagnostics).toEqual([]);

    const partialVelocity = resolveConfig(
      defaults,
      deepFreeze({
        version: 6,
        appearance: { notes: { velocity: { mode: 'lightness' } } },
      }),
    );
    expect(partialVelocity.config.appearance.notes.velocity).toEqual({
      mode: 'lightness',
      minLightnessRatio: defaults.appearance.notes.velocity.minLightnessRatio,
    });
    expect(partialVelocity.diagnostics).toEqual([]);

    const outsideScaleBoundary = resolveConfig(
      defaults,
      deepFreeze({
        version: 6,
        appearance: {
          keyboard: {
            outsideScale: {
              modulation: {
                lightnessScale: 3,
                lightnessOffset: 0,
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
        version: 6,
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
        version: 6,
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
        version: 6,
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
        version: 6,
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
      version: 6,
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

  test('persists intensity and rejects legacy normal adjustment keys in v6 patches', () => {
    const changed = applyConfigPatch(
      defaults,
      deepFreeze({ appearance: { keyboard: { intensity: 0.35 } } }),
    );
    expect(changed.ok).toBe(true);
    if (!changed.ok) return;
    expect(changed.value.appearance.keyboard.intensity).toBe(0.35);
    expect(changed.value.appearance.tonnetz.intensity).toBe(
      defaults.appearance.tonnetz.intensity,
    );
    expect(defaults.appearance.keyboard.intensity).toBe(1);
    const enabled = applyConfigPatch(
      changed.value,
      deepFreeze({ appearance: { keyboard: { intensity: 0.8 } } }),
    );
    expect(enabled.ok).toBe(true);
    if (enabled.ok)
      expect(enabled.value.appearance.keyboard.intensity).toBe(0.8);
    const invalid = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: { keyboard: { intensity: 1.1 } },
      }) as unknown as ConfigPatch,
    );
    expect(invalid.ok).toBe(false);
    if (!invalid.ok)
      expect(invalid.error).toContainEqual(
        expect.objectContaining({
          path: 'appearance.keyboard.intensity',
          code: 'InvalidValue',
        }),
      );
  });

  test('rejects invalid modulation and unknown nested keys atomically', () => {
    const patch = deepFreeze({
      preferences: { snapEnabled: false },
      appearance: {
        keyboard: {
          intensity: 1.2,
        },
        glow: {
          intensity: 0.5,
          modulation: { future: true },
        },
      },
    });
    const result = applyConfigPatch(defaults, patch);
    expect(result).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'appearance.keyboard.intensity',
          code: 'InvalidValue',
        }),
        expect.objectContaining({
          path: 'appearance.glow.modulation',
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

  test('merges one theme token while preserving other overrides and appearance choices', () => {
    const initial = applyConfigPatch(
      defaults,
      deepFreeze({
        appearance: {
          themeOverrides: {
            colors: { text: { l: 0.3, c: 0.02, h: 260, alpha: 1 } },
          },
          pitchClassColors: validPalette(),
          notes: { source: 'pitch-class' },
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
    expect(changed.value.appearance.notes.source).toBe('pitch-class');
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
          notes: { source: 'pitch-class' },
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
    expect(changed.value.appearance.notes.source).toBe('pitch-class');
  });

  test('setting the current preset leaves overrides intact', () => {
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
    expect(changed.value.appearance.themeOverrides.colors).toEqual({
      text: { l: 0.3, c: 0.02, h: 260, alpha: 1 },
    });
  });
});
