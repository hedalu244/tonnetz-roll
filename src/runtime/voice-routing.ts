import type { SoundOutput, SoundPreferences } from '../application/config';
import {
  passthroughChase,
  passthroughMessages,
} from '../application/transport';
import type { PlayingState } from '../application/transport';
import type {
  AudioSeconds,
  Result,
  RunId,
  TrackId,
  VoiceId,
} from '../core/model';
import type { AudioError, AudioPort, NoteVoicePlan, VoicePlan } from '../ports';
import type { createMidiOutput } from './midi-output';

type VoiceOutput = Readonly<{
  schedule(
    run: RunId,
    voices: readonly NoteVoicePlan[],
  ): Result<void, AudioError>;
  cancelVoices: AudioPort['cancelVoices'];
  cancelRun: AudioPort['cancelRun'];
}>;

type MidiVoiceOutput = Pick<
  ReturnType<typeof createMidiOutput>,
  'schedule' | 'cancelVoices' | 'cancelRun' | 'silence' | 'send'
>;

type VoiceRoutingDependencies = Readonly<{
  audio: AudioPort;
  midiOutput: MidiVoiceOutput;
  getSound(): SoundPreferences;
  midiDeviceId(): string | null;
  audioScheduleAheadSeconds: number;
  midiScheduleAheadSeconds: number;
}>;

export type VoiceDestinationKey = 'built-in' | `midi:${string}`;

function resolveSoundDestination(
  output: SoundOutput,
  midiConnected: boolean,
): SoundOutput {
  return output === 'midi-device' && midiConnected ? 'midi-device' : 'built-in';
}

export function createVoiceRouting(dependencies: VoiceRoutingDependencies) {
  function destination(): SoundOutput {
    return resolveSoundDestination(
      dependencies.getSound().output,
      dependencies.midiDeviceId() !== null,
    );
  }

  function destinationKey(): VoiceDestinationKey {
    if (destination() === 'built-in') return 'built-in';
    const deviceId = dependencies.midiDeviceId();
    return deviceId === null ? 'built-in' : `midi:${deviceId}`;
  }

  function outputFor(destination: SoundOutput): VoiceOutput {
    return destination === 'midi-device'
      ? dependencies.midiOutput
      : dependencies.audio;
  }

  function scheduleAheadSeconds(
    currentDestination: SoundOutput = destination(),
  ): number {
    return currentDestination === 'midi-device'
      ? dependencies.midiScheduleAheadSeconds +
          dependencies.getSound().outputLatencyMs / 1000
      : dependencies.audioScheduleAheadSeconds;
  }

  function schedulePlayback(
    run: RunId,
    currentDestination: SoundOutput,
    notes: readonly NoteVoicePlan[],
    metronome: readonly VoicePlan[],
  ): Result<void, AudioError> {
    if (currentDestination === 'built-in')
      return dependencies.audio.schedule(
        run,
        [...notes, ...metronome].sort(
          (left, right) => left.startsAt - right.startsAt,
        ),
      );

    const metronomeResult = dependencies.audio.schedule(run, metronome);
    if (!metronomeResult.ok) return metronomeResult;
    return dependencies.midiOutput.schedule(run, notes);
  }

  function cancelVoices(
    run: RunId,
    voiceIds: readonly VoiceId[],
    at: AudioSeconds,
  ): void {
    dependencies.audio.cancelVoices(run, voiceIds, at);
    dependencies.midiOutput.cancelVoices(run, voiceIds, at);
  }

  function cancelRun(run: RunId, at: AudioSeconds): void {
    dependencies.audio.cancelRun(run, at);
    dependencies.midiOutput.cancelRun(run, at);
  }

  function sendPassthrough(
    currentDestination: SoundOutput,
    state: PlayingState,
    range: Parameters<typeof passthroughMessages>[1],
    tracks: ReadonlySet<TrackId>,
  ): void {
    if (currentDestination !== 'midi-device') return;
    dependencies.midiOutput.send(passthroughMessages(state, range, tracks));
  }

  function sendPassthroughChase(
    currentDestination: SoundOutput,
    state: PlayingState,
    at: AudioSeconds,
    tracks: ReadonlySet<TrackId>,
  ): void {
    if (currentDestination !== 'midi-device') return;
    dependencies.midiOutput.send(passthroughChase(state, at, tracks));
  }

  function silenceMidi(at: AudioSeconds): void {
    dependencies.midiOutput.silence(at);
  }

  return Object.freeze({
    destination,
    destinationKey,
    outputFor,
    scheduleAheadSeconds,
    schedulePlayback,
    cancelVoices,
    cancelRun,
    sendPassthrough,
    sendPassthroughChase,
    silenceMidi,
  });
}
