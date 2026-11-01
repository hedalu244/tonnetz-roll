import type { AuditionRequest } from '../application/interaction';
import { makeAudioSeconds, makeRunId, makeVoiceId } from '../core/model';
import type { AudioSeconds, Result, RunId } from '../core/model';
import { resolvePitch } from '../core/pitch';
import type { AudioError, VoicePlan } from '../ports';
import type { EditorContext } from './context';

export function createAudition(context: EditorContext) {
  let operation = 0;
  let run: RunId | null = null;
  let startedAt: AudioSeconds | null = null;
  let released = false;

  function stopAudition(): void {
    operation += 1;
    const currentRun = run;
    run = null;
    startedAt = null;
    released = false;
    if (currentRun !== null)
      context.ports.audio.cancelRun(currentRun, context.ports.audio.now());
  }

  function handleAudition(request: AuditionRequest | null): void {
    if (request === null) return;
    if (request.type === 'stop') {
      if (request.mode === 'cut') {
        stopAudition();
      } else if (run !== null) {
        released = true;
        if (startedAt !== null) {
          const minEnd = makeAudioSeconds(
            startedAt + context.initial.audio.auditionMinSeconds,
          );
          if (!minEnd.ok) {
            context.addNotice(minEnd.error.message);
            return;
          }
          const now = context.ports.audio.now();
          context.ports.audio.cancelRun(
            run,
            now > minEnd.value ? now : minEnd.value,
          );
        }
      }
      return;
    }
    if (context.isPlaybackLocked() || context.disposed) return;
    stopAudition();
    const currentOperation = ++operation;
    const madeRunId = makeRunId(context.ports.nextRunId());
    if (!madeRunId.ok) {
      context.addNotice(madeRunId.error.message);
      return;
    }
    const pitch = resolvePitch(context.editor.project.space, request.pitch);
    if (!pitch.ok) {
      context.addNotice(pitch.error.message);
      return;
    }
    const currentRun = madeRunId.value;
    const voiceId = makeVoiceId(`audition:${currentRun}`);
    if (!voiceId.ok) {
      context.addNotice(voiceId.error.message);
      return;
    }
    run = currentRun;
    startedAt = null;
    released = false;
    void (async () => {
      let ready: Result<void, AudioError> | null;
      try {
        ready = await context.ports.audio.ensureReady();
      } catch {
        ready = null;
      }
      if (
        context.disposed ||
        currentOperation !== operation ||
        run !== currentRun
      )
        return;
      if (ready === null || !ready.ok) {
        run = null;
        context.addNotice(
          ready?.error.message ?? '音声を初期化できませんでした。',
        );
        context.publishSnapshot();
        return;
      }
      const startsAt = context.ports.audio.now();
      startedAt = startsAt;
      const endsAt = makeAudioSeconds(
        startsAt +
          (released
            ? context.initial.audio.auditionMinSeconds
            : context.initial.audio.auditionMaxSeconds),
      );
      const voice: VoicePlan = Object.freeze({
        voiceId: voiceId.value,
        frequencyHz: pitch.value.frequencyHz,
        velocity: request.velocity,
        startsAt,
        endsAt: endsAt.ok ? endsAt.value : startsAt,
      });
      if (!endsAt.ok) {
        run = null;
        context.addNotice(endsAt.error.message);
        context.publishSnapshot();
        return;
      }
      const result = context.ports.audio.schedule(currentRun, [voice]);
      if (!result.ok) {
        context.ports.audio.cancelRun(currentRun, context.ports.audio.now());
        run = null;
        context.addNotice(result.error.message);
        context.publishSnapshot();
      }
    })();
  }

  return { handleAudition, stopAudition };
}
