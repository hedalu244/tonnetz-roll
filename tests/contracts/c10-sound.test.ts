import { describe, expect, test } from 'vitest';
import {
  applyConfigPatch,
  RECORDING_LATENCY_MS_MAX,
  resolveConfig,
} from '../../src/application/config';
import type { ConfigPatch } from '../../src/application/config';
import { createDefaultAppConfig } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

describe('C10 sound settings', () => {
  test('provides a frozen default recording latency', () => {
    const config = createDefaultAppConfig();
    expect(config.sound).toEqual({ recordingLatencyMs: 0 });
    expect(Object.isFrozen(config.sound)).toBe(true);
  });

  test('reads saved sound values and owns the resolved DTO', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({
      version: 0,
      sound: { recordingLatencyMs: 125 },
    });
    const result = resolveConfig(defaults, input);
    expect(result.diagnostics).toEqual([]);
    expect(result.config.sound).toEqual({ recordingLatencyMs: 125 });
    expect(Object.isFrozen(result.config.sound)).toBe(true);
    expect(input).toEqual({ version: 0, sound: { recordingLatencyMs: 125 } });
  });

  test.each([-1, RECORDING_LATENCY_MS_MAX + 1, 10.5, '10'])(
    'restores invalid saved recording latency %s and reports it',
    (recordingLatencyMs) => {
      const defaults = deepFreeze(createDefaultAppConfig());
      const input = deepFreeze({
        version: 0,
        sound: { recordingLatencyMs },
      });
      const result = resolveConfig(defaults, input);
      expect(result.config.sound).toEqual(defaults.sound);
      expect(result.diagnostics).toMatchObject([
        {
          path: 'sound.recordingLatencyMs',
          code: 'InvalidValue',
        },
      ]);
      expect(input).toEqual({ version: 0, sound: { recordingLatencyMs } });
    },
  );

  test('ignores unknown saved sound fields and reports them', () => {
    const defaults = deepFreeze(createDefaultAppConfig());
    const input = deepFreeze({
      version: 0,
      sound: { recordingLatencyMs: 0, futureField: true },
    });
    const result = resolveConfig(defaults, input);
    expect(result.config.sound).toEqual(defaults.sound);
    expect(result.diagnostics).toMatchObject([
      { path: 'sound.futureField', code: 'UnknownKey' },
    ]);
    expect(input).toEqual({
      version: 0,
      sound: { recordingLatencyMs: 0, futureField: true },
    });
  });

  test.each([0, RECORDING_LATENCY_MS_MAX])(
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

  test.each([-1, RECORDING_LATENCY_MS_MAX + 1, 10.5, '10'])(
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
      expect(defaults.sound).toEqual({ recordingLatencyMs: 0 });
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
