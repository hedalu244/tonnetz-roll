import type { SoundOutput, SoundPreferences } from '../application/config';
import {
  passthroughChase,
  passthroughChaseAt,
  passthroughMessages,
} from '../application/transport';
import type { PlayingState } from '../application/transport';
import type {
  AudioSeconds,
  Result,
  RunId,
  TrackId,
  Tick,
  Project,
  VoiceId,
} from '../core/model';
import type {
  AudioError,
  AudioPort,
  NoteVoicePlan,
  SoundFontPort,
  SoundFontVoicePlan,
  VoicePlan,
} from '../ports';
import { isPercussionTrack } from '../core/model';
import type { Track } from '../core/model';
import type { createMidiOutput } from './midi-output';

type MidiVoiceOutput = Pick<
  ReturnType<typeof createMidiOutput>,
  'schedule' | 'cancelVoices' | 'cancelRun' | 'silence' | 'send'
>;

type VoiceRoutingDependencies = Readonly<{
  audio: AudioPort;
  midiOutput: MidiVoiceOutput;
  soundFont?: SoundFontPort;
  getSound(): SoundPreferences;
  soundFontReady(): boolean;
  soundFontGeneration(): number;
  midiDeviceId(): string | null;
  tracks(): readonly Track[];
  audioScheduleAheadSeconds: number;
  midiScheduleAheadSeconds: number;
}>;

export type VoiceDestinationKey =
  'built-in' | `midi:${string}` | `soundfont:${number}`;

type Destination = 'built-in' | 'midi-device' | 'soundfont';

function resolveSoundDestination(
  output: SoundOutput,
  midiConnected: boolean,
  soundFontReady: boolean,
): Destination {
  if (output === 'midi-device' && midiConnected) return 'midi-device';
  if (output === 'soundfont' && soundFontReady) return 'soundfont';
  return 'built-in';
}

function nonNoteMessages(
  state: PlayingState,
  range: Parameters<typeof passthroughMessages>[1],
  tracks: ReadonlySet<TrackId>,
) {
  return passthroughMessages(state, range, tracks).filter(
    ({ message }) => message.type !== 'note-on' && message.type !== 'note-off',
  );
}

export function createVoiceRouting(dependencies: VoiceRoutingDependencies) {
  function destination(): Destination {
    return resolveSoundDestination(
      dependencies.getSound().output,
      dependencies.midiDeviceId() !== null,
      dependencies.soundFontReady(),
    );
  }

  function destinationKey(): VoiceDestinationKey {
    const current = destination();
    if (current === 'soundfont')
      return `soundfont:${dependencies.soundFontGeneration()}`;
    if (current === 'midi-device') {
      const deviceId = dependencies.midiDeviceId();
      return deviceId === null ? 'built-in' : `midi:${deviceId}`;
    }
    return 'built-in';
  }

  function soundFontVoices(
    voices: readonly NoteVoicePlan[],
  ): readonly SoundFontVoicePlan[] {
    const trackMap = new Map(
      dependencies.tracks().map((track) => [track.id, track]),
    );
    return Object.freeze(
      voices.flatMap((voice) => {
        const track = trackMap.get(voice.trackId);
        if (track === undefined) return [];
        return [
          Object.freeze({
            voiceId: voice.voiceId,
            frequencyHz: voice.frequencyHz,
            velocity: voice.velocity,
            startsAt: voice.startsAt,
            endsAt: voice.endsAt,
            channel: track.midiChannel,
            percussion: isPercussionTrack(track),
          }),
        ];
      }),
    );
  }

  function scheduleAheadSeconds(
    currentDestination: Destination = destination(),
  ): number {
    return currentDestination === 'midi-device'
      ? dependencies.midiScheduleAheadSeconds +
          dependencies.getSound().outputLatencyMs / 1000
      : dependencies.audioScheduleAheadSeconds;
  }

  function schedulePlayback(
    run: RunId,
    currentDestination: Destination,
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
    if (currentDestination === 'midi-device')
      return dependencies.midiOutput.schedule(run, notes);
    return (
      dependencies.soundFont?.schedule(run, soundFontVoices(notes)) ?? {
        ok: false,
        error: {
          code: 'AudioUnavailable',
          message: 'SoundFontを利用できません。',
        },
      }
    );
  }

  function scheduleVoice(
    run: RunId,
    currentDestination: Destination,
    voice: NoteVoicePlan,
  ): Result<void, AudioError> {
    if (currentDestination === 'built-in')
      return dependencies.audio.schedule(run, [voice]);
    if (currentDestination === 'midi-device')
      return dependencies.midiOutput.schedule(run, [voice]);
    return (
      dependencies.soundFont?.schedule(run, soundFontVoices([voice])) ?? {
        ok: false,
        error: {
          code: 'AudioUnavailable',
          message: 'SoundFontを利用できません。',
        },
      }
    );
  }

  function cancelVoices(
    run: RunId,
    voiceIds: readonly VoiceId[],
    at: AudioSeconds,
  ): void {
    dependencies.audio.cancelVoices(run, voiceIds, at);
    dependencies.midiOutput.cancelVoices(run, voiceIds, at);
    dependencies.soundFont?.cancelVoices(run, voiceIds, at);
  }

  function cancelRun(run: RunId, at: AudioSeconds): void {
    dependencies.audio.cancelRun(run, at);
    dependencies.midiOutput.cancelRun(run, at);
    dependencies.soundFont?.cancelRun(run, at);
  }

  function cancelControls(run: RunId, from: AudioSeconds): void {
    dependencies.soundFont?.cancelControls(run, from);
  }

  function cancelDestinationRun(
    current: Destination,
    run: RunId,
    at: AudioSeconds,
  ): void {
    if (current === 'soundfont') dependencies.soundFont?.cancelRun(run, at);
    else if (current === 'midi-device')
      dependencies.midiOutput.cancelRun(run, at);
    else dependencies.audio.cancelRun(run, at);
  }

  function sendPassthrough(
    run: RunId,
    currentDestination: Destination,
    state: PlayingState,
    range: Parameters<typeof passthroughMessages>[1],
    tracks: ReadonlySet<TrackId>,
  ): void {
    if (currentDestination === 'midi-device')
      dependencies.midiOutput.send(passthroughMessages(state, range, tracks));
    if (currentDestination === 'soundfont')
      dependencies.soundFont?.send(run, nonNoteMessages(state, range, tracks));
  }

  function sendPassthroughChase(
    run: RunId,
    currentDestination: Destination,
    state: PlayingState,
    at: AudioSeconds,
    tracks: ReadonlySet<TrackId>,
  ): void {
    const messages = passthroughChase(state, at, tracks);
    if (currentDestination === 'midi-device')
      dependencies.midiOutput.send(messages);
    if (currentDestination === 'soundfont')
      dependencies.soundFont?.send(
        run,
        messages.filter(
          ({ message }) =>
            message.type !== 'note-on' && message.type !== 'note-off',
        ),
      );
  }

  function sendAuditionChase(
    run: RunId,
    currentDestination: Destination,
    project: Project,
    tick: Tick,
    at: AudioSeconds,
    tracks: ReadonlySet<TrackId>,
  ): void {
    if (currentDestination !== 'soundfont') return;
    dependencies.soundFont?.send(
      run,
      passthroughChaseAt(project, tick, at, tracks),
    );
  }

  function silenceMidi(at: AudioSeconds): void {
    dependencies.midiOutput.silence(at);
  }

  function stopExternal(
    currentDestination: Destination,
    at: AudioSeconds,
  ): void {
    if (currentDestination === 'midi-device')
      dependencies.midiOutput.silence(at);
    if (currentDestination === 'soundfont') dependencies.soundFont?.stopAll(at);
  }

  return Object.freeze({
    destination,
    destinationKey,
    scheduleAheadSeconds,
    schedulePlayback,
    scheduleVoice,
    cancelVoices,
    cancelRun,
    cancelControls,
    cancelDestinationRun,
    sendPassthrough,
    sendPassthroughChase,
    sendAuditionChase,
    silenceMidi,
    stopExternal,
  });
}
