import {
  err,
  makeDuration,
  makeTick,
  ok,
  type LatticeCoord,
  type MusicalSpace,
  type RepresentativeProjection,
  type Result,
  type Tick,
  type TickDuration,
} from '../model';
import { generatorLog2s } from '../pitch';
import type {
  DurationPolicy,
  GeometryError,
  InputError,
  PitchAxis,
  Point,
  SnapPolicy,
  TimeAxis,
  TonnetzLayout,
  TonnetzTransform,
} from './types';

export const MIN_TRANSFORM_CONDITION = 1e-9;

function geometryError(
  code: GeometryError['code'],
  message: string,
): GeometryError {
  return Object.freeze({ code, message });
}

function inputError(code: InputError['code'], message: string): InputError {
  return Object.freeze({ code, message });
}

function isValidAxis(axis: PitchAxis): boolean {
  return (
    Number.isFinite(axis.referenceHz) &&
    axis.referenceHz > 0 &&
    Number.isFinite(axis.referenceY) &&
    Number.isFinite(axis.pixelsPerOctave) &&
    axis.pixelsPerOctave > 0
  );
}

function isValidLayout(layout: TonnetzLayout): boolean {
  return (
    Number.isFinite(layout.horizontalForm[0]) &&
    Number.isFinite(layout.horizontalForm[1]) &&
    Number.isFinite(layout.horizontalScale) &&
    layout.horizontalScale > 0 &&
    Number.isFinite(layout.originX)
  );
}

function conditionDeterminant(u: Point, v: Point): number | null {
  const uLength = Math.hypot(u.x, u.y);
  const vLength = Math.hypot(v.x, v.y);
  if (
    !Number.isFinite(uLength) ||
    !Number.isFinite(vLength) ||
    uLength === 0 ||
    vLength === 0
  ) {
    return null;
  }
  const uX = u.x / uLength;
  const uY = u.y / uLength;
  const vX = v.x / vLength;
  const vY = v.y / vLength;
  return uX * vY - uY * vX;
}

function boundedTick(value: number, fallback: Tick): Tick {
  if (Number.isNaN(value)) return fallback;
  if (value <= 0) return 0 as Tick;
  if (value >= Number.MAX_SAFE_INTEGER) return Number.MAX_SAFE_INTEGER as Tick;
  const tick = makeTick(value);
  return tick.ok ? tick.value : fallback;
}

export function log2HzToY(axis: PitchAxis, log2Hz: number): number {
  return (
    axis.referenceY -
    axis.pixelsPerOctave * (log2Hz - Math.log2(axis.referenceHz))
  );
}

export function yToLog2Hz(axis: PitchAxis, y: number): number {
  return (
    Math.log2(axis.referenceHz) + (axis.referenceY - y) / axis.pixelsPerOctave
  );
}

export function buildTonnetzTransform(
  space: MusicalSpace,
  layout: TonnetzLayout,
  axis: PitchAxis,
): Result<TonnetzTransform, GeometryError> {
  if (!isValidAxis(axis)) {
    return err(
      geometryError(
        'InvalidAxis',
        '音高軸の基準周波数と倍率は有限の正数である必要があります。',
      ),
    );
  }
  if (!isValidLayout(layout)) {
    return err(
      geometryError(
        'InvalidLayout',
        'トネッツ配置の射影、横倍率、原点は有限値である必要があります。',
      ),
    );
  }

  const generatorLogs = generatorLog2s(space);
  if (!generatorLogs.ok) {
    return err(
      geometryError(
        'InvalidLayout',
        '音律の生成元から有限な対数音高を計算できません。',
      ),
    );
  }

  const originLog2Hz = Math.log2(space.tuning.originHz);
  const horizontalForm = Object.freeze([
    layout.horizontalForm[0] * layout.horizontalScale,
    layout.horizontalForm[1] * layout.horizontalScale,
  ] as const);
  const projection: RepresentativeProjection = Object.freeze({
    basisId: space.basis.id,
    horizontalForm,
  });
  const uVector = Object.freeze({
    x: horizontalForm[0],
    y: -axis.pixelsPerOctave * generatorLogs.value[0],
  });
  const vVector = Object.freeze({
    x: horizontalForm[1],
    y: -axis.pixelsPerOctave * generatorLogs.value[1],
  });
  if (
    !Number.isFinite(originLog2Hz) ||
    !Number.isFinite(uVector.x) ||
    !Number.isFinite(uVector.y) ||
    !Number.isFinite(vVector.x) ||
    !Number.isFinite(vVector.y)
  ) {
    return err(
      geometryError('InvalidLayout', '変換の画面座標が有限値ではありません。'),
    );
  }

  const normalizedDeterminant = conditionDeterminant(uVector, vVector);
  if (
    normalizedDeterminant === null ||
    Math.abs(normalizedDeterminant) < MIN_TRANSFORM_CONDITION
  ) {
    return err(
      geometryError(
        'DegenerateTransform',
        '音楽座標と画面座標の変換が数値的に退化しています。',
      ),
    );
  }

  const uLength = Math.hypot(uVector.x, uVector.y);
  const vLength = Math.hypot(vVector.x, vVector.y);
  const normalizedUX = uVector.x / uLength;
  const normalizedUY = uVector.y / uLength;
  const normalizedVX = vVector.x / vLength;
  const normalizedVY = vVector.y / vLength;
  const inverseDenominatorU = normalizedDeterminant * uLength;
  const inverseDenominatorV = normalizedDeterminant * vLength;
  const inverseMatrix = Object.freeze([
    normalizedVY / inverseDenominatorU,
    -normalizedVX / inverseDenominatorU,
    -normalizedUY / inverseDenominatorV,
    normalizedUX / inverseDenominatorV,
  ] as const);
  if (!inverseMatrix.every(Number.isFinite)) {
    return err(
      geometryError(
        'DegenerateTransform',
        '変換の逆行列を有限な精度で計算できません。',
      ),
    );
  }

  const pitchAxis = Object.freeze({ ...axis });
  const origin = Object.freeze({
    x: layout.originX,
    y: log2HzToY(axis, originLog2Hz),
  });
  if (!Number.isFinite(origin.y)) {
    return err(
      geometryError(
        'InvalidAxis',
        '基準音高の画面座標が有限値ではありません。',
      ),
    );
  }

  return ok(
    Object.freeze({
      basisId: space.basis.id,
      origin,
      uVector,
      vVector,
      inverseMatrix,
      projection,
      pitchAxis,
      originLog2Hz,
      generatorLog2s: Object.freeze([
        generatorLogs.value[0],
        generatorLogs.value[1],
      ] as const),
    }),
  );
}

export function coordToPoint(
  transform: TonnetzTransform,
  coord: LatticeCoord,
): Point {
  const log2Hz =
    transform.originLog2Hz +
    coord.u * transform.generatorLog2s[0] +
    coord.v * transform.generatorLog2s[1];
  return Object.freeze({
    x:
      transform.origin.x +
      coord.u * transform.uVector.x +
      coord.v * transform.vVector.x,
    y: log2HzToY(transform.pitchAxis, log2Hz),
  });
}

export function representativeProjection(
  transform: TonnetzTransform,
): RepresentativeProjection {
  return transform.projection;
}

export function pointToLattice(
  transform: TonnetzTransform,
  point: Point,
): LatticeCoord {
  const deltaX = point.x - transform.origin.x;
  const deltaY = point.y - transform.origin.y;
  const [uX, uY, vX, vY] = transform.inverseMatrix;
  return Object.freeze({
    u: uX * deltaX + uY * deltaY,
    v: vX * deltaX + vY * deltaY,
  });
}

export function tickToX(axis: TimeAxis, tick: Tick): number {
  return axis.originX + (tick - axis.originTick) * axis.pixelsPerTick;
}

function snapTick(value: number, policy: SnapPolicy): number {
  if (!policy.enabled) return Math.floor(value + 0.5);
  const multiple =
    policy.rounding === 'floor'
      ? Math.floor(value / policy.gridTicks)
      : Math.floor(value / policy.gridTicks + 0.5);
  return Math.floor(multiple * policy.gridTicks + 0.5);
}

export function xToTick(axis: TimeAxis, x: number, snap: SnapPolicy): Tick {
  const rawTick = axis.originTick + (x - axis.originX) / axis.pixelsPerTick;
  return boundedTick(snapTick(rawTick, snap), axis.originTick);
}

export function snapGridTicks(ppq: number, quarters: number): number {
  return ppq * quarters;
}

function validDurationPolicy(policy: DurationPolicy): boolean {
  return (
    Number.isSafeInteger(policy.defaultDuration) &&
    policy.defaultDuration >= 1 &&
    Number.isSafeInteger(policy.minDuration) &&
    policy.minDuration >= 1 &&
    Number.isFinite(policy.dragThresholdPx) &&
    policy.dragThresholdPx >= 0 &&
    typeof policy.snap.enabled === 'boolean' &&
    Number.isFinite(policy.snap.gridTicks) &&
    policy.snap.gridTicks > 0 &&
    (policy.snap.rounding === 'nearest' || policy.snap.rounding === 'floor')
  );
}

export function durationFromDrag(
  dx: number,
  scale: number,
  policy: DurationPolicy,
): Result<TickDuration, InputError> {
  if (
    !Number.isFinite(dx) ||
    !Number.isFinite(scale) ||
    scale <= 0 ||
    !validDurationPolicy(policy)
  ) {
    return err(
      inputError('InvalidInput', 'ドラッグ距離、倍率、長さ設定が無効です。'),
    );
  }

  if (Math.abs(dx) <= policy.dragThresholdPx) {
    return ok(policy.defaultDuration);
  }
  if (dx < -policy.dragThresholdPx) {
    return err(
      inputError('LeftwardDrag', '左向きのドラッグでは作成できません。'),
    );
  }

  const rawDuration = dx / scale;
  if (!Number.isFinite(rawDuration)) {
    return err(
      inputError('InvalidInput', 'ドラッグ長が有限値ではありません。'),
    );
  }
  let durationTicks: number;
  if (policy.snap.enabled) {
    const multiple = Math.max(
      1,
      Math.floor(rawDuration / policy.snap.gridTicks + 0.5),
    );
    durationTicks = Math.floor(multiple * policy.snap.gridTicks + 0.5);
  } else {
    durationTicks = Math.floor(rawDuration + 0.5);
  }
  durationTicks = Math.max(policy.minDuration, durationTicks);
  const duration = makeDuration(durationTicks);
  if (!duration.ok) {
    return err(
      inputError('InvalidInput', 'ドラッグ長が有効な tick 範囲外です。'),
    );
  }
  return ok(duration.value);
}
