import { describe, expect, test } from 'vitest';
import {
  arrangeTonnetzAxes,
  applyConfigPatch,
  findTonnetzShapePreset,
  inspectTonnetzShape,
  matchesTonnetzArrangement,
  nextTonnetzExtraEdge,
  retargetTonnetzAxis,
  resolveConfig,
  TONNETZ_SHAPE_MAX_EXTRA_EDGES,
  TONNETZ_SHAPE_PRESET_IDS,
} from '../../src/application/config';
import type { ConfigPatch } from '../../src/application/config';
import {
  createDefaultAppConfig,
  createDefaultSpace,
  DEFAULT_TONNETZ_SHAPE,
  DEFAULT_TONNETZ_SHAPE_PRESETS,
  DEFAULT_TONNETZ_DEFORMATION,
} from '../../src/composition/defaults';
import { resolveTonnetzShape } from '../../src/core/geometry';
import { deepFreeze } from '../fixtures/project';
import { SPELLED_ORTHOGONAL_SHAPE } from '../fixtures/tonnetz-shapes';

describe('C10 Tonnetz shape settings', () => {
  test('resolves and patches Tonnetz label sizing while preserving sibling settings', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    expect(defaults.tonnetzDisplay.labelFontRatio).toBe(13 / 28);
    expect(defaults.tonnetzDisplay.labelMinFontPx).toBe(9);

    const partial = resolveConfig(
      defaults,
      deepFreeze({ version: 1, tonnetzDisplay: { labelFontRatio: 0.8 } }),
    );
    expect(partial.config.tonnetzDisplay).toEqual({
      ...defaults.tonnetzDisplay,
      labelFontRatio: 0.8,
    });
    expect(partial.diagnostics).toEqual([]);

    const missing = resolveConfig(
      defaults,
      deepFreeze({ version: 1, tonnetzDisplay: { nodeSize: 1.2 } }),
    );
    expect(missing.config.tonnetzDisplay.labelFontRatio).toBe(13 / 28);
    expect(missing.config.tonnetzDisplay.labelMinFontPx).toBe(9);
    expect(missing.diagnostics).toEqual([]);

    for (const [field, value] of [
      ['labelFontRatio', 0],
      ['labelFontRatio', Infinity],
      ['labelMinFontPx', -1],
      ['labelMinFontPx', NaN],
    ] as const) {
      const invalid = resolveConfig(
        defaults,
        deepFreeze({ version: 1, tonnetzDisplay: { [field]: value } }),
      );
      expect(invalid.config.tonnetzDisplay[field]).toBe(
        defaults.tonnetzDisplay[field],
      );
      expect(invalid.diagnostics.map(({ path }) => path)).toEqual([
        `tonnetzDisplay.${field}`,
      ]);
    }

    const patched = applyConfigPatch(
      defaults,
      deepFreeze({
        tonnetzDisplay: { labelMinFontPx: 0, labelFontRatio: 0.9 },
      }),
    );
    expect(patched).toMatchObject({ ok: true });
    if (patched.ok) {
      expect(patched.value.tonnetzDisplay).toEqual({
        ...defaults.tonnetzDisplay,
        labelMinFontPx: 0,
        labelFontRatio: 0.9,
      });
    }
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ tonnetzDisplay: { labelMinFontPx: Infinity } }),
      ),
    ).toMatchObject({ ok: false });
  });

  test('finds each matching preset in its configured order', () => {
    const presets = deepFreeze(DEFAULT_TONNETZ_SHAPE_PRESETS);
    for (const id of TONNETZ_SHAPE_PRESET_IDS) {
      expect(findTonnetzShapePreset(presets, deepFreeze(presets[id]))).toBe(id);
    }
    expect(
      findTonnetzShapePreset(presets, deepFreeze(DEFAULT_TONNETZ_SHAPE)),
    ).toBe('orthogonal');

    const shifted = deepFreeze({
      ...DEFAULT_TONNETZ_SHAPE,
      axes: [
        {
          ...DEFAULT_TONNETZ_SHAPE.axes[0],
          horizontalPosition:
            DEFAULT_TONNETZ_SHAPE.axes[0].horizontalPosition + 1,
        },
        DEFAULT_TONNETZ_SHAPE.axes[1],
      ] as const,
    });
    expect(findTonnetzShapePreset(presets, shifted)).toBeNull();
  });

  test('selects the next nonduplicate extra edge in the specified order', () => {
    const defaultShape = deepFreeze(DEFAULT_TONNETZ_SHAPE);
    const first = nextTonnetzExtraEdge(defaultShape);
    expect(first).toEqual({ two: -1, three: 1 });
    expect(first).not.toBeNull();
    if (first !== null) expect(Object.isFrozen(first)).toBe(true);

    const firstTwoUsed = deepFreeze({
      ...defaultShape,
      axes: [
        {
          ...defaultShape.axes[0],
          interval: { two: -1, three: 1 },
        },
        {
          ...defaultShape.axes[1],
          interval: { two: -6, three: 4 },
        },
      ] as const,
      extraEdges: [
        { two: -1, three: 1 },
        { two: -6, three: 4 },
      ],
    });
    expect(nextTonnetzExtraEdge(firstTwoUsed)).toEqual({
      two: 5,
      three: -3,
    });

    const reversedFirst = deepFreeze({
      ...defaultShape,
      axes: [
        {
          ...defaultShape.axes[0],
          interval: { two: 1, three: -1 },
        },
        defaultShape.axes[1],
      ] as const,
    });
    expect(nextTonnetzExtraEdge(reversedFirst)).toEqual({
      two: -6,
      three: 4,
    });

    const atLimit = deepFreeze({
      ...defaultShape,
      extraEdges: Array.from({ length: TONNETZ_SHAPE_MAX_EXTRA_EDGES }, () =>
        deepFreeze({ two: 1, three: -1 }),
      ),
    });
    expect(nextTonnetzExtraEdge(atLimit)).toBeNull();

    const everyCandidateUsed = deepFreeze({
      ...defaultShape,
      axes: [
        {
          ...defaultShape.axes[0],
          interval: { two: -1, three: 1 },
        },
        {
          ...defaultShape.axes[1],
          interval: { two: -6, three: 4 },
        },
      ] as const,
      extraEdges: [
        { two: 5, three: -3 },
        { two: -3, three: 2 },
        { two: 8, three: -5 },
        { two: 2, three: -1 },
      ],
    });
    expect(nextTonnetzExtraEdge(everyCandidateUsed)).toBeNull();
  });

  test('retargets an axis while preserving the drawn horizontal form', () => {
    const space = deepFreeze(createDefaultSpace());
    const shape = deepFreeze(SPELLED_ORTHOGONAL_SHAPE);
    const interval = deepFreeze({ two: 13, three: -8 });
    const result = retargetTonnetzAxis(shape, 1, interval, shape);

    expect(result.axes[1]).toEqual({
      interval,
      horizontalPosition: 9.5,
      drawEdge: shape.axes[1].drawEdge,
    });
    const resolved = resolveTonnetzShape(
      space,
      result,
      DEFAULT_TONNETZ_DEFORMATION,
    );
    if (!resolved.ok) throw new Error('retargeted shape should resolve');
    expect(resolved.value.horizontalForm).toEqual({ two: 3.5, three: 4.5 });
    expect(result.axes[0]).toEqual(shape.axes[0]);
    expect(result.extraEdges).toEqual(shape.extraEdges);
    expect(shape.axes[1].interval).toEqual({ two: -6, three: 4 });
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.axes)).toBe(true);
    expect(Object.isFrozen(result.axes[1]?.interval)).toBe(true);
    expect(Object.isFrozen(result.extraEdges)).toBe(true);
    expect(Object.isFrozen(result.extraEdges[0])).toBe(true);
  });

  test('retargets the default long third while preserving its horizontal form', () => {
    const space = deepFreeze(createDefaultSpace());
    const shape = deepFreeze(DEFAULT_TONNETZ_SHAPE);
    const result = retargetTonnetzAxis(
      shape,
      1,
      deepFreeze({ two: -6, three: 4 }),
      shape,
    );

    expect(result.axes[1]?.horizontalPosition).toBe(22);
    const resolved = resolveTonnetzShape(
      space,
      result,
      DEFAULT_TONNETZ_DEFORMATION,
    );
    expect(resolved).toMatchObject({
      ok: true,
      value: { horizontalForm: { two: 41, three: 67 } },
    });
  });

  test('resolves the shifted default horizontal form', () => {
    const space = deepFreeze(createDefaultSpace());
    const shape = deepFreeze({
      ...DEFAULT_TONNETZ_SHAPE,
      axes: [
        DEFAULT_TONNETZ_SHAPE.axes[0],
        { ...DEFAULT_TONNETZ_SHAPE.axes[1], horizontalPosition: -2 },
      ] as const,
    });

    expect(
      resolveTonnetzShape(space, shape, DEFAULT_TONNETZ_DEFORMATION),
    ).toMatchObject({
      ok: true,
      value: { horizontalForm: { two: 38, three: 62 } },
    });
  });

  test('keeps the current horizontal position when the drawn shape is unusable', () => {
    const shape = deepFreeze(DEFAULT_TONNETZ_SHAPE);
    const unusableDrawnShape = deepFreeze({
      ...shape,
      axes: [shape.axes[0], shape.axes[0]] as const,
    });
    const result = retargetTonnetzAxis(
      shape,
      1,
      deepFreeze({ two: 13, three: -8 }),
      unusableDrawnShape,
    );

    expect(result.axes[1]?.horizontalPosition).toBe(
      shape.axes[1].horizontalPosition,
    );
    expect(result.axes[1]?.interval).toEqual({ two: 13, three: -8 });
  });

  test('can return from parallel axes using the drawn shape', () => {
    const drawnShape = deepFreeze(DEFAULT_TONNETZ_SHAPE);
    const unusableShape = deepFreeze({
      ...drawnShape,
      axes: [
        {
          ...drawnShape.axes[0],
          interval: { two: -6, three: 4 },
          horizontalPosition: -3,
        },
        drawnShape.axes[1],
      ] as const,
    });
    const result = retargetTonnetzAxis(
      unusableShape,
      0,
      deepFreeze({ two: 5, three: -3 }),
      drawnShape,
    );

    expect(result.axes[0]?.horizontalPosition).toBe(4);
    expect(result.axes[0]?.interval).toEqual({ two: 5, three: -3 });
    expect(unusableShape.axes[0]?.horizontalPosition).toBe(-3);
  });

  test('arranges each preset from its interval heights', () => {
    const space = deepFreeze(createDefaultSpace());
    for (const [presetId, preset] of Object.entries(
      DEFAULT_TONNETZ_SHAPE_PRESETS,
    )) {
      const shifted = deepFreeze({
        ...preset,
        axes: [
          { ...preset.axes[0], horizontalPosition: 1 },
          { ...preset.axes[1], horizontalPosition: -5 },
        ] as const,
      });
      const arrangement =
        presetId === 'orthogonal' ? 'orthogonal' : 'triangular';
      const result = arrangeTonnetzAxes(space, shifted, arrangement);
      const arrangedPreset =
        presetId === 'wicki-hayden-vertical'
          ? DEFAULT_TONNETZ_SHAPE_PRESETS['wicki-hayden']
          : preset;

      expect(result).not.toBeNull();
      expect(result?.axes[0]?.horizontalPosition).toBeCloseTo(
        arrangedPreset.axes[0].horizontalPosition,
        12,
      );
      expect(result?.axes[1]?.horizontalPosition).toBeCloseTo(
        arrangedPreset.axes[1].horizontalPosition,
        12,
      );
      expect(
        result?.axes.map(({ interval, drawEdge }) => ({ interval, drawEdge })),
      ).toEqual(
        preset.axes.map(({ interval, drawEdge }) => ({ interval, drawEdge })),
      );
      expect(result?.extraEdges).toEqual(preset.extraEdges);
      expect(
        shifted.axes.map(({ horizontalPosition }) => horizontalPosition),
      ).toEqual([1, -5]);
      expect(Object.isFrozen(result)).toBe(true);
      expect(Object.isFrozen(result?.axes)).toBe(true);
      expect(Object.isFrozen(result?.axes[0]?.interval)).toBe(true);
      expect(Object.isFrozen(result?.extraEdges)).toBe(true);
      expect(Object.isFrozen(result?.extraEdges[0])).toBe(true);
      expect(Object.is(result?.axes[0]?.horizontalPosition, -0)).toBe(false);
      expect(Object.is(result?.axes[1]?.horizontalPosition, -0)).toBe(false);
    }
  });

  test('arranges the default shape as an equilateral triangle', () => {
    const space = deepFreeze(createDefaultSpace());
    const result = arrangeTonnetzAxes(
      space,
      deepFreeze(DEFAULT_TONNETZ_SHAPE),
      'triangular',
    );

    expect(result?.axes[0]?.horizontalPosition).toBeCloseTo(
      5 / Math.sqrt(3),
      12,
    );
    expect(result?.axes[1]?.horizontalPosition).toBeCloseTo(
      -2 / Math.sqrt(3),
      12,
    );
  });

  test('matches the preset arrangements within the documented tolerance', () => {
    const space = deepFreeze(createDefaultSpace());
    for (const [presetId, preset] of Object.entries(
      DEFAULT_TONNETZ_SHAPE_PRESETS,
    )) {
      const arrangement =
        presetId === 'orthogonal' ? 'orthogonal' : 'triangular';
      const otherArrangement =
        arrangement === 'orthogonal' ? 'triangular' : 'orthogonal';
      const input = deepFreeze(preset);
      const arranged = arrangeTonnetzAxes(space, input, arrangement);
      expect(matchesTonnetzArrangement(space, input, arrangement)).toBe(
        presetId !== 'wicki-hayden-vertical',
      );
      expect(matchesTonnetzArrangement(space, input, otherArrangement)).toBe(
        false,
      );
      expect(arranged).not.toBeNull();
      if (arranged !== null)
        expect(matchesTonnetzArrangement(space, arranged, arrangement)).toBe(
          true,
        );
      expect(input).toEqual(preset);
    }

    const defaultShape = deepFreeze(DEFAULT_TONNETZ_SHAPE);
    const withinTolerance = deepFreeze({
      ...defaultShape,
      axes: [
        {
          ...defaultShape.axes[0],
          horizontalPosition: 4 + 3e-9,
        },
        defaultShape.axes[1],
      ] as const,
    });
    const outsideTolerance = deepFreeze({
      ...defaultShape,
      axes: [
        {
          ...defaultShape.axes[0],
          horizontalPosition: 4 + 5e-9,
        },
        defaultShape.axes[1],
      ] as const,
    });
    expect(
      matchesTonnetzArrangement(space, withinTolerance, 'orthogonal'),
    ).toBe(true);
    expect(
      matchesTonnetzArrangement(space, outsideTolerance, 'orthogonal'),
    ).toBe(false);

    const janko = deepFreeze(DEFAULT_TONNETZ_SHAPE_PRESETS.janko);
    const jankoWithin = deepFreeze({
      ...janko,
      axes: [
        { ...janko.axes[0], horizontalPosition: 5e-10 },
        janko.axes[1],
      ] as const,
    });
    const jankoOutside = deepFreeze({
      ...janko,
      axes: [
        { ...janko.axes[0], horizontalPosition: 2e-9 },
        janko.axes[1],
      ] as const,
    });
    expect(matchesTonnetzArrangement(space, jankoWithin, 'triangular')).toBe(
      true,
    );
    expect(matchesTonnetzArrangement(space, jankoOutside, 'triangular')).toBe(
      false,
    );

    const justSpace = deepFreeze({
      tuning: {
        kind: 'generator-ratios' as const,
        originHz: 440,
        generators: [
          { numerator: 2, denominator: 1 },
          { numerator: 3, denominator: 1 },
        ] as const,
      },
    });
    expect(
      matchesTonnetzArrangement(justSpace, defaultShape, 'orthogonal'),
    ).toBe(false);
  });

  test('cannot arrange axes without discrete interval steps', () => {
    const space = deepFreeze({
      tuning: {
        kind: 'generator-ratios' as const,
        originHz: 440,
        generators: [
          { numerator: 2, denominator: 1 },
          { numerator: 3, denominator: 1 },
        ] as const,
      },
    });
    const shape = deepFreeze(DEFAULT_TONNETZ_SHAPE);

    expect(arrangeTonnetzAxes(space, shape, 'orthogonal')).toBeNull();
    expect(arrangeTonnetzAxes(space, shape, 'triangular')).toBeNull();
  });

  test('inspects every shape issue and accepts a usable shape', () => {
    const space = deepFreeze(createDefaultSpace());
    const shape = deepFreeze(DEFAULT_TONNETZ_SHAPE);
    expect(
      inspectTonnetzShape(space, shape, DEFAULT_TONNETZ_DEFORMATION),
    ).toBeNull();
    expect(
      inspectTonnetzShape(
        space,
        deepFreeze({
          ...shape,
          axes: [shape.axes[0], shape.axes[0]],
        }),
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toBe('ParallelAxes');
    expect(
      inspectTonnetzShape(
        space,
        deepFreeze({ ...shape, extraEdges: [{ two: 0, three: 0 }] }),
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toBe('ZeroEdge');
    expect(
      inspectTonnetzShape(
        space,
        deepFreeze({
          ...shape,
          extraEdges: [
            ...shape.extraEdges,
            {
              two: -shape.extraEdges[0]!.two,
              three: -shape.extraEdges[0]!.three,
            },
          ],
        }),
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toBeNull();
    expect(
      inspectTonnetzShape(
        space,
        deepFreeze({
          ...shape,
          axes: [
            {
              interval: { two: 1, three: 0 },
              horizontalPosition: 12,
              drawEdge: true,
            },
            {
              interval: { two: 0, three: 1 },
              horizontalPosition: 19,
              drawEdge: true,
            },
          ],
        }),
        DEFAULT_TONNETZ_DEFORMATION,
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
              horizontalPosition: Number.MAX_VALUE,
              drawEdge: true,
            },
            {
              interval: { two: 1, three: 1 },
              horizontalPosition: -Number.MAX_VALUE,
              drawEdge: true,
            },
          ],
        }),
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toBe('OutOfRange');
    expect(
      inspectTonnetzShape(
        space,
        deepFreeze({
          ...shape,
          axes: [] as unknown as typeof shape.axes,
        }),
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toBe('InvalidShape');
    const tooManyEdges = Array.from(
      { length: TONNETZ_SHAPE_MAX_EXTRA_EDGES + 1 },
      (_, index) => ({
        two: index + 100,
        three: 0,
      }),
    );
    expect(
      inspectTonnetzShape(
        space,
        deepFreeze({ ...shape, extraEdges: tooManyEdges }),
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toBe('TooManyEdges');
  });

  test('accepts repeated edges when reading and patching shape settings', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const space = deepFreeze(createDefaultSpace());
    const repeatedShape = deepFreeze({
      ...DEFAULT_TONNETZ_SHAPE,
      extraEdges: [
        ...DEFAULT_TONNETZ_SHAPE.extraEdges,
        { two: -5, three: 3 },
        { two: 1, three: 2 },
        { two: -1, three: -2 },
      ],
    });
    expect(
      inspectTonnetzShape(space, repeatedShape, DEFAULT_TONNETZ_DEFORMATION),
    ).toBeNull();

    const loaded = resolveConfig(
      defaults,
      deepFreeze({ version: 1, tonnetzShape: repeatedShape }),
    );
    expect(loaded.config.tonnetzShape).toEqual(repeatedShape);
    expect(loaded.diagnostics).toEqual([]);

    const patched = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzShape: repeatedShape }),
    );
    expect(patched).toMatchObject({ ok: true });
    if (patched.ok) expect(patched.value.tonnetzShape).toEqual(repeatedShape);
  });

  test('moves a legacy node size into display preferences and owns frozen DTOs', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({
      version: 1,
      tonnetzShape: { nodeSize: 0.75 },
    });
    const result = resolveConfig(defaults, input);
    expect(result.diagnostics).toEqual([]);
    expect(result.config.tonnetzShape).toEqual(defaults.tonnetzShape);
    expect(result.config.tonnetzDisplay).toEqual({
      ...defaults.tonnetzDisplay,
      nodeSize: 0.75,
    });
    expect(Object.isFrozen(result.config.tonnetzShape)).toBe(true);
    expect(Object.isFrozen(result.config.tonnetzShape.axes)).toBe(true);
    expect(Object.isFrozen(result.config.tonnetzShape.axes[0]?.interval)).toBe(
      true,
    );
    expect(input).toEqual({ version: 1, tonnetzShape: { nodeSize: 0.75 } });
    expect(result.config.tonnetzDeformation).toBe(defaults.tonnetzDeformation);
  });

  test('prefers the new display value over the legacy shape value', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        tonnetzShape: { nodeSize: 0.75 },
        tonnetzDisplay: { nodeSize: 1.25 },
      }),
    );
    expect(result.config.tonnetzDisplay.nodeSize).toBe(1.25);
    expect(result.config.tonnetzShape).toEqual(defaults.tonnetzShape);
    expect(result.diagnostics).toEqual([]);

    const missingNewValue = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        tonnetzShape: { nodeSize: 0.75 },
        tonnetzDisplay: {},
      }),
    );
    expect(missingNewValue.config.tonnetzDisplay).toEqual({
      ...defaults.tonnetzDisplay,
      nodeSize: 0.75,
    });
    expect(missingNewValue.diagnostics).toEqual([]);
  });

  test('diagnoses invalid legacy and new display sizes and restores defaults', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const legacy = resolveConfig(
      defaults,
      deepFreeze({ version: 1, tonnetzShape: { nodeSize: 0 } }),
    );
    expect(legacy.config.tonnetzDisplay).toEqual(defaults.tonnetzDisplay);
    expect(legacy.diagnostics.map(({ path }) => path)).toEqual([
      'tonnetzShape.nodeSize',
    ]);

    const invalidNew = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        tonnetzShape: { nodeSize: 0.75 },
        tonnetzDisplay: { nodeSize: Infinity },
      }),
    );
    expect(invalidNew.config.tonnetzDisplay).toEqual(defaults.tonnetzDisplay);
    expect(invalidNew.diagnostics.map(({ path }) => path)).toEqual([
      'tonnetzDisplay.nodeSize',
    ]);
  });

  test('defaults pitch-class glow on, validates stored values, and preserves display siblings in patches', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    expect(defaults.tonnetzDisplay.pitchClassGlow).toBe(true);

    const storedWithoutSetting = resolveConfig(
      defaults,
      deepFreeze({ version: 1, tonnetzDisplay: { nodeSize: 1.25 } }),
    );
    expect(storedWithoutSetting.config.tonnetzDisplay).toEqual({
      ...defaults.tonnetzDisplay,
      nodeSize: 1.25,
    });
    expect(storedWithoutSetting.diagnostics).toEqual([]);

    const storedOff = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        tonnetzDisplay: { nodeSize: 1.25, pitchClassGlow: false },
      }),
    );
    expect(storedOff.config.tonnetzDisplay).toEqual({
      ...defaults.tonnetzDisplay,
      nodeSize: 1.25,
      pitchClassGlow: false,
    });
    expect(storedOff.diagnostics).toEqual([]);

    const storedInvalid = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        tonnetzDisplay: { nodeSize: 1.25, pitchClassGlow: 'off' },
      }),
    );
    expect(storedInvalid.config.tonnetzDisplay).toEqual({
      ...defaults.tonnetzDisplay,
      nodeSize: 1.25,
    });
    expect(storedInvalid.diagnostics.map(({ path }) => path)).toEqual([
      'tonnetzDisplay.pitchClassGlow',
    ]);

    const disabled = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzDisplay: { pitchClassGlow: false } }),
    );
    if (!disabled.ok) throw new Error('valid glow patch rejected');
    expect(disabled.value.tonnetzDisplay).toEqual({
      ...defaults.tonnetzDisplay,
      pitchClassGlow: false,
    });

    const changedSize = applyConfigPatch(
      disabled.value,
      deepFreeze({ tonnetzDisplay: { nodeSize: 1.25 } }),
    );
    if (!changedSize.ok) throw new Error('valid size patch rejected');
    expect(changedSize.value.tonnetzDisplay).toEqual({
      ...defaults.tonnetzDisplay,
      nodeSize: 1.25,
      pitchClassGlow: false,
    });

    expect(
      applyConfigPatch(
        disabled.value,
        deepFreeze({
          tonnetzDisplay: { pitchClassGlow: 'off' },
          sound: { outputLatencyMs: 100 },
        }) as unknown as ConfigPatch,
      ),
    ).toMatchObject({ ok: false });
  });

  test('defaults, validates, and patches the sub-glow ring width independently', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    expect(defaults.tonnetzDisplay.ringWidthRatio).toBe(0.1);

    const storedWidthInput = (ringWidthRatio: number) =>
      deepFreeze({
        version: 1,
        tonnetzDisplay: {
          nodeSize: 1.25,
          pitchClassGlow: false,
          ringWidthRatio,
        },
      });
    const expectStoredWidth = (
      ringWidthRatio: number,
      resolvedWidth: number,
      issuePaths: readonly string[] = [],
    ) => {
      const resolved = resolveConfig(
        defaults,
        storedWidthInput(ringWidthRatio),
      );
      expect(resolved.config.tonnetzDisplay).toEqual({
        ...defaults.tonnetzDisplay,
        nodeSize: 1.25,
        pitchClassGlow: false,
        ringWidthRatio: resolvedWidth,
      });
      expect(resolved.diagnostics.map(({ path }) => path)).toEqual(issuePaths);
    };

    const storedWithoutWidth = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        tonnetzDisplay: { nodeSize: 1.25, pitchClassGlow: false },
      }),
    );
    expect(storedWithoutWidth.config.tonnetzDisplay).toEqual({
      ...defaults.tonnetzDisplay,
      nodeSize: 1.25,
      pitchClassGlow: false,
    });
    expect(storedWithoutWidth.diagnostics).toEqual([]);
    expectStoredWidth(0.001, 0.001);
    expectStoredWidth(0.5, 0.5);

    const disabled = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzDisplay: { pitchClassGlow: false } }),
    );
    if (!disabled.ok) throw new Error('valid glow patch rejected');
    const changedWidth = applyConfigPatch(
      disabled.value,
      deepFreeze({ tonnetzDisplay: { ringWidthRatio: 0.25 } }),
    );
    if (!changedWidth.ok) throw new Error('valid ring width patch rejected');
    expect(changedWidth.value.tonnetzDisplay).toEqual({
      ...disabled.value.tonnetzDisplay,
      ringWidthRatio: 0.25,
    });
    const changedNodeSize = applyConfigPatch(
      changedWidth.value,
      deepFreeze({ tonnetzDisplay: { nodeSize: 1.4 } }),
    );
    if (!changedNodeSize.ok) throw new Error('valid node size patch rejected');
    expect(changedNodeSize.value.tonnetzDisplay).toEqual({
      ...defaults.tonnetzDisplay,
      nodeSize: 1.4,
      pitchClassGlow: false,
      ringWidthRatio: 0.25,
    });

    for (const ringWidthRatio of [0, -0.01, 0.5001, Infinity, NaN]) {
      expectStoredWidth(ringWidthRatio, 0.1, ['tonnetzDisplay.ringWidthRatio']);
      expect(
        applyConfigPatch(
          disabled.value,
          deepFreeze({ tonnetzDisplay: { ringWidthRatio } }),
        ),
      ).toMatchObject({ ok: false });
    }
  });

  test('restores invalid fields independently and diagnoses unknown keys', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        tonnetzShape: {
          axes: [
            { interval: { two: 1, three: 0 }, horizontalPosition: 0 },
            { interval: { two: 2, three: 0 }, horizontalPosition: 1 },
          ],
          edges: [{ two: 0, three: 0 }],
          extra: 1,
        },
        tonnetzDisplay: { extra: 1 },
      }),
    );
    expect(result.config.tonnetzShape).toEqual(defaults.tonnetzShape);
    expect(result.diagnostics.map(({ path }) => path).sort()).toEqual([
      'tonnetzDisplay.extra',
      'tonnetzShape.axes',
      'tonnetzShape.edges',
      'tonnetzShape.extra',
    ]);
  });

  test('resets axes and ignores the old edge list while migrating valid node size', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const result = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
        tonnetzShape: {
          axes: [
            { interval: { two: 5, three: -3 }, horizontalPosition: 4 },
            { interval: { two: -6, three: 4 }, horizontalPosition: -3 },
          ],
          edges: [
            { two: 5, three: -3 },
            { two: -6, three: 4 },
            { two: -1, three: 1 },
          ],
          nodeSize: 0.5,
        },
      }),
    );

    expect(result.config.tonnetzShape.axes).toEqual(defaults.tonnetzShape.axes);
    expect(result.config.tonnetzShape.extraEdges).toEqual(
      defaults.tonnetzShape.extraEdges,
    );
    expect(result.config.tonnetzDisplay.nodeSize).toBe(0.5);
    expect(result.diagnostics.map(({ path }) => path).sort()).toEqual([
      'tonnetzShape.axes',
      'tonnetzShape.edges',
    ]);
  });

  test('fills and validates deformation fields independently with diagnostics', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({
      version: 1,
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
      version: 1,
      tonnetzDeformation: { mirrored: true, stretch: 1.5, shear: -0.25 },
    });

    const invalid = resolveConfig(
      defaults,
      deepFreeze({
        version: 1,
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
        version: 1,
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
        version: 1,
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

  test('rejects more than the configured maximum extra edge count', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const extraEdges = Array.from(
      { length: TONNETZ_SHAPE_MAX_EXTRA_EDGES + 1 },
      (_, i) =>
        i % 2 === 0 ? { two: i + 1, three: 0 } : { two: 0, three: i + 1 },
    );
    const result = resolveConfig(
      defaults,
      deepFreeze({ version: 1, tonnetzShape: { extraEdges } }),
    );
    expect(result.config.tonnetzShape.extraEdges).toEqual(
      defaults.tonnetzShape.extraEdges,
    );
    expect(result.diagnostics.map(({ path }) => path)).toEqual([
      'tonnetzShape.extraEdges',
    ]);
  });

  test('patches axes and extra edges by whole value and retains identical references', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const axes = deepFreeze([
      {
        interval: { two: 5, three: -3 },
        horizontalPosition: 2,
        drawEdge: true,
      },
      {
        interval: { two: -6, three: 4 },
        horizontalPosition: -1,
        drawEdge: true,
      },
    ] as const);
    const extraEdges = deepFreeze([
      { two: -1, three: 1 },
      { two: 2, three: 0 },
    ]);
    const axesOnly = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzShape: { axes } }),
    );
    if (!axesOnly.ok) throw new Error('valid axes patch rejected');
    expect(axesOnly.value.tonnetzShape.axes).toEqual(axes);
    expect(axesOnly.value.tonnetzShape.extraEdges).toEqual(
      defaults.tonnetzShape.extraEdges,
    );

    const edgesOnly = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzShape: { extraEdges } }),
    );
    if (!edgesOnly.ok) throw new Error('valid edges patch rejected');
    expect(edgesOnly.value.tonnetzShape.extraEdges).toEqual(extraEdges);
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

    const display = applyConfigPatch(
      defaults,
      deepFreeze({ tonnetzDisplay: { nodeSize: 1.25 } }),
    );
    if (!display.ok) throw new Error('valid display patch rejected');
    expect(display.value.tonnetzDisplay).toEqual({
      ...defaults.tonnetzDisplay,
      nodeSize: 1.25,
    });
    expect(display.value.tonnetzShape).toBe(defaults.tonnetzShape);
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ tonnetzDisplay: { nodeSize: NaN } }),
      ),
    ).toMatchObject({ ok: false });
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({ tonnetzShape: { nodeSize: 1 } }) as unknown as ConfigPatch,
      ),
    ).toMatchObject({ ok: false });
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          tonnetzDisplay: { nodeSize: 1, unknown: true },
        }) as unknown as ConfigPatch,
      ),
    ).toMatchObject({ ok: false });
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          tonnetzDisplay: { nodeSize: 0 },
          sound: { outputLatencyMs: 100 },
        }),
      ),
    ).toMatchObject({ ok: false });
    expect(
      applyConfigPatch(
        defaults,
        deepFreeze({
          tonnetzShape: { edges: [] },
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
