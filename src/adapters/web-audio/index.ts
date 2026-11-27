import { err, makeAudioSeconds, ok, VELOCITY_MAX } from '../../core/model';
import type { Result } from '../../core/model';
import type { AudioSeconds, RunId, VoiceId } from '../../core/model';
import type {
  AudioClockPort,
  AudioError,
  AudioPort,
  ClockSample,
  VoicePlan,
} from '../../ports';

type WebAudioConfig = Readonly<{
  waveform: OscillatorType;
  volume: number;
  attackSeconds: number;
  releaseSeconds: number;
  safetySeconds: number;
  minEnvelopeSeconds: number;
  voiceGain: number;
  limiter: Readonly<{
    thresholdDb: number;
    kneeDb: number;
    ratio: number;
    attackSeconds: number;
    releaseSeconds: number;
  }>;
}>;

export type AudioContextConstructor = new () => AudioContext;

export type WebAudioPort = AudioPort &
  AudioClockPort &
  Readonly<{
    prepareOutput(): Promise<
      Result<Readonly<{ context: AudioContext; output: AudioNode }>, AudioError>
    >;
  }>;

type Voice = {
  oscillator: OscillatorNode;
  gain: GainNode;
  startsAt: number;
  peak: number;
  attackEnd: number;
  normalReleaseStart: number;
  normalReleaseEnd: number;
  cancelAt: number | null;
};

function audioError(code: AudioError['code'], message: string): AudioError {
  return Object.freeze({ code, message });
}

function contextState(context: AudioContext): AudioContextState {
  return context.state;
}

export function createWebAudioPort(
  config: WebAudioConfig,
  ContextConstructor?: AudioContextConstructor,
  deviceNow: () => number = () => performance.now(),
): WebAudioPort {
  let context: AudioContext | null = null;
  let masterGain: GainNode | null = null;
  let disposed = false;
  const voices = new Map<RunId, Map<VoiceId, Voice>>();

  function removeVoice(run: RunId, voiceId: VoiceId, voice: Voice): void {
    const runVoices = voices.get(run);
    if (runVoices?.get(voiceId) !== voice) return;
    runVoices.delete(voiceId);
    if (runVoices.size === 0) voices.delete(run);
    try {
      voice.oscillator.disconnect();
      voice.gain.disconnect();
    } catch {
      // 音声ノードは ended 時点で既に切断されていることがある。
    }
  }

  function createContext(): AudioError | null {
    if (disposed)
      return audioError('AudioUnavailable', '音声ポートは破棄済みです。');
    if (context !== null) return null;
    const Constructor = ContextConstructor ?? globalThis.AudioContext;
    if (Constructor === undefined)
      return audioError('AudioUnavailable', 'Web Audio を利用できません。');
    try {
      const created = new Constructor();
      const gain = created.createGain();
      const limiter = created.createDynamicsCompressor();
      gain.gain.setValueAtTime(config.volume, created.currentTime);
      limiter.threshold.value = config.limiter.thresholdDb;
      limiter.knee.value = config.limiter.kneeDb;
      limiter.ratio.value = config.limiter.ratio;
      limiter.attack.value = config.limiter.attackSeconds;
      limiter.release.value = config.limiter.releaseSeconds;
      gain.connect(limiter);
      limiter.connect(created.destination);
      context = created;
      masterGain = gain;
      return null;
    } catch {
      return audioError('AudioUnavailable', '音声出力を準備できません。');
    }
  }

  function now(): AudioSeconds {
    const time = context?.currentTime ?? 0;
    const result = makeAudioSeconds(time);
    if (result.ok) return result.value;
    const fallback = makeAudioSeconds(0);
    if (fallback.ok) return fallback.value;
    throw new Error('audio clock must accept zero');
  }

  function sampleClock(): ClockSample {
    if (context === null)
      return Object.freeze({
        audioTime: now(),
        deviceMilliseconds: deviceNow(),
      });

    try {
      const timestamp = context.getOutputTimestamp?.();
      const contextTime = timestamp?.contextTime;
      const performanceTime = timestamp?.performanceTime;
      if (
        typeof contextTime === 'number' &&
        Number.isFinite(contextTime) &&
        contextTime >= 0 &&
        typeof performanceTime === 'number' &&
        Number.isFinite(performanceTime) &&
        performanceTime > 0
      ) {
        const result = makeAudioSeconds(contextTime);
        if (result.ok)
          return Object.freeze({
            audioTime: result.value,
            deviceMilliseconds: performanceTime,
          });
      }
    } catch {
      // 出力時刻を取得できない間はAudioContextの時計を使う。
    }

    return Object.freeze({
      audioTime: now(),
      deviceMilliseconds: deviceNow(),
    });
  }

  function safeCutTime(requestedAt: AudioSeconds): number {
    return Math.max(
      requestedAt,
      (context?.currentTime ?? 0) + config.safetySeconds,
    );
  }

  function envelopeValueAt(voice: Voice, at: number): number {
    if (at <= voice.startsAt) return 0;
    if (at < voice.attackEnd) {
      return (
        (voice.peak * (at - voice.startsAt)) /
        (voice.attackEnd - voice.startsAt)
      );
    }
    if (at < voice.normalReleaseStart) return voice.peak;
    if (at < voice.normalReleaseEnd) {
      return (
        (voice.peak * (voice.normalReleaseEnd - at)) /
        (voice.normalReleaseEnd - voice.normalReleaseStart)
      );
    }
    return 0;
  }

  function restoreEnvelopeThrough(voice: Voice, cutAt: number): void {
    const gain = voice.gain.gain;
    if (cutAt <= voice.startsAt) {
      gain.setValueAtTime(0, cutAt);
      return;
    }

    gain.linearRampToValueAtTime(envelopeValueAt(voice, cutAt), cutAt);
  }

  function cancelVoice(voice: Voice, requestedAt: AudioSeconds): number | null {
    const cutAt = safeCutTime(requestedAt);
    if (voice.cancelAt !== null && cutAt >= voice.cancelAt) return null;
    if (cutAt >= voice.normalReleaseEnd) return null;
    voice.cancelAt = cutAt;

    const fadeSeconds = Math.max(
      config.releaseSeconds,
      config.minEnvelopeSeconds,
    );
    const fadeEnd = cutAt + fadeSeconds;
    const stopAt =
      cutAt <= voice.startsAt ? Math.min(fadeEnd, voice.startsAt) : fadeEnd;

    try {
      voice.gain.gain.cancelAndHoldAtTime(cutAt);
      restoreEnvelopeThrough(voice, cutAt);
      voice.gain.gain.linearRampToValueAtTime(0, fadeEnd);
      voice.oscillator.stop(stopAt);
    } catch {
      try {
        voice.gain.gain.cancelScheduledValues(cutAt);
        restoreEnvelopeThrough(voice, cutAt);
        voice.gain.gain.linearRampToValueAtTime(0, fadeEnd);
        voice.oscillator.stop(stopAt);
      } catch {
        // 停止済みvoiceの操作は無視する。
      }
    }
    return cutAt;
  }

  function cancelRun(run: RunId, at: AudioSeconds): void {
    const runVoices = voices.get(run);
    if (runVoices === undefined) return;
    for (const voice of runVoices.values()) cancelVoice(voice, at);
  }

  function scheduleVoice(
    run: RunId,
    plan: VoicePlan,
    runVoices: Map<VoiceId, Voice>,
  ): void {
    const activeContext = context;
    const output = masterGain;
    if (activeContext === null || output === null) {
      throw new Error('audio context is not ready');
    }
    const startAt = Math.max(
      plan.startsAt,
      activeContext.currentTime + config.safetySeconds,
    );
    if (plan.endsAt <= startAt) return;

    const oscillator = activeContext.createOscillator();
    const gain = activeContext.createGain();
    const attackSeconds = Math.max(
      config.attackSeconds,
      config.minEnvelopeSeconds,
    );
    const attackEnd = startAt + attackSeconds;
    const normalReleaseStart = Math.max(plan.endsAt, attackEnd);
    const normalReleaseEnd =
      normalReleaseStart +
      Math.max(config.releaseSeconds, config.minEnvelopeSeconds);
    const voice: Voice = {
      oscillator,
      gain,
      startsAt: startAt,
      peak: (plan.velocity / VELOCITY_MAX) * config.voiceGain,
      attackEnd,
      normalReleaseStart,
      normalReleaseEnd,
      cancelAt: null,
    };

    oscillator.type = config.waveform;
    oscillator.frequency.setValueAtTime(plan.frequencyHz, startAt);
    gain.gain.setValueAtTime(0, startAt);
    gain.gain.linearRampToValueAtTime(voice.peak, attackEnd);
    gain.gain.setValueAtTime(voice.peak, normalReleaseStart);
    gain.gain.linearRampToValueAtTime(0, normalReleaseEnd);
    oscillator.connect(gain);
    gain.connect(output);
    oscillator.onended = () => removeVoice(run, plan.voiceId, voice);
    runVoices.set(plan.voiceId, voice);
    oscillator.start(startAt);
    oscillator.stop(normalReleaseEnd);
  }

  async function ensureReady(): Promise<Result<void, AudioError>> {
    const creationError = createContext();
    if (creationError !== null) return err(creationError);
    const activeContext = context;
    if (activeContext === null)
      return err(audioError('AudioUnavailable', '音声出力を準備できません。'));
    if (contextState(activeContext) === 'closed')
      return err(
        audioError('AudioUnavailable', '音声出力は閉じられています。'),
      );
    if (contextState(activeContext) === 'suspended') {
      try {
        await activeContext.resume();
      } catch {
        return err(
          audioError('AudioSuspended', '音声出力を再開できませんでした。'),
        );
      }
      const resumedState = contextState(activeContext);
      if (resumedState !== 'running')
        return err(
          audioError('AudioSuspended', '音声出力が停止したままです。'),
        );
    }
    return ok(undefined);
  }

  async function prepareOutput(): Promise<
    Result<Readonly<{ context: AudioContext; output: AudioNode }>, AudioError>
  > {
    try {
      const ready = await ensureReady();
      if (!ready.ok) return ready;
      if (disposed || context === null || masterGain === null)
        return err(
          audioError('AudioUnavailable', '音声出力は準備できていません。'),
        );
      return ok(Object.freeze({ context, output: masterGain }));
    } catch {
      return err(
        audioError('AudioUnavailable', '音声出力を準備できませんでした。'),
      );
    }
  }

  return {
    ensureReady,
    prepareOutput,
    now,
    sampleClock,
    schedule(run, plans) {
      if (disposed)
        return err(
          audioError('AudioUnavailable', '音声ポートは破棄済みです。'),
        );
      if (context === null || masterGain === null)
        return err(audioError('AudioUnavailable', '音声出力は未初期化です。'));
      if (context?.state === 'suspended')
        return err(audioError('AudioSuspended', '音声出力が停止しています。'));
      if (context?.state === 'closed')
        return err(
          audioError('AudioUnavailable', '音声出力は閉じられています。'),
        );

      const runVoices = voices.get(run) ?? new Map<VoiceId, Voice>();
      voices.set(run, runVoices);
      try {
        for (const plan of plans) {
          if (runVoices.has(plan.voiceId)) continue;
          scheduleVoice(run, plan, runVoices);
        }
      } catch {
        cancelRun(run, now());
        return err(
          audioError('ScheduleFailed', '発音を予約できませんでした。'),
        );
      }
      if (runVoices.size === 0) voices.delete(run);
      return ok(undefined);
    },
    cancelRun,
    cancelVoices(run, voiceIds, at) {
      const runVoices = voices.get(run);
      if (runVoices === undefined) return;
      for (const voiceId of voiceIds) {
        const voice = runVoices.get(voiceId);
        if (voice === undefined) continue;
        const cutAt = cancelVoice(voice, at);
        if (cutAt !== null && cutAt <= voice.startsAt)
          removeVoice(run, voiceId, voice);
      }
    },
    stopAll(at) {
      for (const run of [...voices.keys()]) cancelRun(run, at);
    },
    dispose() {
      if (disposed) return;
      const activeContext = context;
      if (activeContext !== null) {
        const time = now();
        for (const run of [...voices.keys()]) cancelRun(run, time);
        try {
          void activeContext.close().catch(() => undefined);
        } catch {
          // close が同期的に失敗しても破棄は冪等にする。
        }
      }
      voices.clear();
      context = null;
      masterGain = null;
      disposed = true;
    },
  };
}
