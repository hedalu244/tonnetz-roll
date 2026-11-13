import type {
  MeterPoint,
  ScalePoint,
  TempoPoint,
  Tick,
  ValidationIssue,
} from '../types';
import { addIssue, readArray, readRecord } from './shared';
import { readScale } from '../key-signature';

function readMapTick(
  value: unknown,
  path: string,
  previous: number | undefined,
  issues: ValidationIssue[],
): Tick {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    addIssue(
      issues,
      path,
      'invalid-map-tick',
      'map tick は非負の安全な整数である必要があります。',
    );
    return 0 as Tick;
  }

  if (previous !== undefined && value <= previous) {
    addIssue(
      issues,
      path,
      value === previous ? 'duplicate-map-tick' : 'map-not-increasing',
      'map tick は重複せず昇順である必要があります。',
    );
  }

  return value as Tick;
}

function readOrderedMapPoints<T>(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
  readPoint: (
    rawPoint: unknown,
    pointPath: string,
    readTick: (value: unknown, tickPath: string) => Tick,
  ) => T,
): readonly T[] {
  const invalidCode =
    path === 'tempoMap'
      ? 'invalid-tempo-map'
      : path === 'meterMap'
        ? 'invalid-meter-map'
        : 'invalid-scale-map';
  const points = readArray(
    value,
    path,
    invalidCode,
    `${path} は配列である必要があります。`,
    issues,
  );
  let previous: number | undefined;
  const readTick = (tick: unknown, tickPath: string): Tick => {
    const result = readMapTick(tick, tickPath, previous, issues);
    if (typeof tick === 'number' && Number.isSafeInteger(tick) && tick >= 0) {
      previous = tick;
    }
    return result;
  };

  return Array.from(points, (rawPoint, index) =>
    readPoint(rawPoint, `${path}[${index}]`, readTick),
  );
}

export function readTempoMap(
  value: unknown,
  issues: ValidationIssue[],
): readonly TempoPoint[] {
  return readOrderedMapPoints(
    value,
    'tempoMap',
    issues,
    (rawPoint, path, readTick) => {
      const record = readRecord(
        rawPoint,
        path,
        'invalid-map-point',
        'tempo point はオブジェクトである必要があります。',
        issues,
      );
      const at = readTick(record.at, `${path}.at`);
      const tempo = record.microsecondsPerQuarter;
      if (typeof tempo !== 'number' || !Number.isFinite(tempo) || tempo <= 0) {
        addIssue(
          issues,
          `${path}.microsecondsPerQuarter`,
          'invalid-tempo',
          'microsecondsPerQuarter は有限の正数である必要があります。',
        );
      }
      return {
        at,
        microsecondsPerQuarter:
          typeof tempo === 'number' && Number.isFinite(tempo) && tempo > 0
            ? tempo
            : 500000,
      };
    },
  );
}

function isPositivePowerOfTwo(value: number): boolean {
  if (!Number.isInteger(value) || value <= 0 || !Number.isFinite(value)) {
    return false;
  }

  const exponent = Math.log2(value);
  return Number.isInteger(exponent) && 2 ** exponent === value;
}

export function readMeterMap(
  value: unknown,
  issues: ValidationIssue[],
): readonly MeterPoint[] {
  return readOrderedMapPoints(
    value,
    'meterMap',
    issues,
    (rawPoint, path, readTick) => {
      const record = readRecord(
        rawPoint,
        path,
        'invalid-map-point',
        'meter point はオブジェクトである必要があります。',
        issues,
      );
      const at = readTick(record.at, `${path}.at`);

      const numerator = record.numerator;
      if (
        typeof numerator !== 'number' ||
        !Number.isInteger(numerator) ||
        numerator <= 0
      ) {
        addIssue(
          issues,
          `${path}.numerator`,
          'invalid-meter-numerator',
          'meter numerator は正の整数である必要があります。',
        );
      }
      const denominator = record.denominator;
      if (
        typeof denominator !== 'number' ||
        !isPositivePowerOfTwo(denominator)
      ) {
        addIssue(
          issues,
          `${path}.denominator`,
          'invalid-meter-denominator',
          'meter denominator は正の 2 のべき乗である必要があります。',
        );
      }
      return {
        at,
        numerator:
          typeof numerator === 'number' &&
          Number.isInteger(numerator) &&
          numerator > 0
            ? numerator
            : 4,
        denominator:
          typeof denominator === 'number' && isPositivePowerOfTwo(denominator)
            ? denominator
            : 4,
      };
    },
  );
}

export function readScaleMap(
  value: unknown,
  issues: ValidationIssue[],
): readonly ScalePoint[] {
  return readOrderedMapPoints(
    value,
    'scaleMap',
    issues,
    (rawPoint, path, readTick) => {
      const record = readRecord(
        rawPoint,
        path,
        'invalid-scale',
        'scale point は at と scale だけを持つオブジェクトである必要があります。',
        issues,
      );
      const keys = Reflect.ownKeys(record);
      if (
        keys.length !== 2 ||
        !keys.includes('at') ||
        !keys.includes('scale')
      ) {
        addIssue(
          issues,
          path,
          'invalid-scale',
          'scale point は at と scale だけを持つ必要があります。',
        );
      }
      const at = readTick(record.at, `${path}.at`);
      const scale = readScale(record.scale, `${path}.scale`, issues);
      return { at, scale };
    },
  );
}
