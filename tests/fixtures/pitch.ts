import {
  createDefaultPitchSystem,
  createDefaultSpace,
} from '../../src/composition/defaults';
import type {
  MusicalSpace,
  RepresentativeProjection,
} from '../../src/core/model';
import type { PitchSystem } from '../../src/core/pitch';

export function createPitchSystemFixture(
  options: Readonly<{
    stepsPerPeriod?: 12 | 19;
  }> = {},
): Readonly<{
  space: MusicalSpace;
  projection: RepresentativeProjection;
  system: PitchSystem;
}> {
  const base = createDefaultSpace();
  const stepsPerPeriod = options.stepsPerPeriod ?? 12;
  const space: MusicalSpace = {
    tuning: {
      kind: 'equal-step',
      originHz: base.tuning.originHz,
      periodRatio: { numerator: 2, denominator: 1 },
      stepsPerPeriod,
      generatorSteps: stepsPerPeriod === 19 ? [19, 30] : [12, 19],
    },
  };
  const projection: RepresentativeProjection = {
    horizontalForm: { two: 3.5, three: 4.5 },
  };
  const system = createDefaultPitchSystem(space);
  return Object.freeze({ space, projection, system });
}
