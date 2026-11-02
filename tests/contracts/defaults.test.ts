import { describe, expect, test } from 'vitest';
import {
  createDefaultAudioConfig,
  createDefaultAppConfig,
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
  DEFAULT_TRACK_PANEL_COLLAPSED_WIDTH_PX,
} from '../../src/composition/defaults';
import {
  resolveAppearance,
  resolveConfig,
  resolvePitchClassStyle,
} from '../../src/application/config';
import { makeMidiNote, validateProject } from '../../src/core/model';
import { pitchFromMidi } from '../../src/core/pitch';
import { oklchCss, themeToCssVariables } from '../../src/ui';
import { deepFreeze } from '../fixtures/project';

describe('composition defaults', () => {
  test('sets the default collapsed track panel width', () => {
    expect(DEFAULT_TRACK_PANEL_COLLAPSED_WIDTH_PX).toBe(44);
    expect(createDefaultViewConfig().trackPanelCollapsedWidthPx).toBe(44);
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
    expect(session.velocityLaneVisible).toBe(false);
    expect(session.grid).toEqual({
      noteQuarters: 0.25,
      kind: 'straight',
      swing: 0,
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
      const colors = [...Object.values(theme.colors), ...theme.notePalette];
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
      expect(Object.isFrozen(theme.notePalette)).toBe(true);
    }

    const resolved = resolveAppearance(config.appearance, presets);
    const variables = themeToCssVariables(resolved);
    const pitchClass = resolvePitchClassStyle(
      deepFreeze({ pitchClass: 0, inScale: true }),
      resolved,
    );
    expect(pitchClass.ok).toBe(true);
    if (!pitchClass.ok) throw new Error('default pitch-class style is invalid');
    expect(oklchCss(presets.dark.colors.background)).toBe(
      'oklch(0.17 0.02 260 / 1)',
    );
    expect(variables['--color-background']).toBe(
      oklchCss(resolved.theme.colors.background),
    );
    expect(variables['--color-node-diatonic']).toBe(
      oklchCss(pitchClass.value.fill),
    );
    expect(variables['--color-warning']).toBe(
      oklchCss(resolved.theme.colors.warning),
    );
    expect(variables['--color-dialog-backdrop']).toBe(
      oklchCss(resolved.theme.colors.dialogBackdrop),
    );
    expect(variables['--color-note-0']).toBe(
      oklchCss(resolved.theme.notePalette[0]),
    );
    expect(variables['--pitch-band-opacity-preview']).toBe('0.12');
    expect(variables['--keyboard-band-opacity-selected']).toBe('1');
    expect(variables['--preview-note-opacity']).toBe(
      String(resolved.theme.previewNoteOpacity),
    );
    expect(variables).not.toHaveProperty('--preview-note-mix-ratio');
    expect(variables['--color-selection-outline']).toBe(
      oklchCss(resolved.theme.colors.selectionOutline),
    );
    expect(variables).not.toHaveProperty('--color-transparent');
    expect(variables['--color-node-diatonic-text']).toBe(
      oklchCss(pitchClass.value.label),
    );
    expect(variables['--color-node-chromatic-text']).toBe(
      oklchCss(resolved.theme.colors.labelOnDark),
    );
    expect(Object.isFrozen(variables)).toBe(true);
    expect(Object.isFrozen(resolved.theme.notePalette)).toBe(true);
  });
});
