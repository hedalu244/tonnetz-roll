import {
  resolveTonnetzShape,
  type ResolvedTonnetzShape,
  type TonnetzShape,
} from '../../src/core/geometry';
import {
  createDefaultSpace,
  DEFAULT_TONNETZ_DEFORMATION,
  DEFAULT_TONNETZ_SHAPE,
} from '../../src/composition/defaults';

export const DEGENERATE_TONNETZ_DEFORMATION = Object.freeze({
  ...DEFAULT_TONNETZ_DEFORMATION,
  stretch: 1e-12,
});

export const SPELLED_ORTHOGONAL_HORIZONTAL_FORM = Object.freeze({
  two: 3.5,
  three: 4.5,
});

export function defaultResolvedTonnetzShape(): ResolvedTonnetzShape {
  const resolved = resolveTonnetzShape(
    createDefaultSpace(),
    DEFAULT_TONNETZ_SHAPE,
    DEFAULT_TONNETZ_DEFORMATION,
  );
  if (!resolved.ok) throw new Error(resolved.error.code);
  return resolved.value;
}

export function stretchedResolvedTonnetzShape(
  stretch: number,
): ResolvedTonnetzShape {
  const resolved = resolveTonnetzShape(
    createDefaultSpace(),
    DEFAULT_TONNETZ_SHAPE,
    { ...DEFAULT_TONNETZ_DEFORMATION, stretch },
  );
  if (!resolved.ok) throw new Error(resolved.error.code);
  return resolved.value;
}

export const SPELLED_ORTHOGONAL_SHAPE: TonnetzShape = Object.freeze({
  axes: Object.freeze([
    Object.freeze({
      interval: Object.freeze({ two: 5, three: -3 }),
      horizontalPosition: 4,
      drawEdge: true,
    }),
    Object.freeze({
      interval: Object.freeze({ two: -6, three: 4 }),
      horizontalPosition: -3,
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
      horizontalPosition: 1 / Math.sqrt(3),
      drawEdge: true,
    }),
    Object.freeze({
      interval: Object.freeze({ two: -6, three: 4 }),
      horizontalPosition: -10 / Math.sqrt(3),
      drawEdge: true,
    }),
  ] as const),
  extraEdges: Object.freeze([Object.freeze({ two: 5, three: -3 })]),
  nodeSize: 0.7,
});
