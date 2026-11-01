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

class FakeParam {
  value = 0;
  setValues: number[] = [];
  ramps: number[] = [];
  held: number[] = [];
  cancelled: number[] = [];
  cancelAndHoldAtTime: ((time: number) => void) | undefined = (time) => {
    this.held.push(time);
  };

  setValueAtTime(value: number): void {
    this.value = value;
    this.setValues.push(value);
  }

  linearRampToValueAtTime(value: number): void {
    this.value = value;
    this.ramps.push(value);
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
  readonly compressors: FakeNode[] = [];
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

  createDynamicsCompressor(): FakeNode {
    const compressor = new FakeNode();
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

describe('C07 Web Audio port', () => {
  test('creates its context on demand and ignores duplicate run/voice reservations', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    expect(currentFakeContext()).toBeNull();

    const ready = await audio.ensureReady();
    expect(ready.ok).toBe(true);
    const context = currentFakeContext();
    expect(context).not.toBeNull();
    expect(context?.gains).toHaveLength(1);
    expect(context?.compressors).toHaveLength(1);

    if (context !== null) context.state = 'suspended';
    expect((await audio.ensureReady()).ok).toBe(true);
    expect(context?.resumeCalls).toBe(1);

    const run = runId('run-a');
    const plans = deepFreeze([voicePlan('voice-a', 1, 2)]);
    expect(audio.schedule(run, plans).ok).toBe(true);
    expect(audio.schedule(run, plans).ok).toBe(true);
    expect(context?.oscillators).toHaveLength(1);
    expect(context?.oscillators[0]?.starts).toEqual([1]);

    audio.dispose();
  });

  test('cancels future voices with a short fade and makes cancelRun idempotent', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-future');
    const plan = deepFreeze([voicePlan('voice-future', 3, 4)]);
    expect(audio.schedule(run, plan).ok).toBe(true);

    audio.cancelRun(run, audioTime(0));
    const stopsAfterFirstCancel = [...(context?.oscillators[0]?.stops ?? [])];
    audio.cancelRun(run, audioTime(0));

    expect(stopsAfterFirstCancel).toEqual([4.05, 0.02]);
    expect(context?.oscillators[0]?.stops).toEqual(stopsAfterFirstCancel);
    expect(context?.gains[1]?.gain.held).toEqual([0]);
    audio.dispose();
  });

  test('cancels only the requested voices and ignores unknown IDs', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-selective-cancel');
    expect(
      audio.schedule(run, [
        voicePlan('voice-cancelled', 1, 2),
        voicePlan('voice-kept', 1, 3),
      ]).ok,
    ).toBe(true);

    audio.cancelVoices(
      run,
      [voiceId('voice-cancelled'), voiceId('unknown-voice')],
      audioTime(0),
    );

    expect(context?.oscillators[0]?.stops).toEqual([2.05, 0.02]);
    expect(context?.oscillators[1]?.stops).toEqual([3.05]);
    audio.dispose();
  });

  test('allows a cancelled voice that has not started to be scheduled again', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-reschedule-cancelled');
    const plan = voicePlan('voice-reschedule-cancelled', 3, 4);
    expect(audio.schedule(run, [plan]).ok).toBe(true);

    audio.cancelVoices(run, [plan.voiceId], audioTime(0));
    expect(audio.schedule(run, [plan]).ok).toBe(true);
    context?.oscillators[0]?.onended?.();
    expect(audio.schedule(run, [plan]).ok).toBe(true);

    expect(context?.oscillators).toHaveLength(2);
    expect(context?.oscillators[1]?.starts).toEqual([3]);
    audio.dispose();
  });

  test('does not reschedule a voice that has already started', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-no-reschedule-started');
    const plan = voicePlan('voice-no-reschedule-started', 1, 3);
    expect(audio.schedule(run, [plan]).ok).toBe(true);

    if (context === null) throw new Error('audio context fixture is missing');
    context.currentTime = 1.1;
    audio.cancelVoices(run, [plan.voiceId], audioTime(1.1));
    expect(audio.schedule(run, [plan]).ok).toBe(true);

    expect(context.oscillators).toHaveLength(1);
    audio.dispose();
  });

  test('starts a late voice now and skips one whose end has passed', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-late-window');
    if (context === null) throw new Error('audio context fixture is missing');
    context.currentTime = 2;

    expect(
      audio.schedule(run, [
        voicePlan('voice-late-but-live', 1, 3),
        voicePlan('voice-late-and-ended', 1, 1.9),
      ]).ok,
    ).toBe(true);

    expect(context.oscillators).toHaveLength(1);
    expect(context.oscillators[0]?.starts).toEqual([2]);
    audio.dispose();
  });

  test('keeps future cancellations registered so an earlier time can shorten them', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-shorter-cancel');
    expect(
      audio.schedule(run, [voicePlan('voice-shorter-cancel', 3, 4)]).ok,
    ).toBe(true);

    audio.cancelRun(run, audioTime(1));
    audio.cancelRun(run, audioTime(0.5));
    audio.cancelRun(run, audioTime(0.5));
    audio.cancelRun(run, audioTime(0.75));

    expect(context?.oscillators[0]?.stops).toEqual([4.05, 1.02, 0.52]);
    expect(context?.gains[1]?.gain.held).toEqual([1, 0.5]);
    context?.oscillators[0]?.onended?.();
    audio.cancelRun(run, audioTime(0.25));
    expect(context?.oscillators[0]?.stops).toEqual([4.05, 1.02, 0.52]);
    audio.dispose();
  });

  test('shortens future cancellation in environments without cancelAndHoldAtTime', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-fallback-cancel');
    expect(
      audio.schedule(run, [voicePlan('voice-fallback-cancel', 3, 4)]).ok,
    ).toBe(true);
    const gain = context?.gains[1]?.gain;
    if (gain === undefined) throw new Error('voice gain fixture is missing');
    gain.cancelAndHoldAtTime = undefined;

    audio.cancelRun(run, audioTime(1));
    audio.cancelRun(run, audioTime(0.5));

    expect(context?.oscillators[0]?.stops).toEqual([4.05, 1.02, 0.52]);
    expect(gain.cancelled).toEqual([1, 0.5]);
    expect(gain.ramps.slice(-2)).toEqual([0, 0]);
    audio.dispose();
  });

  test('makes stopAll and dispose idempotent', async () => {
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(createDefaultAudioConfig(), FAKE_CONTEXT);
    await audio.ensureReady();
    const context = currentFakeContext();
    const run = runId('run-stop-all');
    expect(audio.schedule(run, [voicePlan('voice-stop-all', 1, 2)]).ok).toBe(
      true,
    );

    audio.stopAll(audioTime(0));
    const stopsAfterFirstStop = [...(context?.oscillators[0]?.stops ?? [])];
    audio.stopAll(audioTime(0));
    audio.dispose();
    audio.dispose();

    expect(context?.oscillators[0]?.stops).toEqual(stopsAfterFirstStop);
    expect(context?.closeCalls).toBe(1);
  });
});
