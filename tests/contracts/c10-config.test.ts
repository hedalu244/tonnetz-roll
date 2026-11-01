import { describe, expect, test } from 'vitest';
import { applyConfigPatch, resolveConfig } from '../../src/application/config';
import type { ConfigPatch } from '../../src/application/config';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const defaults = createDefaultAppConfig();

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
      resolveConfig(defaults, { version: 2 }).diagnostics[0],
    ).toMatchObject({
      path: 'version',
      code: 'UnknownVersion',
    });
  });

  test('ignores unknown keys and reports their paths', () => {
    const result = resolveConfig(defaults, {
      version: 1,
      extra: true,
      preferences: { extra: true },
      keymap: { 'unknown-command': [] },
    });
    expect(result.config.preferences).toEqual(defaults.preferences);
    expect(result.diagnostics.map(({ path, code }) => [path, code])).toEqual([
      ['extra', 'UnknownKey'],
      ['preferences.extra', 'UnknownKey'],
      ['keymap.unknown-command', 'UnknownKey'],
    ]);
  });

  test('falls back only for invalid preference values and completes nested defaults', () => {
    const result = resolveConfig(defaults, {
      version: 1,
      preferences: {
        headAfterInsert: 'drag-end',
        snapEnabled: 'yes',
        grid: { noteQuarters: 0.5 },
      },
    });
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
    const partial = resolveConfig(defaults, {
      version: 1,
      preferences: { grid: { kind: 'swing', swing: 0.5 } },
    });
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

    const invalid = resolveConfig(defaults, {
      version: 1,
      preferences: { grid: { noteQuarters: 0 } },
    });
    expect(invalid.config.preferences.grid).toEqual(defaults.preferences.grid);
    expect(invalid.diagnostics).toMatchObject([
      { path: 'preferences.grid', code: 'InvalidValue' },
    ]);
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
        version: 1,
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
    const result = resolveConfig(defaults, {
      version: 1,
      keymap: { undo: [{ key: 'z', ctrl: true, shift: 'yes' }] },
    });
    expect(result.config.keymap.undo).toEqual(defaults.keymap.undo);
    expect(result.diagnostics).toMatchObject([
      { path: 'keymap.undo', code: 'InvalidValue' },
    ]);
  });

  test('resets a later command when key combinations conflict', () => {
    const result = resolveConfig(defaults, {
      version: 1,
      keymap: {
        'save-project': [
          { key: 'q', ctrl: true, shift: false, alt: false, meta: false },
        ],
        undo: [{ key: 'Q', ctrl: true, shift: false, alt: false, meta: false }],
      },
    });
    expect(result.config.keymap['save-project'][0]?.key).toBe('q');
    expect(result.config.keymap.undo).toEqual(defaults.keymap.undo);
    expect(result.diagnostics).toMatchObject([
      { path: 'keymap.undo', code: 'ConflictingKey' },
    ]);
  });

  test('does not leave a conflict with another command default', () => {
    const result = resolveConfig(defaults, {
      version: 1,
      keymap: {
        'save-project': [
          { key: 'Delete', ctrl: false, shift: false, alt: false, meta: false },
        ],
      },
    });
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
      version: 1,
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

  test('rejects the whole patch when one value is invalid and leaves config untouched', () => {
    const patch: ConfigPatch = deepFreeze({
      preferences: {
        snapEnabled: false,
        grid: { noteQuarters: 0, kind: 'straight', swing: 0 },
      },
    });
    const before = structuredClone(defaults);
    const result = applyConfigPatch(defaults, patch);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.error).toMatchObject([
        { path: 'preferences.grid', code: 'InvalidValue' },
      ]);
    expect(defaults).toEqual(before);
  });

  test('rejects conflicting keymap changes atomically', () => {
    const patch: ConfigPatch = deepFreeze({
      keymap: {
        undo: [
          {
            key: 's',
            ctrl: true,
            shift: false,
            alt: false,
            meta: false,
          },
        ],
      },
    });
    const result = applyConfigPatch(defaults, patch);
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.error).toMatchObject([
        { path: 'keymap.undo', code: 'ConflictingKey' },
      ]);
  });
});
