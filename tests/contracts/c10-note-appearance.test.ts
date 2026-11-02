import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  resolveNoteAppearancePreset,
} from '../../src/application/config';
import type { NoteAppearancePresets } from '../../src/application/config';
import {
  createDefaultAppConfig,
  createNoteAppearancePresets,
  createThemePresets,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

describe('C10 note appearance presets', () => {
  test('provides classic and two lightness variants with independent pitch-class and track sources', () => {
    const presets = createNoteAppearancePresets();
    expect(presets.classic).toMatchObject({
      noteColorSource: 'track',
      dimOutOfScaleNotes: false,
      velocityShading: 'none',
    });
    expect(presets['pitch-lightness'].noteColorSource).toBe('pitch-class');
    expect(presets['track-lightness'].noteColorSource).toBe('track');
    expect(presets['pitch-lightness'].pitchClassColors).toHaveLength(12);
    expect(presets['pitch-lightness'].pitchClassColors[0]).toEqual({
      l: 0.74,
      c: 0.13,
      h: 25,
      alpha: 1,
    });
    expect(presets['pitch-lightness'].pitchClassColors[1]?.h).toBe(235);
  });

  test('resolves an injected preset deeply frozen and applicable as one appearance patch', () => {
    const presets = createNoteAppearancePresets();
    const resolved = resolveNoteAppearancePreset('pitch-lightness', presets);
    expect(resolved.ok).toBe(true);
    if (!resolved.ok) return;
    expect(Object.isFrozen(resolved.value)).toBe(true);
    expect(Object.isFrozen(resolved.value.pitchClassColors)).toBe(true);
    const applied = applyConfigPatch(
      createDefaultAppConfig(),
      deepFreeze({
        appearance: resolved.value,
      }),
    );
    expect(applied.ok).toBe(true);
    if (applied.ok)
      expect(applied.value.appearance).toMatchObject(resolved.value);
  });

  test('keeps the theme and track palette when reapplying after an individual appearance edit', () => {
    const base = createDefaultAppConfig();
    const configured = applyConfigPatch(
      base,
      deepFreeze({
        appearance: {
          themePreset: 'light',
          themeOverrides: {
            colors: { text: { l: 0.2, c: 0.01, h: 210, alpha: 1 } },
            notePalette: createThemePresets().light.notePalette,
          },
        },
      }),
    );
    expect(configured.ok).toBe(true);
    if (!configured.ok) return;
    const edited = applyConfigPatch(
      configured.value,
      deepFreeze({
        appearance: {
          noteColorSource: 'pitch-class',
          backgroundTintOpacity: 0.4,
        },
      }),
    );
    expect(edited.ok).toBe(true);
    if (!edited.ok) return;
    const preset = resolveNoteAppearancePreset(
      'track-lightness',
      createNoteAppearancePresets(),
    );
    expect(preset.ok).toBe(true);
    if (!preset.ok) return;
    const reapplied = applyConfigPatch(
      edited.value,
      deepFreeze({
        appearance: preset.value,
      }),
    );
    expect(reapplied.ok).toBe(true);
    if (reapplied.ok) {
      expect(reapplied.value.appearance.themePreset).toBe('light');
      expect(reapplied.value.appearance.themeOverrides).toEqual(
        edited.value.appearance.themeOverrides,
      );
      expect(reapplied.value.appearance.themeOverrides.notePalette).toEqual(
        edited.value.appearance.themeOverrides.notePalette,
      );
      expect(reapplied.value.appearance.noteColorSource).toBe('track');
      expect(reapplied.value.appearance.backgroundTintOpacity).toBe(0.12);
    }
  });

  test('rejects unknown identifiers and invalid preset values', () => {
    const presets = createNoteAppearancePresets();
    expect(
      resolveNoteAppearancePreset('unknown' as 'classic', presets).ok,
    ).toBe(false);
    const malformed = deepFreeze({
      ...presets,
      classic: { ...presets.classic, backgroundTintOpacity: 2 },
    }) as unknown as NoteAppearancePresets;
    expect(resolveNoteAppearancePreset('classic', malformed)).toMatchObject({
      ok: false,
      error: expect.arrayContaining([
        expect.objectContaining({
          path: 'backgroundTintOpacity',
          code: 'InvalidValue',
        }),
      ]),
    });
  });
});
