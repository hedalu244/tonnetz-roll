import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  resolveAppearance,
  resolveNoteStyle,
  resolvePitchClassStyle,
  resolveRowStyle,
  resolveTrackColor,
  resolveNoteAppearancePreset,
} from '../../src/application/config';
import type {
  NoteStyleInput,
  ResolvedAppearance,
} from '../../src/application/config';
import {
  createDefaultAppConfig,
  createNoteAppearancePresets,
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
  test('resolves explicit track color before the automatic palette', () => {
    const explicit = deepFreeze({
      l: 0.61,
      c: 0.17,
      h: 390,
      alpha: 0.75,
    });
    const resolved = resolveTrackColor(
      deepFreeze({ colorIndex: 3, color: explicit }),
      appearance.theme,
    );
    expect(resolved).toEqual({
      ok: true,
      value: { l: 0.61, c: 0.17, h: 30, alpha: 0.75 },
    });
    const automatic = resolveTrackColor(
      deepFreeze({ colorIndex: 3, color: null }),
      appearance.theme,
    );
    expect(automatic).toEqual({
      ok: true,
      value: appearance.theme.notePalette[3],
    });
  });

  test('resolves row fill by scale membership and tints with source alpha times opacity', () => {
    const source = Object.freeze({ l: 0.42, c: 0.12, h: 218, alpha: 0.5 });
    const input = deepFreeze({ pitchClass: 3, inScale: false });
    const tintedAppearance = appearanceWith({
      pitchClassColors: deepFreeze(
        Array.from({ length: 12 }, () => source),
      ) as unknown as ResolvedAppearance['pitchClassColors'],
      backgroundTintOpacity: 0.4,
      dimOutOfScaleKeys: false,
      idleModulation: deepFreeze({
        lightnessScale: 0.3,
        lightnessOffset: 0.2,
        chromaScale: 0.5,
      }),
    });
    const outside = resolveRowStyle(input, tintedAppearance);
    const inside = resolveRowStyle(
      deepFreeze({ pitchClass: 3, inScale: true }),
      tintedAppearance,
    );

    expect(outside.ok).toBe(true);
    expect(inside.ok).toBe(true);
    if (!outside.ok || !inside.ok) throw new Error('row style failed');
    expect(outside.value.fill).toEqual(appearance.theme.colors.rowDark);
    expect(inside.value.fill).toEqual(appearance.theme.colors.rowLight);
    expect(outside.value.tint).toEqual({ ...source, alpha: 0.2 });
    expect(Object.isFrozen(outside.value)).toBe(true);
    expect(Object.isFrozen(outside.value.fill)).toBe(true);
    expect(input).toEqual({ pitchClass: 3, inScale: false });
  });

  test('rejects an invalid theme row color', () => {
    const invalid = appearanceWith({
      theme: deepFreeze({
        ...appearance.theme,
        colors: {
          ...appearance.theme.colors,
          rowDark: { ...appearance.theme.colors.rowDark, l: Number.NaN },
        },
      }),
    });
    const result = resolveRowStyle(
      deepFreeze({ pitchClass: 0, inScale: false }),
      invalid,
    );
    expect(result).toEqual({
      ok: false,
      error: expect.objectContaining({ code: 'InvalidColor' }),
    });
  });

  test('uses track palette modulo eight and pitch-class palette by pitch class', () => {
    const trackStyle = resolveNoteStyle(
      noteInput({ trackColorIndex: 9 }),
      appearance,
    );
    expect(trackStyle.ok).toBe(true);
    if (trackStyle.ok)
      expect(trackStyle.value.fill).toEqual(appearance.theme.notePalette[1]);

    const explicitTrackStyle = resolveNoteStyle(
      noteInput({
        trackColorIndex: 9,
        trackColor: { l: 0.68, c: 0.12, h: 124, alpha: 0.9 },
      }),
      appearance,
    );
    expect(explicitTrackStyle.ok).toBe(true);
    if (explicitTrackStyle.ok)
      expect(explicitTrackStyle.value.fill).toEqual({
        l: 0.68,
        c: 0.12,
        h: 124,
        alpha: 0.9,
      });

    const pitchAppearance = appearanceWith({ noteColorSource: 'pitch-class' });
    const pitchStyle = resolveNoteStyle(
      noteInput({
        pitchClass: 4,
        trackColor: { l: 0.98, c: 0.3, h: 170, alpha: 0.5 },
      }),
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

  test('applies idle and glow modulation independently, clamps lightness, and preserves hue and alpha', () => {
    const base = appearance.theme.notePalette[0];
    const transformed = resolveNoteStyle(
      noteInput({ glowLevel: 'active' }),
      appearanceWith({
        idleModulation: {
          lightnessScale: 0.5,
          lightnessOffset: -0.1,
          chromaScale: 2,
        },
        glowModulation: {
          lightnessScale: 2,
          lightnessOffset: 0.5,
          chromaScale: 0.5,
        },
      }),
    );
    expect(transformed.ok).toBe(true);
    if (transformed.ok) {
      expect(transformed.value.fill).toEqual(base);
      expect(transformed.value.glow).toEqual({
        l: 1,
        c: base.c * 0.5,
        h: base.h,
        alpha: base.alpha,
      });
      expect(transformed.value.label).toEqual(
        appearance.theme.colors.labelOnLight,
      );
    }
    const key = resolvePitchClassStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      appearanceWith({
        idleModulation: {
          lightnessScale: 0.5,
          lightnessOffset: -0.1,
          chromaScale: 2,
        },
      }),
    );
    expect(key.ok).toBe(true);
    if (key.ok) expect(key.value.fill.l).toBeCloseTo(0.33, 14);
    if (key.ok)
      expect(key.value.fill).toMatchObject({ c: 0.02, h: 260, alpha: 1 });
    const idleGlow = resolveNoteStyle(
      noteInput(),
      appearanceWith({
        idleModulation: {
          lightnessScale: 0,
          lightnessOffset: 0,
          chromaScale: 0,
        },
        glowModulation: {
          lightnessScale: 0.25,
          lightnessOffset: 0.75,
          chromaScale: 1,
        },
      }),
    );
    expect(idleGlow.ok).toBe(true);
    if (idleGlow.ok) {
      expect(idleGlow.value.fill).toEqual(base);
      expect(idleGlow.value.glow.l).toBeCloseTo(0.93, 14);
    }
  });

  test('rejects finite inputs whose chroma modulation overflows', () => {
    const huge = appearanceWith({
      noteColorSource: 'pitch-class',
      pitchClassColors: deepFreeze([
        { l: 0.5, c: Number.MAX_VALUE, h: 10, alpha: 1 },
        ...appearance.pitchClassColors.slice(1),
      ]) as unknown as ResolvedAppearance['pitchClassColors'],
      glowModulation: { lightnessScale: 1, lightnessOffset: 0, chromaScale: 2 },
    });
    expect(resolveNoteStyle(noteInput(), huge)).toMatchObject({
      ok: false,
      error: { code: 'InvalidColor' },
    });
  });

  test('pitch-lightness keeps a clear glow gap across themes, scale membership, and velocity endpoints', () => {
    const selected = resolveNoteAppearancePreset(
      'pitch-lightness',
      createNoteAppearancePresets(),
    );
    expect(selected.ok).toBe(true);
    if (!selected.ok) return;
    const base = createDefaultAppConfig();
    const configured = applyConfigPatch(
      base,
      deepFreeze({
        appearance: { ...selected.value, velocityShading: 'lightness' },
      }),
    );
    expect(configured.ok).toBe(true);
    if (!configured.ok) return;
    for (const themePreset of ['dark', 'light'] as const) {
      const themed = applyConfigPatch(
        configured.value,
        deepFreeze({
          appearance: { themePreset },
        }),
      );
      expect(themed.ok).toBe(true);
      if (!themed.ok) continue;
      const resolved = resolveAppearance(themed.value.appearance, presets);
      for (const inScale of [true, false]) {
        for (const velocity of [1, 127]) {
          const style = resolveNoteStyle(
            noteInput({ inScale, velocity, glowLevel: 'active' }),
            resolved,
          );
          const node = resolvePitchClassStyle(
            deepFreeze({ pitchClass: 0, inScale }),
            resolved,
          );
          expect(style.ok && node.ok).toBe(true);
          if (style.ok && node.ok) {
            expect(style.value.glow.l - node.value.fill.l).toBeGreaterThan(0.1);
            expect(style.value.glow.l - style.value.fill.l).toBeGreaterThan(
              0.1,
            );
          }
        }
      }
    }
  });

  test('classic keeps the monochrome pitch node and chromatic track glow', () => {
    const classic = resolveNoteAppearancePreset(
      'classic',
      createNoteAppearancePresets(),
    );
    expect(classic.ok).toBe(true);
    if (!classic.ok) return;
    const config = applyConfigPatch(
      createDefaultAppConfig(),
      deepFreeze({
        appearance: classic.value,
      }),
    );
    expect(config.ok).toBe(true);
    if (!config.ok) return;
    const resolved = resolveAppearance(config.value.appearance, presets);
    const node = resolvePitchClassStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      resolved,
    );
    const note = resolveNoteStyle(noteInput({ glowLevel: 'active' }), resolved);
    expect(node.ok && note.ok).toBe(true);
    if (node.ok && note.ok) {
      expect(node.value.fill.c).toBe(0.01);
      expect(note.value.glow.c).toBeGreaterThan(node.value.fill.c);
    }
  });

  test('dims out-of-scale notes and pitch-class styles only when their switches are enabled', () => {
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

  test('keeps key and note dimming switches independent', () => {
    const keyOnly = appearanceWith({
      noteColorSource: 'pitch-class',
      dimOutOfScaleKeys: true,
      dimOutOfScaleNotes: false,
    });
    const key = resolvePitchClassStyle(
      deepFreeze({ pitchClass: 0, inScale: false }),
      keyOnly,
    );
    const note = resolveNoteStyle(noteInput({ inScale: false }), keyOnly);
    const inScaleNote = resolveNoteStyle(noteInput({ inScale: true }), keyOnly);
    expect(key.ok && note.ok).toBe(true);
    if (key.ok && note.ok && inScaleNote.ok) {
      expect(key.value.fill.l).toBe(0.86 * 0.45);
      expect(note.value.fill).toEqual(inScaleNote.value.fill);
    }
    const noteOnly = appearanceWith({
      noteColorSource: 'pitch-class',
      dimOutOfScaleKeys: false,
      dimOutOfScaleNotes: true,
    });
    const undimmedKey = resolvePitchClassStyle(
      deepFreeze({ pitchClass: 0, inScale: false }),
      noteOnly,
    );
    const dimmedNote = resolveNoteStyle(
      noteInput({ inScale: false }),
      noteOnly,
    );
    expect(undimmedKey.ok && dimmedNote.ok).toBe(true);
    if (undimmedKey.ok && dimmedNote.ok) {
      expect(undimmedKey.value.fill.l).toBe(0.86);
      expect(dimmedNote.value.fill.l).toBe(0.86 * 0.45);
    }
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

  test('rejects invalid modulation coefficients and non-finite scale ratios', () => {
    expect(
      resolveNoteStyle(
        noteInput(),
        appearanceWith({
          glowModulation: {
            lightnessScale: 3,
            lightnessOffset: 0,
            chromaScale: 1,
          },
        }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidStyleInput' } });
    expect(
      resolvePitchClassStyle(
        deepFreeze({ pitchClass: 0, inScale: false }),
        appearanceWith({ outsideScaleChromaRatio: Number.NaN }),
      ),
    ).toMatchObject({ ok: false, error: { code: 'InvalidStyleInput' } });
  });
});
