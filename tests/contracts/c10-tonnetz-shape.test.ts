import { describe, expect, test } from 'vitest';
import { applyConfigPatch, resolveConfig } from '../../src/application/config';
import type { ConfigPatch } from '../../src/application/config';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

describe('C10 Tonnetz shape settings', () => {
  test('fills missing shape fields from defaults and owns frozen DTOs', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({ version: 0, tonnetzShape: { shear: -0.5 } });
    const result = resolveConfig(defaults, input);
    expect(result.diagnostics).toEqual([]);
    expect(result.config.tonnetzShape).toEqual({
      ...defaults.tonnetzShape,
      shear: -0.5,
    });
    expect(Object.isFrozen(result.config.tonnetzShape)).toBe(true);
    expect(input).toEqual({ version: 0, tonnetzShape: { shear: -0.5 } });
  });
  test('restores invalid fields independently and diagnoses unknown keys', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        tonnetzShape: {
          preset: 'unknown',
          shear: Infinity,
          mirrored: true,
          extra: 1,
        },
      }),
    );
    expect(result.config.tonnetzShape).toEqual({
      ...defaults.tonnetzShape,
      mirrored: true,
    });
    expect(result.diagnostics.map(({ path }) => path).sort()).toEqual([
      'tonnetzShape.extra',
      'tonnetzShape.preset',
      'tonnetzShape.shear',
    ]);
  });
  test('patches leaves atomically, rejects invalid updates, and retains unchanged references', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzShape: { preset: 'janko', shear: 0.75 } }),
    );
    expect(result).toMatchObject({
      ok: true,
      value: {
        tonnetzShape: {
          preset: 'janko',
          shear: 0.75,
          mirrored: defaults.tonnetzShape.mirrored,
        },
      },
    });
    expect(
      applyConfigPatch(defaults, deepFreeze({ tonnetzShape: { shear: NaN } })),
    ).toMatchObject({ ok: false });
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          tonnetzShape: { shear: undefined },
        }) as unknown as ConfigPatch,
      ),
    ).toMatchObject({ ok: false });
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ tonnetzShape: { unknown: 1 } } as never),
      ),
    ).toMatchObject({ ok: false });
    const same = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzShape: defaults.tonnetzShape }),
    );
    if (!same.ok) throw new Error('valid shape rejected');
    expect(same.value.tonnetzShape).toBe(defaults.tonnetzShape);
  });
});
