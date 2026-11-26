import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  LATENCY_COMPENSATION_MS_MAX,
  resolveConfig,
} from '../../src/application/config';
import type { ConfigPatch } from '../../src/application/config';
import {
  createDefaultAppConfig,
  DEFAULT_SOUND_PREFERENCES,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

describe('C10 sound settings', () => {
  test('provides frozen default sound preferences', () => {
    const config = createDefaultAppConfig();
    expect(DEFAULT_SOUND_PREFERENCES).toEqual({
      output: 'built-in',
      soundFontName: null,
      outputLatencyMs: 0,
      outputDeviceName: null,
      recordingLatencyMs: 0,
    });
    expect(config.sound).toEqual(DEFAULT_SOUND_PREFERENCES);
    expect(Object.isFrozen(config.sound)).toBe(true);
  });

  test('reads saved sound values and owns the resolved DTO', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({
      version: 0,
      sound: {
        output: 'midi-device' as const,
        soundFontName: null,
        outputLatencyMs: 125,
        outputDeviceName: 'USB MIDI',
        recordingLatencyMs: 250,
      },
    });
    const result = resolveConfig(defaults, input);
    expect(result.diagnostics).toEqual([]);
    expect(result.config.sound).toEqual(input.sound);
    expect(Object.isFrozen(result.config.sound)).toBe(true);
    expect(input).toEqual({
      version: 0,
      sound: {
        output: 'midi-device',
        soundFontName: null,
        outputLatencyMs: 125,
        outputDeviceName: 'USB MIDI',
        recordingLatencyMs: 250,
      },
    });
  });

  test('retains a selected SoundFont name and accepts the SoundFont output', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({
      version: 0,
      sound: { output: 'soundfont', soundFontName: 'orchestra.sf2' },
    });
    const result = resolveConfig(defaults, input);
    expect(result.diagnostics).toEqual([]);
    expect(result.config.sound).toMatchObject({
      output: 'soundfont',
      soundFontName: 'orchestra.sf2',
    });
    const patch = deepFreeze({
      sound: { output: 'soundfont' as const, soundFontName: 'orchestra.sf2' },
    });
    expect(applyConfigPatch(defaults, patch)).toMatchObject({
      ok: true,
      value: { sound: { output: 'soundfont', soundFontName: 'orchestra.sf2' } },
    });
    expect(input).toEqual({
      version: 0,
      sound: { output: 'soundfont', soundFontName: 'orchestra.sf2' },
    });
  });

  test('fills new fields from defaults when reading an older sound value', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({
      version: 0,
      sound: { recordingLatencyMs: 125 },
    });
    const result = resolveConfig(defaults, input);
    expect(result.diagnostics).toEqual([]);
    expect(result.config.sound).toEqual({
      ...DEFAULT_SOUND_PREFERENCES,
      recordingLatencyMs: 125,
    });
    expect(input).toEqual({ version: 0, sound: { recordingLatencyMs: 125 } });
  });

  test.each([-1, LATENCY_COMPENSATION_MS_MAX + 1, 10.5, '10'])(
    'restores invalid saved recording latency %s and reports it',
    (recordingLatencyMs) => {
      const defaults = deepFreeze(createDefaultAppConfig());
      const input = deepFreeze({
        version: 0,
        sound: { ...DEFAULT_SOUND_PREFERENCES, recordingLatencyMs },
      });
      const result = resolveConfig(defaults, input);
      expect(result.config.sound).toEqual(defaults.sound);
      expect(result.diagnostics).toMatchObject([
        {
          path: 'sound.recordingLatencyMs',
          code: 'InvalidValue',
        },
      ]);
      expect(input).toEqual({
        version: 0,
        sound: { ...DEFAULT_SOUND_PREFERENCES, recordingLatencyMs },
      });
    },
  );

  test.each(['unknown', 1])(
    'restores invalid saved output %s and reports it',
    (output) => {
      const defaults = deepFreeze(createDefaultAppConfig());
      const input = deepFreeze({
        version: 0,
        sound: { ...DEFAULT_SOUND_PREFERENCES, output },
      });
      const result = resolveConfig(defaults, input);
      expect(result.config.sound).toEqual(defaults.sound);
      expect(result.diagnostics).toMatchObject([
        { path: 'sound.output', code: 'InvalidValue' },
      ]);
      expect(input).toEqual({
        version: 0,
        sound: { ...DEFAULT_SOUND_PREFERENCES, output },
      });
    },
  );

  test.each([-1, LATENCY_COMPENSATION_MS_MAX + 1, 10.5])(
    'restores invalid saved output latency %s and reports it',
    (outputLatencyMs) => {
      const defaults = deepFreeze(createDefaultAppConfig());
      const input = deepFreeze({
        version: 0,
        sound: { ...DEFAULT_SOUND_PREFERENCES, outputLatencyMs },
      });
      const result = resolveConfig(defaults, input);
      expect(result.config.sound).toEqual(defaults.sound);
      expect(result.diagnostics).toMatchObject([
        { path: 'sound.outputLatencyMs', code: 'InvalidValue' },
      ]);
      expect(input).toEqual({
        version: 0,
        sound: { ...DEFAULT_SOUND_PREFERENCES, outputLatencyMs },
      });
    },
  );

  test.each(['', 1])(
    'restores invalid saved output device name %s and reports it',
    (outputDeviceName) => {
      const defaults = deepFreeze(createDefaultAppConfig());
      const input = deepFreeze({
        version: 0,
        sound: { ...DEFAULT_SOUND_PREFERENCES, outputDeviceName },
      });
      const result = resolveConfig(defaults, input);
      expect(result.config.sound).toEqual(defaults.sound);
      expect(result.diagnostics).toMatchObject([
        { path: 'sound.outputDeviceName', code: 'InvalidValue' },
      ]);
      expect(input).toEqual({
        version: 0,
        sound: { ...DEFAULT_SOUND_PREFERENCES, outputDeviceName },
      });
    },
  );

  test('ignores unknown saved sound fields and reports them', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({
      version: 0,
      sound: { ...DEFAULT_SOUND_PREFERENCES, futureField: true },
    });
    const result = resolveConfig(defaults, input);
    expect(result.config.sound).toEqual(defaults.sound);
    expect(result.diagnostics).toMatchObject([
      { path: 'sound.futureField', code: 'UnknownKey' },
    ]);
    expect(input).toEqual({
      version: 0,
      sound: { ...DEFAULT_SOUND_PREFERENCES, futureField: true },
    });
  });

  test('applies a valid patch for output preferences and both latencies', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const patch = deepFreeze({
      sound: {
        output: 'midi-device' as const,
        outputLatencyMs: 125,
        outputDeviceName: 'USB MIDI',
      },
    });
    const result = applyConfigPatch(defaults, patch);
    expect(result).toMatchObject({
      ok: true,
      value: {
        sound: {
          output: 'midi-device',
          outputLatencyMs: 125,
          outputDeviceName: 'USB MIDI',
          recordingLatencyMs: 0,
        },
      },
    });
    expect(patch).toEqual({
      sound: {
        output: 'midi-device',
        outputLatencyMs: 125,
        outputDeviceName: 'USB MIDI',
      },
    });
  });

  test.each([
    { sound: { output: 'unknown' }, path: 'sound.output' },
    { sound: { soundFontName: '' }, path: 'sound.soundFontName' },
    { sound: { soundFontName: 1 }, path: 'sound.soundFontName' },
    { sound: { outputLatencyMs: -1 }, path: 'sound.outputLatencyMs' },
    {
      sound: { outputLatencyMs: LATENCY_COMPENSATION_MS_MAX + 1 },
      path: 'sound.outputLatencyMs',
    },
    { sound: { outputLatencyMs: 10.5 }, path: 'sound.outputLatencyMs' },
    { sound: { outputDeviceName: '' }, path: 'sound.outputDeviceName' },
    { sound: { outputDeviceName: 1 }, path: 'sound.outputDeviceName' },
  ])('rejects invalid output preference patch %o', ({ sound, path }) => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const patch = deepFreeze({ sound });
    const result = applyConfigPatch(defaults, patch as unknown as ConfigPatch);
    expect(result).toMatchObject({ ok: false });
    if (!result.ok)
      expect(result.error).toMatchObject([{ path, code: 'InvalidValue' }]);
    expect(defaults.sound).toEqual(DEFAULT_SOUND_PREFERENCES);
    expect(patch).toEqual({ sound });
  });

  test.each([0, LATENCY_COMPENSATION_MS_MAX])(
    'accepts recording latency patch %s at a boundary',
    (recordingLatencyMs) => {
      const defaults = deepFreeze(createDefaultAppConfig());
      const patch = deepFreeze({ sound: { recordingLatencyMs } });
      const result = applyConfigPatch(defaults, patch);
      expect(result).toMatchObject({
        ok: true,
        value: { sound: { recordingLatencyMs } },
      });
      expect(patch).toEqual({ sound: { recordingLatencyMs } });
    },
  );

  test.each([-1, LATENCY_COMPENSATION_MS_MAX + 1, 10.5, '10'])(
    'rejects invalid recording latency patch %s',
    (recordingLatencyMs) => {
      const defaults = deepFreeze(createDefaultAppConfig());
      const patch = deepFreeze({ sound: { recordingLatencyMs } });
      const result = applyConfigPatch(
        defaults,
        patch as unknown as ConfigPatch,
      );
      expect(result).toMatchObject({ ok: false });
      if (!result.ok)
        expect(result.error).toMatchObject([
          {
            path: 'sound.recordingLatencyMs',
            code: 'InvalidValue',
          },
        ]);
      expect(defaults.sound).toEqual(DEFAULT_SOUND_PREFERENCES);
      expect(patch).toEqual({ sound: { recordingLatencyMs } });
    },
  );

  test('rejects unknown fields in sound patches', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const patch = deepFreeze({ sound: { futureField: true } });
    const result = applyConfigPatch(defaults, patch as unknown as ConfigPatch);
    expect(result).toMatchObject({ ok: false });
    if (!result.ok)
      expect(result.error).toMatchObject([
        { path: 'sound.futureField', code: 'UnknownKey' },
      ]);
    expect(patch).toEqual({ sound: { futureField: true } });
  });
});
