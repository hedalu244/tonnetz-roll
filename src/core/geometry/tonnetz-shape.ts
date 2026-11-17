import { err, ok } from '../model';
import type { LatticeCoord, MusicalSpace, Result } from '../model';
import { buildTonnetzTransform } from './geometry';
import type {
  TonnetzPreset,
  TonnetzShape,
  TonnetzShapeError,
  TonnetzShapePreferences,
} from './types';

type PresetDefinition = Readonly<{
  first: LatticeCoord;
  second: LatticeCoord;
  triangular: boolean;
  third: readonly [number, number];
}>;

const PRESETS: Readonly<Record<TonnetzPreset, PresetDefinition>> = {
  orthogonal: {
    first: { u: 1, v: 0 },
    second: { u: 0, v: 1 },
    triangular: false,
    third: [1, 1],
  },
  triangular: {
    first: { u: 1, v: 1 },
    second: { u: 0, v: 1 },
    triangular: true,
    third: [1, -1],
  },
  'wicki-hayden': {
    first: { u: 2, v: -1 },
    second: { u: 5, v: -2 },
    triangular: true,
    third: [-1, 1],
  },
  janko: {
    first: { u: 2, v: -1 },
    second: { u: -1, v: 1 },
    triangular: true,
    third: [-1, 1],
  },
};

function unitStep(a: bigint, b: bigint): readonly [bigint, bigint] | null {
  let remainder = a;
  let nextRemainder = b;
  let u = 1n;
  let nextU = 0n;
  let v = 0n;
  let nextV = 1n;
  while (nextRemainder !== 0n) {
    const quotient = remainder / nextRemainder;
    [remainder, nextRemainder] = [
      nextRemainder,
      remainder - quotient * nextRemainder,
    ];
    [u, nextU] = [nextU, u - quotient * nextU];
    [v, nextV] = [nextV, v - quotient * nextV];
  }
  if (remainder === -1n) return [-u, -v];
  return remainder === 1n ? [u, v] : null;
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
  if (
    tuning.kind !== 'equal-step' ||
    tuning.stepsPerPeriod !== 12 ||
    !Number.isSafeInteger(tuning.periodRatio.denominator) ||
    tuning.periodRatio.denominator <= 0 ||
    tuning.periodRatio.numerator !== 2 * tuning.periodRatio.denominator ||
    !tuning.generatorSteps.every(Number.isSafeInteger)
  )
    return err(
      Object.freeze({
        code: 'UnsupportedSpace',
        message: 'トネッツ図の形は全半音に届く12平均律で使えます。',
      }),
    );
  const [a, b] = tuning.generatorSteps;
  const unit = unitStep(BigInt(a), BigInt(b));
  if (unit === null)
    return err(
      Object.freeze({
        code: 'UnsupportedSpace',
        message: 'この基底は全半音に届きません。',
      }),
    );
  const definition = PRESETS[preferences.preset];
  const mapCoord = (coord: LatticeCoord): LatticeCoord => {
    const step = BigInt(3 * coord.u + 4 * coord.v);
    const period = BigInt(coord.u + coord.v);
    return Object.freeze({
      u: Number(step * unit[0] + period * BigInt(b)),
      v: Number(step * unit[1] - period * BigInt(a)),
    });
  };
  const first = mapCoord(definition.first);
  const second = mapCoord(definition.second);
  const [thirdFirst, thirdSecond] = definition.third;
  const third = Object.freeze({
    u: thirdFirst * first.u + thirdSecond * second.u,
    v: thirdFirst * first.v + thirdSecond * second.v,
  });
  const edges = Object.freeze([first, second, third] as const);
  if (
    edges.some(
      ({ u, v }) => !Number.isSafeInteger(u) || !Number.isSafeInteger(v),
    )
  )
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: '形の格子ベクトルが整数の範囲を超えました。',
      }),
    );

  const p1 = 3 * definition.first.u + 4 * definition.first.v;
  const p2 = 3 * definition.second.u + 4 * definition.second.v;
  const planeX = definition.triangular ? 0.5 : 0;
  const planeY = definition.triangular ? Math.sqrt(3) / 2 : 1;
  const gradientY = (p2 - p1 * planeX) / planeY;
  const x1 = gradientY;
  const x2 = gradientY * planeX - p1 * planeY;
  // 基底の大きい整数でも、行列式の桁落ちで射影を退化させない。
  const determinant = Number(
    BigInt(first.u) * BigInt(second.v) - BigInt(first.v) * BigInt(second.u),
  );
  const sign = preferences.mirrored ? -1 : 1;
  const horizontalForm = Object.freeze([
    sign *
      ((x1 * second.v - x2 * first.v) / determinant + preferences.shear * a),
    sign *
      ((x2 * first.u - x1 * second.u) / determinant + preferences.shear * b),
  ] as const);
  const edgeSteps = [p1, p2, thirdFirst * p1 + thirdSecond * p2];
  const edgeXs = [x1, x2, thirdFirst * x1 + thirdSecond * x2];
  const shortestEdge = Math.min(
    ...edgeSteps.map((step, index) =>
      Math.hypot(edgeXs[index]! + preferences.shear * step, step),
    ),
  );
  if (!horizontalForm.every(Number.isFinite) || !Number.isFinite(shortestEdge))
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: '形の座標が有限の範囲を超えました。',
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
      sizeScale: Math.min(1, shortestEdge / 5),
    }),
  );
}
