import type { MusicalSpace, PythagoreanMonzo } from '../../core/model';
import { resolvePitch } from '../../core/pitch';
import type { IntervalName } from '../../core/pitch';
import { intervalFromName, isPerfectIntervalNumber } from '../../core/pitch';
import { deepFreeze } from './deep-freeze';
import { formatMonzoRatio } from './monzo-ratio';

export type TonnetzIntervalView = Readonly<{
  ratio: string | null;
  steps: number | null;
}>;

export type TonnetzIntervalChoice = Readonly<{
  name: IntervalName;
  interval: PythagoreanMonzo;
  view: TonnetzIntervalView;
}>;

export function describeTonnetzInterval(
  space: MusicalSpace,
  interval: PythagoreanMonzo,
): TonnetzIntervalView {
  const pitch = resolvePitch(space, interval);
  return Object.freeze({
    ratio: formatMonzoRatio(interval),
    steps: pitch.ok ? pitch.value.stepFromOrigin : null,
  });
}

export function listTonnetzIntervalChoices(
  space: MusicalSpace,
): readonly TonnetzIntervalChoice[] {
  const choices: TonnetzIntervalChoice[] = [];
  for (let number = 1; number <= 8; number += 1) {
    const perfect = isPerfectIntervalNumber(number);
    const alterations = perfect ? [-1, 0, 1] : [-2, -1, 0, 1];
    for (const alteration of alterations) {
      if (number === 1 && alteration === 0) continue;
      const name = Object.freeze({
        direction: 'up' as const,
        number,
        alteration,
      });
      const interval = intervalFromName(name);
      if (!interval.ok) continue;
      choices.push({
        name,
        interval: interval.value,
        view: describeTonnetzInterval(space, interval.value),
      });
    }
  }
  return deepFreeze(choices);
}
