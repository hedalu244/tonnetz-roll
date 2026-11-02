import fc from 'fast-check';
import { expect, test } from 'vitest';
import {
  resolveAppearance,
  resolveNoteStyle,
} from '../../src/application/config';
import type { NoteStyleInput } from '../../src/application/config';
import {
  createDefaultAppConfig,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const config = createDefaultAppConfig();
const appearance = resolveAppearance(
  deepFreeze({ ...config.appearance, velocityShading: 'lightness' }),
  createThemePresets(),
);

test('velocity lightness is monotone and preserves chroma, hue, and alpha', () => {
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 127 }),
      fc.integer({ min: 1, max: 127 }),
      (firstVelocity, secondVelocity) => {
        const makeStyle = (velocity: number) => {
          const input: NoteStyleInput = deepFreeze({
            pitchClass: 5,
            inScale: true,
            trackColorIndex: 3,
            velocity,
            selected: false,
            glowLevel: 'none',
            preview: false,
          });
          const result = resolveNoteStyle(input, appearance);
          expect(result.ok).toBe(true);
          if (!result.ok) throw new Error('valid velocity style failed');
          return result.value.fill;
        };

        const lower = makeStyle(Math.min(firstVelocity, secondVelocity));
        const higher = makeStyle(Math.max(firstVelocity, secondVelocity));
        expect(lower.l).toBeLessThanOrEqual(higher.l);
        expect(lower.c).toBe(higher.c);
        expect(lower.h).toBe(higher.h);
        expect(lower.alpha).toBe(higher.alpha);
      },
    ),
  );
});

test('identity modulation and disabled dimming preserve the style across scale membership', () => {
  const unchanged = resolveAppearance(
    deepFreeze({
      ...config.appearance,
      dimOutOfScaleNotes: false,
      dimOutOfScaleKeys: false,
      idleModulation: { lightnessScale: 1, lightnessOffset: 0, chromaScale: 1 },
      glowModulation: { lightnessScale: 1, lightnessOffset: 0, chromaScale: 1 },
    }),
    createThemePresets(),
  );
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: 11 }),
      fc.integer({ min: 1, max: 127 }),
      (pitchClass, velocity) => {
        const styleFor = (inScale: boolean) =>
          resolveNoteStyle(
            deepFreeze({
              pitchClass,
              inScale,
              trackColorIndex: 2,
              velocity,
              selected: false,
              glowLevel: 'none',
              preview: false,
            }),
            unchanged,
          );
        const inScale = styleFor(true);
        const outsideScale = styleFor(false);
        expect(inScale.ok && outsideScale.ok).toBe(true);
        if (inScale.ok && outsideScale.ok)
          expect(outsideScale.value).toEqual(inScale.value);
      },
    ),
  );
});
