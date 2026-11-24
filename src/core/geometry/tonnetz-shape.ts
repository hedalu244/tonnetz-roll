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

export function isTonnetzShapeAxes(
  value: unknown,
): value is TonnetzShape['axes'] {
  if (!Array.isArray(value) || value.length !== 2) return false;
  const validAxis = (axis: unknown): axis is TonnetzShape['axes'][number] =>
    typeof axis === 'object' &&
    axis !== null &&
    hasExactKeys(axis, ['interval', 'horizontalLength']) &&
    isMonzo(Reflect.get(axis, 'interval')) &&
    typeof Reflect.get(axis, 'horizontalLength') === 'number' &&
    Number.isFinite(Reflect.get(axis, 'horizontalLength'));
  if (!validAxis(value[0]) || !validAxis(value[1])) return false;
  const first = value[0].interval;
  const second = value[1].interval;
  return (
    BigInt(first.two) * BigInt(second.three) -
      BigInt(first.three) * BigInt(second.two) !==
    0n
  );
}

export function isTonnetzShapeEdges(
  value: unknown,
): value is TonnetzShape['edges'] {
  if (!Array.isArray(value)) return false;
  const seen = new Set<string>();
  for (const edge of value) {
    if (!isMonzo(edge) || (edge.two === 0 && edge.three === 0)) return false;
    const sign = edge.two < 0 || (edge.two === 0 && edge.three < 0) ? -1 : 1;
    const key = `${sign * edge.two},${sign * edge.three}`;
    if (seen.has(key)) return false;
    seen.add(key);
  }
  return true;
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

export function resolveTonnetzShape(
  space: MusicalSpace,
  shape: TonnetzShape,
): Result<ResolvedTonnetzShape, TonnetzShapeError> {
  if (
    typeof shape !== 'object' ||
    shape === null ||
    !hasExactKeys(shape, ['axes', 'edges', 'nodeSize']) ||
    !isTonnetzShapeAxes(Reflect.get(shape, 'axes')) ||
    !isTonnetzShapeEdges(Reflect.get(shape, 'edges')) ||
    !isTonnetzNodeSize(Reflect.get(shape, 'nodeSize'))
  )
    return shapeError('InvalidShape', 'トネッツ図の形の設定が不正です。');

  const [first, second] = shape.axes;
  const determinant = Number(
    BigInt(first.interval.two) * BigInt(second.interval.three) -
      BigInt(first.interval.three) * BigInt(second.interval.two),
  );
  const horizontalForm: MonzoForm = Object.freeze({
    two:
      (first.horizontalLength * second.interval.three -
        first.interval.three * second.horizontalLength) /
      determinant,
    three:
      (first.interval.two * second.horizontalLength -
        first.horizontalLength * second.interval.two) /
      determinant,
  });
  if (
    !Number.isFinite(horizontalForm.two) ||
    !Number.isFinite(horizontalForm.three)
  )
    return shapeError('OutOfRange', '形の座標が有限の範囲を超えました。');

  const transform = buildTonnetzTransform(
    space,
    {
      horizontalForm,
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
      edges: Object.freeze(
        shape.edges.map((edge) => Object.freeze({ ...edge })),
      ),
      nodeSize: shape.nodeSize,
    }),
  );
}
