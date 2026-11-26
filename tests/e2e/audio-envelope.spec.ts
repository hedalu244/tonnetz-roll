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
  holdContinuity: readonly Readonly<{
    name: string;
    referenceDifference: number;
    audibleBeforeCut: number;
    audibleDuringFade: number;
    cutJump: number;
    silentAfterFade: number;
  }>[];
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
    const durationSeconds = 3;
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
        phase: number,
      ) => void,
      suspendAt?: number | readonly number[],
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
        cancel?.(audio, 0);
        buffer = await context.offline.startRendering();
      } else {
        const suspendTimes =
          typeof suspendAt === 'number' ? [suspendAt] : suspendAt;
        const suspensions = suspendTimes.map((suspendTime) =>
          context.offline.suspend(suspendTime),
        );
        const rendering = context.offline.startRendering();
        for (const [phase, suspended] of suspensions.entries()) {
          await suspended;
          cancel?.(audio, phase);
          await context.offline.resume();
        }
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
    const maxSampleDifference = (
      actual: Float32Array,
      reference: Float32Array,
      fromSeconds: number,
      toSeconds: number,
    ): number => {
      const from = Math.max(0, Math.floor(fromSeconds * sampleRate));
      const to = Math.min(actual.length, Math.ceil(toSeconds * sampleRate));
      let maximum = 0;
      for (let index = from; index < to; index += 1) {
        maximum = Math.max(
          maximum,
          Math.abs((actual[index] ?? 0) - (reference[index] ?? 0)),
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

    const holdCases: readonly Readonly<{
      id: string;
      frequencyHz: number;
      suspendAt: number;
      fallback?: boolean;
    }>[] = [
      Object.freeze({ id: 'hold-run', frequencyHz: 440, suspendAt: 1.013 }),
      Object.freeze({
        id: 'hold-voices-fallback',
        frequencyHz: 523.25,
        suspendAt: 1.137,
        fallback: true,
      }),
      Object.freeze({
        id: 'hold-stop-all',
        frequencyHz: 392,
        suspendAt: 1.271,
      }),
    ];
    const holdContinuity = [];
    for (const [index, scenario] of holdCases.entries()) {
      const voicePlan = plan(
        `${scenario.id}-voice`,
        0.02,
        2.5,
        scenario.frequencyHz,
      );
      const plans = Object.freeze([voicePlan]);
      const originalPlan = Object.freeze({ ...voicePlan });
      const reference = await render(`${scenario.id}-reference`, plans);
      let cancelRequestedAt = 0;
      let cutAt = 0;
      const cancelled = await render(
        scenario.id,
        plans,
        (audio) => {
          cancelRequestedAt = Number(audio.now());
          cutAt = cancelRequestedAt + config.safetySeconds;
          if (index === 0) audio.cancelRun(runId(scenario.id), seconds(0));
          else if (index === 1)
            audio.cancelVoices(
              runId(scenario.id),
              Object.freeze([voicePlan.voiceId]),
              seconds(0),
            );
          else audio.stopAll(seconds(0));
        },
        scenario.suspendAt,
        scenario.fallback ?? false,
      );
      if (
        !Object.isFrozen(plans) ||
        !Object.isFrozen(plans[0]) ||
        voicePlan.frequencyHz !== originalPlan.frequencyHz ||
        voicePlan.endsAt !== originalPlan.endsAt
      ) {
        throw new Error('frozen voice plan was changed');
      }
      holdContinuity.push({
        name: scenario.id,
        referenceDifference: maxSampleDifference(
          cancelled,
          reference,
          cancelRequestedAt,
          cutAt,
        ),
        audibleBeforeCut: maxMagnitude(
          cancelled,
          cancelRequestedAt + 0.001,
          cutAt,
        ),
        audibleDuringFade: maxMagnitude(
          cancelled,
          cutAt + 0.015,
          cutAt + 0.035,
        ),
        cutJump: maxAdjacentDifference(cancelled, cutAt + 0.005),
        silentAfterFade: maxMagnitude(
          cancelled,
          cutAt + config.releaseSeconds + 0.02,
          2.8,
        ),
      });
    }

    const previewPlan = plan('preview-refresh-voice', 0.02, 2.5, 659.25);
    let previewFirstRequestAt = 0;
    let previewSecondCutAt = 0;
    const previewRefresh = await render(
      'preview-refresh',
      Object.freeze([previewPlan]),
      (audio, phase) => {
        if (phase === 0) {
          previewFirstRequestAt = Number(audio.now());
          audio.cancelVoices(
            runId('preview-refresh'),
            Object.freeze([previewPlan.voiceId]),
            seconds(Number(previewPlan.startsAt) + config.auditionMinSeconds),
          );
        } else {
          previewSecondCutAt = Number(audio.now()) + config.safetySeconds;
          audio.cancelVoices(
            runId('preview-refresh'),
            Object.freeze([previewPlan.voiceId]),
            audio.now(),
          );
        }
      },
      Object.freeze([0.113, 0.217]),
    );
    const previewReference = await render(
      'preview-refresh-reference',
      Object.freeze([previewPlan]),
    );

    const oldDragPlan = plan('drag-old-voice', 0.02, 2.5, 440);
    const newDragPlan = plan('drag-new-voice', 0, 1.2, 587.33);
    let dragCancelRequestedAt = 0;
    let dragCutAt = 0;
    const drag = await render(
      'drag-retrigger',
      Object.freeze([oldDragPlan]),
      (audio) => {
        dragCancelRequestedAt = Number(audio.now());
        dragCutAt = dragCancelRequestedAt + config.safetySeconds;
        audio.cancelVoices(
          runId('drag-retrigger'),
          Object.freeze([oldDragPlan.voiceId]),
          audio.now(),
        );
        const scheduled = audio.schedule(
          runId('drag-retrigger'),
          Object.freeze([newDragPlan]),
        );
        if (!scheduled.ok) throw new Error(scheduled.error.code);
      },
      1.043,
    );
    const dragReference = await render(
      'drag-retrigger-reference',
      Object.freeze([oldDragPlan]),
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
      holdContinuity: [
        ...holdContinuity,
        {
          name: 'preview-refresh',
          referenceDifference: maxSampleDifference(
            previewRefresh,
            previewReference,
            previewFirstRequestAt,
            previewSecondCutAt,
          ),
          audibleBeforeCut: maxMagnitude(
            previewRefresh,
            previewFirstRequestAt + 0.02,
            previewSecondCutAt,
          ),
          audibleDuringFade: maxMagnitude(
            previewRefresh,
            previewSecondCutAt + 0.015,
            previewSecondCutAt + 0.035,
          ),
          cutJump: maxAdjacentDifference(previewRefresh, previewSecondCutAt),
          silentAfterFade: maxMagnitude(
            previewRefresh,
            previewSecondCutAt + config.releaseSeconds + 0.02,
            2.8,
          ),
        },
        {
          name: 'drag-retrigger',
          referenceDifference: maxSampleDifference(
            drag,
            dragReference,
            dragCancelRequestedAt,
            dragCutAt,
          ),
          audibleBeforeCut: maxMagnitude(
            drag,
            dragCancelRequestedAt + 0.001,
            dragCutAt,
          ),
          audibleDuringFade: maxMagnitude(
            drag,
            dragCutAt + 0.015,
            dragCutAt + 0.035,
          ),
          cutJump: maxAdjacentDifference(drag, dragCutAt),
          silentAfterFade: maxMagnitude(
            drag,
            Number(newDragPlan.endsAt) + config.releaseSeconds + 0.02,
            2.8,
          ),
        },
      ],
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
  expect(metrics.holdContinuity).toHaveLength(5);
  for (const continuity of metrics.holdContinuity) {
    expect(continuity.referenceDifference, continuity.name).toBeLessThan(
      0.000001,
    );
    expect(continuity.audibleBeforeCut, continuity.name).toBeGreaterThan(0.001);
    expect(continuity.audibleDuringFade, continuity.name).toBeGreaterThan(
      0.001,
    );
    expect(continuity.cutJump, continuity.name).toBeLessThan(0.003);
    expect(continuity.silentAfterFade, continuity.name).toBe(0);
  }
});
