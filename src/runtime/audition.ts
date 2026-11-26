import type { AuditionRequest } from '../application/interaction';
import { makeAudioSeconds, makeRunId, makeVoiceId } from '../core/model';
import type {
  AudioSeconds,
  PythagoreanMonzo,
  Result,
  RunId,
  TrackId,
} from '../core/model';
import type { SoundOutput } from '../application/config';
import { resolvePitch } from '../core/pitch';
import type { AudioError, NoteVoicePlan } from '../ports';
import type { EditorRuntimeContext } from './context';
import type { createVoiceRouting, VoiceDestinationKey } from './voice-routing';

const POINTER_VOICE_KEY = 'pointer';

type AuditionVoice = Readonly<{
  token: number;
  runId: RunId;
  voiceId: NoteVoicePlan['voiceId'];
  trackId: TrackId;
  pitch: PythagoreanMonzo;
  frequencyHz: number;
  velocity: NoteVoicePlan['velocity'];
  phase: 'starting' | 'sounding';
  startedAt: AudioSeconds | null;
  released: boolean;
  destination: SoundOutput;
  destinationKey: VoiceDestinationKey;
}>;

export function createAudition(
  context: EditorRuntimeContext,
  routing: ReturnType<typeof createVoiceRouting>,
  isPlaybackActive: () => boolean = () => false,
) {
  const voices = new Map<string, AuditionVoice>();
  let nextToken = 0;

  function isCurrent(key: string, token: number): boolean {
    return voices.get(key)?.token === token;
  }

  function cancelVoice(key: string): void {
    const current = voices.get(key);
    if (current === undefined) return;
    voices.delete(key);
    routing.cancelDestinationRun(
      current.destination,
      current.runId,
      context.ports.audio.now(),
    );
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
    routing.cancelDestinationRun(
      current.destination,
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
      routing.cancelDestinationRun(voice.destination, voice.runId, now);
  }

  function syncDestination(): void {
    const destinationKey = routing.destinationKey();
    const now = context.ports.audio.now();
    for (const [key, voice] of voices) {
      if (voice.destinationKey === destinationKey) continue;
      voices.delete(key);
      routing.cancelDestinationRun(voice.destination, voice.runId, now);
    }
  }

  function startVoice(
    key: string,
    pitch: PythagoreanMonzo,
    velocity: Extract<AuditionRequest, { type: 'start' }>['velocity'],
    trackId: TrackId,
    ignoreDuplicate: boolean,
  ): void {
    if (context.state.disposed) return;
    const existing = voices.get(key);
    if (ignoreDuplicate && existing !== undefined && !existing.released) return;
    if (existing !== undefined) cancelVoice(key);

    const token = ++nextToken;
    const destination = routing.destination();
    const destinationKey = routing.destinationKey();
    const madeRunId = makeRunId(context.ports.nextRunId());
    if (!madeRunId.ok) {
      context.addNotice(madeRunId.error.message);
      return;
    }
    const resolvedPitch = resolvePitch(
      context.state.editor.project.space,
      pitch,
    );
    if (!resolvedPitch.ok) {
      context.addNotice(resolvedPitch.error.message);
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
        trackId,
        pitch,
        frequencyHz: resolvedPitch.value.frequencyHz,
        velocity,
        phase: 'starting',
        startedAt: null,
        released: false,
        destination,
        destinationKey,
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
      const voice: NoteVoicePlan = Object.freeze({
        voiceId: sounding.voiceId,
        frequencyHz: sounding.frequencyHz,
        velocity: sounding.velocity,
        startsAt: startsAt.value,
        endsAt: endsAt.value,
        trackId: sounding.trackId,
        pitch: sounding.pitch,
      });
      if (sounding.destination === 'soundfont' && !isPlaybackActive())
        routing.sendAuditionChase(
          runId,
          sounding.destination,
          context.state.editor.project,
          context.state.editor.session.editHead,
          startsAt.value,
          new Set([sounding.trackId]),
        );
      const result = routing.scheduleVoice(runId, sounding.destination, voice);
      if (!result.ok) {
        if (isCurrent(key, token)) voices.delete(key);
        routing.cancelDestinationRun(
          sounding.destination,
          runId,
          context.ports.audio.now(),
        );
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
        startVoice(
          POINTER_VOICE_KEY,
          request.pitch,
          request.velocity,
          context.state.editor.session.editTrackId,
          false,
        );
        return;
      case 'start-voice':
        startVoice(
          request.key,
          request.pitch,
          request.velocity,
          request.trackId,
          true,
        );
        return;
    }
  }

  return {
    handleAudition,
    stopAudition: stopAllVoices,
    syncDestination,
  };
}
