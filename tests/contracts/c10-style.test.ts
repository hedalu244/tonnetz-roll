import { describe, expect, test } from 'vitest';
import {
  resolveAppearance,
  resolveNoteStyle,
  resolvePitchClassStyle,
} from '../../src/application/config';
import type {
  NoteStyleInput,
  ResolvedAppearance,
} from '../../src/application/config';
import {
  createDefaultAppConfig,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const presets = createThemePresets();
const defaultAppearance = createDefaultAppConfig().appearance;
const appearance = resolveAppearance(defaultAppearance, presets);

function noteInput(overrides: Partial<NoteStyleInput> = {}): NoteStyleInput {
  return deepFreeze({
    pitchClass: 0,
    inScale: true,
    trackColorIndex: 0,
    velocity: 96,
    selected: false,
    glowLevel: 'none',
    preview: false,
    ...overrides,
  });
}

function appearanceWith(
  overrides: Partial<ResolvedAppearance>,
): ResolvedAppearance {
  return deepFreeze({ ...appearance, ...overrides });
}

describe('C10 pure style resolution', () => {
  test('uses track palette modulo eight and pitch-class palette by pitch class', () => {
    const trackStyle = resolveNoteStyle(
      noteInput({ trackColorIndex: 9 }),
      appearance,
    );
    expect(trackStyle.ok).toBe(true);
    if (trackStyle.ok)
      expect(trackStyle.value.fill).toEqual(appearance.theme.notePalette[1]);

    const pitchAppearance = appearanceWith({ noteColorSource: 'pitch-class' });
    const pitchStyle = resolveNoteStyle(
      noteInput({ pitchClass: 4 }),
      pitchAppearance,
    );
    expect(pitchStyle.ok).toBe(true);
    if (pitchStyle.ok)
      expect(pitchStyle.value.fill).toEqual(appearance.pitchClassColors[4]);

    const mono = appearanceWith({
      noteColorSource: 'pitch-class',
      pitchClassColors: deepFreeze(
        Array.from({ length: 12 }, () => ({
          l: 0.5,
          c: 0.1,
          h: 210,
          alpha: 1,
        })),
      ) as unknown as ResolvedAppearance['pitchClassColors'],
    });
    const fills = Array.from({ length: 12 }, (_, pitchClass) => {
      const result = resolveNoteStyle(noteInput({ pitchClass }), mono);
      expect(result.ok).toBe(true);
      if (!result.ok) throw new Error('mono palette style failed');
      return result.value.fill;
    });
    expect(fills.slice(1)).toEqual(Array.from({ length: 11 }, () => fills[0]));
  });

  test('keeps fill and glow equal without selection or a glow stage', () => {
    const input = noteInput();
    const before = structuredClone(input);
    const result = resolveNoteStyle(input, appearance);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.glow).toEqual(result.value.fill);
    expect(input).toEqual(before);
  });

  test('dims out-of-scale notes only when enabled and always dims pitch-class styles', () => {
    const trackColor = appearance.theme.notePalette[0];
    const dimmed = resolveNoteStyle(
      noteInput({ inScale: false }),
      appearanceWith({ dimOutOfScaleNotes: true }),
    );
    expect(dimmed.ok).toBe(true);
    if (dimmed.ok) {
      expect(dimmed.value.fill.l).toBe(trackColor.l * 0.45);
      expect(dimmed.value.fill.c).toBe(trackColor.c);
      expect(dimmed.value.fill.h).toBe(trackColor.h);
    }

    const notDimmed = resolveNoteStyle(
      noteInput({ inScale: false }),
      appearanceWith({ dimOutOfScaleNotes: false }),
    );
    const inScale = resolveNoteStyle(
      noteInput({ inScale: true }),
      appearanceWith({ dimOutOfScaleNotes: false }),
    );
    expect(notDimmed.ok).toBe(true);
    expect(inScale.ok).toBe(true);
    if (notDimmed.ok && inScale.ok)
      expect(notDimmed.value.fill).toEqual(inScale.value.fill);

    const pitchClass = resolvePitchClassStyle(
      deepFreeze({ pitchClass: 0, inScale: false }),
      appearanceWith({ dimOutOfScaleNotes: false }),
    );
    expect(pitchClass.ok).toBe(true);
    if (pitchClass.ok) expect(pitchClass.value.fill.l).toBe(0.86 * 0.45);
  });

  test('applies velocity lightness monotonically while preserving other channels', () => {
    const velocityAppearance = appearanceWith({
      velocityShading: 'lightness',
      velocityMinLightnessRatio: 0.4,
    });
    const base = appearance.theme.notePalette[0];
    const low = resolveNoteStyle(
      noteInput({ velocity: 1 }),
      velocityAppearance,
    );
    const high = resolveNoteStyle(
      noteInput({ velocity: 127 }),
      velocityAppearance,
    );
    expect(low.ok).toBe(true);
    expect(high.ok).toBe(true);
    if (low.ok && high.ok) {
      expect(low.value.fill.l).toBe(base.l * 0.4);
      expect(high.value.fill.l).toBe(base.l);
      expect(low.value.fill.c).toBe(base.c);
      expect(low.value.fill.h).toBe(base.h);
      expect(low.value.fill.alpha).toBe(base.alpha);
    }

    const none = appearanceWith({ velocityShading: 'none' });
    const lowNone = resolveNoteStyle(noteInput({ velocity: 1 }), none);
    const highNone = resolveNoteStyle(noteInput({ velocity: 127 }), none);
    expect(lowNone.ok && highNone.ok && lowNone.value.fill).toEqual(
      highNone.ok ? highNone.value.fill : undefined,
    );
  });

  test('emphasizes selected fill and selected glow with the selection outline', () => {
    const selectedAppearance = appearanceWith({
      theme: deepFreeze({
        ...appearance.theme,
        colors: {
          ...appearance.theme.colors,
          selectionOutline: { l: 0.2, c: 0, h: 0, alpha: 1 },
        },
      }),
    });
    const base = resolveNoteStyle(noteInput(), selectedAppearance);
    const selected = resolveNoteStyle(
      noteInput({ selected: true }),
      selectedAppearance,
    );
    const selectedGlow = resolveNoteStyle(
      noteInput({ glowLevel: 'selected' }),
      selectedAppearance,
    );
    expect(base.ok && selected.ok && selectedGlow.ok).toBe(true);
    if (base.ok && selected.ok && selectedGlow.ok) {
      expect(selected.value.fill.l).toBeLessThan(base.value.fill.l);
      expect(selected.value.outline).toEqual(
        selectedAppearance.theme.colors.selectionOutline,
      );
      expect(selectedGlow.value.glow).toEqual(selected.value.fill);
      expect(selected.value.fill.h).toBe(base.value.fill.h);
    }
  });

  test('chooses labels by lightness and exposes preview opacity', () => {
    const pitchAppearance = appearanceWith({ noteColorSource: 'pitch-class' });
    const light = resolveNoteStyle(noteInput(), pitchAppearance);
    expect(light.ok).toBe(true);
    if (light.ok) {
      expect(light.value.fill.l).toBe(0.86);
      expect(light.value.label).toEqual(appearance.theme.colors.labelOnLight);
    }

    const dark = resolveNoteStyle(
      noteInput({ inScale: false }),
      appearanceWith({
        noteColorSource: 'pitch-class',
        dimOutOfScaleNotes: true,
        outsideScaleLightnessRatio: 0.45,
      }),
    );
    expect(dark.ok).toBe(true);
    if (dark.ok) {
      expect(dark.value.fill.l).toBe(0.387);
      expect(dark.value.label).toEqual(appearance.theme.colors.labelOnDark);
    }

    const preview = resolveNoteStyle(noteInput({ preview: true }), appearance);
    expect(preview.ok).toBe(true);
    if (preview.ok) expect(preview.value.opacity).toBe(0.42);
  });

  test.each([12, -1, 0.5])('rejects invalid pitch class %s', (pitchClass) => {
    expect(
      resolvePitchClassStyle(
        deepFreeze({ pitchClass, inScale: true }),
        appearance,
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidPitchClass' } });
    expect(
      resolveNoteStyle(deepFreeze({ ...noteInput(), pitchClass }), appearance),
    ).toMatchObject({ ok: false, error: { code: 'InvalidPitchClass' } });
  });

  test.each([
    { velocity: 0 },
    { velocity: 128 },
    { velocity: 1.5 },
    { trackColorIndex: -1 },
    { trackColorIndex: 1.5 },
    { selected: 1 },
    { glowLevel: 'bright' },
    { preview: 'yes' },
    { inScale: 1 },
  ])('rejects invalid style inputs %#', (overrides) => {
    expect(
      resolveNoteStyle(
        deepFreeze({ ...noteInput(), ...overrides }) as NoteStyleInput,
        appearance,
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidStyleInput' } });
  });

  test('rejects invalid colors selected from an appearance palette', () => {
    const invalid = appearanceWith({
      noteColorSource: 'pitch-class',
      pitchClassColors: deepFreeze([
        { l: 1.1, c: 0, h: 0, alpha: 1 },
        ...appearance.pitchClassColors.slice(1),
      ]) as unknown as ResolvedAppearance['pitchClassColors'],
    });
    expect(resolveNoteStyle(noteInput(), invalid)).toMatchObject({
      ok: false,
      error: { code: 'InvalidColor' },
    });
  });
});
