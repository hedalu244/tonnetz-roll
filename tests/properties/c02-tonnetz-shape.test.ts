import { expect, test } from 'vitest';
import fc from 'fast-check';
import { buildTonnetzShape } from '../../src/core/geometry';
import { representGridStep, resolvePitch } from '../../src/core/pitch';
import { createDefaultSpace } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

test('C02 representatives stay deterministic and minimize X for every shape', () => {
  const space = deepFreeze(createDefaultSpace());
  fc.assert(
    fc.property(
      fc.constantFrom(
        'orthogonal' as const,
        'triangular' as const,
        'wicki-hayden' as const,
        'janko' as const,
      ),
      fc.integer({ min: -200, max: 200 }),
      fc.integer({ min: -128, max: 128 }),
      fc.boolean(),
      (preset, shearHundredths, step, mirrored) => {
        const shape = buildTonnetzShape(
          space,
          deepFreeze({ preset, shear: shearHundredths / 100, mirrored }),
        );
        if (!shape.ok) throw new Error(shape.error.code);
        const projection = deepFreeze({
          basisId: space.basis.id,
          horizontalForm: shape.value.horizontalForm,
        });
        const result = representGridStep(space, step, projection);
        if (!result.ok) throw new Error(result.error.code);
        expect(representGridStep(space, step, projection)).toEqual(result);
        const pitch = resolvePitch(space, deepFreeze(result.value));
        expect(pitch).toMatchObject({
          ok: true,
          value: { stepFromOrigin: step },
        });
        const [h0, h1] = projection.horizontalForm;
        const coord = result.value.coord;
        const x = h0 * coord.u + h1 * coord.v;
        for (const period of [-1, 1]) {
          const neighborX =
            h0 * (coord.u + 4 * period) + h1 * (coord.v - 3 * period);
          expect(Math.abs(x)).toBeLessThanOrEqual(Math.abs(neighborX) + 1e-8);
          if (Math.abs(Math.abs(x) - Math.abs(neighborX)) < 1e-8)
            expect(x).toBeLessThanOrEqual(neighborX + 1e-8);
        }
      },
    ),
  );
});
