import { resolveTonnetzShape } from '../../core/geometry';
import type {
  TonnetzShapeError,
  TonnetzDeformation,
} from '../../core/geometry';
import type { MusicalSpace } from '../../core/model';
import { TONNETZ_SHAPE_MAX_EXTRA_EDGES } from './config';
import type { TonnetzShape } from './config';

export type TonnetzShapeIssue = TonnetzShapeError['code'] | 'TooManyEdges';

export function inspectTonnetzShape(
  space: MusicalSpace,
  shape: TonnetzShape,
  deformation: TonnetzDeformation,
): TonnetzShapeIssue | null {
  const resolved = resolveTonnetzShape(space, shape, deformation);
  if (!resolved.ok) return resolved.error.code;
  return shape.extraEdges.length > TONNETZ_SHAPE_MAX_EXTRA_EDGES
    ? 'TooManyEdges'
    : null;
}
