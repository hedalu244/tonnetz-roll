import fc from 'fast-check';
import { expect, test } from 'vitest';
import {
  applyConfigPatch,
  resolveAppearance,
  resolveNoteStyle,
  resolveSurfaceStyle,
} from '../../src/application/config';
import type {
  AppearancePatch,
  NoteStyleInput,
  SurfaceStyleInput,
} from '../../src/application/config';
import {
  createDefaultAppConfig,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const config = createDefaultAppConfig();
const themes = createThemePresets();

function appearanceWith(patch: AppearancePatch) {
  const result = applyConfigPatch(config, deepFreeze({ appearance: patch }));
  if (!result.ok) throw new Error('valid property configuration rejected');
  return resolveAppearance(result.value.appearance, themes);
}

test('velocity lightness is monotone and preserves chroma, hue, and alpha', () => {
  const appearance = appearanceWith({
    notes: {
      source: 'solid',
      velocity: { mode: 'lightness', minLightnessRatio: 0.35 },
    },
  });
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 127 }),
      fc.integer({ min: 1, max: 127 }),
      (first, second) => {
        const styleFor = (velocity: number) => {
          const input: NoteStyleInput = deepFreeze({
            pitchClass: 5,
            inScale: true,
            trackColor: null,
            velocity,
            selected: false,
            preview: false,
          });
          const result = resolveNoteStyle(input, appearance);
          expect(result.ok).toBe(true);
          if (!result.ok) throw new Error('valid velocity style failed');
          return result.value.fill;
        };
        const low = styleFor(Math.min(first, second));
        const high = styleFor(Math.max(first, second));
        expect(low.l).toBeLessThanOrEqual(high.l);
        expect(low.c).toBe(high.c);
        expect(low.h).toBe(high.h);
        expect(low.alpha).toBe(high.alpha);
      },
    ),
  );
});

test('disabled outside-scale adjustment preserves styles across scale membership', () => {
  const appearance = appearanceWith({
    notes: { source: 'solid', outsideScale: { enabled: false } },
    keyboard: { source: 'pitch-class', outsideScale: { enabled: false } },
  });
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: 11 }),
      fc.integer({ min: 1, max: 127 }),
      (pitchClass, velocity) => {
        const noteFor = (inScale: boolean) =>
          resolveNoteStyle(
            deepFreeze({
              pitchClass,
              inScale,
              trackColor: null,
              velocity,
              selected: false,
              preview: false,
            }),
            appearance,
          );
        const inScale = noteFor(true);
        const outsideScale = noteFor(false);
        expect(inScale.ok && outsideScale.ok).toBe(true);
        if (inScale.ok && outsideScale.ok)
          expect(outsideScale.value.fill).toEqual(inScale.value.fill);

        const surfaceFor = (inScaleValue: boolean) =>
          resolveSurfaceStyle(
            deepFreeze({
              pitchClass,
              inScale: inScaleValue,
            }) satisfies SurfaceStyleInput,
            'keyboard',
            appearance,
          );
        const insideSurface = surfaceFor(true);
        const outsideSurface = surfaceFor(false);
        expect(insideSurface.ok && outsideSurface.ok).toBe(true);
        if (insideSurface.ok && outsideSurface.ok)
          expect(outsideSurface.value.fill).toEqual(insideSurface.value.fill);
      },
    ),
  );
});

test('intensity mixes lightness and chroma linearly and preserves source alpha', () => {
  fc.assert(
    fc.property(
      fc.double({ min: 0, max: 1, noNaN: true }),
      fc.double({ min: 0, max: 1, noNaN: true }),
      fc.double({ min: 0, max: 0.4, noNaN: true }),
      fc.double({ min: 0, max: 0.4, noNaN: true }),
      fc.double({ min: 0, max: 1, noNaN: true }),
      (baseL, sourceL, baseC, sourceC, intensity) => {
        const source = { l: sourceL, c: sourceC, h: 217, alpha: 0.37 };
        const appearance = appearanceWith({
          themeOverrides: {
            colors: {
              intensityBase: { l: baseL, c: baseC, h: 71, alpha: 0.9 },
            },
          },
          keyboard: { source: 'solid', solidColor: source, intensity },
        });
        const result = resolveSurfaceStyle(
          deepFreeze({ pitchClass: 0, inScale: true }),
          'keyboard',
          appearance,
        );
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.value.fill.l).toBeCloseTo(
          baseL + (sourceL - baseL) * intensity,
          12,
        );
        expect(result.value.fill.c).toBeCloseTo(
          baseC + (sourceC - baseC) * intensity,
          12,
        );
        expect(result.value.fill.alpha).toBe(0.37);
      },
    ),
  );
});
