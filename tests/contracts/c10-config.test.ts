import { describe, expect, test } from 'vitest';
import { applyConfigPatch, resolveConfig } from '../../src/application/config';
import type {
  ConfigPatch,
  PitchClassPalette,
} from '../../src/application/config';
import {
  createDefaultAppConfig,
  DEFAULT_PITCH_CLASS_COLOR,
} from '../../src/composition/defaults';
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
      resolveConfig(defaults, deepFreeze({ version: 4 })).diagnostics[0],
    ).toMatchObject({
      path: 'version',
      code: 'UnknownVersion',
    });
  });

  test('migrates v1 silently while preserving preferences and keymap', () => {
    const input = deepFreeze({
      version: 1,
      preferences: { snapEnabled: false },
      keymap: {
        undo: [{ key: 'q', ctrl: true, shift: false, alt: false, meta: false }],
      },
    });
    const before = structuredClone(input);
    const result = resolveConfig(defaults, input);
    expect(result.config.version).toBe(3);
    expect(result.config.appearance).toEqual(defaults.appearance);
    expect(result.config.preferences.snapEnabled).toBe(false);
    expect(result.config.keymap.undo).toEqual(input.keymap.undo);
    expect(result.diagnostics).toEqual([]);
    expect(input).toEqual(before);
  });

  test('resolves a complete v3 configuration without changes', () => {
    const input = deepFreeze(structuredClone(defaults));
    const result = resolveConfig(defaults, input);
    expect(result.config).toEqual(defaults);
    expect(result.diagnostics).toEqual([]);
  });

  test.each([1, 2])(
    'migrates v%s by preserving old appearance values and adding new defaults',
    (version) => {
      const input = deepFreeze({
        version,
        appearance:
          version === 1
            ? undefined
            : { dimOutOfScaleNotes: true, outsideScaleLightnessRatio: 0.4 },
      });
      const result = resolveConfig(defaults, input);
      expect(result.config.version).toBe(3);
      expect(result.config.appearance.dimOutOfScaleNotes).toBe(
        version === 1 ? defaults.appearance.dimOutOfScaleNotes : true,
      );
      expect(result.config.appearance.outsideScaleLightnessRatio).toBe(
        version === 1 ? defaults.appearance.outsideScaleLightnessRatio : 0.4,
      );
      expect(result.config.appearance.idleModulation).toEqual({
        lightnessScale: 1,
        lightnessOffset: 0,
        chromaScale: 1,
      });
      expect(result.config.appearance.glowModulation).toEqual({
        lightnessScale: 1,
        lightnessOffset: 0,
        chromaScale: 1,
      });
    },
  );

  test('validates modulation as a complete replacement and falls back on invalid startup values', () => {
    const valid = resolveConfig(
      defaults,
      deepFreeze({
        version: 3,
        appearance: {
          idleModulation: {
            lightnessScale: 0,
            lightnessOffset: -1,
            chromaScale: 2,
          },
        },
      }),
    );
    expect(valid.config.appearance.idleModulation).toEqual({
      lightnessScale: 0,
      lightnessOffset: -1,
      chromaScale: 2,
    });
    expect(valid.diagnostics).toEqual([]);
    const invalid = resolveConfig(
      defaults,
      deepFreeze({
        version: 3,
        appearance: {
          idleModulation: { lightnessScale: 1, lightnessOffset: 0 },
        },
      }),
    );
    expect(invalid.config.appearance.idleModulation).toEqual(
      defaults.appearance.idleModulation,
    );
    expect(invalid.diagnostics).toContainEqual(
      expect.objectContaining({
        path: 'appearance.idleModulation',
        code: 'InvalidValue',
      }),
    );
  });

  test('preserves v2 palette, theme overrides, preferences, and keymap while adding v3 defaults', () => {
    const colors = palette();
    const input = deepFreeze({
      version: 2,
      preferences: { snapEnabled: false },
      keymap: {
        undo: [{ key: 'q', ctrl: true, shift: false, alt: false, meta: false }],
      },
      appearance: {
        pitchClassColors: colors,
        noteColorSource: 'pitch-class',
        dimOutOfScaleNotes: true,
        velocityShading: 'lightness',
        outsideScaleLightnessRatio: 0.45,
        velocityMinLightnessRatio: 0.4,
        themePreset: 'light',
        themeOverrides: {
          colors: { text: { l: 0.3, c: 0.02, h: 260, alpha: 1 } },
        },
      },
    });
    const before = structuredClone(input);
    const result = resolveConfig(defaults, input);
    expect(result.config.version).toBe(3);
    expect(result.config.preferences.snapEnabled).toBe(false);
    expect(result.config.keymap.undo).toEqual(input.keymap.undo);
    expect(result.config.appearance.pitchClassColors).toEqual(colors);
    expect(result.config.appearance.themePreset).toBe('light');
    expect(result.config.appearance.themeOverrides).toEqual(
      input.appearance.themeOverrides,
    );
    expect(result.config.appearance.idleModulation).toEqual(
      defaults.appearance.idleModulation,
    );
    expect(result.diagnostics).toEqual([]);
    expect(input).toEqual(before);
  });

  test('ignores unknown keys and reports their paths', () => {
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 2,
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
        version: 2,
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
        version: 2,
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
      deepFreeze({ version: 2, preferences: { grid: { noteQuarters: 0 } } }),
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
        version: 2,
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
      version: 2,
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
        version: 2,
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
        version: 2,
        appearance: {
          themeOverrides: { notePalette: palette(8) },
        },
      }),
    );
    expect(valid.config.appearance.themeOverrides.notePalette).toHaveLength(8);
    expect(valid.config.appearance.themeOverrides.notePalette?.[7]?.h).toBe(
      210,
    );
    expect(valid.diagnostics).toEqual([]);

    const invalid = resolveConfig(
      defaults,
      deepFreeze({
        version: 2,
        appearance: {
          themeOverrides: { notePalette: palette(7) },
        },
      }),
    );
    expect(invalid.config.appearance.themeOverrides).toEqual({});
    expect(invalid.diagnostics).toContainEqual(
      expect.objectContaining({
        path: 'appearance.themeOverrides.notePalette',
        code: 'InvalidValue',
      }),
    );
  });

  test('validates appearance enums, booleans, and ratio boundaries', () => {
    const input = deepFreeze({
      version: 2,
      appearance: {
        noteColorSource: 'invalid',
        velocityShading: 'invalid',
        dimOutOfScaleNotes: 1,
        outsideScaleLightnessRatio: 0,
        velocityMinLightnessRatio: 0,
      },
    });
    const invalid = resolveConfig(defaults, input);
    expect(invalid.diagnostics.map(({ path }) => path).sort()).toEqual(
      [
        'appearance.noteColorSource',
        'appearance.velocityShading',
        'appearance.dimOutOfScaleNotes',
        'appearance.outsideScaleLightnessRatio',
        'appearance.velocityMinLightnessRatio',
      ].sort(),
    );
    expect(invalid.config.appearance.outsideScaleLightnessRatio).toBe(
      defaults.appearance.outsideScaleLightnessRatio,
    );

    const valid = resolveConfig(
      defaults,
      deepFreeze({
        version: 2,
        appearance: {
          outsideScaleLightnessRatio: 0.5,
          velocityMinLightnessRatio: 1,
        },
      }),
    );
    expect(valid.config.appearance.outsideScaleLightnessRatio).toBe(0.5);
    expect(valid.config.appearance.velocityMinLightnessRatio).toBe(1);
    expect(valid.diagnostics).toEqual([]);

    const outsideScaleBoundary = resolveConfig(
      defaults,
      deepFreeze({
        version: 2,
        appearance: { outsideScaleLightnessRatio: 1 },
      }),
    );
    expect(
      outsideScaleBoundary.config.appearance.outsideScaleLightnessRatio,
    ).toBe(defaults.appearance.outsideScaleLightnessRatio);
    expect(outsideScaleBoundary.diagnostics).toContainEqual(
      expect.objectContaining({
        path: 'appearance.outsideScaleLightnessRatio',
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
        version: 2,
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
        version: 2,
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
        version: 2,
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
        version: 2,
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
      version: 2,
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

  test('exports the frozen default pitch-class color', () => {
    expect(DEFAULT_PITCH_CLASS_COLOR).toEqual({
      l: 0.86,
      c: 0.01,
      h: 260,
      alpha: 1,
    });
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

  test('rejects invalid modulation and unknown nested keys atomically', () => {
    const patch = deepFreeze({
      preferences: { snapEnabled: false },
      appearance: {
        idleModulation: {
          lightnessScale: 1,
          lightnessOffset: 0,
          chromaScale: -1,
        },
        glowModulation: {
          lightnessScale: 1,
          lightnessOffset: 0,
          chromaScale: 1,
          future: true,
        },
      },
    });
    const result = applyConfigPatch(defaults, patch);
    expect(result).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'appearance.idleModulation',
          code: 'InvalidValue',
        }),
        expect.objectContaining({
          path: 'appearance.glowModulation.future',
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
          noteColorSource: 'pitch-class',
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
    expect(changed.value.appearance.noteColorSource).toBe('pitch-class');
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
          noteColorSource: 'pitch-class',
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
    expect(changed.value.appearance.noteColorSource).toBe('pitch-class');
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
