import type { AuditionRequest } from '../application/interaction';
import { makeAudioSeconds, makeRunId, makeVoiceId } from '../core/model';
import type { AudioSeconds, Result, RunId } from '../core/model';
import { resolvePitch } from '../core/pitch';
import type { AudioError, VoicePlan } from '../ports';
import type { EditorRuntimeContext } from './context';

type AuditionPhase =
  | Readonly<{ kind: 'idle' }>
  | Readonly<{ kind: 'starting'; runId: RunId; released: boolean }>
  | Readonly<{
      kind: 'sounding';
      runId: RunId;
      startedAt: AudioSeconds;
      released: boolean;
    }>;

export function createAudition(context: EditorRuntimeContext) {
  const IDLE_PHASE: AuditionPhase = Object.freeze({ kind: 'idle' });
  let operation = 0;
  let phase: AuditionPhase = IDLE_PHASE;

  function stopAudition(): void {
    operation += 1;
    const current = phase;
    phase = IDLE_PHASE;
    if (current.kind !== 'idle')
      context.ports.audio.cancelRun(current.runId, context.ports.audio.now());
  }

  function handleAudition(request: AuditionRequest | null): void {
    if (request === null) return;
    if (request.type === 'stop') {
      if (request.mode === 'cut') {
        stopAudition();
      } else if (phase.kind !== 'idle') {
        const current = phase;
        phase = Object.freeze({ ...current, released: true });
        if (current.kind === 'sounding') {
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
      }
      return;
    }
    if (context.state.disposed) return;
    stopAudition();
    const currentOperation = ++operation;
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
    const currentRun = madeRunId.value;
    const voiceId = makeVoiceId(`audition:${currentRun}`);
    if (!voiceId.ok) {
      context.addNotice(voiceId.error.message);
      return;
    }
    phase = Object.freeze({
      kind: 'starting',
      runId: currentRun,
      released: false,
    });
    void (async () => {
      let ready: Result<void, AudioError> | null;
      try {
        ready = await context.ports.audio.ensureReady();
      } catch {
        ready = null;
      }
      if (
        context.state.disposed ||
        currentOperation !== operation ||
        phase.kind !== 'starting' ||
        phase.runId !== currentRun
      )
        return;
      if (ready === null || !ready.ok) {
        phase = IDLE_PHASE;
        context.addNotice(
          ready?.error.message ?? '音声を初期化できませんでした。',
        );
        context.publishSnapshot();
        return;
      }
      const startsAt = context.ports.audio.now();
      const released = phase.released;
      const endsAt = makeAudioSeconds(
        startsAt +
          (released
            ? context.initial.audio.auditionMinSeconds
            : context.initial.audio.auditionMaxSeconds),
      );
      if (!endsAt.ok) {
        phase = IDLE_PHASE;
        context.addNotice(endsAt.error.message);
        context.publishSnapshot();
        return;
      }
      phase = Object.freeze({
        kind: 'sounding',
        runId: currentRun,
        startedAt: startsAt,
        released,
      });
      const voice: VoicePlan = Object.freeze({
        voiceId: voiceId.value,
        frequencyHz: pitch.value.frequencyHz,
        velocity: request.velocity,
        startsAt,
        endsAt: endsAt.value,
      });
      const result = context.ports.audio.schedule(currentRun, [voice]);
      if (!result.ok) {
        context.ports.audio.cancelRun(currentRun, context.ports.audio.now());
        phase = IDLE_PHASE;
        context.addNotice(result.error.message);
        context.publishSnapshot();
      }
    })();
  }

  return { handleAudition, stopAudition };
}
