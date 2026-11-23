import { describe, expect, test } from 'vitest';
import {
  createWebAudioPort,
  type AudioContextConstructor,
} from '../../src/adapters/web-audio';
import { makeAudioSeconds } from '../../src/core/model';
import type { AudioSeconds } from '../../src/core/model';
import { createDefaultAudioConfig } from '../../src/composition/defaults';

class FakeAudioParam {
  value = 0;

  setValueAtTime(value: number): void {
    this.value = value;
  }
}

class FakeNode {
  connect(): void {}
}

class FakeGain extends FakeNode {
  readonly gain = new FakeAudioParam();
}

class FakeCompressor extends FakeNode {
  readonly threshold = new FakeAudioParam();
  readonly knee = new FakeAudioParam();
  readonly ratio = new FakeAudioParam();
  readonly attack = new FakeAudioParam();
  readonly release = new FakeAudioParam();
}

class FakeAudioContext {
  static constructions = 0;
  static latest: FakeAudioContext | null = null;

  currentTime = 7.25;
  state: AudioContextState = 'running';
  readonly destination = {};
  getOutputTimestamp:
    | (() => Readonly<{ contextTime: number; performanceTime: number }>)
    | undefined;

  constructor() {
    FakeAudioContext.constructions += 1;
    FakeAudioContext.latest = this;
  }

  createGain(): FakeGain {
    return new FakeGain();
  }

  createDynamicsCompressor(): FakeCompressor {
    return new FakeCompressor();
  }

  async resume(): Promise<void> {
    this.state = 'running';
  }

  async close(): Promise<void> {
    this.state = 'closed';
  }
}

const FAKE_CONTEXT = FakeAudioContext as unknown as AudioContextConstructor;

function latestContext(): FakeAudioContext | null {
  return FakeAudioContext.latest;
}

function audioTime(seconds: number): AudioSeconds {
  const result = makeAudioSeconds(seconds);
  if (!result.ok) throw new Error('audio time fixture is invalid');
  return result.value;
}

describe('C11 Web Audio clock port', () => {
  test('samples a fresh output timestamp pair on every call', async () => {
    FakeAudioContext.constructions = 0;
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(
      createDefaultAudioConfig(),
      FAKE_CONTEXT,
      () => 9000,
    );
    await audio.ensureReady();
    const context = latestContext();
    if (context === null) throw new Error('audio context was not created');

    const pairs = Object.freeze([
      Object.freeze({ contextTime: 4.5, performanceTime: 4500 }),
      Object.freeze({ contextTime: 5.25, performanceTime: 5250 }),
    ]);
    let calls = 0;
    context.getOutputTimestamp = () => {
      const pair = pairs[calls];
      calls += 1;
      if (pair === undefined) throw new Error('unexpected clock sample');
      return pair;
    };

    const first = audio.sampleClock();
    const second = audio.sampleClock();

    expect(first).toEqual({
      audioTime: audioTime(4.5),
      deviceMilliseconds: 4500,
    });
    expect(second).toEqual({
      audioTime: audioTime(5.25),
      deviceMilliseconds: 5250,
    });
    expect(first).not.toBe(second);
    expect(Object.isFrozen(first)).toBe(true);
    expect(calls).toBe(2);
  });

  test.each([
    ['method unavailable', undefined],
    ['unprocessed pair', () => ({ contextTime: 0, performanceTime: 0 })],
    [
      'invalid pair',
      () => ({ contextTime: Number.NaN, performanceTime: 5000 }),
    ],
    [
      'method throws',
      () => {
        throw new Error('unavailable');
      },
    ],
  ])(
    'falls back to currentTime and deviceNow when %s',
    async (_name, timestamp) => {
      FakeAudioContext.constructions = 0;
      FakeAudioContext.latest = null;
      let deviceNowCalls = 0;
      const audio = createWebAudioPort(
        createDefaultAudioConfig(),
        FAKE_CONTEXT,
        () => {
          deviceNowCalls += 1;
          return 8123;
        },
      );
      await audio.ensureReady();
      const context = latestContext();
      if (context === null) throw new Error('audio context was not created');
      context.currentTime = 3.75;
      context.getOutputTimestamp = timestamp;

      expect(audio.sampleClock()).toEqual({
        audioTime: audioTime(3.75),
        deviceMilliseconds: 8123,
      });
      expect(deviceNowCalls).toBe(1);
    },
  );

  test('returns a zero audio position without creating a context before startup', () => {
    FakeAudioContext.constructions = 0;
    FakeAudioContext.latest = null;
    const audio = createWebAudioPort(
      createDefaultAudioConfig(),
      FAKE_CONTEXT,
      () => 1234,
    );

    expect(audio.sampleClock()).toEqual({
      audioTime: audioTime(0),
      deviceMilliseconds: 1234,
    });
    expect(FakeAudioContext.constructions).toBe(0);
  });
});
