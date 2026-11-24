import { expect, test } from 'vitest';
import fc from 'fast-check';
import {
  formatMonzoRatio,
  parseMonzoRatio,
} from '../../src/application/config';
import { deepFreeze } from '../fixtures/project';

test('C10 formatted three-limit ratios parse back for exponents from -60 to 60', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: -60, max: 60 }),
      fc.integer({ min: -60, max: 60 }),
      (two, three) => {
        const pitch = deepFreeze({ two, three });
        const parsed = parseMonzoRatio(formatMonzoRatio(pitch));
        expect(parsed).toEqual({ ok: true, value: pitch });
      },
    ),
  );
});
