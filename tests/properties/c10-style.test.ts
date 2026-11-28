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
  OklchValue,
  ResolvedAppearance,
  SurfaceStyleInput,
} from '../../src/application/config';
import {
  createDefaultAppConfig,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const config = createDefaultAppConfig();
const themes = createThemePresets();
const keyColors = (color: OklchValue) => ({
  white: { inScale: color, outsideScale: color },
  black: { inScale: color, outsideScale: color },
});

function appearanceWith(patch: AppearancePatch): ResolvedAppearance {
  const result = applyConfigPatch(config, deepFreeze({ appearance: patch }));
  if (!result.ok) throw new Error('valid property configuration rejected');
  return resolveAppearance(result.value.appearance, themes);
}

function surfaceFor(appearance: ResolvedAppearance) {
  const result = resolveSurfaceStyle(
    deepFreeze({ colorIndex: 0, inScale: true }) satisfies SurfaceStyleInput,
    'keyboard',
    appearance,
  );
  if (!result.ok) throw new Error('valid property surface style failed');
  return result.value.fill;
}

test('enabled base velocity is monotone and disabled velocity leaves note styles unchanged', () => {
  const linked = appearanceWith({
    notes: {
      baseSource: 'custom',
      customBaseColor: { l: 0.85, c: 0, h: 0, alpha: 1 },
      baseIntensity: 1,
      soundSource: 'none',
      soundIntensity: 0,
      velocity: { base: true, sound: false },
      outsideScale: { enabled: false },
    },
  });
  const unlinked = appearanceWith({
    notes: {
      soundSource: 'none',
      velocity: { base: false, sound: false },
      outsideScale: { enabled: false },
    },
  });
  fc.assert(
    fc.property(
      fc.integer({ min: 1, max: 127 }),
      fc.integer({ min: 1, max: 127 }),
      fc.integer({ min: 0, max: 11 }),
      (firstVelocity, secondVelocity, colorIndex) => {
        const noteFor = (appearance: ResolvedAppearance, velocity: number) => {
          const input: NoteStyleInput = deepFreeze({
            colorIndex,
            inScale: true,
            trackColor: null,
            velocity,
            selected: false,
            preview: false,
          });
          const result = resolveNoteStyle(input, appearance);
          if (!result.ok) throw new Error('valid velocity style failed');
          return result.value.fill;
        };
        const linkedLow = noteFor(
          linked,
          Math.min(firstVelocity, secondVelocity),
        );
        const linkedHigh = noteFor(
          linked,
          Math.max(firstVelocity, secondVelocity),
        );
        expect(linkedLow.l).toBeLessThanOrEqual(linkedHigh.l);
        const unlinkedLow = noteFor(unlinked, firstVelocity);
        const unlinkedHigh = noteFor(unlinked, secondVelocity);
        expect(unlinkedLow).toEqual(unlinkedHigh);
      },
    ),
  );
});

test('disabled outside-scale adjustment preserves styles across scale membership', () => {
  const appearance = appearanceWith({
    notes: { soundSource: 'none', outsideScale: { enabled: false } },
    keyboard: { soundSource: 'none', outsideScale: { enabled: false } },
  });
  fc.assert(
    fc.property(
      fc.integer({ min: 0, max: 11 }),
      fc.integer({ min: 1, max: 127 }),
      (colorIndex, velocity) => {
        const noteFor = (inScale: boolean) =>
          resolveNoteStyle(
            deepFreeze({
              colorIndex,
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

        const insideSurface = resolveSurfaceStyle(
          deepFreeze({ colorIndex, inScale: true }),
          'keyboard',
          appearance,
        );
        const outsideSurface = resolveSurfaceStyle(
          deepFreeze({ colorIndex, inScale: false }),
          'keyboard',
          appearance,
        );
        expect(insideSurface.ok && outsideSurface.ok).toBe(true);
        if (insideSurface.ok && outsideSurface.ok)
          expect(outsideSurface.value.fill).toEqual(insideSurface.value.fill);
      },
    ),
  );
});

test('zero-alpha endpoint components do not leak into an interior mix', () => {
  fc.assert(
    fc.property(
      fc.double({ min: 0, max: 1, noNaN: true }),
      fc.double({ min: 0, max: 2, noNaN: true }),
      fc.integer({ min: 0, max: 359 }),
      fc.double({ min: 0.01, max: 0.99, noNaN: true }),
      (lightness, chroma, hue, weight) => {
        const hidden = { l: lightness, c: chroma, h: hue, alpha: 0 };
        const fillFor = (customBaseColor: OklchValue) =>
          surfaceFor(
            appearanceWith({
              themeOverrides: {
                colors: {
                  background: { l: 0.35, c: 0.08, h: 210, alpha: 1 },
                },
              },
              keyboard: {
                baseSource: 'custom',
                customBaseColor: keyColors(customBaseColor),
                baseIntensity: weight,
                soundSource: 'none',
                soundIntensity: 0,
                outsideScale: { enabled: false },
                blackKey: { enabled: false },
              },
            }),
          );
        expect(fillFor(hidden)).toEqual(
          fillFor({ l: 0, c: 0, h: 0, alpha: 0 }),
        );
      },
    ),
  );
});

test('two transparent endpoints mix to transparent black and weights preserve exact endpoints', () => {
  fc.assert(
    fc.property(
      fc.double({ min: 0, max: 1, noNaN: true }),
      fc.double({ min: 0, max: 2, noNaN: true }),
      fc.integer({ min: 0, max: 359 }),
      fc.double({ min: 0.01, max: 0.99, noNaN: true }),
      (lightness, chroma, hue, weight) => {
        const left: OklchValue = { l: 0.2, c: 0.1, h: 100, alpha: 0 };
        const right: OklchValue = {
          l: lightness,
          c: chroma,
          h: hue,
          alpha: 0,
        };
        const middle = appearanceWith({
          themeOverrides: { colors: { background: left } },
          keyboard: {
            baseSource: 'custom',
            customBaseColor: keyColors(right),
            baseIntensity: weight,
            soundSource: 'none',
            soundIntensity: 0,
            outsideScale: { enabled: false },
            blackKey: { enabled: false },
          },
        });
        expect(surfaceFor(middle)).toEqual({ l: 0, c: 0, h: 0, alpha: 0 });

        const leftEnd = surfaceFor(
          appearanceWith({
            themeOverrides: { colors: { background: left } },
            keyboard: {
              baseSource: 'custom',
              customBaseColor: keyColors(right),
              baseIntensity: 0,
              soundSource: 'none',
              soundIntensity: 0,
              outsideScale: { enabled: false },
              blackKey: { enabled: false },
            },
          }),
        );
        const rightEnd = surfaceFor(
          appearanceWith({
            themeOverrides: { colors: { background: left } },
            keyboard: {
              baseSource: 'custom',
              customBaseColor: keyColors(right),
              baseIntensity: 1,
              soundSource: 'none',
              soundIntensity: 0,
              outsideScale: { enabled: false },
              blackKey: { enabled: false },
            },
          }),
        );
        expect(leftEnd).toEqual(left);
        expect(rightEnd).toEqual(right);
      },
    ),
  );
});
