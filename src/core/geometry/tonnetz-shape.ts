import { err, ok } from '../model';
import type {
  MonzoForm,
  MusicalSpace,
  PythagoreanMonzo,
  Result,
} from '../model';
import { buildTonnetzTransform } from './geometry';
import type {
  ResolvedTonnetzShape,
  TonnetzDeformation,
  TonnetzShape,
  TonnetzShapeError,
} from './types';

function hasExactKeys(value: object, keys: readonly string[]): boolean {
  const ownKeys = Reflect.ownKeys(value);
  return (
    ownKeys.length === keys.length &&
    ownKeys.every((key) => typeof key === 'string' && keys.includes(key))
  );
}

function isMonzo(value: unknown): value is PythagoreanMonzo {
  return (
    typeof value === 'object' &&
    value !== null &&
    hasExactKeys(value, ['two', 'three']) &&
    Number.isSafeInteger(Reflect.get(value, 'two')) &&
    Number.isSafeInteger(Reflect.get(value, 'three'))
  );
}

function normalizedTonnetzEdgeKey(edge: PythagoreanMonzo): string {
  const sign = edge.two < 0 || (edge.two === 0 && edge.three < 0) ? -1 : 1;
  return `${sign * edge.two},${sign * edge.three}`;
}

function axesDeterminant(axes: TonnetzShape['axes']): bigint {
  const [first, second] = axes;
  return (
    BigInt(first.interval.two) * BigInt(second.interval.three) -
    BigInt(first.interval.three) * BigInt(second.interval.two)
  );
}

export function sameTonnetzEdge(
  a: PythagoreanMonzo,
  b: PythagoreanMonzo,
): boolean {
  return normalizedTonnetzEdgeKey(a) === normalizedTonnetzEdgeKey(b);
}

type AxesCheck =
  | Readonly<{ value: TonnetzShape['axes'] }>
  | Readonly<{
      code: 'InvalidShape' | 'ParallelAxes';
      message: string;
    }>;

type EdgesCheck =
  | Readonly<{ value: TonnetzShape['extraEdges'] }>
  | Readonly<{
      code: 'InvalidShape' | 'ZeroEdge';
      message: string;
    }>;

function inspectAxes(value: unknown): AxesCheck {
  if (!Array.isArray(value) || value.length !== 2)
    return {
      code: 'InvalidShape',
      message: 'トネッツ図の形の設定が不正です。',
    };
  const firstAxis: unknown = value[0];
  const secondAxis: unknown = value[1];
  const validAxis = (axis: unknown): axis is TonnetzShape['axes'][number] =>
    typeof axis === 'object' &&
    axis !== null &&
    hasExactKeys(axis, ['interval', 'horizontalPosition', 'drawEdge']) &&
    isMonzo(Reflect.get(axis, 'interval')) &&
    typeof Reflect.get(axis, 'horizontalPosition') === 'number' &&
    Number.isFinite(Reflect.get(axis, 'horizontalPosition')) &&
    typeof Reflect.get(axis, 'drawEdge') === 'boolean';
  if (!validAxis(firstAxis) || !validAxis(secondAxis))
    return {
      code: 'InvalidShape',
      message: 'トネッツ図の形の設定が不正です。',
    };
  const axes: TonnetzShape['axes'] = [firstAxis, secondAxis];
  return axesDeterminant(axes) === 0n
    ? { code: 'ParallelAxes', message: '2つの軸の音程が平行です。' }
    : { value: axes };
}

function inspectEdgeSequence(value: unknown): EdgesCheck {
  if (!Array.isArray(value))
    return {
      code: 'InvalidShape',
      message: 'トネッツ図の形の設定が不正です。',
    };
  for (const edge of value) {
    if (!isMonzo(edge))
      return {
        code: 'InvalidShape',
        message: 'トネッツ図の形の設定が不正です。',
      };
    if (edge.two === 0 && edge.three === 0)
      return { code: 'ZeroEdge', message: '零の音程は辺にできません。' };
  }
  return { value };
}

function collectTonnetzEdges(
  axes: TonnetzShape['axes'],
  extraEdges: TonnetzShape['extraEdges'],
): Readonly<{
  edges: readonly PythagoreanMonzo[];
  repeatedExtraEdges: readonly number[];
}> {
  const seen: PythagoreanMonzo[] = [];
  const edges: PythagoreanMonzo[] = [];
  const repeatedExtraEdges: number[] = [];
  for (const axis of axes) {
    if (!axis.drawEdge) continue;
    if (seen.some((edge) => sameTonnetzEdge(edge, axis.interval))) continue;
    const edge = Object.freeze({ ...axis.interval });
    seen.push(edge);
    edges.push(edge);
  }
  for (const [index, extraEdge] of extraEdges.entries()) {
    if (seen.some((edge) => sameTonnetzEdge(edge, extraEdge))) {
      repeatedExtraEdges.push(index);
      continue;
    }
    const edge = Object.freeze({ ...extraEdge });
    seen.push(edge);
    edges.push(edge);
  }
  return Object.freeze({
    edges: Object.freeze(edges),
    repeatedExtraEdges: Object.freeze(repeatedExtraEdges),
  });
}

export function listRepeatedTonnetzEdges(
  shape: TonnetzShape,
): readonly number[] {
  return collectTonnetzEdges(shape.axes, shape.extraEdges).repeatedExtraEdges;
}

export function isTonnetzShapeAxes(
  value: unknown,
): value is TonnetzShape['axes'] {
  return 'value' in inspectAxes(value);
}

export function isTonnetzExtraEdges(
  value: unknown,
): value is TonnetzShape['extraEdges'] {
  return 'value' in inspectEdgeSequence(value);
}

export function isTonnetzNodeSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function shapeError(
  code: TonnetzShapeError['code'],
  message: string,
): Result<ResolvedTonnetzShape, TonnetzShapeError> {
  return err(Object.freeze({ code, message }));
}

export function solveTonnetzHorizontalForm(
  axes: TonnetzShape['axes'],
): MonzoForm | null {
  const determinant = axesDeterminant(axes);
  if (determinant === 0n) return null;
  const [first, second] = axes;
  const determinantNumber = Number(determinant);
  const horizontalForm: MonzoForm = {
    two:
      (first.horizontalPosition * second.interval.three -
        first.interval.three * second.horizontalPosition) /
      determinantNumber,
    three:
      (first.interval.two * second.horizontalPosition -
        first.horizontalPosition * second.interval.two) /
      determinantNumber,
  };
  if (
    !Number.isFinite(horizontalForm.two) ||
    !Number.isFinite(horizontalForm.three)
  )
    return null;
  return Object.freeze(horizontalForm);
}

export function resolveTonnetzShape(
  space: MusicalSpace,
  shape: TonnetzShape,
  deformation: TonnetzDeformation,
): Result<ResolvedTonnetzShape, TonnetzShapeError> {
  if (
    typeof shape !== 'object' ||
    shape === null ||
    !hasExactKeys(shape, ['axes', 'extraEdges', 'nodeSize'])
  )
    return shapeError('InvalidShape', 'トネッツ図の形の設定が不正です。');

  const axesCheck = inspectAxes(Reflect.get(shape, 'axes'));
  if (!('value' in axesCheck))
    return shapeError(axesCheck.code, axesCheck.message);
  const extraEdgesCheck = inspectEdgeSequence(Reflect.get(shape, 'extraEdges'));
  if (!('value' in extraEdgesCheck))
    return shapeError(extraEdgesCheck.code, extraEdgesCheck.message);
  const { edges } = collectTonnetzEdges(axesCheck.value, extraEdgesCheck.value);
  const nodeSize = Reflect.get(shape, 'nodeSize');
  if (!isTonnetzNodeSize(nodeSize))
    return shapeError('InvalidShape', 'トネッツ図の形の設定が不正です。');

  const horizontalForm = solveTonnetzHorizontalForm(axesCheck.value);
  if (horizontalForm === null)
    return shapeError('OutOfRange', '形の座標が有限の範囲を超えました。');

  const transform = buildTonnetzTransform(
    space,
    {
      horizontalForm,
      horizontalScale: 1,
      originX: 0,
      deformation,
    },
    {
      referenceHz: space.tuning.originHz,
      referenceY: 0,
      pixelsPerOctave: 12,
    },
  );
  if (!transform.ok)
    return shapeError(
      transform.error.code === 'DegenerateTransform'
        ? 'DegenerateShape'
        : 'OutOfRange',
      transform.error.code === 'DegenerateTransform'
        ? '音高の周期が横方向に重なる形は使えません。'
        : '形の変換を有限な精度で計算できません。',
    );

  return ok(
    Object.freeze({
      horizontalForm,
      deformation: Object.freeze({ ...deformation }),
      edges,
      nodeSize,
    }),
  );
}
