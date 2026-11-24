import { describe, expect, test } from 'vitest';
import {
  describeTonnetzShape,
  formatMonzoRatio,
  parseMonzoRatio,
} from '../../src/application/config';
import {
  createDefaultSpace,
  DEFAULT_TONNETZ_SHAPE,
} from '../../src/composition/defaults';
import type { MusicalSpace, PythagoreanMonzo } from '../../src/core/model';
import { deepFreeze } from '../fixtures/project';

describe('C10 Pythagorean ratios and Tonnetz shape views', () => {
  test.each([
    [{ two: 5, three: -3 }, '32/27'],
    [{ two: -6, three: 4 }, '81/64'],
    [{ two: -1, three: 1 }, '3/2'],
    [{ two: 1, three: 0 }, '2/1'],
    [{ two: 0, three: 0 }, '1/1'],
    [{ two: 19, three: -12 }, '524288/531441'],
  ] as const)('formats %j as %s and parses it back', (monzo, ratio) => {
    const input = deepFreeze(monzo);
    expect(formatMonzoRatio(input)).toBe(ratio);
    expect(parseMonzoRatio(ratio)).toEqual({ ok: true, value: input });
  });

  test('accepts unreduced ratios and surrounding whitespace', () => {
    expect(parseMonzoRatio('  6 / 4  ')).toEqual({
      ok: true,
      value: { two: -1, three: 1 },
    });
    expect(parseMonzoRatio(' 2 ')).toEqual({
      ok: true,
      value: { two: 1, three: 0 },
    });
  });

  test.each(['0', '-1', '1/0', '2/-3', '1.5', 'abc'])(
    '%s is invalid',
    (text) => {
      expect(parseMonzoRatio(text)).toMatchObject({
        ok: false,
        error: { code: 'InvalidRatio' },
      });
    },
  );

  test('rejects ratios with primes other than two and three', () => {
    expect(parseMonzoRatio('5/4')).toMatchObject({
      ok: false,
      error: { code: 'NotThreeLimit' },
    });
  });

  test('rejects input longer than 200 characters', () => {
    expect(parseMonzoRatio(`1${' '.repeat(200)}`)).toMatchObject({
      ok: false,
      error: { code: 'InvalidRatio' },
    });
  });

  test('describes the default shape in semitone and horizontal rows', () => {
    const space = deepFreeze(createDefaultSpace());
    const shape = deepFreeze(DEFAULT_TONNETZ_SHAPE);
    expect(describeTonnetzShape(space, shape)).toEqual({
      axes: [
        { ratio: '32/27', steps: 3, horizontalRows: 4 },
        { ratio: '81/64', steps: 4, horizontalRows: -3 },
      ],
      edges: [
        { ratio: '32/27', steps: 3, horizontalRows: 4 },
        { ratio: '81/64', steps: 4, horizontalRows: -3 },
        { ratio: '3/2', steps: 7, horizontalRows: 1 },
      ],
    });
  });

  test('returns null horizontal rows for degenerate shapes and null steps for pure tuning', () => {
    const space = deepFreeze(createDefaultSpace());
    const degenerate = deepFreeze({
      ...DEFAULT_TONNETZ_SHAPE,
      axes: [
        { interval: { two: 5, three: -3 }, horizontalLength: 3 },
        { interval: { two: -6, three: 4 }, horizontalLength: 4 },
      ],
    } as const);
    const view = describeTonnetzShape(space, degenerate);
    expect(view.axes.map(({ horizontalRows }) => horizontalRows)).toEqual([
      null,
      null,
    ]);
    expect(view.edges.map(({ horizontalRows }) => horizontalRows)).toEqual([
      null,
      null,
      null,
    ]);

    const pureSpace: MusicalSpace = deepFreeze({
      tuning: {
        kind: 'generator-ratios',
        originHz: 440,
        generators: [
          { numerator: 2, denominator: 1 },
          { numerator: 3, denominator: 1 },
        ],
      },
    });
    expect(
      describeTonnetzShape(pureSpace, deepFreeze(DEFAULT_TONNETZ_SHAPE)).axes,
    ).toEqual([
      { ratio: '32/27', steps: null, horizontalRows: 4 },
      { ratio: '81/64', steps: null, horizontalRows: -3 },
    ]);
  });

  test('does not mutate monzo input values', () => {
    const input: PythagoreanMonzo = deepFreeze({ two: -6, three: 4 });
    expect(formatMonzoRatio(input)).toBe('81/64');
    expect(input).toEqual({ two: -6, three: 4 });
  });
});
