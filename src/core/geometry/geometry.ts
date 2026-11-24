import {
  err,
  makeDuration,
  makeTick,
  ok,
  type MusicalSpace,
  type PythagoreanMonzo,
  type RepresentativeProjection,
  type Result,
  type Tick,
} from '../model';
import { gridLineAt, gridSpanNear } from '../timeline';
import { monzoLog2Sizes } from '../pitch';
import type { PitchSystem } from '../pitch';
import { isTonnetzShear, isTonnetzStretch } from './tonnetz-deformation';
import type {
  DurationPolicy,
  DragSpan,
  GeometryError,
  PitchAxis,
  Point,
  SnapPolicy,
  TimeAxis,
  TonnetzDeformation,
  TonnetzLayout,
  TonnetzTransform,
  StepAtYError,
} from './types';

const MIN_TRANSFORM_CONDITION = 1e-9;
const STEP_AT_Y_BOUNDARY_TOLERANCE = 1e-9;

function geometryError(
  code: GeometryError['code'],
  message: string,
): GeometryError {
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
  const deformation = layout.deformation as TonnetzDeformation | undefined;
  return (
    Number.isFinite(layout.horizontalForm.two) &&
    Number.isFinite(layout.horizontalForm.three) &&
    Number.isFinite(layout.horizontalScale) &&
    layout.horizontalScale > 0 &&
    Number.isFinite(layout.originX) &&
    typeof deformation?.mirrored === 'boolean' &&
    isTonnetzStretch(deformation.stretch) &&
    isTonnetzShear(deformation.shear)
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

export function stepAtY(
  axis: PitchAxis,
  system: PitchSystem,
  y: number,
): Result<number, StepAtYError> {
  if (!isValidAxis(axis)) {
    return err(
      Object.freeze({ code: 'InvalidAxis', message: '音高軸が不正です。' }),
    );
  }
  if (!Number.isFinite(y)) {
    return err(
      Object.freeze({
        code: 'InvalidCoordinate',
        message: 'Y 座標が有限値ではありません。',
      }),
    );
  }
  if (
    system.log2HzPerStep === null ||
    system.stepsPerPeriod === null ||
    system.editableStepRange === null
  ) {
    return err(
      Object.freeze({
        code: 'NonDiscreteSystem',
        message: 'この音律には離散ステップがありません。',
      }),
    );
  }
  if (
    !Number.isFinite(system.originHz) ||
    system.originHz <= 0 ||
    !Number.isFinite(system.log2HzPerStep) ||
    system.log2HzPerStep <= 0 ||
    !Number.isSafeInteger(system.stepsPerPeriod) ||
    system.stepsPerPeriod <= 0 ||
    !Number.isSafeInteger(system.editableStepRange.min) ||
    !Number.isSafeInteger(system.editableStepRange.max) ||
    system.editableStepRange.min > system.editableStepRange.max
  ) {
    return err(
      Object.freeze({
        code: 'InvalidSystem',
        message: '音高体系のステップ設定が不正です。',
      }),
    );
  }

  const position =
    (yToLog2Hz(axis, y) - Math.log2(system.originHz)) / system.log2HzPerStep;
  if (!Number.isFinite(position)) {
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: 'Y 座標を安全な音高ステップに対応づけられません。',
      }),
    );
  }
  const roundedStep = Math.ceil(position - 0.5 - STEP_AT_Y_BOUNDARY_TOLERANCE);
  const step = roundedStep === 0 ? 0 : roundedStep;
  if (
    !Number.isSafeInteger(step) ||
    step < system.editableStepRange.min ||
    step > system.editableStepRange.max
  ) {
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: 'Y 座標が編集できる音高の範囲外です。',
      }),
    );
  }
  return ok(step);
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

  const log2Sizes = monzoLog2Sizes(space);
  if (!log2Sizes.ok) {
    return err(
      geometryError(
        'InvalidLayout',
        '音律の生成元から有限な対数音高を計算できません。',
      ),
    );
  }

  const originLog2Hz = Math.log2(space.tuning.originHz);
  const horizontalDirection = layout.deformation.mirrored ? -1 : 1;
  const horizontalForm = Object.freeze({
    two:
      layout.deformation.stretch *
      (horizontalDirection *
        layout.horizontalForm.two *
        layout.horizontalScale +
        layout.deformation.shear * axis.pixelsPerOctave * log2Sizes.value.two),
    three:
      layout.deformation.stretch *
      (horizontalDirection *
        layout.horizontalForm.three *
        layout.horizontalScale +
        layout.deformation.shear *
          axis.pixelsPerOctave *
          log2Sizes.value.three),
  });
  const projection: RepresentativeProjection = Object.freeze({
    horizontalForm,
  });
  const twoVector = Object.freeze({
    x: horizontalForm.two,
    y: -axis.pixelsPerOctave * log2Sizes.value.two,
  });
  const threeVector = Object.freeze({
    x: horizontalForm.three,
    y: -axis.pixelsPerOctave * log2Sizes.value.three,
  });
  if (
    !Number.isFinite(originLog2Hz) ||
    !Number.isFinite(twoVector.x) ||
    !Number.isFinite(twoVector.y) ||
    !Number.isFinite(threeVector.x) ||
    !Number.isFinite(threeVector.y)
  ) {
    return err(
      geometryError('InvalidLayout', '変換の画面座標が有限値ではありません。'),
    );
  }

  const normalizedDeterminant = conditionDeterminant(twoVector, threeVector);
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
      origin,
      twoVector,
      threeVector,
      projection,
      pitchAxis,
      originLog2Hz,
      log2Sizes: log2Sizes.value,
    }),
  );
}

export function nearestNodeDistance(
  transform: TonnetzTransform,
): number | null {
  let u = transform.twoVector;
  let v = transform.threeVector;
  while (true) {
    let uLengthSquared = u.x * u.x + u.y * u.y;
    const vLengthSquared = v.x * v.x + v.y * v.y;
    if (
      !Number.isFinite(uLengthSquared) ||
      !Number.isFinite(vLengthSquared) ||
      uLengthSquared === 0 ||
      vLengthSquared === 0
    )
      return null;
    if (vLengthSquared < uLengthSquared) {
      [u, v] = [v, u];
      uLengthSquared = vLengthSquared;
    }
    const quotient = Math.round((u.x * v.x + u.y * v.y) / uLengthSquared);
    if (!Number.isFinite(quotient)) return null;
    const reduced = {
      x: v.x - quotient * u.x,
      y: v.y - quotient * u.y,
    };
    const reducedLengthSquared = reduced.x * reduced.x + reduced.y * reduced.y;
    if (!Number.isFinite(reducedLengthSquared) || reducedLengthSquared === 0)
      return null;
    if (reducedLengthSquared >= uLengthSquared) {
      const distance = Math.sqrt(uLengthSquared);
      return Number.isFinite(distance) ? distance : null;
    }
    v = reduced;
  }
}

export function pitchToPoint(
  transform: TonnetzTransform,
  pitch: PythagoreanMonzo,
): Point {
  const log2Hz =
    transform.originLog2Hz +
    pitch.two * transform.log2Sizes.two +
    pitch.three * transform.log2Sizes.three;
  return Object.freeze({
    x:
      transform.origin.x +
      pitch.two * transform.twoVector.x +
      pitch.three * transform.threeVector.x,
    y: log2HzToY(transform.pitchAxis, log2Hz),
  });
}

export function representativeProjection(
  transform: TonnetzTransform,
): RepresentativeProjection {
  return transform.projection;
}

export function tickToX(axis: TimeAxis, tick: Tick): number {
  return axis.originX + (tick - axis.originTick) * axis.pixelsPerTick;
}

function snapTick(value: number, policy: SnapPolicy): number {
  if (!policy.enabled) return Math.floor(value + 0.5);
  return gridLineAt(policy.grid, value, policy.rounding);
}

export function xToTick(axis: TimeAxis, x: number, snap: SnapPolicy): Tick {
  const rawTick = axis.originTick + (x - axis.originX) / axis.pixelsPerTick;
  return boundedTick(snapTick(rawTick, snap), axis.originTick);
}

function validDurationPolicy(policy: DurationPolicy): boolean {
  return (
    Number.isSafeInteger(policy.clickDuration) &&
    policy.clickDuration >= 1 &&
    Number.isSafeInteger(policy.minDuration) &&
    policy.minDuration >= 1 &&
    Number.isFinite(policy.dragThresholdPx) &&
    policy.dragThresholdPx >= 0 &&
    typeof policy.snap.enabled === 'boolean' &&
    Number.isFinite(policy.snap.grid.cell) &&
    policy.snap.grid.cell > 0 &&
    (policy.snap.rounding === 'nearest' || policy.snap.rounding === 'floor')
  );
}

export function spanFromDrag(
  dx: number,
  scale: number,
  anchor: Tick,
  policy: DurationPolicy,
  alreadyDragged: boolean,
  anchorOffsetPx = 0,
): DragSpan {
  if (
    !Number.isFinite(dx) ||
    !Number.isFinite(anchorOffsetPx) ||
    !Number.isFinite(scale) ||
    scale <= 0 ||
    !validDurationPolicy(policy)
  ) {
    return Object.freeze({
      direction: 'forward',
      duration: policy.clickDuration,
      dragged: false,
    });
  }

  if (!alreadyDragged && Math.abs(dx) <= policy.dragThresholdPx) {
    return Object.freeze({
      direction: 'forward',
      duration: policy.clickDuration,
      dragged: false,
    });
  }

  const reach = dx + anchorOffsetPx;
  const rawDuration = Math.abs(reach) / scale;
  let durationTicks: number;
  if (policy.snap.enabled) {
    durationTicks = gridSpanNear(
      policy.snap.grid,
      anchor,
      rawDuration,
      reach >= 0 ? 1 : -1,
    );
  } else {
    durationTicks = Math.floor(rawDuration + 0.5);
  }
  durationTicks = Math.min(
    Number.MAX_SAFE_INTEGER,
    Math.max(policy.minDuration, durationTicks),
  );
  const duration = makeDuration(durationTicks);
  if (!duration.ok) {
    return Object.freeze({
      direction: 'forward',
      duration: policy.clickDuration,
      dragged: true,
    });
  }
  return Object.freeze({
    direction: reach >= 0 ? 'forward' : 'backward',
    duration: duration.value,
    dragged: true,
  });
}
