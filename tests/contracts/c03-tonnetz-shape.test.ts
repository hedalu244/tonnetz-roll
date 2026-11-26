import { describe, expect, test } from 'vitest';
import {
  buildTonnetzTransform,
  isTonnetzNodeSize,
  isTonnetzShapeAxes,
  isTonnetzExtraEdges,
  pitchToPoint,
  nearestNodeDistance,
  resolveTonnetzShape,
  solveTonnetzHorizontalForm,
  listRepeatedTonnetzEdges,
  sameTonnetzEdge,
} from '../../src/core/geometry';
import type { TonnetzShape } from '../../src/core/geometry';
import type { MusicalSpace } from '../../src/core/model';
import {
  createDefaultSpace,
  DEFAULT_TONNETZ_DEFORMATION,
  DEFAULT_TONNETZ_SHAPE,
  DEFAULT_TONNETZ_SHAPE_PRESETS,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import {
  DEGENERATE_TONNETZ_DEFORMATION,
  SPELLED_ORTHOGONAL_SHAPE,
  SPELLED_TRIANGULAR_SHAPE,
} from '../fixtures/tonnetz-shapes';

const space = deepFreeze(createDefaultSpace());
const ids = [
  'orthogonal',
  'triangular',
  'wicki-hayden',
  'wicki-hayden-vertical',
  'janko',
] as const;

const expected: Readonly<Record<(typeof ids)[number], TonnetzShape>> = {
  orthogonal: {
    axes: [
      {
        interval: { two: 5, three: -3 },
        horizontalPosition: 4,
        drawEdge: true,
      },
      {
        interval: { two: 13, three: -8 },
        horizontalPosition: -3,
        drawEdge: true,
      },
    ],
    extraEdges: [{ two: 18, three: -11 }],
    nodeSize: 0.7,
  },
  triangular: {
    axes: [
      {
        interval: { two: 18, three: -11 },
        horizontalPosition: 1 / Math.sqrt(3),
        drawEdge: true,
      },
      {
        interval: { two: 13, three: -8 },
        horizontalPosition: -10 / Math.sqrt(3),
        drawEdge: true,
      },
    ],
    extraEdges: [{ two: 5, three: -3 }],
    nodeSize: 0.5,
  },
  'wicki-hayden': {
    axes: [
      {
        interval: { two: -3, three: 2 },
        horizontalPosition: 4 * Math.sqrt(3),
        drawEdge: true,
      },
      {
        interval: { two: -1, three: 1 },
        horizontalPosition: Math.sqrt(3),
        drawEdge: true,
      },
    ],
    extraEdges: [{ two: 2, three: -1 }],
    nodeSize: 0.5,
  },
  'wicki-hayden-vertical': {
    axes: [
      {
        interval: { two: -3, three: 2 },
        horizontalPosition: 2 * Math.sqrt(7),
        drawEdge: true,
      },
      {
        interval: { two: -1, three: 1 },
        horizontalPosition: Math.sqrt(7),
        drawEdge: true,
      },
    ],
    extraEdges: [{ two: 2, three: -1 }],
    nodeSize: 0.5,
  },
  janko: {
    axes: [
      {
        interval: { two: -3, three: 2 },
        horizontalPosition: 0,
        drawEdge: true,
      },
      {
        interval: { two: 8, three: -5 },
        horizontalPosition: -Math.sqrt(3),
        drawEdge: true,
      },
    ],
    extraEdges: [{ two: -11, three: 7 }],
    nodeSize: 0.7,
  },
};

const expectedDrawnEdges: Readonly<
  Record<
    (typeof ids)[number],
    readonly Readonly<{ two: number; three: number }>[]
  >
> = {
  orthogonal: [
    { two: 5, three: -3 },
    { two: 13, three: -8 },
    { two: 18, three: -11 },
  ],
  triangular: [
    { two: 18, three: -11 },
    { two: 13, three: -8 },
    { two: 5, three: -3 },
  ],
  'wicki-hayden': [
    { two: -3, three: 2 },
    { two: -1, three: 1 },
    { two: 2, three: -1 },
  ],
  'wicki-hayden-vertical': [
    { two: -3, three: 2 },
    { two: -1, three: 1 },
    { two: 2, three: -1 },
  ],
  janko: [
    { two: -3, three: 2 },
    { two: 8, three: -5 },
    { two: -11, three: 7 },
  ],
};

function resolve(shape: TonnetzShape, targetSpace: MusicalSpace = space) {
  const result = resolveTonnetzShape(
    deepFreeze(targetSpace),
    deepFreeze(shape),
    DEFAULT_TONNETZ_DEFORMATION,
  );
  if (!result.ok) throw new Error(result.error.code);
  return result.value;
}

function dot(
  horizontalForm: Readonly<{ two: number; three: number }>,
  interval: Readonly<{ two: number; three: number }>,
): number {
  return (
    horizontalForm.two * interval.two + horizontalForm.three * interval.three
  );
}

describe('C03 Tonnetz shapes', () => {
  test('solves the horizontal form from the two axes', () => {
    expect(
      solveTonnetzHorizontalForm(deepFreeze(DEFAULT_TONNETZ_SHAPE.axes)),
    ).toEqual({ two: 41, three: 67 });
    expect(
      solveTonnetzHorizontalForm(deepFreeze(SPELLED_ORTHOGONAL_SHAPE.axes)),
    ).toEqual({ two: 3.5, three: 4.5 });
    expect(
      solveTonnetzHorizontalForm(
        deepFreeze([
          DEFAULT_TONNETZ_SHAPE.axes[0],
          DEFAULT_TONNETZ_SHAPE.axes[0],
        ] as const),
      ),
    ).toBeNull();
  });

  test('resolves validated deformation and rejects degenerate transforms', () => {
    const deformation = deepFreeze({
      mirrored: true,
      stretch: 1.5,
      shear: 0.25,
    });
    const resolved = resolveTonnetzShape(
      space,
      deepFreeze(DEFAULT_TONNETZ_SHAPE),
      deformation,
    );
    expect(resolved).toMatchObject({ ok: true, value: { deformation } });
    if (!resolved.ok) throw new Error(resolved.error.code);
    expect(Object.isFrozen(resolved.value.deformation)).toBe(true);

    for (const invalidTransformDeformation of [
      { ...DEFAULT_TONNETZ_DEFORMATION, shear: 1e12 },
      DEGENERATE_TONNETZ_DEFORMATION,
    ]) {
      expect(
        resolveTonnetzShape(
          space,
          deepFreeze(DEFAULT_TONNETZ_SHAPE),
          deepFreeze(invalidTransformDeformation),
        ),
      ).toMatchObject({ ok: false, error: { code: 'DegenerateShape' } });
    }
  });

  test.each(ids)('%s stores the specified expanded definition', (id) => {
    expect(DEFAULT_TONNETZ_SHAPE_PRESETS[id]).toEqual(expected[id]);
    expect(Object.isFrozen(DEFAULT_TONNETZ_SHAPE_PRESETS[id])).toBe(true);
    expect(Object.isFrozen(DEFAULT_TONNETZ_SHAPE_PRESETS[id].axes)).toBe(true);
    expect(Object.isFrozen(DEFAULT_TONNETZ_SHAPE_PRESETS[id].axes[0])).toBe(
      true,
    );
    expect(
      Object.isFrozen(DEFAULT_TONNETZ_SHAPE_PRESETS[id].axes[0].interval),
    ).toBe(true);
    expect(Object.isFrozen(DEFAULT_TONNETZ_SHAPE_PRESETS[id].extraEdges)).toBe(
      true,
    );
    expect(
      Object.isFrozen(DEFAULT_TONNETZ_SHAPE_PRESETS[id].extraEdges[0]),
    ).toBe(true);
  });

  test('measures the 80 px nearest-node interval for the default orthogonal shape', () => {
    const resolved = resolve(expected.orthogonal);
    const transform = buildTonnetzTransform(
      deepFreeze(space),
      deepFreeze({
        horizontalForm: resolved.horizontalForm,
        horizontalScale: 16,
        originX: 0,
        deformation: { mirrored: false, stretch: 1, shear: 0 },
      }),
      deepFreeze({
        referenceHz: space.tuning.originHz,
        referenceY: 0,
        pixelsPerOctave: 192,
      }),
    );
    expect(transform.ok).toBe(true);
    if (!transform.ok) return;
    expect(transform.value.twoVector).toEqual({ x: 656, y: -192 });
    expect(transform.value.threeVector).toEqual({ x: 1072, y: -304 });
    expect(nearestNodeDistance(transform.value)).toBeCloseTo(80, 12);
  });

  test.each([
    ['orthogonal', { two: 41, three: 67 }],
    ['triangular', { two: 118 / Math.sqrt(3), three: 193 / Math.sqrt(3) }],
    ['wicki-hayden', { two: -2 * Math.sqrt(3), three: -Math.sqrt(3) }],
    ['wicki-hayden-vertical', { two: 0, three: Math.sqrt(7) }],
    ['janko', { two: -2 * Math.sqrt(3), three: -3 * Math.sqrt(3) }],
  ] as const)('%s resolves its known horizontal form', (id, form) => {
    const result = resolve(expected[id]);
    expect(result.horizontalForm.two).toBeCloseTo(form.two, 12);
    expect(result.horizontalForm.three).toBeCloseTo(form.three, 12);
    expect(result.edges).toEqual(expectedDrawnEdges[id]);
    expect(result.nodeSize).toBe(expected[id].nodeSize);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.edges)).toBe(true);
  });

  test('keeps octaves vertical and scale widths constant across registers', () => {
    const definition = deepFreeze(
      DEFAULT_TONNETZ_SHAPE_PRESETS['wicki-hayden-vertical'],
    );
    const before = structuredClone(definition);
    const resolved = resolve(definition);
    const transform = buildTonnetzTransform(
      space,
      deepFreeze({
        horizontalForm: resolved.horizontalForm,
        horizontalScale: 1,
        originX: 0,
        deformation: DEFAULT_TONNETZ_DEFORMATION,
      }),
      deepFreeze({
        referenceHz: space.tuning.originHz,
        referenceY: 0,
        pixelsPerOctave: 12,
      }),
    );
    if (!transform.ok) throw new Error(transform.error.code);
    for (const octave of [-2, -1, 0, 1, 2]) {
      const origin = pitchToPoint(
        transform.value,
        deepFreeze({ two: octave, three: 0 }),
      );
      expect(origin.x).toBe(0);
      expect(origin.y).toBeCloseTo(-12 * octave, 12);
      const pentatonic = [
        { two: 0, three: 0 },
        { two: -3, three: 2 },
        { two: -6, three: 4 },
        { two: -1, three: 1 },
        { two: -4, three: 3 },
      ];
      const diatonic = [
        ...pentatonic,
        { two: 2, three: -1 },
        { two: -7, three: 5 },
      ];
      for (const [scale, width] of [
        [pentatonic, 4 * Math.sqrt(7)],
        [diatonic, 6 * Math.sqrt(7)],
      ] as const) {
        const xs = scale.map(
          (pitch) =>
            pitchToPoint(
              transform.value,
              deepFreeze({ ...pitch, two: pitch.two + octave }),
            ).x,
        );
        expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(width, 12);
      }
    }
    const second = pitchToPoint(
      transform.value,
      deepFreeze({ two: -3, three: 2 }),
    );
    const fifth = pitchToPoint(
      transform.value,
      deepFreeze({ two: -1, three: 1 }),
    );
    const fourth = pitchToPoint(
      transform.value,
      deepFreeze({ two: 2, three: -1 }),
    );
    expect(second.x).toBeCloseTo(2 * fifth.x, 12);
    expect(second.x).toBeGreaterThan(0);
    expect(fourth.x).toBeCloseTo(-fifth.x, 12);
    expect(Math.hypot(second.x, second.y)).toBeCloseTo(
      Math.hypot(fourth.x, fourth.y),
      12,
    );
    expect(definition).toEqual(before);
  });

  test.each([
    [SPELLED_ORTHOGONAL_SHAPE, { two: 3.5, three: 4.5 }],
    [
      SPELLED_TRIANGULAR_SHAPE,
      { two: 7 / Math.sqrt(3), three: 8 / Math.sqrt(3) },
    ],
  ] as const)(
    'resolves a spelled shape fixture to its known horizontal form',
    (shape, form) => {
      const result = resolve(shape);
      expect(result.horizontalForm.two).toBeCloseTo(form.two, 12);
      expect(result.horizontalForm.three).toBeCloseTo(form.three, 12);
    },
  );

  test.each([
    ['orthogonal', SPELLED_ORTHOGONAL_SHAPE],
    ['triangular', SPELLED_TRIANGULAR_SHAPE],
  ] as const)(
    '%s keeps the previous edge vectors after tightening the spelling',
    (id, spelledShape) => {
      const result = resolve(expected[id]);
      for (const axis of expected[id].axes)
        expect(dot(result.horizontalForm, axis.interval)).toBeCloseTo(
          axis.horizontalPosition,
          12,
        );

      const previous = buildTonnetzTransform(
        space,
        {
          horizontalForm: resolve(spelledShape).horizontalForm,
          horizontalScale: 1,
          originX: 0,
          deformation: { mirrored: false, stretch: 1, shear: 0 },
        },
        {
          referenceHz: space.tuning.originHz,
          referenceY: 0,
          pixelsPerOctave: 12,
        },
      );
      const compact = buildTonnetzTransform(
        space,
        {
          horizontalForm: result.horizontalForm,
          horizontalScale: 1,
          originX: 0,
          deformation: { mirrored: false, stretch: 1, shear: 0 },
        },
        {
          referenceHz: space.tuning.originHz,
          referenceY: 0,
          pixelsPerOctave: 12,
        },
      );
      if (!previous.ok || !compact.ok) throw new Error('transform is invalid');
      for (const [index, axis] of expected[id].axes.entries()) {
        const point = pitchToPoint(compact.value, axis.interval);
        const previousPoint = pitchToPoint(
          previous.value,
          spelledShape.axes[index]!.interval,
        );
        expect(point.x).toBeCloseTo(axis.horizontalPosition, 10);
        expect(previousPoint.x).toBeCloseTo(axis.horizontalPosition, 10);
        expect(point.y).toBeCloseTo(previousPoint.y, 10);
      }
      const previousEdges = [
        ...spelledShape.axes.map(({ interval }) => interval),
        ...spelledShape.extraEdges,
      ];
      for (const [index, edge] of expectedDrawnEdges[id].entries()) {
        const point = pitchToPoint(compact.value, edge);
        const previousPoint = pitchToPoint(
          previous.value,
          previousEdges[index]!,
        );
        expect(point.x).toBeCloseTo(previousPoint.x, 10);
        expect(point.y).toBeCloseTo(previousPoint.y, 10);
      }
    },
  );

  test.each(['orthogonal', 'triangular', 'wicki-hayden'] as const)(
    '%s edge vectors have their designed screen angles',
    (id) => {
      const resolved = resolve(expected[id]);
      const transform = buildTonnetzTransform(
        space,
        {
          horizontalForm: resolved.horizontalForm,
          horizontalScale: 1,
          originX: 0,
          deformation: { mirrored: false, stretch: 1, shear: 0 },
        },
        {
          referenceHz: space.tuning.originHz,
          referenceY: 0,
          pixelsPerOctave: 12,
        },
      );
      if (!transform.ok) throw new Error(transform.error.code);
      const vectors = resolved.edges.map((edge) =>
        pitchToPoint(transform.value, edge),
      );
      const lengths = vectors.map(({ x, y }) => Math.hypot(x, y));
      const firstTwoDot =
        vectors[0]!.x * vectors[1]!.x + vectors[0]!.y * vectors[1]!.y;
      expect(firstTwoDot / (lengths[0]! * lengths[1]!)).toBeCloseTo(
        id === 'orthogonal' ? 0 : 0.5,
        10,
      );
      if (id !== 'orthogonal') {
        expect(lengths[0]).toBeCloseTo(lengths[1]!, 10);
        expect(lengths[1]).toBeCloseTo(lengths[2]!, 10);
      }
    },
  );

  test('validates axes, edges, and node size as exact values', () => {
    expect(isTonnetzShapeAxes(deepFreeze(expected.orthogonal.axes))).toBe(true);
    expect(
      isTonnetzShapeAxes(
        deepFreeze([
          { ...expected.orthogonal.axes[0], extra: 1 },
          expected.orthogonal.axes[1],
        ]),
      ),
    ).toBe(false);
    expect(
      isTonnetzShapeAxes(
        deepFreeze([
          { interval: { two: 1, three: 0 }, horizontalPosition: 0 },
          { interval: { two: 2, three: 0 }, horizontalPosition: 1 },
        ]),
      ),
    ).toBe(false);
    expect(
      isTonnetzShapeAxes(
        deepFreeze([
          { interval: { two: 1, three: 0 }, horizontalPosition: 0 },
          expected.orthogonal.axes[1],
        ]),
      ),
    ).toBe(false);
    expect(
      isTonnetzShapeAxes(
        deepFreeze([
          { ...expected.orthogonal.axes[0], drawEdge: 'yes' },
          expected.orthogonal.axes[1],
        ]),
      ),
    ).toBe(false);
    expect(
      isTonnetzShapeAxes(
        deepFreeze([
          {
            interval: { two: Number.MAX_SAFE_INTEGER + 1, three: 0 },
            horizontalPosition: 0,
          },
          { interval: { two: 0, three: 1 }, horizontalPosition: 1 },
        ]),
      ),
    ).toBe(false);
    expect(
      isTonnetzShapeAxes(
        deepFreeze([
          { interval: { two: 1, three: 0 }, horizontalPosition: Infinity },
          { interval: { two: 0, three: 1 }, horizontalPosition: 1 },
        ]),
      ),
    ).toBe(false);
    expect(isTonnetzExtraEdges(deepFreeze([]))).toBe(true);
    expect(isTonnetzExtraEdges(deepFreeze([{ two: 0, three: 0 }]))).toBe(false);
    expect(
      isTonnetzExtraEdges(
        deepFreeze([
          { two: 1, three: 2 },
          { two: -1, three: -2 },
        ]),
      ),
    ).toBe(true);
    expect(
      isTonnetzExtraEdges(deepFreeze([{ two: 1, three: 2, extra: 0 }])),
    ).toBe(false);
    expect(isTonnetzNodeSize(1)).toBe(true);
    expect(isTonnetzNodeSize(0)).toBe(false);
    expect(isTonnetzNodeSize(-1)).toBe(false);
    expect(isTonnetzNodeSize(Infinity)).toBe(false);
  });

  test('rejects invalid, degenerate, and out of range shapes', () => {
    expect(
      resolveTonnetzShape(
        space,
        deepFreeze({
          ...expected.orthogonal,
          extra: true,
        }) as unknown as TonnetzShape,
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidShape' } });
    const degenerate: TonnetzShape = {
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
      extraEdges: [],
      nodeSize: 1,
    };
    expect(
      resolveTonnetzShape(
        space,
        deepFreeze(degenerate),
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toMatchObject({ ok: false, error: { code: 'DegenerateShape' } });
    const outOfRange: TonnetzShape = {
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
      extraEdges: [],
      nodeSize: 1,
    };
    expect(
      resolveTonnetzShape(
        space,
        deepFreeze(outOfRange),
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toMatchObject({ ok: false, error: { code: 'OutOfRange' } });
    const invalidShapes: readonly unknown[] = [
      {
        ...expected.orthogonal,
        axes: [
          {
            interval: { two: Number.MAX_SAFE_INTEGER + 1, three: 0 },
            horizontalPosition: 0,
          },
          { interval: { two: 0, three: 1 }, horizontalPosition: 1 },
        ],
      },
      {
        ...expected.orthogonal,
        axes: [
          { interval: { two: 1, three: 0 }, horizontalPosition: NaN },
          { interval: { two: 0, three: 1 }, horizontalPosition: 1 },
        ],
      },
      { ...expected.orthogonal, nodeSize: 0 },
      { ...expected.orthogonal, nodeSize: -1 },
      { ...expected.orthogonal, nodeSize: Infinity },
    ];
    for (const invalidShape of invalidShapes)
      expect(
        resolveTonnetzShape(
          space,
          deepFreeze(invalidShape) as TonnetzShape,
          DEFAULT_TONNETZ_DEFORMATION,
        ),
      ).toMatchObject({ ok: false, error: { code: 'InvalidShape' } });
  });

  test('distinguishes parallel axes and zero edges from repeated edges', () => {
    const parallelAxes: TonnetzShape = {
      ...expected.orthogonal,
      axes: [
        expected.orthogonal.axes[0],
        {
          interval: {
            two: -expected.orthogonal.axes[0].interval.two,
            three: -expected.orthogonal.axes[0].interval.three,
          },
          horizontalPosition: 1,
          drawEdge: true,
        },
      ],
    };
    expect(
      resolveTonnetzShape(
        space,
        deepFreeze(parallelAxes),
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toMatchObject({ ok: false, error: { code: 'ParallelAxes' } });
    expect(
      resolveTonnetzShape(
        space,
        deepFreeze({
          ...expected.orthogonal,
          extraEdges: [{ two: 0, three: 0 }],
        }),
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toMatchObject({ ok: false, error: { code: 'ZeroEdge' } });
    const repeatedEdges = deepFreeze({
      axes: [
        {
          interval: { two: 5, three: -3 },
          horizontalPosition: 4,
          drawEdge: true,
        },
        {
          interval: { two: 13, three: -8 },
          horizontalPosition: -3,
          drawEdge: true,
        },
      ] as const,
      extraEdges: [
        { two: -5, three: 3 },
        { two: 18, three: -11 },
        { two: -18, three: 11 },
        { two: 13, three: -8 },
      ],
      nodeSize: 0.7,
    });
    const repeatedEdgeIndices = listRepeatedTonnetzEdges(repeatedEdges);
    expect(repeatedEdgeIndices).toEqual([0, 2, 3]);
    expect(Object.isFrozen(repeatedEdgeIndices)).toBe(true);
    expect(repeatedEdges.extraEdges).toEqual([
      { two: -5, three: 3 },
      { two: 18, three: -11 },
      { two: -18, three: 11 },
      { two: 13, three: -8 },
    ]);
    expect(
      resolveTonnetzShape(space, repeatedEdges, DEFAULT_TONNETZ_DEFORMATION),
    ).toMatchObject({
      ok: true,
      value: {
        edges: [
          { two: 5, three: -3 },
          { two: 13, three: -8 },
          { two: 18, three: -11 },
        ],
      },
    });
  });

  test('resolves drawable axes before extra edges and allows an undrawn axis as an extra edge', () => {
    const firstAxisUndrawn: TonnetzShape = {
      ...expected.orthogonal,
      axes: [
        { ...expected.orthogonal.axes[0], drawEdge: false },
        expected.orthogonal.axes[1],
      ],
    };
    expect(resolve(firstAxisUndrawn).edges).toEqual([
      { two: 13, three: -8 },
      { two: 18, three: -11 },
    ]);

    const noEdges: TonnetzShape = {
      ...firstAxisUndrawn,
      axes: [
        { ...firstAxisUndrawn.axes[0], drawEdge: false },
        { ...firstAxisUndrawn.axes[1], drawEdge: false },
      ],
      extraEdges: [],
    };
    expect(resolve(noEdges).edges).toEqual([]);

    const sameAsDrawnSecondAxis = deepFreeze({
      ...expected.orthogonal,
      extraEdges: [{ two: 13, three: -8 }],
    });
    expect(listRepeatedTonnetzEdges(sameAsDrawnSecondAxis)).toEqual([0]);
    expect(resolve(sameAsDrawnSecondAxis).edges).toEqual([
      { two: 5, three: -3 },
      { two: 13, three: -8 },
    ]);

    const undrawnAxisRepeated = deepFreeze({
      ...expected.orthogonal,
      axes: [
        expected.orthogonal.axes[0],
        { ...expected.orthogonal.axes[1], drawEdge: false },
      ] as const,
      extraEdges: [{ two: 13, three: -8 }],
    });
    expect(listRepeatedTonnetzEdges(undrawnAxisRepeated)).toEqual([]);
    expect(resolve(undrawnAxisRepeated).edges).toEqual([
      { two: 5, three: -3 },
      { two: 13, three: -8 },
    ]);

    const undrawnAxisAsExtra = deepFreeze({
      ...firstAxisUndrawn,
      extraEdges: [firstAxisUndrawn.axes[0].interval],
    });
    expect(
      resolveTonnetzShape(
        space,
        undrawnAxisAsExtra,
        DEFAULT_TONNETZ_DEFORMATION,
      ),
    ).toMatchObject({
      ok: true,
      value: {
        edges: [
          { two: 13, three: -8 },
          { two: 5, three: -3 },
        ],
      },
    });
  });

  test('compares Tonnetz edges independent of sign and orientation', () => {
    expect(
      sameTonnetzEdge(
        deepFreeze({ two: 1, three: 2 }),
        deepFreeze({ two: -1, three: -2 }),
      ),
    ).toBe(true);
    expect(
      sameTonnetzEdge(
        deepFreeze({ two: 1, three: 2 }),
        deepFreeze({ two: 1, three: 2 }),
      ),
    ).toBe(true);
    expect(
      sameTonnetzEdge(
        deepFreeze({ two: 1, three: 2 }),
        deepFreeze({ two: 2, three: 1 }),
      ),
    ).toBe(false);
  });

  test('resolves the same definition in 19-EDO and generator-ratio tunings', () => {
    const edo19: MusicalSpace = {
      tuning: {
        kind: 'equal-step',
        originHz: 440,
        periodRatio: { numerator: 2, denominator: 1 },
        stepsPerPeriod: 19,
        generatorSteps: [19, 30],
      },
    };
    const just: MusicalSpace = {
      tuning: {
        kind: 'generator-ratios',
        originHz: 440,
        generators: [
          { numerator: 2, denominator: 1 },
          { numerator: 3, denominator: 1 },
        ],
      },
    };
    const reference = resolve(expected.orthogonal);
    for (const otherSpace of [edo19, just]) {
      const result = resolve(expected.orthogonal, otherSpace);
      expect(result.horizontalForm).toEqual(reference.horizontalForm);
      expect(result.edges).toEqual(expectedDrawnEdges.orthogonal);
    }
  });

  test('does not change the frozen input', () => {
    const input = deepFreeze(expected.orthogonal);
    expect(
      resolveTonnetzShape(space, input, DEFAULT_TONNETZ_DEFORMATION),
    ).toMatchObject({ ok: true });
    expect(input).toEqual(expected.orthogonal);
  });
});
