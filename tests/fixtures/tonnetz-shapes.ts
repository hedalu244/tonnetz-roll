import type { TonnetzShape } from '../../src/core/geometry';

export const SPELLED_ORTHOGONAL_SHAPE: TonnetzShape = Object.freeze({
  axes: Object.freeze([
    Object.freeze({
      interval: Object.freeze({ two: 5, three: -3 }),
      horizontalLength: 4,
      drawEdge: true,
    }),
    Object.freeze({
      interval: Object.freeze({ two: -6, three: 4 }),
      horizontalLength: -3,
      drawEdge: true,
    }),
  ] as const),
  extraEdges: Object.freeze([Object.freeze({ two: -1, three: 1 })]),
  nodeSize: 0.7,
});

export const SPELLED_TRIANGULAR_SHAPE: TonnetzShape = Object.freeze({
  axes: Object.freeze([
    Object.freeze({
      interval: Object.freeze({ two: -1, three: 1 }),
      horizontalLength: 1 / Math.sqrt(3),
      drawEdge: true,
    }),
    Object.freeze({
      interval: Object.freeze({ two: -6, three: 4 }),
      horizontalLength: -10 / Math.sqrt(3),
      drawEdge: true,
    }),
  ] as const),
  extraEdges: Object.freeze([Object.freeze({ two: 5, three: -3 })]),
  nodeSize: 0.7,
});
