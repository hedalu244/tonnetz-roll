import type {
  AudioSeconds,
  Diagnostic,
  PythagoreanMonzo,
  MusicalSpace,
  MidiNote,
  NoteId,
  OklchColor,
  Project,
  RepresentativeProjection,
  Result,
  RunId,
  TrackId,
  TrackView,
  Velocity,
  VoiceId,
} from '../core/model';
import type { MidiPitchReference } from '../core/midi';

export type StorageError = Readonly<{
  code: 'StorageUnavailable' | 'ReadFailed' | 'WriteFailed';
  message: string;
}>;

export type ConfigStorageError = StorageError;

export interface ConfigStoragePort {
  read(): Promise<Result<unknown, ConfigStorageError>>;
  write(config: unknown): Promise<Result<void, ConfigStorageError>>;
}

export type AutosaveRecord = Readonly<{ fileName: string; text: string }>;

export type AutosaveError = StorageError;

export interface AutosavePort {
  read(): Promise<Result<AutosaveRecord | null, AutosaveError>>;
  write(record: AutosaveRecord): Promise<Result<void, AutosaveError>>;
  clear(): Promise<Result<void, AutosaveError>>;
}

export type OpenedFile = Readonly<{ name: string; bytes: Uint8Array }>;

export function openedFileKind(name: string): 'project' | 'midi' | null {
  const match = /\.([^.]+)$/.exec(name);
  const extension = match?.[1]?.toLowerCase();
  if (extension === 'mid' || extension === 'midi') return 'midi';
  if (extension === 'json') return 'project';
  return null;
}

export type FileError = Readonly<{
  code: 'ReadFailed' | 'WriteFailed';
  message: string;
}>;

export type ProjectLoad = Readonly<{
  project: Project;
  trackViews: Readonly<Record<TrackId, TrackView>>;
  diagnostics: readonly Diagnostic[];
}>;

export type ProjectLoadError = Readonly<{
  code: 'InvalidJson' | 'InvalidFormat' | 'UnknownVersion' | 'InvalidProject';
  message: string;
}>;

export type ProjectSaveError = Readonly<{
  code: 'EncodeFailed';
  message: string;
}>;

export type ProjectDecoder = (
  text: string,
) => Result<ProjectLoad, ProjectLoadError>;
export type ProjectEncoder = (
  project: Project,
  trackViews: Readonly<Record<TrackId, TrackView>>,
) => Result<string, ProjectSaveError>;

export type SaveFile = Readonly<{
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}>;

export type SaveTarget = 'current' | 'new' | 'export';

export interface FilePort {
  open(): Promise<Result<OpenedFile | null, FileError>>;
  openSoundFont?(): Promise<Result<OpenedFile | null, FileError>>;
  save(
    file: SaveFile,
    target: SaveTarget,
  ): Promise<Result<'saved' | 'cancelled', FileError>>;
}

export type MidiImportOptions = Readonly<{
  space: MusicalSpace;
  projection: RepresentativeProjection;
  midiReference: MidiPitchReference;
  idPrefix: string;
  title: string;
  trackPalette: readonly [OklchColor, ...OklchColor[]];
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
    | 'PitchMapping';
  message: string;
}>;

export type MidiDecoder = (
  bytes: Uint8Array,
  options: MidiImportOptions,
) => Result<MidiImport, MidiImportError>;

export type MidiExportOptions = Readonly<{
  midiReference: MidiPitchReference;
  overlap: 'reject' | 'truncate';
}>;

export type MidiExport = Readonly<{
  bytes: Uint8Array;
  diagnostics: readonly Diagnostic[];
}>;

export type MidiExportError = Readonly<{
  code:
    | 'UnsupportedPitch'
    | 'AmbiguousOverlap'
    | 'UnsupportedTempo'
    | 'UnsupportedPpq';
  message: string;
  noteIds: readonly NoteId[];
}>;

export type MidiEncoder = (
  project: Project,
  options: MidiExportOptions,
) => Result<MidiExport, MidiExportError>;

export type VoicePlan = Readonly<{
  voiceId: VoiceId;
  frequencyHz: number;
  velocity: Velocity;
  startsAt: AudioSeconds;
  endsAt: AudioSeconds;
}>;

export type NoteVoicePlan = VoicePlan &
  Readonly<{ trackId: TrackId; pitch: PythagoreanMonzo }>;

export type AudioError = Readonly<{
  code: 'AudioUnavailable' | 'AudioSuspended' | 'ScheduleFailed';
  message: string;
}>;

export type SoundFontVoicePlan = VoicePlan &
  Readonly<{ channel: number; percussion: boolean }>;

export type SoundFontError = Readonly<{
  code: 'SoundFontUnavailable' | 'InvalidSoundFont' | 'SoundFontLoadFailed';
  message: string;
}>;

export interface SoundFontPort {
  load(bytes: Uint8Array): Promise<Result<void, SoundFontError>>;
  unload(): void;
  schedule(
    run: RunId,
    voices: readonly SoundFontVoicePlan[],
  ): Result<void, AudioError>;
  send(run: RunId, messages: readonly TimedMidiOutputMessage[]): void;
  cancelControls(run: RunId, from: AudioSeconds): void;
  cancelRun(run: RunId, at: AudioSeconds): void;
  cancelVoices(run: RunId, voices: readonly VoiceId[], at: AudioSeconds): void;
  stopAll(at: AudioSeconds): void;
  dispose(): void;
}

export interface AudioPort {
  ensureReady(): Promise<Result<void, AudioError>>;
  now(): AudioSeconds;
  schedule(run: RunId, voices: readonly VoicePlan[]): Result<void, AudioError>;
  cancelRun(run: RunId, at: AudioSeconds): void;
  cancelVoices(run: RunId, voices: readonly VoiceId[], at: AudioSeconds): void;
  stopAll(at: AudioSeconds): void;
  dispose(): void;
}

export type ClockSample = Readonly<{
  audioTime: AudioSeconds;
  deviceMilliseconds: number;
}>;

export interface AudioClockPort {
  sampleClock(): ClockSample;
}

export interface TimerPort {
  every(intervalMs: number, callback: () => void): () => void;
  after(delayMs: number, callback: () => void): () => void;
  onFrame(callback: () => void): () => void;
}

export type MidiDeviceInfo = Readonly<{ id: string; name: string }>;

export type MidiDeviceError = Readonly<{
  code: 'Unsupported' | 'PermissionDenied' | 'DeviceNotFound' | 'ConnectFailed';
  message: string;
}>;

export type MidiInputEvent =
  | Readonly<{
      type: 'note-on';
      deviceId: string;
      channel: number;
      note: MidiNote;
      velocity: Velocity;
      receivedAt: AudioSeconds;
    }>
  | Readonly<{
      type: 'note-off';
      deviceId: string;
      channel: number;
      note: MidiNote;
      receivedAt: AudioSeconds;
    }>
  | Readonly<{ type: 'disconnected'; deviceId: string }>;

export interface MidiInputPort {
  listDevices(): Promise<Result<readonly MidiDeviceInfo[], MidiDeviceError>>;
  connect(deviceId: string): Promise<Result<void, MidiDeviceError>>;
  audioNow(): AudioSeconds;
  subscribe(listener: (event: MidiInputEvent) => void): () => void;
  disconnect(): void;
}

export type MidiOutputMessage =
  | Readonly<{
      type: 'note-on';
      channel: number;
      note: MidiNote;
      velocity: Velocity;
    }>
  | Readonly<{ type: 'note-off'; channel: number; note: MidiNote }>
  | Readonly<{
      type: 'control-change';
      channel: number;
      controller: number;
      value: number;
    }>
  | Readonly<{ type: 'program-change'; channel: number; program: number }>
  | Readonly<{ type: 'pitch-bend'; channel: number; value: number }>;

export type TimedMidiOutputMessage = Readonly<{
  at: AudioSeconds;
  message: MidiOutputMessage;
}>;

export type MidiOutputEvent = Readonly<{
  type: 'disconnected';
  deviceId: string;
}>;

export interface MidiOutputPort {
  listDevices(): Promise<Result<readonly MidiDeviceInfo[], MidiDeviceError>>;
  connect(deviceId: string): Promise<Result<void, MidiDeviceError>>;
  send(messages: readonly TimedMidiOutputMessage[]): void;
  subscribe(listener: (event: MidiOutputEvent) => void): () => void;
  disconnect(): void;
}
