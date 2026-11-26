import { expect, test } from 'vitest';
import fc from 'fast-check';
import {
  buildTonnetzTransform,
  resolveTonnetzShape,
} from '../../src/core/geometry';
import {
  representGridStep,
  resolvePitch,
  samePitchPeriod,
} from '../../src/core/pitch';
import {
  createDefaultSpace,
  DEFAULT_TONNETZ_DEFORMATION,
  DEFAULT_TONNETZ_SHAPE_PRESETS,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';
import {
  SPELLED_ORTHOGONAL_SHAPE,
  SPELLED_TRIANGULAR_SHAPE,
} from '../fixtures/tonnetz-shapes';

const shapes = [
  DEFAULT_TONNETZ_SHAPE_PRESETS.orthogonal,
  DEFAULT_TONNETZ_SHAPE_PRESETS.triangular,
  DEFAULT_TONNETZ_SHAPE_PRESETS['wicki-hayden'],
  DEFAULT_TONNETZ_SHAPE_PRESETS['wicki-hayden-vertical'],
  DEFAULT_TONNETZ_SHAPE_PRESETS.janko,
  SPELLED_ORTHOGONAL_SHAPE,
  SPELLED_TRIANGULAR_SHAPE,
] as const;

test('C02 representatives stay deterministic and minimize X for every shape preset', () => {
  const space = deepFreeze(createDefaultSpace());
  const period = samePitchPeriod(space);
  if (!period.ok) throw new Error(period.error.code);
  fc.assert(
    fc.property(
      fc.constantFrom(...shapes),
      fc.integer({ min: -128, max: 128 }),
      fc.boolean(),
      fc.double({ min: -2, max: 2, noNaN: true, noDefaultInfinity: true }),
      fc.double({ min: 0.25, max: 4, noNaN: true, noDefaultInfinity: true }),
      (definition, step, mirrored, shear, stretch) => {
        const shape = resolveTonnetzShape(
          space,
          deepFreeze(definition),
          DEFAULT_TONNETZ_DEFORMATION,
        );
        if (!shape.ok) throw new Error(shape.error.code);
        const projectionFor = (targetStretch: number, targetShear: number) => {
          const transform = buildTonnetzTransform(
            space,
            deepFreeze({
              horizontalForm: shape.value.horizontalForm,
              horizontalScale: 1,
              originX: 0,
              deformation: {
                mirrored,
                stretch: targetStretch,
                shear: targetShear,
              },
            }),
            deepFreeze({
              referenceHz: space.tuning.originHz,
              referenceY: 0,
              pixelsPerOctave: 12,
            }),
          );
          if (!transform.ok) throw new Error(transform.error.code);
          return transform.value.projection;
        };
        const projection = deepFreeze(projectionFor(stretch, shear));
        const result = representGridStep(space, step, projection);
        if (!result.ok) throw new Error(result.error.code);
        expect(representGridStep(space, step, projection)).toEqual(result);
        expect(
          representGridStep(
            space,
            step,
            deepFreeze(projectionFor(stretch, shear)),
          ),
        ).toEqual(
          representGridStep(
            space,
            step,
            deepFreeze(projectionFor(stretch * 2, shear)),
          ),
        );
        const pitch = resolvePitch(space, deepFreeze(result.value));
        expect(pitch).toMatchObject({
          ok: true,
          value: { stepFromOrigin: step },
        });
        const { two: h2, three: h3 } = projection.horizontalForm;
        const x = h2 * result.value.two + h3 * result.value.three;
        for (let multiple = -5; multiple <= 5; multiple += 1) {
          const neighborX =
            h2 * (result.value.two + period.value.two * multiple) +
            h3 * (result.value.three + period.value.three * multiple);
          expect(Math.abs(x)).toBeLessThanOrEqual(Math.abs(neighborX) + 1e-8);
          if (Math.abs(Math.abs(x) - Math.abs(neighborX)) < 1e-8)
            expect(x).toBeLessThanOrEqual(neighborX + 1e-8);
        }
      },
    ),
  );
});
