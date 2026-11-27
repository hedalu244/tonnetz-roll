import { err, ok } from '../../core/model';
import type { AudioSeconds, RunId, VoiceId, Result } from '../../core/model';
import type {
  AudioError,
  SoundFontError,
  SoundFontPort,
  SoundFontVoicePlan,
  TimedMidiControlMessage,
} from '../../ports';
import type {
  SoundFontWorkletRequest,
  SoundFontWorkletVoice,
} from './protocol';

type ActiveNode = Readonly<{ node: AudioWorkletNode; gain: GainNode }>;
export type SoundFontPortOptions = Readonly<{ loadTimeoutMs: number }>;

function audioError(code: AudioError['code'], message: string): AudioError {
  return Object.freeze({ code, message });
}

function fontError(
  code: SoundFontError['code'],
  message: string,
): SoundFontError {
  return Object.freeze({ code, message });
}

function aborted(): SoundFontError {
  return fontError(
    'SoundFontLoadFailed',
    'SoundFont読み込みが中断されました。',
  );
}

function timeoutError(): SoundFontError {
  return fontError(
    'SoundFontLoadFailed',
    'SoundFontの読み込みがタイムアウトしました。',
  );
}

function unavailableError(): SoundFontError {
  return fontError(
    'SoundFontUnavailable',
    'AudioWorkletまたは音声出力を利用できません。',
  );
}

function invalidError(): SoundFontError {
  return fontError('InvalidSoundFont', 'SoundFontを解析できませんでした。');
}

function disposedError(code: SoundFontError['code']): SoundFontError {
  return fontError(code, 'SoundFontポートは破棄済みです。');
}

function noteAndFineTune(
  frequencyHz: number,
): Readonly<{ note: number; fineTuneCents: number }> | null {
  if (!Number.isFinite(frequencyHz) || frequencyHz <= 0) return null;
  const fractionalNote = 69 + 12 * Math.log2(frequencyHz / 440);
  const note = Math.round(fractionalNote);
  if (note < 0 || note > 127) return null;
  return Object.freeze({
    note,
    fineTuneCents: (fractionalNote - note) * 100,
  });
}

export function createSoundFontPort(
  getAudioContext: () => Promise<
    Result<Readonly<{ context: AudioContext; output: AudioNode }>, AudioError>
  >,
  options: SoundFontPortOptions,
): SoundFontPort {
  let active: ActiveNode | null = null;
  let disposed = false;
  let generation = 0;
  let requestId = 0;
  let moduleReady: Promise<void> | null = null;
  const candidates = new Set<ActiveNode>();
  const pending = new Map<
    number,
    (result: Result<void, SoundFontError>) => void
  >();

  function post(
    node: AudioWorkletNode,
    request: SoundFontWorkletRequest,
    transfer?: Transferable[],
  ): void {
    if (transfer === undefined) node.port.postMessage(request);
    else node.port.postMessage(request, transfer);
  }

  function destroy(target: ActiveNode): void {
    try {
      post(target.node, { type: 'dispose' });
    } catch {
      // 閉じたportへの破棄通知は、続けて行う切断処理に影響しないため無視する。
    }
    try {
      target.node.disconnect();
      target.gain.disconnect();
    } catch {
      // 既に切断された音声nodeを再切断できないため無視する。
    }
    candidates.delete(target);
  }

  function ensureModule(context: AudioContext): Promise<void> {
    if (moduleReady !== null) return moduleReady;
    moduleReady = context.audioWorklet
      .addModule(
        new URL(
          `${import.meta.env.BASE_URL}soundfont-processor.js`,
          globalThis.location.href,
        ),
      )
      .catch((cause: unknown) => {
        moduleReady = null;
        throw cause;
      });
    return moduleReady;
  }

  function createCandidate(
    context: AudioContext,
    output: AudioNode,
  ): ActiveNode {
    const node = new AudioWorkletNode(context, 'tonnetz-soundfont', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    });
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, context.currentTime);
    node.connect(gain);
    gain.connect(output);
    const candidate = Object.freeze({ node, gain });
    candidates.add(candidate);
    return candidate;
  }

  function requestLoad(
    candidate: ActiveNode,
    request: number,
    buffer: ArrayBuffer,
  ): Promise<'ready' | 'load-error'> {
    return new Promise((resolve) => {
      candidate.node.port.onmessage = (event: MessageEvent) => {
        if (event.data?.request !== request) return;
        if (event.data.type !== 'ready' && event.data.type !== 'load-error')
          return;
        candidate.node.port.onmessage = null;
        resolve(event.data.type);
      };
      post(candidate.node, { type: 'load', bytes: buffer, request }, [buffer]);
    });
  }

  function activate(candidate: ActiveNode, context: AudioContext): void {
    const previous = active;
    candidate.gain.gain.setValueAtTime(1, context.currentTime);
    active = candidate;
    if (previous !== null) destroy(previous);
  }

  function load(bytes: Uint8Array): Promise<Result<void, SoundFontError>> {
    if (disposed)
      return Promise.resolve(err(disposedError('SoundFontUnavailable')));
    if (bytes.byteLength === 0)
      return Promise.resolve(
        err(fontError('InvalidSoundFont', 'SoundFontファイルが空です。')),
      );
    const token = ++generation;
    const id = ++requestId;
    const buffer = bytes.slice().buffer;
    return new Promise((resolve) => {
      let candidate: ActiveNode | null = null;
      const timer = setTimeout(
        () => pending.get(id)?.(err(timeoutError())),
        options.loadTimeoutMs,
      );
      const finish = (result: Result<void, SoundFontError>) => {
        if (!pending.delete(id)) return;
        clearTimeout(timer);
        if (candidate !== null) {
          candidate.node.port.onmessage = null;
          if (!result.ok) destroy(candidate);
        }
        resolve(result);
      };
      pending.set(id, finish);
      const isCurrent = () =>
        pending.has(id) && !disposed && token === generation;
      const run = async (): Promise<Result<void, SoundFontError>> => {
        const audio = await getAudioContext();
        if (!audio.ok) return err(unavailableError());
        await ensureModule(audio.value.context);
        if (!isCurrent()) return err(aborted());
        candidate = createCandidate(audio.value.context, audio.value.output);
        const response = await requestLoad(candidate, id, buffer);
        if (response === 'load-error') return err(invalidError());
        if (!isCurrent()) return err(aborted());
        activate(candidate, audio.value.context);
        return ok(undefined);
      };
      void run().then(finish, () => finish(err(unavailableError())));
    });
  }

  function sendToActive(message: SoundFontWorkletRequest): void {
    if (disposed || active === null) return;
    try {
      post(active.node, message);
    } catch {
      // 破棄済みのportへの送信は発音制御に影響しないため無視する。
    }
  }

  return {
    load,
    unload() {
      generation += 1;
      for (const finish of [...pending.values()]) finish(err(aborted()));
      for (const candidate of [...candidates]) destroy(candidate);
      active = null;
    },
    schedule(run: RunId, voices: readonly SoundFontVoicePlan[]) {
      if (disposed || active === null)
        return err(
          audioError('AudioUnavailable', 'SoundFont音源は準備できていません。'),
        );
      const workletVoices: SoundFontWorkletVoice[] = [];
      for (const voice of voices) {
        const pitch = noteAndFineTune(voice.frequencyHz);
        if (pitch === null)
          return err(
            audioError('ScheduleFailed', 'SoundFontが対応する音域外です。'),
          );
        workletVoices.push({
          id: voice.voiceId,
          channel: voice.channel,
          percussion: voice.percussion,
          ...pitch,
          velocity: voice.velocity,
          startsAt: voice.startsAt,
          endsAt: voice.endsAt,
        });
      }
      try {
        post(active.node, {
          type: 'schedule',
          run,
          voices: workletVoices,
        });
        return ok(undefined);
      } catch {
        return err(
          audioError('ScheduleFailed', 'SoundFont発音を予約できませんでした。'),
        );
      }
    },
    send(run: RunId, messages: readonly TimedMidiControlMessage[]) {
      sendToActive({ type: 'send', run, messages });
    },
    cancelRun(run: RunId, at: AudioSeconds) {
      sendToActive({ type: 'cancel-run', run, at });
    },
    cancelControls(run: RunId, from: AudioSeconds) {
      sendToActive({ type: 'cancel-controls', run, from });
    },
    cancelVoices(run: RunId, voiceIds: readonly VoiceId[], at: AudioSeconds) {
      sendToActive({ type: 'cancel-voices', run, ids: voiceIds, at });
    },
    stopAll(at: AudioSeconds) {
      sendToActive({ type: 'stop-all', at });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      generation += 1;
      for (const finish of [...pending.values()])
        finish(err(disposedError('SoundFontLoadFailed')));
      for (const candidate of [...candidates]) destroy(candidate);
      active = null;
    },
  };
}

export type { AudioError, RunId, VoiceId, SoundFontError, SoundFontVoicePlan };
