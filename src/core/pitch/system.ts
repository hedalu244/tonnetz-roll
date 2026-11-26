import { err, isValidScale, ok, SCALE_FIFTHS_MIN } from '../model';
import type {
  MusicalSpace,
  PythagoreanMonzo,
  Result,
  ScaleDefinition,
  ScaleError,
} from '../model';
import { inspectPitchSpace, scalePitchClasses } from './pitch';
import type {
  PitchSystem,
  PitchSystemDefinition,
  PitchSystemError,
  PitchError,
  PitchClassInfo,
  StepInfo,
} from './types';

const STANDARD_NAME_ALIGNMENT_TOLERANCE_STEPS = 1e-6;
const STEP_BOUNDARY_TOLERANCE_STEPS = 1e-6;

const TWELVE_TONE_CLASSES: readonly PitchClassInfo[] = Object.freeze([
  Object.freeze({ name: 'C', keyShape: 'white', colorIndex: 0 }),
  Object.freeze({ name: 'C#', keyShape: 'black', colorIndex: 1 }),
  Object.freeze({ name: 'D', keyShape: 'white', colorIndex: 2 }),
  Object.freeze({ name: 'D#', keyShape: 'black', colorIndex: 3 }),
  Object.freeze({ name: 'E', keyShape: 'white', colorIndex: 4 }),
  Object.freeze({ name: 'F', keyShape: 'white', colorIndex: 5 }),
  Object.freeze({ name: 'F#', keyShape: 'black', colorIndex: 6 }),
  Object.freeze({ name: 'G', keyShape: 'white', colorIndex: 7 }),
  Object.freeze({ name: 'G#', keyShape: 'black', colorIndex: 8 }),
  Object.freeze({ name: 'A', keyShape: 'white', colorIndex: 9 }),
  Object.freeze({ name: 'A#', keyShape: 'black', colorIndex: 10 }),
  Object.freeze({ name: 'B', keyShape: 'white', colorIndex: 11 }),
] as const);

const MAJOR_SCALE_TONICS = Object.freeze([
  'C♭',
  'G♭',
  'D♭',
  'A♭',
  'E♭',
  'B♭',
  'F',
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F♯',
  'C♯',
]);
const MINOR_SCALE_TONICS = Object.freeze([
  'A♭',
  'E♭',
  'B♭',
  'F',
  'C',
  'G',
  'D',
  'A',
  'E',
  'B',
  'F♯',
  'C♯',
  'G♯',
  'D♯',
  'A♯',
]);

function pitchSystemError(
  code: PitchSystemError['code'],
  message: string,
): PitchSystemError {
  return Object.freeze({ code, message });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasExactKeys(value: object, keys: readonly string[]): boolean {
  const actual = Reflect.ownKeys(value);
  return (
    actual.length === keys.length && keys.every((key) => actual.includes(key))
  );
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function readDefinition(value: unknown): PitchSystemDefinition | null {
  if (
    !isRecord(value) ||
    !hasExactKeys(value, ['nameReference', 'editableFrequencyRange'])
  ) {
    return null;
  }
  const reference = value.nameReference;
  const range = value.editableFrequencyRange;
  if (
    !isRecord(reference) ||
    !hasExactKeys(reference, ['frequencyHz', 'classInPeriod', 'octave']) ||
    !isPositiveFinite(reference.frequencyHz) ||
    typeof reference.classInPeriod !== 'number' ||
    !Number.isSafeInteger(reference.classInPeriod) ||
    reference.classInPeriod < 0 ||
    reference.classInPeriod > 11 ||
    typeof reference.octave !== 'number' ||
    !Number.isSafeInteger(reference.octave) ||
    !isRecord(range) ||
    !hasExactKeys(range, ['minHz', 'maxHz']) ||
    !isPositiveFinite(range.minHz) ||
    !isPositiveFinite(range.maxHz) ||
    range.minHz >= range.maxHz
  ) {
    return null;
  }
  return Object.freeze({
    nameReference: Object.freeze({
      frequencyHz: reference.frequencyHz,
      classInPeriod: reference.classInPeriod,
      octave: reference.octave,
    }),
    editableFrequencyRange: Object.freeze({
      minHz: range.minHz,
      maxHz: range.maxHz,
    }),
  });
}

function isValidSpace(space: MusicalSpace): boolean {
  const value: unknown = space;
  if (!isRecord(value) || !hasExactKeys(value, ['tuning'])) return false;
  const tuning = value.tuning;
  if (!isRecord(tuning)) {
    return false;
  }
  if (tuning.kind === 'equal-step') {
    if (
      !hasExactKeys(tuning, [
        'kind',
        'originHz',
        'periodRatio',
        'stepsPerPeriod',
        'generatorSteps',
      ]) ||
      !isPositiveFinite(tuning.originHz) ||
      !isRecord(tuning.periodRatio) ||
      !hasExactKeys(tuning.periodRatio, ['numerator', 'denominator']) ||
      typeof tuning.periodRatio.numerator !== 'number' ||
      !Number.isSafeInteger(tuning.periodRatio.numerator) ||
      tuning.periodRatio.numerator <= 0 ||
      typeof tuning.periodRatio.denominator !== 'number' ||
      !Number.isSafeInteger(tuning.periodRatio.denominator) ||
      tuning.periodRatio.denominator <= 0 ||
      typeof tuning.stepsPerPeriod !== 'number' ||
      !Number.isSafeInteger(tuning.stepsPerPeriod) ||
      tuning.stepsPerPeriod <= 0 ||
      !Array.isArray(tuning.generatorSteps) ||
      tuning.generatorSteps.length !== 2 ||
      !tuning.generatorSteps.every(
        (step) => typeof step === 'number' && Number.isSafeInteger(step),
      )
    ) {
      return false;
    }
  } else if (tuning.kind === 'generator-ratios') {
    if (
      !hasExactKeys(tuning, ['kind', 'originHz', 'generators']) ||
      !isPositiveFinite(tuning.originHz) ||
      !Array.isArray(tuning.generators) ||
      tuning.generators.length !== 2 ||
      !tuning.generators.every(
        (ratio) =>
          isRecord(ratio) &&
          hasExactKeys(ratio, ['numerator', 'denominator']) &&
          typeof ratio.numerator === 'number' &&
          Number.isSafeInteger(ratio.numerator) &&
          ratio.numerator > 0 &&
          typeof ratio.denominator === 'number' &&
          Number.isSafeInteger(ratio.denominator) &&
          ratio.denominator > 0,
      )
    ) {
      return false;
    }
  } else {
    return false;
  }
  return inspectPitchSpace(space).ok;
}

function isTwelveToneOctave(space: MusicalSpace): boolean {
  return (
    space.tuning.kind === 'equal-step' &&
    space.tuning.stepsPerPeriod === 12 &&
    space.tuning.periodRatio.numerator === 2 &&
    space.tuning.periodRatio.denominator === 1
  );
}

function positiveModulo(value: number, divisor: number): number {
  return ((value % divisor) + divisor) % divisor;
}

export function buildPitchSystem(
  space: MusicalSpace,
  definition: PitchSystemDefinition,
): Result<PitchSystem, PitchSystemError> {
  if (!isValidSpace(space)) {
    return err(pitchSystemError('InvalidSpace', '音律の設定が不正です。'));
  }
  const ownedDefinition = readDefinition(definition);
  if (!ownedDefinition) {
    return err(
      pitchSystemError('InvalidDefinition', '音高体系の定義が不正です。'),
    );
  }

  let log2HzPerStep: number | null = null;
  let stepsPerPeriod: number | null = null;
  let editableStepRange: PitchSystem['editableStepRange'] = null;
  if (space.tuning.kind === 'equal-step') {
    stepsPerPeriod = space.tuning.stepsPerPeriod;
    const periodLog2 =
      Math.log2(space.tuning.periodRatio.numerator) -
      Math.log2(space.tuning.periodRatio.denominator);
    log2HzPerStep = periodLog2 / stepsPerPeriod;
    const minPosition =
      (Math.log2(ownedDefinition.editableFrequencyRange.minHz) -
        Math.log2(space.tuning.originHz)) /
      log2HzPerStep;
    const maxPosition =
      (Math.log2(ownedDefinition.editableFrequencyRange.maxHz) -
        Math.log2(space.tuning.originHz)) /
      log2HzPerStep;
    const roundedMin = Math.ceil(minPosition - STEP_BOUNDARY_TOLERANCE_STEPS);
    const roundedMax = Math.floor(maxPosition + STEP_BOUNDARY_TOLERANCE_STEPS);
    const min = roundedMin === 0 ? 0 : roundedMin;
    const max = roundedMax === 0 ? 0 : roundedMax;
    if (
      !Number.isFinite(log2HzPerStep) ||
      log2HzPerStep <= 0 ||
      !Number.isSafeInteger(min) ||
      !Number.isSafeInteger(max) ||
      min > max
    ) {
      return err(
        pitchSystemError(
          'OutOfRange',
          '編集できる周波数範囲を安全なステップ範囲に変換できません。',
        ),
      );
    }
    editableStepRange = Object.freeze({ min, max });
  }

  let standardOrigin: PitchSystem['standardOrigin'] = null;
  let periodClasses: PitchSystem['periodClasses'] = null;
  if (isTwelveToneOctave(space)) {
    const reference = ownedDefinition.nameReference;
    const originAbsoluteStep =
      reference.octave * 12 +
      reference.classInPeriod +
      (Math.log2(space.tuning.originHz) - Math.log2(reference.frequencyHz)) /
        (log2HzPerStep ?? 1);
    const nearestOriginStep = Math.round(originAbsoluteStep);
    if (
      Number.isSafeInteger(nearestOriginStep) &&
      Math.abs(originAbsoluteStep - nearestOriginStep) <=
        STANDARD_NAME_ALIGNMENT_TOLERANCE_STEPS
    ) {
      standardOrigin = Object.freeze({
        classInPeriod: positiveModulo(nearestOriginStep, 12),
        octave: Math.floor(nearestOriginStep / 12),
      });
      periodClasses = TWELVE_TONE_CLASSES;
    }
  }

  return ok(
    Object.freeze({
      originHz: space.tuning.originHz,
      log2HzPerStep,
      stepsPerPeriod,
      editableStepRange,
      standardOrigin,
      periodClasses,
      definition: ownedDefinition,
    }),
  );
}

export function standardPitchClassInfo(
  pitchClass: number,
): Result<PitchClassInfo, PitchSystemError> {
  if (!Number.isSafeInteger(pitchClass) || pitchClass < 0 || pitchClass > 11) {
    return err(
      pitchSystemError(
        'OutOfRange',
        'ピッチクラスは 0..11 の整数である必要があります。',
      ),
    );
  }
  const info = TWELVE_TONE_CLASSES[pitchClass];
  if (!info) {
    return err(
      pitchSystemError(
        'OutOfRange',
        'ピッチクラスは 0..11 の整数である必要があります。',
      ),
    );
  }
  return ok(info);
}

export function spellPitchClass(
  system: PitchSystem,
  pitch: PythagoreanMonzo,
): string | null {
  if (
    system.periodClasses === null ||
    system.standardOrigin?.classInPeriod !== 0 ||
    !Number.isSafeInteger(pitch.three)
  ) {
    return null;
  }

  return formatFifthsPosition(pitch.three);
}

function formatFifthsPosition(three: number): string | null {
  const position = three + 1;
  const letterIndex = positiveModulo(position, 7);
  const letter = 'FCGDAEB'[letterIndex];
  if (letter === undefined) return null;
  const accidentalCount = Math.floor(position / 7);
  if (accidentalCount === 0) return letter;

  const accidental = accidentalCount > 0 ? '♯' : '♭';
  const count = Math.abs(accidentalCount);
  return `${letter}${count <= 4 ? accidental.repeat(count) : `${accidental}×${count}`}`;
}

export function formatPythagoreanPitchClass(
  pitch: PythagoreanMonzo,
): Result<string, PitchError> {
  if (
    !Number.isSafeInteger(pitch.two) ||
    !Number.isSafeInteger(pitch.three) ||
    !Number.isSafeInteger(pitch.three + 1)
  ) {
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: '音高の指数が安全な整数の範囲外です。',
      }),
    );
  }
  const formatted = formatFifthsPosition(pitch.three);
  if (formatted === null) {
    return err(
      Object.freeze({
        code: 'OutOfRange',
        message: '五度列の音名を計算できません。',
      }),
    );
  }
  return ok(formatted);
}

export function standardScaleName(
  scale: ScaleDefinition,
): Result<string, ScaleError> {
  if (!isValidScale(scale)) {
    return err(
      Object.freeze({
        code: 'InvalidScale',
        message: '調号または長調・短調の指定が不正です。',
      }),
    );
  }
  const tonics =
    scale.mode === 'major' ? MAJOR_SCALE_TONICS : MINOR_SCALE_TONICS;
  const tonic = tonics[scale.fifths - SCALE_FIFTHS_MIN] ?? '';
  return ok(`${tonic}${scale.mode === 'major' ? 'メジャー' : 'マイナー'}`);
}

export function describeStep(
  system: PitchSystem,
  step: number,
  scale: ScaleDefinition | null = null,
): Result<StepInfo, PitchSystemError> {
  if (!Number.isSafeInteger(step)) {
    return err(
      pitchSystemError(
        'OutOfRange',
        '音高ステップが安全な整数ではありません。',
      ),
    );
  }
  if (
    system.log2HzPerStep === null ||
    system.stepsPerPeriod === null ||
    system.stepsPerPeriod <= 0
  ) {
    return err(
      pitchSystemError(
        'NonDiscreteSystem',
        'この音律には離散ステップがありません。',
      ),
    );
  }
  if (scale !== null && !isValidScale(scale)) {
    return err(
      pitchSystemError(
        'InvalidScale',
        '調号または長調・短調の指定が不正です。',
      ),
    );
  }

  const standardOrigin = system.standardOrigin;
  const periodPosition = standardOrigin
    ? standardOrigin.octave * system.stepsPerPeriod +
      standardOrigin.classInPeriod +
      step
    : step;
  if (!Number.isSafeInteger(periodPosition)) {
    return err(
      pitchSystemError(
        'OutOfRange',
        '周期内の音高位置が安全な整数の範囲外です。',
      ),
    );
  }
  const periodIndex = Math.floor(periodPosition / system.stepsPerPeriod);
  const stepInPeriod = positiveModulo(periodPosition, system.stepsPerPeriod);
  if (!Number.isSafeInteger(periodIndex)) {
    return err(
      pitchSystemError('OutOfRange', '周期番号が安全な整数の範囲外です。'),
    );
  }

  const pitchClass = system.periodClasses?.[stepInPeriod] ?? null;
  let noteName: string | null = null;
  if (pitchClass && standardOrigin)
    noteName = `${pitchClass.name}${periodIndex}`;

  let inScale: boolean | null = null;
  if (pitchClass && scale !== null) {
    const classes = scalePitchClasses(scale);
    if (!classes.ok) {
      return err(
        pitchSystemError(
          'InvalidScale',
          '調号または長調・短調の指定が不正です。',
        ),
      );
    }
    inScale = classes.value.some((pitchClass) => pitchClass === stepInPeriod);
  }

  return ok(
    Object.freeze({
      step,
      periodIndex,
      stepInPeriod,
      pitchClassName: pitchClass?.name ?? null,
      noteName,
      keyShape: pitchClass?.keyShape ?? null,
      colorIndex: pitchClass?.colorIndex ?? null,
      inScale,
    }),
  );
}
