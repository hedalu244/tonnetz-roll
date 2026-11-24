import { err, ok } from '../model';
import { inspectPitchSpace } from '../pitch';
import type {
  MonzoForm,
  MusicalSpace,
  PythagoreanMonzo,
  Result,
} from '../model';
import { buildTonnetzTransform } from './geometry';
import type {
  TonnetzPreset,
  TonnetzShape,
  TonnetzShapeError,
  TonnetzShapePreferences,
} from './types';

type PresetDefinition = Readonly<{
  first: PythagoreanMonzo;
  second: PythagoreanMonzo;
  triangular: boolean;
  third: readonly [number, number];
}>;

const PRESETS: Readonly<Record<TonnetzPreset, PresetDefinition>> = {
  orthogonal: {
    first: { two: 5, three: -3 },
    second: { two: -6, three: 4 },
    triangular: false,
    third: [1, 1],
  },
  triangular: {
    first: { two: -1, three: 1 },
    second: { two: -6, three: 4 },
    triangular: true,
    third: [1, -1],
  },
  'wicki-hayden': {
    first: { two: -3, three: 2 },
    second: { two: -1, three: 1 },
    triangular: true,
    third: [-1, 1],
  },
  janko: {
    first: { two: -3, three: 2 },
    second: { two: 8, three: -5 },
    triangular: true,
    third: [-1, 1],
  },
};

function shortestLatticeVectorLength(
  first: Readonly<{ x: number; y: number }>,
  second: Readonly<{ x: number; y: number }>,
): number | null {
  let u = first;
  let v = second;
  while (true) {
    let uLengthSquared = u.x * u.x + u.y * u.y;
    const vLengthSquared = v.x * v.x + v.y * v.y;
    if (
      !Number.isFinite(uLengthSquared) ||
      !Number.isFinite(vLengthSquared) ||
      uLengthSquared === 0 ||
      vLengthSquared === 0
    ) {
      return null;
    }
    if (vLengthSquared < uLengthSquared) {
      [u, v] = [v, u];
      uLengthSquared = vLengthSquared;
    }
    const quotient = Math.round((u.x * v.x + u.y * v.y) / uLengthSquared);
    const reduced = {
      x: v.x - quotient * u.x,
      y: v.y - quotient * u.y,
    };
    const reducedLengthSquared = reduced.x * reduced.x + reduced.y * reduced.y;
    if (!Number.isFinite(reducedLengthSquared) || reducedLengthSquared === 0) {
      return null;
    }
    if (reducedLengthSquared >= uLengthSquared) {
      return Math.sqrt(uLengthSquared);
    }
    v = reduced;
  }
}

export function buildTonnetzShape(
  space: MusicalSpace,
  preferences: TonnetzShapePreferences,
): Result<TonnetzShape, TonnetzShapeError> {
  if (
    !Object.hasOwn(PRESETS, preferences.preset) ||
    !Number.isFinite(preferences.shear) ||
    typeof preferences.mirrored !== 'boolean'
  )
    return err(
      Object.freeze({
        code: 'InvalidShape',
        message: 'トネッツ図の形の設定が不正です。',
      }),
    );
  const tuning = space.tuning;
  const capabilities = inspectPitchSpace(space);
  if (
    tuning.kind !== 'equal-step' ||
    tuning.stepsPerPeriod !== 12 ||
    tuning.periodRatio.numerator !== 2 * tuning.periodRatio.denominator ||
    !capabilities.ok ||
    !capabilities.value.coversAllIntegerSteps
  )
    return err(
      Object.freeze({
        code: 'UnsupportedSpace',
        message: 'トネッツ図の形は全半音に届く12平均律で使えます。',
      }),
    );
  const [a, b] = tuning.generatorSteps;
  const definition = PRESETS[preferences.preset];
  const first = Object.freeze({ ...definition.first });
  const second = Object.freeze({ ...definition.second });
  const [thirdFirst, thirdSecond] = definition.third;
  const third = Object.freeze({
    two: thirdFirst * first.two + thirdSecond * second.two,
    three: thirdFirst * first.three + thirdSecond * second.three,
  });
  const edges = Object.freeze([first, second, third] as const);
  if (
    edges.some(
      ({ two, three }) =>
        !Number.isSafeInteger(two) || !Number.isSafeInteger(three),
    )
  )
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: '形の格子ベクトルが整数の範囲を超えました。',
      }),
    );

  const p1 = a * definition.first.two + b * definition.first.three;
  const p2 = a * definition.second.two + b * definition.second.three;
  const planeX = definition.triangular ? 0.5 : 0;
  const planeY = definition.triangular ? Math.sqrt(3) / 2 : 1;
  const gradientY = (p2 - p1 * planeX) / planeY;
  const x1 = gradientY;
  const x2 = gradientY * planeX - p1 * planeY;
  // 基底の大きい整数でも、行列式の桁落ちで射影を退化させない。
  const determinant = Number(
    BigInt(first.two) * BigInt(second.three) -
      BigInt(first.three) * BigInt(second.two),
  );
  const sign = preferences.mirrored ? -1 : 1;
  const horizontalForm: MonzoForm = Object.freeze({
    two:
      sign *
      ((x1 * second.three - x2 * first.three) / determinant +
        preferences.shear * a),
    three:
      sign *
      ((x2 * first.two - x1 * second.two) / determinant +
        preferences.shear * b),
  });
  if (
    !Number.isFinite(horizontalForm.two) ||
    !Number.isFinite(horizontalForm.three)
  )
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: '形の座標が有限の範囲を超えました。',
      }),
    );
  const closestNode = shortestLatticeVectorLength(
    { x: horizontalForm.two, y: a },
    { x: horizontalForm.three, y: b },
  );
  if (closestNode === null || !Number.isFinite(closestNode))
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: '最も近いノード間の距離を有限な精度で計算できません。',
      }),
    );
  const transform = buildTonnetzTransform(
    space,
    { horizontalForm, horizontalScale: 1, originX: 0 },
    { referenceHz: tuning.originHz, referenceY: 0, pixelsPerOctave: 12 },
  );
  if (!transform.ok)
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: '形の変換を有限な精度で計算できません。',
      }),
    );
  return ok(
    Object.freeze({
      horizontalForm,
      edges,
      sizeScale: Math.min(1, closestNode / 5),
    }),
  );
}
