import { err, ok } from '../model';
import type { PythagoreanMonzo, Result } from '../model';
import type { IntervalName, IntervalNameError } from './types';

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE = -MAX_SAFE;

function intervalError(
  code: IntervalNameError['code'],
  message: string,
): IntervalNameError {
  return Object.freeze({ code, message });
}

function isSafeBigInt(value: bigint): boolean {
  return value >= MIN_SAFE && value <= MAX_SAFE;
}

function isPerfectClass(step: number): boolean {
  return step === 0 || step === 3 || step === 4;
}

function referenceFifthCount(number: number): number {
  switch ((number - 1) % 7) {
    case 0:
      return 0;
    case 1:
      return 2;
    case 2:
      return 4;
    case 3:
      return -1;
    case 4:
      return 1;
    case 5:
      return 3;
    default:
      return 5;
  }
}

export function isPerfectIntervalNumber(number: number): boolean {
  return (
    Number.isSafeInteger(number) &&
    number >= 1 &&
    isPerfectClass((number - 1) % 7)
  );
}

export function nameInterval(
  interval: PythagoreanMonzo,
): Result<IntervalName, IntervalNameError> {
  if (
    !Number.isSafeInteger(interval.two) ||
    !Number.isSafeInteger(interval.three)
  )
    return err(
      intervalError('OutOfRange', '音程の指数が安全な整数の範囲外です。'),
    );

  const writtenL = 7n * BigInt(interval.two) + 11n * BigInt(interval.three);
  if (!isSafeBigInt(writtenL))
    return err(intervalError('OutOfRange', '音程の度数が範囲外です。'));

  const direction = writtenL < 0n ? 'down' : 'up';
  const sign = direction === 'down' ? -1n : 1n;
  const length = writtenL * sign;
  const numberBig = length + 1n;
  if (!isSafeBigInt(numberBig))
    return err(intervalError('OutOfRange', '音程の度数が範囲外です。'));

  const number = Number(numberBig);
  const fifthCount = BigInt(interval.three) * sign;
  const difference = fifthCount - BigInt(referenceFifthCount(number));
  const alteration = difference / 7n;

  return ok(
    Object.freeze({
      direction,
      number,
      alteration: Number(alteration),
    }),
  );
}

export function intervalFromName(
  name: IntervalName,
): Result<PythagoreanMonzo, IntervalNameError> {
  if (
    (name.direction !== 'up' && name.direction !== 'down') ||
    !Number.isSafeInteger(name.number) ||
    name.number < 1 ||
    !Number.isSafeInteger(name.alteration)
  )
    return err(
      intervalError('InvalidIntervalName', '音程の名前が正しくありません。'),
    );

  const length = BigInt(name.number) - 1n;
  const fifthCount =
    BigInt(referenceFifthCount(name.number)) + 7n * BigInt(name.alteration);
  const twoNumerator = length - 11n * fifthCount;

  const sign = name.direction === 'down' ? -1n : 1n;
  const two = (twoNumerator / 7n) * sign;
  const three = fifthCount * sign;
  if (!isSafeBigInt(two) || !isSafeBigInt(three))
    return err(
      intervalError('OutOfRange', '音程の指数が安全な整数の範囲外です。'),
    );

  return ok(Object.freeze({ two: Number(two), three: Number(three) }));
}
