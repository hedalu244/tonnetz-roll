import { describe, expect, test } from 'vitest';
import {
  createWebAudioPort,
  type AudioContextConstructor,
} from '../../src/adapters/web-audio';
import {
  makeAudioSeconds,
  makeRunId,
  makeVelocity,
  makeVoiceId,
} from '../../src/core/model';
import type { AudioSeconds, RunId, VoiceId } from '../../src/core/model';
import type { VoicePlan } from '../../src/ports';
import { createDefaultAudioConfig } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

type Automation = Readonly<{
  kind: 'set' | 'ramp';
  value: number;
  time: number;
}>;

class FakeParam {
  value = 0;
  readonly events: Automation[] = [];
  readonly setValues: number[] = [];
  readonly ramps: number[] = [];
  readonly held: number[] = [];
  readonly cancelled: number[] = [];
  cancelAndHoldAtTime: ((time: number) => void) | undefined = (time) => {
    this.held.push(time);
  };

  setValueAtTime(value: number, time: number): void {
    this.value = value;
    this.setValues.push(value);
    this.events.push({ kind: 'set', value, time });
  }

  linearRampToValueAtTime(value: number, time: number): void {
    this.value = value;
    this.ramps.push(value);
    this.events.push({ kind: 'ramp', value, time });
  }

  cancelScheduledValues(time: number): void {
    this.cancelled.push(time);
  }
}

class FakeNode {
  connect(): void {}
  disconnect(): void {}
}

class FakeGain extends FakeNode {
  readonly gain = new FakeParam();
}

class FakeCompressor extends FakeNode {
  readonly threshold = new FakeParam();
  readonly knee = new FakeParam();
  readonly ratio = new FakeParam();
  readonly attack = new FakeParam();
  readonly release = new FakeParam();
}

class FakeOscillator extends FakeNode {
  type: OscillatorType = 'sine';
  readonly frequency = new FakeParam();
  onended: (() => void) | null = null;
  readonly starts: number[] = [];
  readonly stops: number[] = [];

  start(time: number): void {
    this.starts.push(time);
  }

  stop(time: number): void {
    this.stops.push(time);
  }
}

class FakeAudioContext {
  static latest: FakeAudioContext | null = null;
  currentTime = 0;
  state: AudioContextState = 'running';
  readonly destination = {};
  readonly oscillators: FakeOscillator[] = [];
  readonly gains: FakeGain[] = [];
  readonly compressors: FakeCompressor[] = [];
  resumeCalls = 0;
  closeCalls = 0;

  constructor() {
    FakeAudioContext.latest = this;
  }

  createGain(): FakeGain {
    const gain = new FakeGain();
    this.gains.push(gain);
    return gain;
  }

  createDynamicsCompressor(): FakeCompressor {
    const compressor = new FakeCompressor();
    this.compressors.push(compressor);
    return compressor;
  }

  createOscillator(): FakeOscillator {
    const oscillator = new FakeOscillator();
    this.oscillators.push(oscillator);
    return oscillator;
  }

  async resume(): Promise<void> {
    this.resumeCalls += 1;
    this.state = 'running';
  }

  async close(): Promise<void> {
    this.closeCalls += 1;
    this.state = 'closed';
  }
}

const FAKE_CONTEXT = FakeAudioContext as unknown as AudioContextConstructor;

function currentFakeContext(): FakeAudioContext | null {
  return FakeAudioContext.latest;
}

function audioTime(seconds: number): AudioSeconds {
  const result = makeAudioSeconds(seconds);
  if (!result.ok) throw new Error('audio time fixture is invalid');
  return result.value;
}

function runId(value: string): RunId {
  const result = makeRunId(value);
  if (!result.ok) throw new Error('identifier fixture is invalid');
  return result.value;
}

function voiceId(value: string): VoiceId {
  const result = makeVoiceId(value);
  if (!result.ok) throw new Error('identifier fixture is invalid');
  return result.value;
}

function voicePlan(voice: string, startsAt: number, endsAt: number): VoicePlan {
  const velocity = makeVelocity(96);
  if (!velocity.ok) throw new Error('velocity fixture is invalid');
  return Object.freeze({
    voiceId: voiceId(voice),
    frequencyHz: 440,
    velocity: velocity.value,
    startsAt: audioTime(startsAt),
    endsAt: audioTime(endsAt),
  });
}

function config(
  overrides: Partial<ReturnType<typeof createDefaultAudioConfig>> = {},
) {
  return Object.freeze({ ...createDefaultAudioConfig(), ...overrides });
}

describe('C07 Web Audio port', () => {
  test('prepares the shared context and master output', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);

    const prepared = await audio.prepareOutput();
    const context = currentFakeContext();

    expect(prepared.ok).toBe(true);
    if (prepared.ok) {
      expect(prepared.value.context).toBe(context);
      expect(prepared.value.output).toBe(context?.gains[0]);
    }
    audio.dispose();
  });

  test('returns an unavailable error after disposal when preparing output', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    audio.dispose();

    expect(await audio.prepareOutput()).toEqual({
      ok: false,
      error: {
        code: 'AudioUnavailable',
        message: '音声ポートは破棄済みです。',
      },
    });
  });

  test('creates its context on demand, applies limiter settings, and deduplicates reservations', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    expect(currentFakeContext()).toBeNull();

    const ready = await audio.ensureReady();
    expect(ready.ok).toBe(true);
    const context = currentFakeContext();
    expect(context).not.toBeNull();
    expect(context?.gains).toHaveLength(1);
    expect(context?.compressors).toHaveLength(1);
    expect(context?.compressors[0]?.threshold.value).toBe(-1);
    expect(context?.compressors[0]?.knee.value).toBe(0);
    expect(context?.compressors[0]?.ratio.value).toBe(20);
    expect(context?.compressors[0]?.attack.value).toBe(0.003);
    expect(context?.compressors[0]?.release.value).toBe(0.25);

    if (context !== null) context.state = 'suspended';
    expect((await audio.ensureReady()).ok).toBe(true);
    expect(context?.resumeCalls).toBe(1);

    const run = runId('run-a');
    const plans = deepFreeze([voicePlan('voice-a', 0, 0.5)]);
    expect(audio.schedule(run, plans).ok).toBe(true);
    expect(audio.schedule(run, plans).ok).toBe(true);
    expect(context?.oscillators).toHaveLength(1);
    expect(context?.oscillators[0]?.starts).toEqual([0.01]);
    expect(context?.gains[1]?.gain.events.slice(0, 3)).toEqual([
      { kind: 'set', value: 0, time: 0.01 },
      { kind: 'ramp', value: (96 / 127) * 0.125, time: 0.02 },
      { kind: 'set', value: (96 / 127) * 0.125, time: 0.5 },
    ]);

    audio.dispose();
  });

  test('starts from zero after the safety window and keeps a minimum attack and release', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(
      config({ attackSeconds: 0.001, releaseSeconds: 0.001 }),
      FAKE_CONTEXT,
    );
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-envelope');
    expect(
      audio.schedule(run, deepFreeze([voicePlan('voice-envelope', 0, 0.2)])).ok,
    ).toBe(true);

    expect(context?.oscillators[0]?.starts).toEqual([0.01]);
    expect(context?.gains[1]?.gain.events).toEqual([
      { kind: 'set', value: 0, time: 0.01 },
      { kind: 'ramp', value: (96 / 127) * 0.125, time: 0.015 },
      { kind: 'set', value: (96 / 127) * 0.125, time: 0.2 },
      { kind: 'ramp', value: 0, time: 0.2 + 0.005 },
    ]);
    expect(context?.oscillators[0]?.stops).toEqual([0.2 + 0.005]);
    audio.dispose();
  });

  test('skips voices whose end is at or before the safe start', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    if (context === null) throw new Error('audio context fixture is missing');
    context.currentTime = 2;

    expect(
      audio.schedule(
        runId('run-ended'),
        deepFreeze([
          voicePlan('voice-ended', 1, 2.009),
          voicePlan('voice-finished', 1, 1.9),
        ]),
      ).ok,
    ).toBe(true);
    expect(context.oscillators).toHaveLength(0);
    audio.dispose();
  });

  test('holds and fades an attack-phase voice from a safe future time', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-attack-cancel');
    expect(
      audio.schedule(run, deepFreeze([voicePlan('voice-attack-cancel', 0, 1)]))
        .ok,
    ).toBe(true);
    if (context === null) throw new Error('audio context fixture is missing');
    context.currentTime = 0.002;

    audio.cancelVoices(
      run,
      deepFreeze([voiceId('voice-attack-cancel')]),
      audioTime(0),
    );

    expect(context.gains[1]?.gain.held).toEqual([0.012]);
    const peak = (96 / 127) * 0.125;
    expect(context.gains[1]?.gain.events.slice(-2)).toEqual([
      { kind: 'ramp', value: peak * 0.2, time: 0.012 },
      { kind: 'ramp', value: 0, time: 0.062 },
    ]);
    expect(context.oscillators[0]?.stops).toEqual([1.05, 0.062]);
    audio.dispose();
  });

  test('fades a release-phase voice from the held release level', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-release-cancel');
    expect(
      audio.schedule(
        run,
        deepFreeze([voicePlan('voice-release-cancel', 0, 0.3)]),
      ).ok,
    ).toBe(true);
    if (context === null) throw new Error('audio context fixture is missing');
    context.currentTime = 0.32;

    audio.cancelRun(run, audioTime(0.3));

    expect(context.gains[1]?.gain.held).toEqual([0.33]);
    const peak = (96 / 127) * 0.125;
    const releaseStart = context.gains[1]?.gain.events.at(-2);
    expect(releaseStart).toMatchObject({ kind: 'ramp', time: 0.33 });
    expect(releaseStart?.value).toBeCloseTo(peak * 0.4, 14);
    expect(context.gains[1]?.gain.events.at(-1)).toEqual({
      kind: 'ramp',
      value: 0,
      time: 0.38,
    });
    expect(context.oscillators[0]?.stops).toEqual([0.35, 0.38]);
    audio.dispose();
  });

  test('uses the minimum fade length and accepts only an earlier cancellation', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(
      config({ releaseSeconds: 0.001 }),
      FAKE_CONTEXT,
    );
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-early-cancel');
    expect(
      audio.schedule(run, deepFreeze([voicePlan('voice-early-cancel', 1, 2)]))
        .ok,
    ).toBe(true);
    if (context === null) throw new Error('audio context fixture is missing');

    audio.cancelRun(run, audioTime(0.5));
    context.currentTime = 0.2;
    audio.cancelVoices(
      run,
      deepFreeze([voiceId('voice-early-cancel')]),
      audioTime(0.6),
    );
    audio.cancelRun(run, audioTime(0.1));
    audio.cancelRun(run, audioTime(0.1));

    expect(context.oscillators[0]?.stops).toEqual([
      2.005,
      0.505,
      0.2 + 0.01 + 0.005,
    ]);
    expect(context.gains[1]?.gain.held).toEqual([0.5, 0.2 + 0.01]);
    expect(context.gains[1]?.gain.events.at(-1)).toEqual({
      kind: 'ramp',
      value: 0,
      time: 0.2 + 0.01 + 0.005,
    });
    audio.dispose();
  });

  test('cancels only requested voices and ignores unknown IDs', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-selective-cancel');
    expect(
      audio.schedule(
        run,
        deepFreeze([
          voicePlan('voice-cancelled', 1, 2),
          voicePlan('voice-kept', 1, 3),
        ]),
      ).ok,
    ).toBe(true);

    audio.cancelVoices(
      run,
      deepFreeze([voiceId('voice-cancelled'), voiceId('unknown-voice')]),
      audioTime(0),
    );

    expect(context?.oscillators[0]?.stops).toEqual([2.05, 0.01 + 0.05]);
    expect(context?.oscillators[1]?.stops).toEqual([3.05]);
    audio.dispose();
  });

  test('does not start a future voice after cancellation and permits a fresh reservation', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-reschedule-cancelled');
    const plan = voicePlan('voice-reschedule-cancelled', 3, 4);
    expect(audio.schedule(run, deepFreeze([plan])).ok).toBe(true);

    audio.cancelVoices(run, deepFreeze([plan.voiceId]), audioTime(0));
    expect(audio.schedule(run, deepFreeze([plan])).ok).toBe(true);
    context?.oscillators[0]?.onended?.();
    expect(audio.schedule(run, deepFreeze([plan])).ok).toBe(true);

    expect(context?.oscillators).toHaveLength(2);
    expect(context?.oscillators[0]?.stops).toEqual([4.05, 0.01 + 0.05]);
    expect(context?.oscillators[1]?.starts).toEqual([3]);
    audio.dispose();
  });

  test('does not reschedule a voice that has already started', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-no-reschedule-started');
    const plan = voicePlan('voice-no-reschedule-started', 0, 3);
    expect(audio.schedule(run, deepFreeze([plan])).ok).toBe(true);

    if (context === null) throw new Error('audio context fixture is missing');
    context.currentTime = 0.2;
    audio.cancelVoices(run, deepFreeze([plan.voiceId]), audioTime(0.2));
    expect(audio.schedule(run, deepFreeze([plan])).ok).toBe(true);

    expect(context.oscillators).toHaveLength(1);
    audio.dispose();
  });

  test('reconstructs an interrupted fallback ramp without reading AudioParam.value', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(
      config({ attackSeconds: 0.2 }),
      FAKE_CONTEXT,
    );
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-fallback-ramp');
    expect(
      audio.schedule(run, deepFreeze([voicePlan('voice-fallback-ramp', 0, 1)]))
        .ok,
    ).toBe(true);
    if (context === null) throw new Error('audio context fixture is missing');
    context.currentTime = 0.04;
    const gain = context.gains[1]?.gain;
    if (gain === undefined) throw new Error('voice gain fixture is missing');
    gain.cancelAndHoldAtTime = undefined;
    gain.value = 0.875;

    audio.cancelRun(run, audioTime(0.04));

    const peak = (96 / 127) * 0.125;
    expect(gain.cancelled).toEqual([0.05]);
    expect(gain.events.slice(-2)).toEqual([
      { kind: 'ramp', value: peak * 0.2, time: 0.05 },
      { kind: 'ramp', value: 0, time: 0.1 },
    ]);
    expect(context.oscillators[0]?.stops).toEqual([1.05, 0.1]);
    audio.dispose();
  });

  test.each(['cancelRun', 'cancelVoices', 'stopAll'] as const)(
    'preserves the held peak when %s cancels before the reserved release',
    async (cancelThrough) => {
      FakeAudioContext.latest = null;
      const audio = createWebAudioPort(
        createDefaultAudioConfig(),
        FAKE_CONTEXT,
      );
      await audio.ensureReady();
      const context = currentFakeContext();
      const run = runId(`run-held-cancel-${cancelThrough}`);
      const plan = deepFreeze(voicePlan(`voice-held-${cancelThrough}`, 0, 2));
      const voiceIds = deepFreeze([plan.voiceId]);
      expect(audio.schedule(run, deepFreeze([plan])).ok).toBe(true);
      if (context === null) throw new Error('audio context fixture is missing');
      context.currentTime = 1;

      if (cancelThrough === 'cancelRun') {
        audio.cancelRun(run, audioTime(1));
      } else if (cancelThrough === 'cancelVoices') {
        audio.cancelVoices(run, voiceIds, audioTime(1));
      } else {
        audio.stopAll(audioTime(1));
      }

      const peak = (96 / 127) * 0.125;
      expect(context.gains[1]?.gain.held).toEqual([1.01]);
      expect(context.gains[1]?.gain.events.slice(-2)).toEqual([
        { kind: 'ramp', value: peak, time: 1.01 },
        { kind: 'ramp', value: 0, time: 1.06 },
      ]);
      expect(context.oscillators[0]?.stops).toEqual([2.05, 1.06]);
      expect(plan).toEqual(voicePlan(`voice-held-${cancelThrough}`, 0, 2));
      expect(voiceIds).toEqual([plan.voiceId]);
      audio.dispose();
    },
  );

  test('adds an earlier start point when an existing future cancellation moves earlier', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-earlier-held-cancel');
    const plan = deepFreeze(voicePlan('voice-earlier-held-cancel', 0, 1.06));
    expect(audio.schedule(run, deepFreeze([plan])).ok).toBe(true);
    if (context === null) throw new Error('audio context fixture is missing');
    context.currentTime = 1;

    audio.cancelRun(run, audioTime(1.05));
    context.currentTime = 1.01;
    audio.cancelRun(run, audioTime(1.02));

    const peak = (96 / 127) * 0.125;
    expect(context.gains[1]?.gain.held).toEqual([1.05, 1.02]);
    expect(context.gains[1]?.gain.events.slice(-4)).toEqual([
      { kind: 'ramp', value: peak, time: 1.05 },
      { kind: 'ramp', value: 0, time: 1.1 },
      { kind: 'ramp', value: peak, time: 1.02 },
      { kind: 'ramp', value: 0, time: 1.07 },
    ]);
    expect(context.oscillators[0]?.stops).toEqual([1.11, 1.1, 1.07]);
    expect(plan).toEqual(voicePlan('voice-earlier-held-cancel', 0, 1.06));
    audio.dispose();
  });

  test('reconstructs a held peak when cancelAndHoldAtTime is unavailable', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-fallback-held-cancel');
    const plan = deepFreeze(voicePlan('voice-fallback-held-cancel', 0, 2));
    expect(audio.schedule(run, deepFreeze([plan])).ok).toBe(true);
    if (context === null) throw new Error('audio context fixture is missing');
    context.currentTime = 1;
    const gain = context.gains[1]?.gain;
    if (gain === undefined) throw new Error('voice gain fixture is missing');
    gain.cancelAndHoldAtTime = undefined;

    audio.cancelRun(run, audioTime(1));

    const peak = (96 / 127) * 0.125;
    expect(gain.cancelled).toEqual([1.01]);
    expect(gain.events.slice(-2)).toEqual([
      { kind: 'ramp', value: peak, time: 1.01 },
      { kind: 'ramp', value: 0, time: 1.06 },
    ]);
    expect(context.oscillators[0]?.stops).toEqual([2.05, 1.06]);
    expect(plan).toEqual(voicePlan('voice-fallback-held-cancel', 0, 2));
    audio.dispose();
  });

  test('keeps late live voices and reports initialization failures as Results', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    if (context === null) throw new Error('audio context fixture is missing');
    context.currentTime = 2;

    expect(
      audio.schedule(
        runId('run-late-window'),
        deepFreeze([voicePlan('voice-late-but-live', 1, 3)]),
      ).ok,
    ).toBe(true);
    expect(context.oscillators[0]?.starts).toEqual([2.01]);
    audio.dispose();

    const FailingContext = class {
      constructor() {
        throw new Error('context unavailable');
      }
    } as unknown as AudioContextConstructor;
    const broken = createWebAudioPort(
      createDefaultAudioConfig(),
      FailingContext,
    );
    const result = await broken.ensureReady();
    expect(result).toMatchObject({
      ok: false,
      error: {
        code: 'AudioUnavailable',
        message: '音声出力を準備できません。',
      },
    });
    expect(await broken.prepareOutput()).toMatchObject({
      ok: false,
      error: {
        code: 'AudioUnavailable',
        message: '音声出力を準備できません。',
      },
    });
    expect(broken.schedule(runId('run-failed'), []).ok).toBe(false);
    broken.dispose();
    broken.dispose();
  });

  test('makes stopAll and dispose idempotent', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-stop-all');
    expect(
      audio.schedule(run, deepFreeze([voicePlan('voice-stop-all', 1, 2)])).ok,
    ).toBe(true);

    audio.stopAll(audioTime(0));
    const stopsAfterFirstStop = [...(context?.oscillators[0]?.stops ?? [])];
    audio.stopAll(audioTime(0));
    audio.dispose();
    audio.dispose();

    expect(context?.oscillators[0]?.stops).toEqual(stopsAfterFirstStop);
    expect(context?.closeCalls).toBe(1);
  });
});
