import { expect, test } from '@playwright/test';

type WaveformMetrics = Readonly<{
  normal: Readonly<{
    silentBefore: number;
    audibleDuring: number;
    silentAfter: number;
    startJump: number;
    noteEndJump: number;
    releaseEndJump: number;
  }>;
  attackCancel: Readonly<{
    audibleBeforeCut: number;
    cutJump: number;
    silentAfterFade: number;
  }>;
  fallbackAttackCancel: Readonly<{
    audibleBeforeCut: number;
    cutJump: number;
    silentAfterFade: number;
  }>;
  releaseCancel: Readonly<{
    audibleBeforeCut: number;
    cutJump: number;
    fadeEndJump: number;
    silentAfterFade: number;
  }>;
  futureCancelPeak: number;
  stopAll: Readonly<{
    audibleBeforeStop: number;
    cutJump: number;
    fadeEndJump: number;
    silentAfterFade: number;
  }>;
  chordPeak: number;
}>;

test('OfflineAudioContext 波形は開始・取消で連続し、停止後は無音で和音に余裕がある', async ({
  page,
}) => {
  await page.goto('/');
  const metrics = await page.evaluate(async (): Promise<WaveformMetrics> => {
    const loadViteModule = async <T>(url: string): Promise<T> => {
      const moduleNamespace: unknown = await import(/* @vite-ignore */ url);
      return moduleNamespace as T;
    };
    const audioModule = await loadViteModule<
      typeof import('../../src/adapters/web-audio')
    >('/src/adapters/web-audio/index.ts');
    const defaultsModule = await loadViteModule<
      typeof import('../../src/composition/defaults')
    >('/src/composition/defaults.ts');
    const core = await loadViteModule<typeof import('../../src/core/model')>(
      '/src/core/model/index.ts',
    );

    const sampleRate = 48000;
    const durationSeconds = 1;
    class OfflineContextFacade {
      static latest: OfflineContextFacade | null = null;
      static forceFallbackCancel = false;
      readonly offline: OfflineAudioContext;

      constructor() {
        this.offline = new OfflineAudioContext(
          1,
          sampleRate * durationSeconds,
          sampleRate,
        );
        OfflineContextFacade.latest = this;
      }

      get currentTime(): number {
        return this.offline.currentTime;
      }

      get state(): AudioContextState {
        return 'running';
      }

      get destination(): AudioDestinationNode {
        return this.offline.destination;
      }

      createGain(): GainNode {
        const gain = this.offline.createGain();
        if (OfflineContextFacade.forceFallbackCancel)
          Object.defineProperty(gain.gain, 'cancelAndHoldAtTime', {
            value: undefined,
          });
        return gain;
      }

      createDynamicsCompressor(): DynamicsCompressorNode {
        return this.offline.createDynamicsCompressor();
      }

      createOscillator(): OscillatorNode {
        return this.offline.createOscillator();
      }

      async resume(): Promise<void> {}

      async close(): Promise<void> {}
    }
    const contextConstructor =
      OfflineContextFacade as unknown as new () => AudioContext;
    const config = defaultsModule.createDefaultAudioConfig();
    const attackConfig = Object.freeze({ ...config, attackSeconds: 0.2 });

    const seconds = (value: number) => {
      const result = core.makeAudioSeconds(value);
      if (!result.ok) throw new Error('audio time fixture is invalid');
      return result.value;
    };
    const plan = (
      id: string,
      startsAt: number,
      endsAt: number,
      frequencyHz = 440,
      velocityValue = 96,
    ) => {
      const voice = core.makeVoiceId(id);
      const velocity = core.makeVelocity(velocityValue);
      if (!voice.ok || !velocity.ok)
        throw new Error('voice plan fixture is invalid');
      return Object.freeze({
        voiceId: voice.value,
        frequencyHz,
        velocity: velocity.value,
        startsAt: seconds(startsAt),
        endsAt: seconds(endsAt),
      });
    };
    const runId = (value: string) => {
      const result = core.makeRunId(value);
      if (!result.ok) throw new Error('run fixture is invalid');
      return result.value;
    };
    const render = async (
      id: string,
      plans: readonly ReturnType<typeof plan>[],
      cancel?: (
        audio: ReturnType<typeof audioModule.createWebAudioPort>,
      ) => void,
      suspendAt?: number,
      forceFallbackCancel = false,
      audioConfig = config,
    ): Promise<Float32Array> => {
      OfflineContextFacade.forceFallbackCancel = forceFallbackCancel;
      const audio = audioModule.createWebAudioPort(
        audioConfig,
        contextConstructor,
      );
      const ready = await audio.ensureReady();
      if (!ready.ok) throw new Error(ready.error.code);
      const scheduled = audio.schedule(runId(id), Object.freeze([...plans]));
      if (!scheduled.ok) throw new Error(scheduled.error.code);
      const context = OfflineContextFacade.latest;
      if (context === null)
        throw new Error('offline context fixture is missing');
      let buffer: AudioBuffer;
      if (suspendAt === undefined) {
        cancel?.(audio);
        buffer = await context.offline.startRendering();
      } else {
        const suspended = context.offline.suspend(suspendAt);
        const rendering = context.offline.startRendering();
        await suspended;
        cancel?.(audio);
        await context.offline.resume();
        buffer = await rendering;
      }
      audio.dispose();
      return buffer.getChannelData(0);
    };
    const maxMagnitude = (
      samples: Float32Array,
      fromSeconds: number,
      toSeconds: number,
    ): number => {
      const from = Math.max(0, Math.floor(fromSeconds * sampleRate));
      const to = Math.min(samples.length, Math.ceil(toSeconds * sampleRate));
      let maximum = 0;
      for (let index = from; index < to; index += 1) {
        maximum = Math.max(maximum, Math.abs(samples[index] ?? 0));
      }
      return maximum;
    };
    const maxAdjacentDifference = (
      samples: Float32Array,
      timeSeconds: number,
      radiusSeconds = 0.015,
    ): number => {
      const from = Math.max(
        1,
        Math.floor((timeSeconds - radiusSeconds) * sampleRate),
      );
      const to = Math.min(
        samples.length,
        Math.ceil((timeSeconds + radiusSeconds) * sampleRate),
      );
      let maximum = 0;
      for (let index = from; index < to; index += 1) {
        maximum = Math.max(
          maximum,
          Math.abs((samples[index] ?? 0) - (samples[index - 1] ?? 0)),
        );
      }
      return maximum;
    };

    const normal = await render('normal', [plan('normal-note', 0.08, 0.3)]);
    const attackCancel = await render(
      'attack-cancel',
      [plan('attack-note', 0.02, 0.7)],
      (audio) =>
        audio.cancelVoices(
          runId('attack-cancel'),
          Object.freeze([plan('attack-note', 0.02, 0.7).voiceId]),
          seconds(0.1),
        ),
      0.1,
      false,
      attackConfig,
    );
    const fallbackAttackCancel = await render(
      'fallback-attack-cancel',
      [plan('fallback-attack-note', 0.02, 0.7)],
      (audio) =>
        audio.cancelVoices(
          runId('fallback-attack-cancel'),
          Object.freeze([plan('fallback-attack-note', 0.02, 0.7).voiceId]),
          seconds(0.1),
        ),
      0.1,
      true,
      attackConfig,
    );
    const releaseCancel = await render(
      'release-cancel',
      [plan('release-note', 0.02, 0.2)],
      (audio) => audio.cancelRun(runId('release-cancel'), seconds(0.22)),
      0.22,
    );
    const futureCancel = await render(
      'future-cancel',
      [plan('future-note', 0.5, 0.9)],
      (audio) =>
        audio.cancelVoices(
          runId('future-cancel'),
          Object.freeze([plan('future-note', 0.5, 0.9).voiceId]),
          seconds(0.1),
        ),
      0.1,
    );
    const stopped = await render(
      'stop-all',
      [plan('stop-note', 0.02, 0.8)],
      (audio) => audio.stopAll(seconds(0.25)),
      0.25,
    );
    const chord = await render(
      'chord',
      Array.from({ length: 16 }, (_, index) =>
        plan(`chord-${index}`, 0.02, 0.45, 440, 127),
      ),
    );

    return {
      normal: {
        silentBefore: maxMagnitude(normal, 0, 0.075),
        audibleDuring: maxMagnitude(normal, 0.12, 0.25),
        silentAfter: maxMagnitude(normal, 0.36, 0.5),
        startJump: maxAdjacentDifference(normal, 0.08),
        noteEndJump: maxAdjacentDifference(normal, 0.3),
        releaseEndJump: maxAdjacentDifference(normal, 0.35),
      },
      attackCancel: {
        audibleBeforeCut: maxMagnitude(attackCancel, 0.08, 0.1),
        cutJump: maxAdjacentDifference(attackCancel, 0.11),
        silentAfterFade: maxMagnitude(attackCancel, 0.17, 0.3),
      },
      fallbackAttackCancel: {
        audibleBeforeCut: maxMagnitude(fallbackAttackCancel, 0.08, 0.1),
        cutJump: maxAdjacentDifference(fallbackAttackCancel, 0.11),
        silentAfterFade: maxMagnitude(fallbackAttackCancel, 0.17, 0.3),
      },
      releaseCancel: {
        audibleBeforeCut: maxMagnitude(releaseCancel, 0.205, 0.22),
        cutJump: maxAdjacentDifference(releaseCancel, 0.23),
        fadeEndJump: maxAdjacentDifference(releaseCancel, 0.28),
        silentAfterFade: maxMagnitude(releaseCancel, 0.29, 0.5),
      },
      futureCancelPeak: maxMagnitude(futureCancel, 0, 1),
      stopAll: {
        audibleBeforeStop: maxMagnitude(stopped, 0.1, 0.2),
        cutJump: maxAdjacentDifference(stopped, 0.26),
        fadeEndJump: maxAdjacentDifference(stopped, 0.31),
        silentAfterFade: maxMagnitude(stopped, 0.32, 0.5),
      },
      chordPeak: maxMagnitude(chord, 0, 1),
    };
  });
  expect(metrics.normal.silentBefore).toBe(0);
  expect(metrics.normal.audibleDuring).toBeGreaterThan(0.005);
  expect(metrics.normal.silentAfter).toBe(0);
  expect(metrics.normal.startJump).toBeLessThan(0.003);
  expect(metrics.normal.noteEndJump).toBeLessThan(0.003);
  expect(metrics.normal.releaseEndJump).toBeLessThan(0.003);

  expect(metrics.attackCancel.audibleBeforeCut).toBeGreaterThan(0.0001);
  expect(metrics.attackCancel.cutJump).toBeLessThan(0.003);
  expect(metrics.attackCancel.silentAfterFade).toBe(0);

  expect(metrics.fallbackAttackCancel.audibleBeforeCut).toBeGreaterThan(0.0001);
  expect(metrics.fallbackAttackCancel.cutJump).toBeLessThan(0.003);
  expect(metrics.fallbackAttackCancel.silentAfterFade).toBe(0);

  expect(metrics.releaseCancel.audibleBeforeCut).toBeGreaterThan(0.001);
  expect(metrics.releaseCancel.cutJump).toBeLessThan(0.003);
  expect(metrics.releaseCancel.fadeEndJump).toBeLessThan(0.003);
  expect(metrics.releaseCancel.silentAfterFade).toBe(0);

  expect(metrics.futureCancelPeak).toBe(0);
  expect(metrics.stopAll.audibleBeforeStop).toBeGreaterThan(0.005);
  expect(metrics.stopAll.cutJump).toBeLessThan(0.003);
  expect(metrics.stopAll.fadeEndJump).toBeLessThan(0.003);
  expect(metrics.stopAll.silentAfterFade).toBe(0);

  expect(metrics.chordPeak).toBeGreaterThan(0.001);
  expect(metrics.chordPeak).toBeLessThan(0.89);
});
