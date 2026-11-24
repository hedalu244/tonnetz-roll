import { describe, expect, test } from 'vitest';
import {
  describeTonnetzShape,
  formatMonzoRatio,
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
    [
      { two: 256, three: 0 },
      '115792089237316195423570985008687907853269984665640564039457584007913129639936/1',
    ],
    [{ two: 257, three: 0 }, null],
    [{ two: 0, three: -257 }, null],
  ] as const)('formats %j as %s', (monzo, ratio) => {
    const input = deepFreeze(monzo);
    expect(formatMonzoRatio(input)).toBe(ratio);
  });

  test('describes the default shape in semitone and horizontal rows', () => {
    const space = deepFreeze(createDefaultSpace());
    const shape = deepFreeze(DEFAULT_TONNETZ_SHAPE);
    expect(describeTonnetzShape(space, shape)).toEqual({
      axes: [
        { steps: 3, horizontalRows: 4 },
        { steps: 4, horizontalRows: -3 },
      ],
      edges: [
        { steps: 3, horizontalRows: 4 },
        { steps: 4, horizontalRows: -3 },
        { steps: 7, horizontalRows: 1 },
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
      { steps: null, horizontalRows: 4 },
      { steps: null, horizontalRows: -3 },
    ]);
  });

  test('does not mutate monzo input values', () => {
    const input: PythagoreanMonzo = deepFreeze({ two: -6, three: 4 });
    expect(formatMonzoRatio(input)).toBe('81/64');
    expect(input).toEqual({ two: -6, three: 4 });
  });
});
