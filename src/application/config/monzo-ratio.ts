import { err, ok } from '../../core/model';
import type { PythagoreanMonzo, Result } from '../../core/model';

export type MonzoRatioError = Readonly<{
  code: 'InvalidRatio' | 'NotThreeLimit';
  message: string;
}>;

function powerOfTwo(exponent: number): bigint {
  return 2n ** BigInt(exponent);
}

function powerOfThree(exponent: number): bigint {
  return 3n ** BigInt(exponent);
}

export function formatMonzoRatio(pitch: PythagoreanMonzo): string {
  const numerator =
    powerOfTwo(Math.max(pitch.two, 0)) * powerOfThree(Math.max(pitch.three, 0));
  const denominator =
    powerOfTwo(Math.max(-pitch.two, 0)) *
    powerOfThree(Math.max(-pitch.three, 0));
  return `${numerator}/${denominator}`;
}

function factor(
  value: bigint,
  prime: bigint,
): Readonly<{
  exponent: number;
  remainder: bigint;
}> {
  let remainder = value;
  let exponent = 0;
  while (remainder % prime === 0n) {
    remainder /= prime;
    exponent += 1;
  }
  return { exponent, remainder };
}

function ratioError(
  code: MonzoRatioError['code'],
  message: string,
): Result<PythagoreanMonzo, MonzoRatioError> {
  return err(Object.freeze({ code, message }));
}

export function parseMonzoRatio(
  text: string,
): Result<PythagoreanMonzo, MonzoRatioError> {
  if (text.length > 200)
    return ratioError('InvalidRatio', '比は200文字以内で入力してください。');
  const input = text.trim();

  const match = /^([+-]?\d+)(?:\s*\/\s*([+-]?\d+))?$/.exec(input);
  if (match === null)
    return ratioError('InvalidRatio', '比の形式が正しくありません。');

  const numerator = BigInt(match[1]!);
  const denominator = match[2] === undefined ? 1n : BigInt(match[2]);
  if (numerator <= 0n || denominator <= 0n)
    return ratioError(
      'InvalidRatio',
      '比の分子と分母は正の整数にしてください。',
    );

  const numeratorTwo = factor(numerator, 2n);
  const numeratorThree = factor(numeratorTwo.remainder, 3n);
  const denominatorTwo = factor(denominator, 2n);
  const denominatorThree = factor(denominatorTwo.remainder, 3n);
  if (numeratorThree.remainder !== 1n || denominatorThree.remainder !== 1n)
    return ratioError('NotThreeLimit', '比には2と3以外の素因数を使えません。');

  const two = numeratorTwo.exponent - denominatorTwo.exponent;
  const three = numeratorThree.exponent - denominatorThree.exponent;
  if (!Number.isSafeInteger(two) || !Number.isSafeInteger(three))
    return ratioError('InvalidRatio', '比の指数が安全な整数の範囲外です。');
  return ok(Object.freeze({ two, three }));
}
