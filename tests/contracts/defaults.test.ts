import { describe, expect, test } from 'vitest';
import {
  createDefaultAudioConfig,
  createDefaultAppConfig,
  createDefaultLayoutPreferences,
  createDefaultClickLengthVariants,
  createAppearanceProfiles,
  createThemePresets,
  DEFAULT_MIDI_REFERENCE,
  DEFAULT_AUDITION_MAX_SECONDS,
  DEFAULT_AUDITION_MIN_SECONDS,
  DEFAULT_TONNETZ_HORIZONTAL,
  DEFAULT_PASTE_TO_SOURCE_TRACK,
  createDefaultProject,
  createDefaultTimelineDefaults,
  createDefaultSession,
  createDefaultViewConfig,
  createDefaultSpace,
  DEFAULT_PITCH_CLASS_COLORS,
  DEFAULT_PITCH_CLASS_PRESET_PARAMS,
} from '../../src/composition/defaults';
import {
  resolveAppearance,
  resolveConfig,
  resolveTrackColor,
} from '../../src/application/config';
import { makeMidiNote, validateProject } from '../../src/core/model';
import { pitchFromMidi } from '../../src/core/pitch';
import { oklchCss, themeToCssVariables } from '../../src/ui';
import { deepFreeze } from '../fixtures/project';

describe('composition defaults', () => {
  test('provides frozen click-length variants for every mode', () => {
    const variants = createDefaultClickLengthVariants();
    expect(variants).toEqual({
      grid: { kind: 'grid' },
      fixed: { kind: 'fixed', beats: { numerator: 1, denominator: 4 } },
      remember: { kind: 'remember', from: 'input' },
    });
    expect(Object.isFrozen(variants)).toBe(true);
    expect(Object.isFrozen(variants.grid)).toBe(true);
    expect(Object.isFrozen(variants.fixed)).toBe(true);
    expect(Object.isFrozen(variants.fixed.beats)).toBe(true);
    expect(Object.isFrozen(variants.remember)).toBe(true);
    expect(createDefaultAppConfig().mouse.editing.clickLength).toEqual(
      variants.grid,
    );
  });

  test('uses the shared minimized area width', () => {
    expect(createDefaultViewConfig().minimizedAreaSizePx).toBe(24);
  });

  test('sets the default layout splitter hit size and velocity lane margin', () => {
    const view = deepFreeze(createDefaultViewConfig());
    expect(view.layoutSplitterHitPx).toBe(6);
    expect(view.loopEdgeHitPx).toBe(view.layoutSplitterHitPx);
    expect(view.minimizedAreaSizePx).toBe(24);
    expect(view.velocityLaneTopMarginPx).toBe(9);
  });

  test('sets the default velocity lane value lines', () => {
    const view = deepFreeze(createDefaultViewConfig());
    expect(view.velocityLaneValueLines).toEqual([31, 63, 95, 127]);
  });

  test('keeps default layout widths above their minimums and within 960 pixels', () => {
    const layout = deepFreeze(createDefaultLayoutPreferences());
    const view = deepFreeze(createDefaultViewConfig());
    expect(layout.trackPanelWidthPx).toBeGreaterThanOrEqual(
      view.trackPanelMinWidthPx,
    );
    expect(layout.tonnetzWidthPx).toBeGreaterThanOrEqual(
      view.tonnetzMinWidthPx,
    );
    expect(layout.keyboardWidthPx).toBeGreaterThanOrEqual(
      view.keyboardMinWidthPx,
    );
    expect(
      layout.trackPanelWidthPx +
        layout.tonnetzWidthPx +
        layout.keyboardWidthPx +
        view.rollMinWidthPx +
        view.scrollbarSizePx,
    ).toBeLessThanOrEqual(960);
    expect(createDefaultAppConfig().layout).toEqual(layout);
  });

  test('keeps the scheduler interval shorter than its scheduling horizon', () => {
    const audio = deepFreeze(createDefaultAudioConfig());
    expect(audio.waveform).toBe('triangle');
    expect(audio.auditionMinSeconds).toBe(DEFAULT_AUDITION_MIN_SECONDS);
    expect(audio.auditionMaxSeconds).toBe(DEFAULT_AUDITION_MAX_SECONDS);
    expect(audio.auditionMinSeconds).toBe(0.3);
    expect(audio.auditionMaxSeconds).toBe(60);
    expect(audio.scheduleAheadSeconds).toBe(0.5);
    expect(audio.schedulerIntervalMs / 1000).toBeLessThan(
      audio.scheduleAheadSeconds,
    );
  });

  test('creates a valid empty project and a session at its initial view', () => {
    const project = deepFreeze(createDefaultProject());
    expect(validateProject(project).ok).toBe(true);
    expect(project.schemaVersion).toBe(0);
    expect(createDefaultAppConfig().version).toBe(0);
    expect(project.title).toBe('Untitled');
    expect(project.notes).toEqual([]);
    expect(project.tempoMap).toEqual([]);
    expect(project.meterMap).toEqual([]);
    expect(project.scaleMap).toEqual([]);

    const session = createDefaultSession(project);
    expect(session.editHead).toBe(0);
    expect(session.selection).toEqual([]);
    expect(session.trackViews).toEqual({});
    expect(session.headAfterInsert).toBe('drag-start');
    expect(session.snapEnabled).toBe(true);
    expect(session.followPlayback).toBe(true);
    expect(DEFAULT_PASTE_TO_SOURCE_TRACK).toBe(false);
    expect(session.pasteToSourceTrack).toBe(false);
    expect(session.velocityLaneVisible).toBe(true);
    expect(session.velocityLaneMinimized).toBe(true);
    expect(session.grid).toEqual({
      noteQuarters: 0.25,
      kind: 'straight',
      swing: 2 / 3,
    });
    expect(session.viewport.pixelsPerTick).toBe(120 / project.ppq);
    expect(session.viewport.scrollY).toBe((127 - 72) * 16);
  });

  test('provides frozen default tempo, meter, and C major scale values', () => {
    const defaults = createDefaultTimelineDefaults();
    expect(defaults).toEqual({
      tempo: { microsecondsPerQuarter: 500_000 },
      meter: { numerator: 4, denominator: 4 },
      scale: { fifths: 0, mode: 'major' },
    });
    expect(Object.isFrozen(defaults)).toBe(true);
    expect(Object.isFrozen(defaults.tempo)).toBe(true);
    expect(Object.isFrozen(defaults.meter)).toBe(true);
    expect(Object.isFrozen(defaults.scale)).toBe(true);
  });

  test('derives C4 from A4 and maps every MIDI note in the default space', () => {
    const space = deepFreeze(createDefaultSpace());
    expect(space.tuning.kind).toBe('equal-step');
    if (space.tuning.kind === 'equal-step')
      expect(space.tuning.originHz).toBeCloseTo(261.6255653005986, 12);
    expect(DEFAULT_MIDI_REFERENCE).toEqual({
      note: 69,
      hz: 440,
      toleranceSemitones: 1e-6,
    });

    const projection = deepFreeze({
      basisId: space.basis.id,
      horizontalForm: DEFAULT_TONNETZ_HORIZONTAL,
    });
    for (let midiNumber = 0; midiNumber <= 127; midiNumber += 1) {
      const midiNote = makeMidiNote(midiNumber);
      expect(midiNote.ok).toBe(true);
      if (!midiNote.ok) throw new Error('MIDI fixture note is out of range');
      expect(
        pitchFromMidi(space, midiNote.value, DEFAULT_MIDI_REFERENCE, projection)
          .ok,
      ).toBe(true);
    }
  });

  test('provides valid frozen appearance defaults and matching CSS variables', () => {
    const config = createDefaultAppConfig();
    const presets = deepFreeze(createThemePresets());
    const resolvedConfig = resolveConfig(config, config);
    expect(resolvedConfig.config.appearance).toEqual(config.appearance);
    expect(resolvedConfig.diagnostics).toEqual([]);

    for (const theme of Object.values(presets)) {
      const colors = [...Object.values(theme.colors), ...theme.trackPalette];
      expect(
        colors.every(
          ({ l, c, h, alpha }) =>
            Number.isFinite(l) &&
            l >= 0 &&
            l <= 1 &&
            Number.isFinite(c) &&
            c >= 0 &&
            Number.isFinite(h) &&
            h >= 0 &&
            h < 360 &&
            Number.isFinite(alpha) &&
            alpha >= 0 &&
            alpha <= 1,
        ),
      ).toBe(true);
      expect(Object.isFrozen(theme.trackPalette)).toBe(true);
    }

    const resolved = resolveAppearance(config.appearance, presets);
    const variables = themeToCssVariables(resolved);
    expect(oklchCss(presets.dark.colors.background)).toBe(
      'oklch(0.17 0.02 260 / 1)',
    );
    expect(variables['--color-background']).toBe(
      oklchCss(resolved.theme.colors.background),
    );
    expect(variables['--color-warning']).toBe(
      oklchCss(resolved.theme.colors.warning),
    );
    expect(variables['--color-dialog-backdrop']).toBe(
      oklchCss(resolved.theme.colors.dialogBackdrop),
    );
    expect(variables['--color-note-0']).toBe(
      oklchCss(resolved.theme.trackPalette[0]),
    );
    expect(resolved.glow.backgroundOpacity.preview).toBe(0.12);
    expect(resolved.glow.surfaceOpacity.selected).toBe(1);
    expect(variables).not.toHaveProperty('--pitch-band-opacity-preview');
    expect(variables).not.toHaveProperty('--keyboard-band-opacity-selected');
    expect(variables).not.toHaveProperty('--preview-note-mix-ratio');
    for (const variable of [
      '--color-keyboard-white',
      '--color-keyboard-black',
      '--color-node-diatonic',
      '--color-node-chromatic',
      '--color-node-diatonic-text',
      '--color-node-chromatic-text',
      '--preview-note-opacity',
    ])
      expect(variables).not.toHaveProperty(variable);
    expect(variables['--color-selection-outline']).toBe(
      oklchCss(resolved.theme.colors.selectionOutline),
    );
    expect(variables).not.toHaveProperty('--color-transparent');
    expect(Object.isFrozen(variables)).toBe(true);
    expect(Object.isFrozen(resolved.theme.trackPalette)).toBe(true);
  });

  test('uses the updated PC palette and analysis defaults while preserving track colors', () => {
    const config = createDefaultAppConfig();
    expect(DEFAULT_PITCH_CLASS_COLORS.map(({ c }) => c)).toEqual(
      Array(12).fill(0.18),
    );
    expect(DEFAULT_PITCH_CLASS_PRESET_PARAMS.chroma).toBe(0.18);
    const presets = createThemePresets();
    expect(presets.dark.trackPalette[0]).toEqual({
      l: 0.72,
      c: 0.17,
      h: 145,
      alpha: 1,
    });
    expect(presets.light.trackPalette[0]).toEqual({
      l: 0.63,
      c: 0.19,
      h: 145,
      alpha: 1,
    });
    const track = deepFreeze({
      colorIndex: 0,
      color: { l: 0.4, c: 0.08, h: 30, alpha: 0.7 },
    });
    const originalTrack = structuredClone(track);
    for (const themePreset of ['dark', 'light'] as const) {
      const resolved = resolveAppearance(
        deepFreeze({ ...config.appearance, themePreset }),
        presets,
      );
      expect(resolveTrackColor(track, resolved.theme)).toEqual({
        ok: true,
        value: { l: 0.4, c: 0.08, h: 30, alpha: 0.7 },
      });
    }
    expect(track).toEqual(originalTrack);
    expect(Object.isFrozen(track)).toBe(true);
    expect(Object.isFrozen(track.color)).toBe(true);
    expect(config.appearance.notes.selectionMixRatio).toBe(0.4);
    expect(
      createAppearanceProfiles()['pitch-class'].tonnetz.baseIntensity,
    ).toBe(0);
    expect(
      createAppearanceProfiles()['pitch-class'].tonnetz.soundIntensity,
    ).toBe(0.18);
  });
});
