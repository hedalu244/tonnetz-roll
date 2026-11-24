import type { PythagoreanMonzo } from '../../core/model';

const MAX_RATIO_EXPONENT = 256;

function powerOfTwo(exponent: number): bigint {
  return 2n ** BigInt(exponent);
}

function powerOfThree(exponent: number): bigint {
  return 3n ** BigInt(exponent);
}

export function formatMonzoRatio(pitch: PythagoreanMonzo): string | null {
  if (Math.max(Math.abs(pitch.two), Math.abs(pitch.three)) > MAX_RATIO_EXPONENT)
    return null;
  const numerator =
    powerOfTwo(Math.max(pitch.two, 0)) * powerOfThree(Math.max(pitch.three, 0));
  const denominator =
    powerOfTwo(Math.max(-pitch.two, 0)) *
    powerOfThree(Math.max(-pitch.three, 0));
  return `${numerator}/${denominator}`;
}
