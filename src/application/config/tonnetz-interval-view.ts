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

export type TonnetzIntervalQuality =
  'diminished' | 'minor' | 'perfect' | 'major' | 'augmented';

const PERFECT_INTERVAL_QUALITIES = [
  [-1, 'diminished'],
  [0, 'perfect'],
  [1, 'augmented'],
] as const satisfies readonly (readonly [number, TonnetzIntervalQuality])[];

const MAJOR_MINOR_INTERVAL_QUALITIES = [
  [-2, 'diminished'],
  [-1, 'minor'],
  [0, 'major'],
  [1, 'augmented'],
] as const satisfies readonly (readonly [number, TonnetzIntervalQuality])[];

export type TonnetzIntervalChoice = Readonly<{
  id: string;
  name: IntervalName;
  quality: TonnetzIntervalQuality;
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
    const qualities = isPerfectIntervalNumber(number)
      ? PERFECT_INTERVAL_QUALITIES
      : MAJOR_MINOR_INTERVAL_QUALITIES;
    for (const [alteration, quality] of qualities) {
      if (number === 1 && alteration === 0) continue;
      const name = Object.freeze({
        direction: 'up' as const,
        number,
        alteration,
      });
      const interval = intervalFromName(name);
      if (!interval.ok) continue;
      choices.push({
        id: `${number}:${alteration}`,
        name,
        quality,
        interval: interval.value,
        view: describeTonnetzInterval(space, interval.value),
      });
    }
  }
  return deepFreeze(choices);
}

export function findTonnetzIntervalChoice(
  choices: readonly TonnetzIntervalChoice[],
  interval: PythagoreanMonzo,
): TonnetzIntervalChoice | null {
  return (
    choices.find(
      (choice) =>
        choice.interval.two === interval.two &&
        choice.interval.three === interval.three,
    ) ?? null
  );
}
