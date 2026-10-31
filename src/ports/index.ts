import type {
  AudioSeconds,
  Result,
  RunId,
  Velocity,
  VoiceId,
} from '../core/model';

export type VoicePlan = Readonly<{
  voiceId: VoiceId;
  frequencyHz: number;
  velocity: Velocity;
  startsAt: AudioSeconds;
  endsAt: AudioSeconds;
}>;

export type AudioError = Readonly<{
  code: 'AudioUnavailable' | 'AudioSuspended' | 'ScheduleFailed';
  message: string;
}>;

export interface AudioPort {
  ensureReady(): Promise<Result<void, AudioError>>;
  now(): AudioSeconds;
  schedule(run: RunId, voices: readonly VoicePlan[]): Result<void, AudioError>;
  cancelRun(run: RunId, at: AudioSeconds): void;
  stopAll(at: AudioSeconds): void;
  dispose(): void;
}

export interface TimerPort {
  every(intervalMs: number, callback: () => void): () => void;
  onFrame(callback: () => void): () => void;
}
