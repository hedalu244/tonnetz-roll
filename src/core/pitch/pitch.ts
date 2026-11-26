import {
  err,
  isValidScale,
  ok,
  type MonzoForm,
  type MusicalSpace,
  type PythagoreanMonzo,
  type PitchClass,
  type Ratio,
  type RepresentativeProjection,
  type Result,
  type ScaleDefinition,
  type ScaleError,
} from '../model';
import type {
  PitchCapabilities,
  PitchError,
  FifthChainRange,
  PitchMappingError,
  ResolvedPitch,
} from './types';

const PROJECTION_RELATIVE_TOLERANCE = 1e-9;
const PROJECTION_TOLERANCE_DENOMINATOR = BigInt(
  Math.round(1 / PROJECTION_RELATIVE_TOLERANCE),
);

const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_BIGINT = -MAX_SAFE_BIGINT;
const C_MAJOR_PITCH_CLASSES: readonly PitchClass[] = Object.freeze([
  0, 2, 4, 5, 7, 9, 11,
]);

function transposePitchClasses(
  pitchClasses: readonly PitchClass[],
  semitones: number,
): readonly PitchClass[] {
  const transposed = pitchClasses.map((pitchClass) => {
    const normalized = (((pitchClass + semitones) % 12) + 12) % 12;
    return (normalized === 0 ? 0 : normalized) as PitchClass;
  });
  transposed.sort((left, right) => left - right);
  return Object.freeze(transposed);
}

export function scalePitchClasses(
  scale: ScaleDefinition,
): Result<readonly PitchClass[], ScaleError> {
  if (!isValidScale(scale)) {
    return err(
      Object.freeze({
        code: 'InvalidScale',
        message: '調号または長調・短調の指定が不正です。',
      }),
    );
  }
  return ok(transposePitchClasses(C_MAJOR_PITCH_CLASSES, 7 * scale.fifths));
}

function pitchError(code: PitchError['code'], message: string): PitchError {
  return Object.freeze({ code, message });
}

function mappingError(
  code: PitchMappingError['code'],
  message: string,
): PitchMappingError {
  return Object.freeze({ code, message });
}

function isPositiveRatio(ratio: Ratio): boolean {
  return (
    Number.isSafeInteger(ratio.numerator) &&
    ratio.numerator > 0 &&
    Number.isSafeInteger(ratio.denominator) &&
    ratio.denominator > 0
  );
}

function isValidOrigin(originHz: number): boolean {
  return Number.isFinite(originHz) && originHz > 0;
}

function gcd(left: number, right: number): number {
  let a = Math.abs(left);
  let b = Math.abs(right);
  while (b !== 0) {
    const remainder = a % b;
    a = b;
    b = remainder;
  }
  return a;
}

function equalStepParameters(space: MusicalSpace): Readonly<{
  a: number;
  b: number;
  stepsPerPeriod: number;
  periodRatio: Ratio;
}> | null {
  if (space.tuning.kind !== 'equal-step') return null;
  const [a, b] = space.tuning.generatorSteps;
  if (
    !isValidOrigin(space.tuning.originHz) ||
    !isPositiveRatio(space.tuning.periodRatio) ||
    space.tuning.periodRatio.numerator <=
      space.tuning.periodRatio.denominator ||
    !Number.isSafeInteger(space.tuning.stepsPerPeriod) ||
    space.tuning.stepsPerPeriod <= 0 ||
    !Number.isSafeInteger(a) ||
    !Number.isSafeInteger(b)
  ) {
    return null;
  }
  return {
    a,
    b,
    stepsPerPeriod: space.tuning.stepsPerPeriod,
    periodRatio: space.tuning.periodRatio,
  };
}

function generatorRatios(space: MusicalSpace): readonly [Ratio, Ratio] | null {
  if (space.tuning.kind !== 'generator-ratios') return null;
  const [first, second] = space.tuning.generators;
  if (
    !isValidOrigin(space.tuning.originHz) ||
    !isPositiveRatio(first) ||
    !isPositiveRatio(second)
  ) {
    return null;
  }
  return [first, second];
}

function log2Ratio(ratio: Ratio): number {
  return Math.log2(ratio.numerator) - Math.log2(ratio.denominator);
}

function gcdOfGeneratorSteps(a: number, b: number): number {
  return gcd(a, b);
}

function pitchPeriod(
  parameters: Readonly<{ a: number; b: number }>,
  divisor: number,
): PythagoreanMonzo {
  return Object.freeze({
    two: parameters.b / divisor,
    three: -parameters.a / divisor,
  });
}

export function monzoLog2Sizes(
  space: MusicalSpace,
): Result<MonzoForm, PitchError> {
  if (!isValidOrigin(space.tuning.originHz)) {
    return err(
      pitchError('OutOfRange', '基準周波数が有限の正数ではありません。'),
    );
  }

  let logs: readonly [number, number] | null = null;
  if (space.tuning.kind === 'equal-step') {
    const parameters = equalStepParameters(space);
    if (parameters) {
      const periodLog2 = log2Ratio(parameters.periodRatio);
      logs = [
        (parameters.a / parameters.stepsPerPeriod) * periodLog2,
        (parameters.b / parameters.stepsPerPeriod) * periodLog2,
      ];
    }
  } else {
    const ratios = generatorRatios(space);
    if (ratios) logs = [log2Ratio(ratios[0]), log2Ratio(ratios[1])];
  }

  if (!logs || !logs.every(Number.isFinite)) {
    return err(pitchError('OutOfRange', '生成元の音高を計算できません。'));
  }
  return ok(Object.freeze({ two: logs[0], three: logs[1] }));
}

export function inspectPitchSpace(
  space: MusicalSpace,
): Result<PitchCapabilities, PitchError> {
  if (!isValidOrigin(space.tuning.originHz)) {
    return err(
      pitchError('OutOfRange', '基準周波数が有限の正数ではありません。'),
    );
  }

  if (space.tuning.kind === 'generator-ratios') {
    if (!generatorRatios(space)) {
      return err(pitchError('OutOfRange', '生成元比を計算できません。'));
    }
    return ok(
      Object.freeze({
        hasDiscreteSteps: false,
        coversAllIntegerSteps: false,
        supportsStandardKeyboard: false,
      }),
    );
  }

  const parameters = equalStepParameters(space);
  if (!parameters) {
    return err(pitchError('OutOfRange', '等分律の設定を計算できません。'));
  }

  const divisor = gcdOfGeneratorSteps(parameters.a, parameters.b);
  const coversAllIntegerSteps = divisor === 1;
  const supportsStandardKeyboard =
    parameters.stepsPerPeriod === 12 &&
    parameters.periodRatio.numerator === 2 &&
    parameters.periodRatio.denominator === 1 &&
    coversAllIntegerSteps;

  return ok(
    Object.freeze({
      hasDiscreteSteps: true,
      coversAllIntegerSteps,
      supportsStandardKeyboard,
    }),
  );
}

export function resolvePitch(
  space: MusicalSpace,
  pitch: PythagoreanMonzo,
): Result<ResolvedPitch, PitchError> {
  const { two, three } = pitch;
  if (!Number.isSafeInteger(two) || !Number.isSafeInteger(three)) {
    return err(
      pitchError('OutOfRange', '2 と 3 の指数が安全な整数ではありません。'),
    );
  }
  if (!isValidOrigin(space.tuning.originHz)) {
    return err(
      pitchError('OutOfRange', '基準周波数が有限の正数ではありません。'),
    );
  }

  let stepFromOrigin: number | null = null;
  if (space.tuning.kind === 'equal-step') {
    const parameters = equalStepParameters(space);
    if (!parameters) {
      return err(pitchError('OutOfRange', '等分律の設定を計算できません。'));
    }
    const exactStep =
      BigInt(parameters.a) * BigInt(two) + BigInt(parameters.b) * BigInt(three);
    if (exactStep > MAX_SAFE_BIGINT || exactStep < MIN_SAFE_BIGINT) {
      return err(
        pitchError('OutOfRange', '音高ステップが安全な整数の範囲外です。'),
      );
    }
    stepFromOrigin = Number(exactStep);
  }

  const logs = monzoLog2Sizes(space);
  if (!logs.ok) return logs;
  const log2Hz =
    Math.log2(space.tuning.originHz) +
    two * logs.value.two +
    three * logs.value.three;

  const frequencyHz = 2 ** log2Hz;
  if (
    !Number.isFinite(log2Hz) ||
    !Number.isFinite(frequencyHz) ||
    frequencyHz <= 0
  ) {
    return err(
      pitchError('OutOfRange', '計算した周波数が有限の正数ではありません。'),
    );
  }

  return ok(Object.freeze({ frequencyHz, log2Hz, stepFromOrigin }));
}

function extendedGcd(
  left: bigint,
  right: bigint,
): Readonly<{ gcd: bigint; x: bigint; y: bigint }> {
  let oldR = left;
  let r = right;
  let oldS = 1n;
  let s = 0n;
  let oldT = 0n;
  let t = 1n;

  while (r !== 0n) {
    const quotient = oldR / r;
    [oldR, r] = [r, oldR - quotient * r];
    [oldS, s] = [s, oldS - quotient * s];
    [oldT, t] = [t, oldT - quotient * t];
  }

  if (oldR < 0n) return { gcd: -oldR, x: -oldS, y: -oldT };
  return { gcd: oldR, x: oldS, y: oldT };
}

function binaryInteger(
  value: number,
): Readonly<{ significand: bigint; exponent: number }> {
  if (value === 0) return { significand: 0n, exponent: 0 };
  const buffer = new ArrayBuffer(8);
  const view = new DataView(buffer);
  view.setFloat64(0, value);
  const high = view.getUint32(0);
  const low = view.getUint32(4);
  const sign = high >>> 31 === 0 ? 1n : -1n;
  const exponentBits = (high >>> 20) & 0x7ff;
  const fraction = (BigInt(high & 0xfffff) << 32n) | BigInt(low);
  if (exponentBits === 0) {
    return { significand: sign * fraction, exponent: -1074 };
  }
  return {
    significand: sign * ((1n << 52n) | fraction),
    exponent: exponentBits - 1023 - 52,
  };
}

function exactProjection(
  horizontalForm: MonzoForm,
): Readonly<{ p: bigint; q: bigint; maxMagnitude: bigint }> | null {
  const { two: p, three: q } = horizontalForm;
  if (!Number.isFinite(p) || !Number.isFinite(q)) return null;
  const scale = Math.max(Math.abs(p), Math.abs(q));
  if (scale === 0 || !Number.isFinite(scale)) return null;
  const pPart = binaryInteger(p);
  const qPart = binaryInteger(q);
  const nonzeroExponents = [pPart, qPart]
    .filter((part) => part.significand !== 0n)
    .map((part) => part.exponent);
  const smallestExponent = Math.min(...nonzeroExponents);
  const exactP =
    pPart.significand === 0n
      ? 0n
      : pPart.significand << BigInt(pPart.exponent - smallestExponent);
  const exactQ =
    qPart.significand === 0n
      ? 0n
      : qPart.significand << BigInt(qPart.exponent - smallestExponent);
  const absoluteP = exactP < 0n ? -exactP : exactP;
  const absoluteQ = exactQ < 0n ? -exactQ : exactQ;
  return {
    p: exactP,
    q: exactQ,
    maxMagnitude: absoluteP > absoluteQ ? absoluteP : absoluteQ,
  };
}

function floorDivide(numerator: bigint, denominator: bigint): bigint {
  if (denominator < 0n) return floorDivide(-numerator, -denominator);
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  return remainder < 0n ? quotient - 1n : quotient;
}

function safeExponent(value: bigint): boolean {
  return value >= MIN_SAFE_BIGINT && value <= MAX_SAFE_BIGINT;
}

export function representGridStep(
  space: MusicalSpace,
  stepFromOrigin: number,
  projection: RepresentativeProjection,
): Result<PythagoreanMonzo, PitchMappingError> {
  if (space.tuning.kind !== 'equal-step') {
    return err(
      mappingError('NoDiscreteSteps', 'この音律には離散ステップがありません。'),
    );
  }

  const parameters = equalStepParameters(space);
  if (!parameters || !Number.isSafeInteger(stepFromOrigin)) {
    return err(
      mappingError('UnreachableStep', '目標ステップを整数座標で表せません。'),
    );
  }

  const { a, b } = parameters;
  const divisor = gcdOfGeneratorSteps(a, b);
  if (divisor === 0 || stepFromOrigin % divisor !== 0) {
    return err(
      mappingError('UnreachableStep', '目標ステップは生成元で到達できません。'),
    );
  }

  const exact = exactProjection(projection.horizontalForm);
  if (!exact) {
    return err(
      mappingError(
        'DegenerateProjection',
        '表示射影が 0 または有限値ではありません。',
      ),
    );
  }

  const scale = Math.max(
    Math.abs(projection.horizontalForm.two),
    Math.abs(projection.horizontalForm.three),
  );
  const period = pitchPeriod(parameters, divisor);
  const cycleTwo = period.two;
  const cycleThree = period.three;
  const normalizedCycleX =
    (projection.horizontalForm.two / scale) * cycleTwo +
    (projection.horizontalForm.three / scale) * cycleThree;
  if (
    !Number.isFinite(normalizedCycleX) ||
    Math.abs(normalizedCycleX) <= PROJECTION_RELATIVE_TOLERANCE
  ) {
    return err(
      mappingError(
        'DegenerateProjection',
        '同音周期の表示 X 差が退化しています。',
      ),
    );
  }

  const positiveA = BigInt(Math.abs(a));
  const positiveB = BigInt(Math.abs(b));
  const bezout = extendedGcd(positiveA, positiveB);
  const signedX = a < 0 ? -bezout.x : bezout.x;
  const signedY = b < 0 ? -bezout.y : bezout.y;
  const multiple = BigInt(stepFromOrigin) / BigInt(divisor);
  const originU = multiple * signedX;
  const originV = multiple * signedY;
  const cycleBigTwo = BigInt(cycleTwo);
  const cycleBigThree = BigInt(cycleThree);

  const cycleX = exact.p * cycleBigTwo + exact.q * cycleBigThree;
  const originX = exact.p * originU + exact.q * originV;
  if (cycleX === 0n) {
    return err(
      mappingError(
        'DegenerateProjection',
        '同音周期の表示 X 差が退化しています。',
      ),
    );
  }

  let rootNumerator = -originX;
  let rootDenominator = cycleX;
  if (rootDenominator < 0n) {
    rootNumerator = -rootNumerator;
    rootDenominator = -rootDenominator;
  }
  const floorK = floorDivide(rootNumerator, rootDenominator);
  const remainder = rootNumerator % rootDenominator;
  const candidates = remainder === 0n ? [floorK] : [floorK, floorK + 1n];
  const candidateCoords = candidates.map((k) => ({
    k,
    two: originU + k * cycleBigTwo,
    three: originV + k * cycleBigThree,
  }));
  const candidateXs = candidateCoords.map(
    (candidate) => exact.p * candidate.two + exact.q * candidate.three,
  );

  let chosenIndex = 0;
  if (candidateCoords.length === 2) {
    const firstX = candidateXs[0];
    const secondX = candidateXs[1];
    if (firstX !== undefined && secondX !== undefined) {
      const firstDistance = firstX < 0n ? -firstX : firstX;
      const secondDistance = secondX < 0n ? -secondX : secondX;
      const distanceDifference =
        firstDistance >= secondDistance
          ? firstDistance - secondDistance
          : secondDistance - firstDistance;
      const tie =
        distanceDifference * PROJECTION_TOLERANCE_DENOMINATOR <=
        exact.maxMagnitude;
      if (tie) {
        if (secondX < firstX) chosenIndex = 1;
      } else if (secondDistance < firstDistance) {
        chosenIndex = 1;
      }
    }
  }

  const chosen = candidateCoords[chosenIndex];
  if (!chosen || !safeExponent(chosen.two) || !safeExponent(chosen.three)) {
    return err(
      mappingError('UnreachableStep', '代表座標が安全な整数の範囲外です。'),
    );
  }

  return ok(
    Object.freeze({
      two: Number(chosen.two),
      three: Number(chosen.three),
    }),
  );
}

export function samePitchPeriod(
  space: MusicalSpace,
): Result<PythagoreanMonzo, PitchError> {
  if (space.tuning.kind !== 'equal-step') {
    return err(
      pitchError('NoDiscreteSteps', 'この音律には離散ステップがありません。'),
    );
  }
  const parameters = equalStepParameters(space);
  if (!parameters) {
    return err(pitchError('OutOfRange', '等分律の設定を計算できません。'));
  }
  const divisor = gcdOfGeneratorSteps(parameters.a, parameters.b);
  if (divisor === 0) {
    return err(pitchError('OutOfRange', '同音の周期を計算できません。'));
  }
  return ok(pitchPeriod(parameters, divisor));
}

export function fifthChainRange(
  space: MusicalSpace,
): Result<FifthChainRange, PitchError> {
  const period = samePitchPeriod(space);
  if (!period.ok) return period;
  const length = Math.abs(period.value.three);
  if (!Number.isSafeInteger(length) || length === 0) {
    return err(pitchError('OutOfRange', '五度列の周期長を計算できません。'));
  }
  return ok(
    Object.freeze({
      length,
      minStart: Math.min(-1, 6 - length),
      maxStart: -1,
    }),
  );
}

function positiveModuloBigInt(value: bigint, divisor: bigint): bigint {
  const remainder = value % divisor;
  return remainder < 0n ? remainder + divisor : remainder;
}

export function closeFifthChain(
  space: MusicalSpace,
  pitch: PythagoreanMonzo,
  start: number,
): Result<PythagoreanMonzo, PitchError> {
  const range = fifthChainRange(space);
  if (!range.ok) return range;
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(pitch.two) ||
    !Number.isSafeInteger(pitch.three)
  ) {
    return err(
      pitchError('OutOfRange', '五度列の位置が安全な整数ではありません。'),
    );
  }

  const period = samePitchPeriod(space);
  if (!period.ok) return period;
  const length = BigInt(range.value.length);
  const targetThree =
    BigInt(start) +
    positiveModuloBigInt(BigInt(pitch.three) - BigInt(start), length);
  const cycleThree = BigInt(period.value.three);
  const cycleCount = (targetThree - BigInt(pitch.three)) / cycleThree;
  const targetTwo = BigInt(pitch.two) + cycleCount * BigInt(period.value.two);
  if (!safeExponent(targetTwo) || !safeExponent(targetThree)) {
    return err(
      pitchError('OutOfRange', '閉じた五度列の指数が安全な整数の範囲外です。'),
    );
  }
  return ok(
    Object.freeze({ two: Number(targetTwo), three: Number(targetThree) }),
  );
}

export function stepOffset(
  space: MusicalSpace,
  steps: number,
  projection: RepresentativeProjection,
): Result<PythagoreanMonzo, PitchMappingError> {
  if (!Number.isSafeInteger(steps)) {
    return err(
      mappingError('UnreachableStep', '目標ステップを整数座標で表せません。'),
    );
  }
  if (steps === 0) return ok(Object.freeze({ two: 0, three: 0 }));

  const magnitude = Math.abs(steps);
  const represented = representGridStep(space, magnitude, projection);
  if (!represented.ok) return represented;
  const sign = steps < 0 ? -1 : 1;
  const two = represented.value.two * sign;
  const three = represented.value.three * sign;
  if (!Number.isSafeInteger(two) || !Number.isSafeInteger(three)) {
    return err(
      mappingError('UnreachableStep', '代表座標が安全な整数の範囲外です。'),
    );
  }
  return ok(
    Object.freeze({
      two: two === 0 ? 0 : two,
      three: three === 0 ? 0 : three,
    }),
  );
}
