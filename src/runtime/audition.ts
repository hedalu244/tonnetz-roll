import type { AuditionRequest } from '../application/interaction';
import { makeAudioSeconds, makeRunId, makeVoiceId } from '../core/model';
import type { AudioSeconds, Result, RunId } from '../core/model';
import { resolvePitch } from '../core/pitch';
import type { AudioError, VoicePlan } from '../ports';
import type { EditorRuntimeContext } from './context';

const POINTER_VOICE_KEY = 'pointer';

type AuditionVoice = Readonly<{
  token: number;
  runId: RunId;
  voiceId: VoicePlan['voiceId'];
  frequencyHz: number;
  velocity: VoicePlan['velocity'];
  phase: 'starting' | 'sounding';
  startedAt: AudioSeconds | null;
  released: boolean;
}>;

export function createAudition(context: EditorRuntimeContext) {
  const voices = new Map<string, AuditionVoice>();
  let nextToken = 0;

  function isCurrent(key: string, token: number): boolean {
    return voices.get(key)?.token === token;
  }

  function cancelVoice(key: string): void {
    const current = voices.get(key);
    if (current === undefined) return;
    voices.delete(key);
    context.ports.audio.cancelRun(current.runId, context.ports.audio.now());
  }

  function stopVoice(key: string, mode: 'finish' | 'cut'): void {
    const current = voices.get(key);
    if (current === undefined) return;
    if (mode === 'cut') {
      cancelVoice(key);
      return;
    }
    if (current.released) return;

    const released = Object.freeze({ ...current, released: true });
    voices.set(key, released);
    if (current.phase !== 'sounding' || current.startedAt === null) return;

    const minEnd = makeAudioSeconds(
      current.startedAt + context.initial.audio.auditionMinSeconds,
    );
    if (!minEnd.ok) {
      context.addNotice(minEnd.error.message);
      return;
    }
    const now = context.ports.audio.now();
    context.ports.audio.cancelRun(
      current.runId,
      now > minEnd.value ? now : minEnd.value,
    );
  }

  function stopAllVoices(): void {
    const current = [...voices.values()];
    voices.clear();
    if (current.length === 0) return;
    const now = context.ports.audio.now();
    for (const voice of current)
      context.ports.audio.cancelRun(voice.runId, now);
  }

  function startVoice(
    key: string,
    request: Readonly<{
      pitch: Extract<AuditionRequest, { type: 'start' }>['pitch'];
      velocity: Extract<AuditionRequest, { type: 'start' }>['velocity'];
    }>,
    ignoreDuplicate: boolean,
  ): void {
    if (context.state.disposed) return;
    const existing = voices.get(key);
    if (ignoreDuplicate && existing !== undefined && !existing.released) return;
    if (existing !== undefined) cancelVoice(key);

    const token = ++nextToken;
    const madeRunId = makeRunId(context.ports.nextRunId());
    if (!madeRunId.ok) {
      context.addNotice(madeRunId.error.message);
      return;
    }
    const pitch = resolvePitch(
      context.state.editor.project.space,
      request.pitch,
    );
    if (!pitch.ok) {
      context.addNotice(pitch.error.message);
      return;
    }
    const voiceId = makeVoiceId(`audition:${token}`);
    if (!voiceId.ok) {
      context.addNotice(voiceId.error.message);
      return;
    }

    const runId = madeRunId.value;
    voices.set(
      key,
      Object.freeze({
        token,
        runId,
        voiceId: voiceId.value,
        frequencyHz: pitch.value.frequencyHz,
        velocity: request.velocity,
        phase: 'starting',
        startedAt: null,
        released: false,
      }),
    );

    void (async () => {
      let ready: Result<void, AudioError> | null;
      try {
        ready = await context.ports.audio.ensureReady();
      } catch {
        ready = null;
      }
      if (context.state.disposed || !isCurrent(key, token)) return;
      if (ready === null || !ready.ok) {
        voices.delete(key);
        context.addNotice(
          ready?.error.message ?? '音声を初期化できませんでした。',
        );
        context.publishSnapshot();
        return;
      }

      const current = voices.get(key);
      if (current === undefined || current.token !== token) return;
      const startsAt = makeAudioSeconds(
        context.ports.audio.now() + context.initial.audio.safetySeconds,
      );
      if (!startsAt.ok) {
        voices.delete(key);
        context.addNotice(startsAt.error.message);
        context.publishSnapshot();
        return;
      }
      const endsAt = makeAudioSeconds(
        startsAt.value +
          (current.released
            ? context.initial.audio.auditionMinSeconds
            : context.initial.audio.auditionMaxSeconds),
      );
      if (!endsAt.ok) {
        voices.delete(key);
        context.addNotice(endsAt.error.message);
        context.publishSnapshot();
        return;
      }

      const sounding = Object.freeze({
        ...current,
        phase: 'sounding' as const,
        startedAt: startsAt.value,
      });
      voices.set(key, sounding);
      const voice: VoicePlan = Object.freeze({
        voiceId: sounding.voiceId,
        frequencyHz: sounding.frequencyHz,
        velocity: sounding.velocity,
        startsAt: startsAt.value,
        endsAt: endsAt.value,
      });
      const result = context.ports.audio.schedule(runId, [voice]);
      if (!result.ok) {
        if (isCurrent(key, token)) voices.delete(key);
        context.ports.audio.cancelRun(runId, context.ports.audio.now());
        context.addNotice(result.error.message);
        context.publishSnapshot();
        return;
      }
    })();
  }

  function handleAudition(request: AuditionRequest | null): void {
    if (request === null) return;
    switch (request.type) {
      case 'stop-all':
        stopAllVoices();
        return;
      case 'stop':
        stopVoice(POINTER_VOICE_KEY, request.mode);
        return;
      case 'stop-voice':
        stopVoice(request.key, request.mode);
        return;
      case 'start':
        startVoice(POINTER_VOICE_KEY, request, false);
        return;
      case 'start-voice':
        startVoice(request.key, request, true);
        return;
    }
  }

  return { handleAudition, stopAudition: stopAllVoices };
}
