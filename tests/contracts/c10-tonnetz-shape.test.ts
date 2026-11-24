import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  inspectTonnetzShape,
  resolveConfig,
  TONNETZ_SHAPE_MAX_EDGES,
} from '../../src/application/config';
import type { ConfigPatch } from '../../src/application/config';
import {
  createDefaultAppConfig,
  createDefaultSpace,
  DEFAULT_TONNETZ_SHAPE,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

describe('C10 Tonnetz shape settings', () => {
  test('inspects every shape issue and accepts a usable shape', () => {
    const space = deepFreeze(createDefaultSpace());
    const shape = deepFreeze(DEFAULT_TONNETZ_SHAPE);
    expect(inspectTonnetzShape(space, shape)).toBeNull();
    expect(
      inspectTonnetzShape(
        space,
        deepFreeze({
          ...shape,
          axes: [shape.axes[0], shape.axes[0]],
        }),
      ),
    ).toBe('ParallelAxes');
    expect(
      inspectTonnetzShape(
        space,
        deepFreeze({ ...shape, edges: [{ two: 0, three: 0 }] }),
      ),
    ).toBe('ZeroEdge');
    expect(
      inspectTonnetzShape(
        space,
        deepFreeze({
          ...shape,
          edges: [
            ...shape.edges,
            { two: -shape.edges[0]!.two, three: -shape.edges[0]!.three },
          ],
        }),
      ),
    ).toBe('DuplicateEdge');
    expect(
      inspectTonnetzShape(
        space,
        deepFreeze({
          ...shape,
          axes: [
            { interval: { two: 1, three: 0 }, horizontalLength: 12 },
            { interval: { two: 0, three: 1 }, horizontalLength: 19 },
          ],
        }),
      ),
    ).toBe('DegenerateShape');
    expect(
      inspectTonnetzShape(
        space,
        deepFreeze({
          ...shape,
          axes: [
            {
              interval: { two: 1, three: 0 },
              horizontalLength: Number.MAX_VALUE,
            },
            {
              interval: { two: 1, three: 1 },
              horizontalLength: -Number.MAX_VALUE,
            },
          ],
        }),
      ),
    ).toBe('OutOfRange');
    expect(
      inspectTonnetzShape(space, deepFreeze({ ...shape, nodeSize: 0 })),
    ).toBe('InvalidShape');
    const tooManyEdges = Array.from(
      { length: TONNETZ_SHAPE_MAX_EDGES + 1 },
      (_, index) => ({
        two: index + 100,
        three: 0,
      }),
    );
    expect(
      inspectTonnetzShape(space, deepFreeze({ ...shape, edges: tooManyEdges })),
    ).toBe('TooManyEdges');
  });

  test('fills missing shape fields from defaults and owns frozen DTOs', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({
      version: 0,
      tonnetzShape: { nodeSize: 0.75 },
    });
    const result = resolveConfig(defaults, input);
    expect(result.diagnostics).toEqual([]);
    expect(result.config.tonnetzShape).toEqual({
      ...defaults.tonnetzShape,
      nodeSize: 0.75,
    });
    expect(Object.isFrozen(result.config.tonnetzShape)).toBe(true);
    expect(Object.isFrozen(result.config.tonnetzShape.axes)).toBe(true);
    expect(Object.isFrozen(result.config.tonnetzShape.axes[0]?.interval)).toBe(
      true,
    );
    expect(input).toEqual({ version: 0, tonnetzShape: { nodeSize: 0.75 } });
    expect(result.config.tonnetzDeformation).toBe(defaults.tonnetzDeformation);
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
          nodeSize: 0,
          extra: 1,
        },
      }),
    );
    expect(result.config.tonnetzShape).toEqual(defaults.tonnetzShape);
    expect(result.diagnostics.map(({ path }) => path).sort()).toEqual([
      'tonnetzShape.axes',
      'tonnetzShape.edges',
      'tonnetzShape.extra',
      'tonnetzShape.nodeSize',
    ]);
  });

  test('fills and validates deformation fields independently with diagnostics', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({
      version: 0,
      tonnetzDeformation: { mirrored: true, stretch: 1.5, shear: -0.25 },
    });
    const valid = resolveConfig(defaults, input);
    expect(valid.config.tonnetzDeformation).toEqual({
      mirrored: true,
      stretch: 1.5,
      shear: -0.25,
    });
    expect(Object.isFrozen(valid.config.tonnetzDeformation)).toBe(true);
    expect(input).toEqual({
      version: 0,
      tonnetzDeformation: { mirrored: true, stretch: 1.5, shear: -0.25 },
    });

    const invalid = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        tonnetzDeformation: {
          mirrored: 'yes',
          stretch: 0,
          shear: Infinity,
          extra: true,
        },
      }),
    );
    expect(invalid.config.tonnetzDeformation).toEqual(
      defaults.tonnetzDeformation,
    );
    expect(invalid.diagnostics.map(({ path }) => path).sort()).toEqual([
      'tonnetzDeformation.extra',
      'tonnetzDeformation.mirrored',
      'tonnetzDeformation.shear',
      'tonnetzDeformation.stretch',
    ]);

    const partial = resolveConfig(
      defaults,
      deepFreeze({
        version: 0,
        tonnetzDeformation: { mirrored: true, stretch: 0, shear: -0.5 },
      }),
    );
    expect(partial.config.tonnetzDeformation).toEqual({
      mirrored: true,
      stretch: defaults.tonnetzDeformation.stretch,
      shear: -0.5,
    });
    expect(partial.diagnostics.map(({ path }) => path)).toEqual([
      'tonnetzDeformation.stretch',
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
        deepFreeze({ tonnetzShape: { nodeSize: NaN } }),
      ),
    ).toMatchObject({ ok: false });
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          tonnetzShape: { nodeSize: undefined },
        }) as unknown as ConfigPatch,
      ),
    ).toMatchObject({ ok: false });
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          tonnetzShape: { unknown: 1 },
        }) as unknown as ConfigPatch,
      ),
    ).toMatchObject({ ok: false });

    const deformation = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzDeformation: { stretch: 1.5 } }),
    );
    if (!deformation.ok) throw new Error('valid deformation patch rejected');
    expect(deformation.value.tonnetzDeformation).toEqual({
      ...defaults.tonnetzDeformation,
      stretch: 1.5,
    });
    const sameDeformation = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzDeformation: defaults.tonnetzDeformation }),
    );
    if (!sameDeformation.ok)
      throw new Error('unchanged deformation patch rejected');
    expect(sameDeformation.value.tonnetzDeformation).toBe(
      defaults.tonnetzDeformation,
    );
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ tonnetzDeformation: { stretch: 0 } }),
      ),
    ).toMatchObject({ ok: false });
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          tonnetzDeformation: { sideways: 1 },
        }) as unknown as ConfigPatch,
      ),
    ).toMatchObject({ ok: false });
  });
});
