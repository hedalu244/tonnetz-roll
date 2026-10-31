import type {
  AudioSeconds,
  Diagnostic,
  MusicalSpace,
  Project,
  RepresentativeProjection,
  Result,
  RunId,
  Velocity,
  VoiceId,
} from '../core/model';
import type { MidiPitchReference } from '../core/pitch';

export type OpenedFile = Readonly<{ name: string; bytes: Uint8Array }>;

export type FileError = Readonly<{
  code: 'ReadFailed';
  message: string;
}>;

export interface MidiFileOpenPort {
  open(kind: 'midi'): Promise<Result<OpenedFile | null, FileError>>;
}

export type MidiImportOptions = Readonly<{
  space: MusicalSpace;
  projection: RepresentativeProjection;
  midiReference: MidiPitchReference;
  idPrefix: string;
  title: string;
}>;

export type MidiImport = Readonly<{
  project: Project;
  diagnostics: readonly Diagnostic[];
}>;

export type MidiImportError = Readonly<{
  code:
    | 'InvalidFile'
    | 'UnsupportedFormat'
    | 'SmpteTiming'
    | 'InvalidPpq'
    | 'UnterminatedNote'
    | 'ZeroLengthNote'
    | 'ConflictingTempo'
    | 'ConflictingMeter'
    | 'PitchMapping';
  message: string;
}>;

export type MidiDecoder = (
  bytes: Uint8Array,
  options: MidiImportOptions,
) => Result<MidiImport, MidiImportError>;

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
