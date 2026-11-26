import { describe, expect, test } from 'vitest';
import {
  describeTonnetzInterval,
  findTonnetzIntervalChoice,
  formatMonzoRatio,
  listTonnetzIntervalChoices,
} from '../../src/application/config';
import { createDefaultSpace } from '../../src/composition/defaults';
import type { MusicalSpace, PythagoreanMonzo } from '../../src/core/model';
import { deepFreeze } from '../fixtures/project';

describe('C10 Pythagorean ratios and Tonnetz interval views', () => {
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

  test('describes intervals with ratios and steps in the current tuning', () => {
    const space = deepFreeze(createDefaultSpace());
    expect(
      describeTonnetzInterval(space, deepFreeze({ two: 5, three: -3 })),
    ).toEqual({ ratio: '32/27', steps: 3 });
    expect(
      describeTonnetzInterval(space, deepFreeze({ two: 13, three: -8 })),
    ).toEqual({ ratio: '8192/6561', steps: 4 });
  });

  test('returns null steps when the tuning has no step count and null ratios out of range', () => {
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
      describeTonnetzInterval(pureSpace, deepFreeze({ two: 5, three: -3 })),
    ).toEqual({ ratio: '32/27', steps: null });
    expect(
      describeTonnetzInterval(
        deepFreeze(createDefaultSpace()),
        deepFreeze({ two: 257, three: 0 }),
      ).ratio,
    ).toBeNull();
  });

  test('lists deeply frozen interval choices in ascending interval order', () => {
    const space = deepFreeze(createDefaultSpace());
    const choices = listTonnetzIntervalChoices(space);
    expect(choices).toHaveLength(27);
    expect(choices[0]).toEqual({
      id: '1:-1',
      name: { direction: 'up', number: 1, alteration: -1 },
      quality: 'diminished',
      interval: { two: 11, three: -7 },
      view: { ratio: '2048/2187', steps: -1 },
    });
    expect(choices[1]).toEqual({
      id: '1:1',
      name: { direction: 'up', number: 1, alteration: 1 },
      quality: 'augmented',
      interval: { two: -11, three: 7 },
      view: { ratio: '2187/2048', steps: 1 },
    });
    expect(choices[26]).toEqual({
      id: '8:1',
      name: { direction: 'up', number: 8, alteration: 1 },
      quality: 'augmented',
      interval: { two: -10, three: 7 },
      view: { ratio: '2187/1024', steps: 13 },
    });

    const fifth = choices.find(
      ({ interval }) => interval.two === -1 && interval.three === 1,
    );
    const octave = choices.find(
      ({ interval }) => interval.two === 1 && interval.three === 0,
    );
    expect(fifth?.view).toEqual({ ratio: '3/2', steps: 7 });
    expect(octave?.view).toEqual({ ratio: '2/1', steps: 12 });
    expect(
      choices.some(
        ({ interval }) => interval.two === 0 && interval.three === 0,
      ),
    ).toBe(false);
    expect(
      new Set(
        choices.map(({ interval }) => `${interval.two},${interval.three}`),
      ).size,
    ).toBe(27);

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
    const pureChoices = listTonnetzIntervalChoices(pureSpace);
    expect(pureChoices).toHaveLength(27);
    expect(pureChoices.every(({ view }) => view.steps === null)).toBe(true);
    for (const orderedChoices of [choices, pureChoices]) {
      for (let index = 1; index < orderedChoices.length; index += 1) {
        const previous = orderedChoices[index - 1]!.name;
        const current = orderedChoices[index]!.name;
        expect(
          current.number > previous.number ||
            (current.number === previous.number &&
              current.alteration > previous.alteration),
        ).toBe(true);
      }
    }
    expect(Object.isFrozen(choices)).toBe(true);
    for (const choice of choices) {
      expect(Object.isFrozen(choice)).toBe(true);
      expect(Object.isFrozen(choice.name)).toBe(true);
      expect(Object.isFrozen(choice.interval)).toBe(true);
      expect(Object.isFrozen(choice.view)).toBe(true);
    }
  });

  test('finds interval choices by their monzo values', () => {
    const choices = listTonnetzIntervalChoices(
      deepFreeze(createDefaultSpace()),
    );
    const fifth = findTonnetzIntervalChoice(
      choices,
      deepFreeze({ two: -1, three: 1 }),
    );
    expect(fifth).toMatchObject({ id: '5:0', quality: 'perfect' });
    const minorThird = findTonnetzIntervalChoice(
      choices,
      deepFreeze({ two: 5, three: -3 }),
    );
    expect(minorThird).toMatchObject({ id: '3:-1', quality: 'minor' });
    expect(
      findTonnetzIntervalChoice(choices, deepFreeze({ two: 1, three: -1 })),
    ).toBeNull();
    expect(
      findTonnetzIntervalChoice(choices, deepFreeze({ two: -2, three: 2 })),
    ).toBeNull();
  });

  test('does not mutate monzo input values', () => {
    const input: PythagoreanMonzo = deepFreeze({ two: -6, three: 4 });
    expect(formatMonzoRatio(input)).toBe('81/64');
    expect(input).toEqual({ two: -6, three: 4 });
  });
});
