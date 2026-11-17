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
    stepsPerPeriod?: number;
  }> = {},
): Readonly<{
  space: MusicalSpace;
  projection: RepresentativeProjection;
  system: PitchSystem;
}> {
  const base = createDefaultSpace();
  const stepsPerPeriod = options.stepsPerPeriod ?? 12;
  const space: MusicalSpace = {
    basis: base.basis,
    tuning: {
      kind: 'equal-step',
      originHz: base.tuning.originHz,
      periodRatio: { numerator: 2, denominator: 1 },
      stepsPerPeriod,
      generatorSteps: [7, stepsPerPeriod - 7],
    },
  };
  const projection: RepresentativeProjection = {
    basisId: space.basis.id,
    horizontalForm: [4, -3],
  };
  const system = createDefaultPitchSystem(space);
  return Object.freeze({ space, projection, system });
}
