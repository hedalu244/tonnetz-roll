import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  resolveConfig,
  TONNETZ_SHAPE_MAX_EDGES,
} from '../../src/application/config';
import type { ConfigPatch } from '../../src/application/config';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

describe('C10 Tonnetz shape settings', () => {
  test('fills missing shape fields from defaults and owns frozen DTOs', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({
      version: 0,
      tonnetzShape: { nodeScale: 0.75 },
    });
    const result = resolveConfig(defaults, input);
    expect(result.diagnostics).toEqual([]);
    expect(result.config.tonnetzShape).toEqual({
      ...defaults.tonnetzShape,
      nodeScale: 0.75,
    });
    expect(Object.isFrozen(result.config.tonnetzShape)).toBe(true);
    expect(Object.isFrozen(result.config.tonnetzShape.axes)).toBe(true);
    expect(Object.isFrozen(result.config.tonnetzShape.axes[0]?.interval)).toBe(
      true,
    );
    expect(input).toEqual({ version: 0, tonnetzShape: { nodeScale: 0.75 } });
  });

  test('restores invalid fields independently and diagnoses unknown keys', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        tonnetzShape: {
          axes: [
            { interval: { two: 1, three: 0 }, horizontalLength: 0 },
            { interval: { two: 2, three: 0 }, horizontalLength: 1 },
          ],
          edges: [{ two: 0, three: 0 }],
          nodeScale: 0,
          extra: 1,
        },
      }),
    );
    expect(result.config.tonnetzShape).toEqual(defaults.tonnetzShape);
    expect(result.diagnostics.map(({ path }) => path).sort()).toEqual([
      'tonnetzShape.axes',
      'tonnetzShape.edges',
      'tonnetzShape.extra',
      'tonnetzShape.nodeScale',
    ]);
  });

  test('resets the previous preset, shear, and mirror format with diagnostics', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        tonnetzShape: {
          preset: 'triangular',
          shear: 0.25,
          mirrored: true,
        },
      }),
    );
    expect(result.config.tonnetzShape).toEqual(defaults.tonnetzShape);
    expect(result.diagnostics.map(({ path }) => path).sort()).toEqual([
      'tonnetzShape.mirrored',
      'tonnetzShape.preset',
      'tonnetzShape.shear',
    ]);
  });

  test('rejects more than the configured maximum edge count', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const edges = Array.from({ length: TONNETZ_SHAPE_MAX_EDGES + 1 }, (_, i) =>
      i % 2 === 0 ? { two: i + 1, three: 0 } : { two: 0, three: i + 1 },
    );
    const result = resolveConfig(
      defaults,
      deepFreeze({ version: 0, tonnetzShape: { edges } }),
    );
    expect(result.config.tonnetzShape.edges).toEqual(
      defaults.tonnetzShape.edges,
    );
    expect(result.diagnostics.map(({ path }) => path)).toEqual([
      'tonnetzShape.edges',
    ]);
  });

  test('patches axes and edges by whole value and retains identical references', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const axes = deepFreeze([
      { interval: { two: 5, three: -3 }, horizontalLength: 2 },
      { interval: { two: -6, three: 4 }, horizontalLength: -1 },
    ] as const);
    const edges = deepFreeze([
      { two: 5, three: -3 },
      { two: -6, three: 4 },
      { two: -1, three: 1 },
      { two: 2, three: 0 },
    ]);
    const axesOnly = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzShape: { axes } }),
    );
    if (!axesOnly.ok) throw new Error('valid axes patch rejected');
    expect(axesOnly.value.tonnetzShape.axes).toEqual(axes);
    expect(axesOnly.value.tonnetzShape.edges).toEqual(
      defaults.tonnetzShape.edges,
    );

    const edgesOnly = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzShape: { edges } }),
    );
    if (!edgesOnly.ok) throw new Error('valid edges patch rejected');
    expect(edgesOnly.value.tonnetzShape.edges).toEqual(edges);
    expect(edgesOnly.value.tonnetzShape.axes).toEqual(
      defaults.tonnetzShape.axes,
    );

    const same = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzShape: defaults.tonnetzShape }),
    );
    if (!same.ok) throw new Error('valid unchanged shape rejected');
    expect(same.value.tonnetzShape).toBe(defaults.tonnetzShape);

    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ tonnetzShape: { nodeScale: NaN } }),
      ),
    ).toMatchObject({ ok: false });
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          tonnetzShape: { nodeScale: undefined },
        }) as unknown as ConfigPatch,
      ),
    ).toMatchObject({ ok: false });
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ tonnetzShape: { unknown: 1 } } as never),
      ),
    ).toMatchObject({ ok: false });
  });
});
