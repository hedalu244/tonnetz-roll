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
export type SoundFontPortOptions = Readonly<{
  loadTimeoutMs: number;
}>;

function audioError(code: AudioError['code'], message: string): AudioError {
  return Object.freeze({ code, message });
}

function fontError(
  code: SoundFontError['code'],
  message: string,
): SoundFontError {
  return Object.freeze({ code, message });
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
    Readonly<{
      resolve: (result: Result<void, SoundFontError>) => void;
      cleanup: () => void;
    }>
  >();

  function destroy(target: ActiveNode): void {
    try {
      const request: SoundFontWorkletRequest = { type: 'dispose' };
      target.node.port.postMessage(request);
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

  function sendToActive(message: SoundFontWorkletRequest): void {
    if (disposed || active === null) return;
    active.node.port.postMessage(message);
  }

  return {
    load(bytes: Uint8Array): Promise<Result<void, SoundFontError>> {
      if (disposed)
        return Promise.resolve(
          err(
            fontError(
              'SoundFontUnavailable',
              'SoundFontポートは破棄済みです。',
            ),
          ),
        );
      if (bytes.byteLength === 0)
        return Promise.resolve(
          err(fontError('InvalidSoundFont', 'SoundFontファイルが空です。')),
        );
      const token = ++generation;
      const id = ++requestId;
      const inputBytes = bytes.slice();
      return new Promise((resolve) => {
        let candidate: ActiveNode | null = null;
        let context: AudioContext | null = null;
        let output: AudioNode | null = null;
        let timeout: ReturnType<typeof setTimeout> | null = null;
        let settled = false;
        const cleanup = () => {
          if (timeout !== null) clearTimeout(timeout);
          if (candidate !== null) candidate.node.port.onmessage = null;
        };
        const settle = (result: Result<void, SoundFontError>) => {
          if (settled) return;
          settled = true;
          pending.delete(id);
          cleanup();
          resolve(result);
        };
        pending.set(id, { resolve: settle, cleanup });
        timeout = setTimeout(() => {
          if (candidate !== null) destroy(candidate);
          settle(
            err(
              fontError(
                'SoundFontLoadFailed',
                'SoundFontの読み込みがタイムアウトしました。',
              ),
            ),
          );
        }, options.loadTimeoutMs);
        void Promise.resolve()
          .then(getAudioContext)
          .then((result) => {
            if (settled) return undefined;
            if (!result.ok) throw new Error(result.error.message);
            context = result.value.context;
            output = result.value.output;
            return ensureModule(context);
          })
          .then(() => {
            if (settled) return;
            if (disposed || token !== generation) {
              settle(
                err(
                  fontError(
                    'SoundFontLoadFailed',
                    'SoundFont読み込みが中断されました。',
                  ),
                ),
              );
              return;
            }
            if (context === null || output === null)
              throw new Error('AudioContext unavailable');
            const readyContext = context;
            candidate = createCandidate(readyContext, output);
            const current = candidate;
            current.node.port.onmessage = (event: MessageEvent) => {
              if (event.data?.request !== id) return;
              if (event.data.type === 'load-error') {
                destroy(current);
                settle(
                  err(
                    fontError(
                      'InvalidSoundFont',
                      'SoundFontを解析できませんでした。',
                    ),
                  ),
                );
                return;
              }
              if (event.data.type !== 'ready') return;
              if (disposed || token !== generation) {
                destroy(current);
                settle(
                  err(
                    fontError(
                      'SoundFontLoadFailed',
                      'SoundFont読み込みが中断されました。',
                    ),
                  ),
                );
                return;
              }
              const previous = active;
              current.gain.gain.setValueAtTime(1, readyContext.currentTime);
              active = current;
              if (previous !== null) destroy(previous);
              settle(ok(undefined));
            };
            const buffer = new ArrayBuffer(inputBytes.byteLength);
            new Uint8Array(buffer).set(inputBytes);
            const request: SoundFontWorkletRequest = {
              type: 'load',
              bytes: buffer,
              request: id,
            };
            current.node.port.postMessage(request, [buffer]);
          })
          .catch(() => {
            if (settled) return;
            if (candidate !== null) destroy(candidate);
            settle(
              err(
                fontError(
                  'SoundFontUnavailable',
                  'AudioWorkletまたは音声出力を利用できません。',
                ),
              ),
            );
          });
      });
    },
    unload() {
      generation += 1;
      for (const [id, operation] of pending) {
        operation.cleanup();
        operation.resolve(
          err(
            fontError(
              'SoundFontLoadFailed',
              'SoundFont読み込みが中断されました。',
            ),
          ),
        );
        pending.delete(id);
      }
      for (const candidate of [...candidates]) destroy(candidate);
      active = null;
    },
    schedule(run: RunId, voices: readonly SoundFontVoicePlan[]) {
      if (disposed || active === null)
        return err(
          audioError('AudioUnavailable', 'SoundFont音源は準備できていません。'),
        );
      const converted = voices.map((voice) => ({
        voice,
        pitch: noteAndFineTune(voice.frequencyHz),
      }));
      if (converted.some(({ pitch }) => pitch === null))
        return err(
          audioError('ScheduleFailed', 'SoundFontが対応する音域外です。'),
        );
      try {
        const workletVoices: SoundFontWorkletVoice[] = converted.map(
          ({ voice, pitch }) => ({
            id: voice.voiceId,
            channel: voice.channel,
            percussion: voice.percussion,
            ...(pitch as NonNullable<typeof pitch>),
            velocity: voice.velocity,
            startsAt: voice.startsAt,
            endsAt: voice.endsAt,
          }),
        );
        const request: SoundFontWorkletRequest = {
          type: 'schedule',
          run,
          voices: workletVoices,
        };
        active.node.port.postMessage(request);
        return ok(undefined);
      } catch {
        return err(
          audioError('ScheduleFailed', 'SoundFont発音を予約できませんでした。'),
        );
      }
    },
    send(run: RunId, messages: readonly TimedMidiControlMessage[]) {
      try {
        const request: SoundFontWorkletRequest = {
          type: 'send',
          run,
          messages,
        };
        sendToActive(request);
      } catch {
        // portが閉じている場合は制御を送り先がないため無視する。
      }
    },
    cancelRun(run: RunId, at: AudioSeconds) {
      try {
        const request: SoundFontWorkletRequest = {
          type: 'cancel-run',
          run,
          at,
        };
        sendToActive(request);
      } catch {
        // portが閉じている場合は取消を送り先がないため無視する。
      }
    },
    cancelControls(run: RunId, from: AudioSeconds) {
      try {
        const request: SoundFontWorkletRequest = {
          type: 'cancel-controls',
          run,
          from,
        };
        sendToActive(request);
      } catch {
        // portが閉じている場合は取消を送り先がないため無視する。
      }
    },
    cancelVoices(run: RunId, voiceIds: readonly VoiceId[], at: AudioSeconds) {
      try {
        const request: SoundFontWorkletRequest = {
          type: 'cancel-voices',
          run,
          ids: voiceIds,
          at,
        };
        sendToActive(request);
      } catch {
        // portが閉じている場合は取消を送り先がないため無視する。
      }
    },
    stopAll(at: AudioSeconds) {
      try {
        const request: SoundFontWorkletRequest = { type: 'stop-all', at };
        sendToActive(request);
      } catch {
        // portが閉じている場合は停止を送り先がないため無視する。
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      generation += 1;
      for (const [id, operation] of pending) {
        operation.cleanup();
        operation.resolve(
          err(
            fontError('SoundFontLoadFailed', 'SoundFontポートは破棄済みです。'),
          ),
        );
        pending.delete(id);
      }
      for (const candidate of [...candidates]) destroy(candidate);
      active = null;
    },
  };
}

export type { AudioError, RunId, VoiceId, SoundFontError, SoundFontVoicePlan };
