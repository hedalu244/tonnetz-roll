import { greatestCommonDivisor } from '../values';
import type {
  BasisDefinition,
  BasisId,
  MusicalSpace,
  PythagoreanMonzo,
  Ratio,
  Tuning,
  ValidationIssue,
} from '../types';
import {
  addIssue,
  readArray,
  readRecord,
  readSafeInteger,
  readString,
} from './shared';

function readRatio(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): Ratio {
  const record = readRecord(
    value,
    path,
    'invalid-ratio',
    'ratio はオブジェクトである必要があります。',
    issues,
  );
  const numerator = record.numerator;
  const denominator = record.denominator;
  let valid = true;

  if (
    typeof numerator !== 'number' ||
    !Number.isSafeInteger(numerator) ||
    numerator < 1
  ) {
    addIssue(
      issues,
      `${path}.numerator`,
      'invalid-ratio-numerator',
      'ratio の分子は正の安全な整数である必要があります。',
    );
    valid = false;
  }
  if (
    typeof denominator !== 'number' ||
    !Number.isSafeInteger(denominator) ||
    denominator < 1
  ) {
    addIssue(
      issues,
      `${path}.denominator`,
      'invalid-ratio-denominator',
      'ratio の分母は正の安全な整数である必要があります。',
    );
    valid = false;
  }

  if (!valid) {
    return { numerator: 1, denominator: 1 };
  }

  const safeNumerator = numerator as number;
  const safeDenominator = denominator as number;
  if (greatestCommonDivisor(safeNumerator, safeDenominator) !== 1) {
    addIssue(
      issues,
      path,
      'ratio-not-reduced',
      '保存する ratio は既約である必要があります。',
    );
  }

  return { numerator: safeNumerator, denominator: safeDenominator };
}

function readMonzo(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
): Readonly<{ value: PythagoreanMonzo; valid: boolean }> {
  const record = readRecord(
    value,
    path,
    'invalid-generator',
    '基底の生成元はオブジェクトである必要があります。',
    issues,
  );
  const before = issues.length;
  const two = readSafeInteger(
    record.two,
    `${path}.two`,
    'invalid-generator-exponent',
    '2 の指数',
    issues,
  );
  const three = readSafeInteger(
    record.three,
    `${path}.three`,
    'invalid-generator-exponent',
    '3 の指数',
    issues,
  );

  return {
    value: { two, three },
    valid: issues.length === before,
  };
}

function readBasis(value: unknown, issues: ValidationIssue[]): BasisDefinition {
  const record = readRecord(
    value,
    'space.basis',
    'invalid-basis',
    'basis はオブジェクトである必要があります。',
    issues,
  );
  const rawId = record.id;
  const id = readString(
    rawId,
    'space.basis.id',
    'invalid-basis-id',
    'empty-basis-id',
    'basis ID',
    issues,
  ) as BasisId;
  const rawGenerators = record.generators;
  const generatorValues = readArray(
    rawGenerators,
    'space.basis.generators',
    'invalid-basis-generators',
    '基底には 2 個の生成元が必要です。',
    issues,
  );
  if (generatorValues.length !== 2) {
    addIssue(
      issues,
      'space.basis.generators',
      'invalid-basis-generators',
      '基底には 2 個の生成元が必要です。',
    );
  }

  const first = readMonzo(
    generatorValues[0],
    'space.basis.generators[0]',
    issues,
  );
  const second = readMonzo(
    generatorValues[1],
    'space.basis.generators[1]',
    issues,
  );
  if (
    generatorValues.length === 2 &&
    first.valid &&
    second.valid &&
    BigInt(first.value.two) * BigInt(second.value.three) -
      BigInt(second.value.two) * BigInt(first.value.three) ===
      0n
  ) {
    addIssue(
      issues,
      'space.basis.generators',
      'degenerate-basis',
      '基底の 2 つの生成元は一次独立である必要があります。',
    );
  }

  return {
    id,
    generators: [first.value, second.value],
  };
}

function readTuning(value: unknown, issues: ValidationIssue[]): Tuning {
  const record = readRecord(
    value,
    'space.tuning',
    'invalid-tuning',
    'tuning はオブジェクトである必要があります。',
    issues,
  );
  const originHz = record.originHz;
  if (
    typeof originHz !== 'number' ||
    !Number.isFinite(originHz) ||
    originHz <= 0
  ) {
    addIssue(
      issues,
      'space.tuning.originHz',
      'invalid-origin-hz',
      'originHz は有限の正数である必要があります。',
    );
  }
  const validOriginHz =
    typeof originHz === 'number' && Number.isFinite(originHz) && originHz > 0
      ? originHz
      : 440;

  if (record.kind === 'equal-step') {
    const periodRatio = readRatio(
      record.periodRatio,
      'space.tuning.periodRatio',
      issues,
    );
    if (periodRatio.numerator <= periodRatio.denominator) {
      addIssue(
        issues,
        'space.tuning.periodRatio',
        'period-ratio-not-greater-than-one',
        'periodRatio は 1 より大きい必要があります。',
      );
    }

    const stepsPerPeriod = record.stepsPerPeriod;
    if (
      typeof stepsPerPeriod !== 'number' ||
      !Number.isInteger(stepsPerPeriod) ||
      stepsPerPeriod <= 0
    ) {
      addIssue(
        issues,
        'space.tuning.stepsPerPeriod',
        'invalid-steps-per-period',
        'stepsPerPeriod は正の整数である必要があります。',
      );
    }

    const rawGeneratorSteps = readArray(
      record.generatorSteps,
      'space.tuning.generatorSteps',
      'invalid-generator-steps',
      'generatorSteps は 2 個の整数である必要があります。',
      issues,
    );
    if (rawGeneratorSteps.length !== 2) {
      addIssue(
        issues,
        'space.tuning.generatorSteps',
        'invalid-generator-steps',
        'generatorSteps は 2 個の整数である必要があります。',
      );
    }
    const generatorSteps = Array.from(
      rawGeneratorSteps.slice(0, 2),
      (step, index) => {
        if (typeof step !== 'number' || !Number.isInteger(step)) {
          addIssue(
            issues,
            `space.tuning.generatorSteps[${index}]`,
            'invalid-generator-steps',
            'generator step は整数である必要があります。',
          );
          return 0;
        }
        return step;
      },
    );
    const firstStep = generatorSteps[0] ?? 0;
    const secondStep = generatorSteps[1] ?? 0;
    if (rawGeneratorSteps.length === 2 && firstStep === 0 && secondStep === 0) {
      addIssue(
        issues,
        'space.tuning.generatorSteps',
        'zero-generator-steps',
        'generatorSteps を両方 0 にはできません。',
      );
    }

    return {
      kind: 'equal-step',
      originHz: validOriginHz,
      periodRatio,
      stepsPerPeriod:
        typeof stepsPerPeriod === 'number' && Number.isInteger(stepsPerPeriod)
          ? stepsPerPeriod
          : 1,
      generatorSteps: [firstStep, secondStep],
    };
  }

  if (record.kind === 'generator-ratios') {
    const rawGenerators = readArray(
      record.generators,
      'space.tuning.generators',
      'invalid-generator-ratios',
      'generator-ratios tuning には 2 個の比が必要です。',
      issues,
    );
    if (rawGenerators.length !== 2) {
      addIssue(
        issues,
        'space.tuning.generators',
        'invalid-generator-ratios',
        'generator-ratios tuning には 2 個の比が必要です。',
      );
    }
    const generators = [
      readRatio(rawGenerators[0], 'space.tuning.generators[0]', issues),
      readRatio(rawGenerators[1], 'space.tuning.generators[1]', issues),
    ] as const;
    generators.forEach((ratio, index) => {
      if (ratio.numerator === ratio.denominator) {
        addIssue(
          issues,
          `space.tuning.generators[${index}]`,
          'unit-generator-ratio',
          '生成元の比は 1 以外である必要があります。',
        );
      }
    });
    return {
      kind: 'generator-ratios',
      originHz: validOriginHz,
      generators,
    };
  }

  addIssue(
    issues,
    'space.tuning.kind',
    'invalid-tuning-kind',
    'tuning kind が認識できません。',
  );
  return {
    kind: 'equal-step',
    originHz: validOriginHz,
    periodRatio: { numerator: 2, denominator: 1 },
    stepsPerPeriod: 12,
    generatorSteps: [7, 4],
  };
}

export function readSpace(
  value: unknown,
  issues: ValidationIssue[],
): MusicalSpace {
  const record = readRecord(
    value,
    'space',
    'invalid-space',
    'space はオブジェクトである必要があります。',
    issues,
  );
  return {
    basis: readBasis(record.basis, issues),
    tuning: readTuning(record.tuning, issues),
  };
}
