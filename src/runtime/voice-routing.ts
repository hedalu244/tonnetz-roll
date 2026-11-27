import type { SoundOutput, SoundPreferences } from '../application/config';
import {
  passthroughChase,
  passthroughChaseAt,
  passthroughMessages,
} from '../application/transport';
import type { PlayingState } from '../application/transport';
import type {
  AudioSeconds,
  Project,
  Result,
  RunId,
  Tick,
  TrackId,
  VoiceId,
} from '../core/model';
import { isPercussionTrack } from '../core/model';
import type { Track } from '../core/model';
import type {
  AudioError,
  AudioPort,
  NoteVoicePlan,
  SoundFontPort,
  SoundFontVoicePlan,
  TimedMidiControlMessage,
  VoicePlan,
} from '../ports';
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

export type VoiceDestination = Readonly<{
  kind: SoundOutput;
  key: VoiceDestinationKey;
}>;

type DestinationOutput = Readonly<{
  scheduleNotes: (
    run: RunId,
    notes: readonly NoteVoicePlan[],
  ) => Result<void, AudioError>;
  cancelRun: (run: RunId, at: AudioSeconds) => void;
  sendControls?: (
    run: RunId,
    messages: readonly TimedMidiControlMessage[],
  ) => void;
  cancelQueuedControls?: (run: RunId, from: AudioSeconds) => void;
  stop?: (at: AudioSeconds) => void;
}>;

function resolveSoundDestination(
  output: SoundOutput,
  midiConnected: boolean,
  soundFontReady: boolean,
): SoundOutput {
  if (output === 'midi-device' && midiConnected) return 'midi-device';
  if (output === 'soundfont' && soundFontReady) return 'soundfont';
  return 'built-in';
}

export function createVoiceRouting(dependencies: VoiceRoutingDependencies) {
  let mappedTracks: readonly Track[] | null = null;
  let trackMap = new Map<TrackId, Track>();

  function destination(): SoundOutput {
    return resolveSoundDestination(
      dependencies.getSound().output,
      dependencies.midiDeviceId() !== null,
      dependencies.soundFontReady(),
    );
  }

  function current(): VoiceDestination {
    const kind = destination();
    let key: VoiceDestinationKey = 'built-in';
    if (kind === 'soundfont')
      key = `soundfont:${dependencies.soundFontGeneration()}`;
    if (kind === 'midi-device') {
      const deviceId = dependencies.midiDeviceId();
      if (deviceId !== null) key = `midi:${deviceId}`;
    }
    return Object.freeze({ kind, key });
  }

  function soundFontVoices(
    voices: readonly NoteVoicePlan[],
  ): readonly SoundFontVoicePlan[] {
    const tracks = dependencies.tracks();
    if (tracks !== mappedTracks) {
      mappedTracks = tracks;
      trackMap = new Map(tracks.map((track) => [track.id, track]));
    }
    return Object.freeze(
      voices.flatMap((voice) => {
        const track = trackMap.get(voice.trackId);
        return track === undefined
          ? []
          : [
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

  function scheduleAheadSeconds(kind: SoundOutput = destination()): number {
    return kind === 'midi-device'
      ? dependencies.midiScheduleAheadSeconds +
          dependencies.getSound().outputLatencyMs / 1000
      : dependencies.audioScheduleAheadSeconds;
  }

  function soundFontUnavailable(): Result<void, AudioError> {
    return {
      ok: false,
      error: {
        code: 'AudioUnavailable',
        message: 'SoundFontを利用できません。',
      },
    };
  }

  const soundFont = dependencies.soundFont;
  const soundFontOutput: DestinationOutput =
    soundFont === undefined
      ? {
          scheduleNotes: () => soundFontUnavailable(),
          cancelRun: () => undefined,
        }
      : {
          scheduleNotes: (run, notes) =>
            soundFont.schedule(run, soundFontVoices(notes)),
          cancelRun: (run, at) => soundFont.cancelRun(run, at),
          sendControls: (run, messages) => soundFont.send(run, messages),
          cancelQueuedControls: (run, from) =>
            soundFont.cancelControls(run, from),
          stop: (at) => soundFont.stopAll(at),
        };
  const outputs: Readonly<Record<SoundOutput, DestinationOutput>> =
    Object.freeze({
      'built-in': {
        scheduleNotes: (run, notes) => dependencies.audio.schedule(run, notes),
        cancelRun: (run, at) => dependencies.audio.cancelRun(run, at),
      },
      'midi-device': {
        scheduleNotes: (run, notes) =>
          dependencies.midiOutput.schedule(run, notes),
        cancelRun: (run, at) => dependencies.midiOutput.cancelRun(run, at),
        sendControls: (_run, messages) =>
          dependencies.midiOutput.send(messages),
        stop: (at) => dependencies.midiOutput.silence(at),
      },
      soundfont: soundFontOutput,
    });

  function schedulePlayback(
    run: RunId,
    kind: SoundOutput,
    notes: readonly NoteVoicePlan[],
    metronome: readonly VoicePlan[],
  ): Result<void, AudioError> {
    if (kind === 'built-in')
      return dependencies.audio.schedule(
        run,
        [...notes, ...metronome].sort(
          (left, right) => left.startsAt - right.startsAt,
        ),
      );
    const result = dependencies.audio.schedule(run, metronome);
    return result.ok ? outputs[kind].scheduleNotes(run, notes) : result;
  }

  return Object.freeze({
    destination,
    current,
    scheduleAheadSeconds,
    schedulePlayback,
    scheduleVoice: (run: RunId, kind: SoundOutput, voice: NoteVoicePlan) =>
      outputs[kind].scheduleNotes(run, [voice]),
    cancelVoices(run: RunId, ids: readonly VoiceId[], at: AudioSeconds): void {
      dependencies.audio.cancelVoices(run, ids, at);
      dependencies.midiOutput.cancelVoices(run, ids, at);
      dependencies.soundFont?.cancelVoices(run, ids, at);
    },
    cancelRun(run: RunId, at: AudioSeconds): void {
      dependencies.audio.cancelRun(run, at);
      dependencies.midiOutput.cancelRun(run, at);
      dependencies.soundFont?.cancelRun(run, at);
    },
    cancelDestinationRun: (kind: SoundOutput, run: RunId, at: AudioSeconds) =>
      outputs[kind].cancelRun(run, at),
    queuesControls: (kind: SoundOutput) =>
      outputs[kind].cancelQueuedControls !== undefined,
    cancelQueuedControls: (run: RunId, kind: SoundOutput, from: AudioSeconds) =>
      outputs[kind].cancelQueuedControls?.(run, from),
    sendPassthrough: (
      run: RunId,
      kind: SoundOutput,
      state: PlayingState,
      range: Parameters<typeof passthroughMessages>[1],
      tracks: ReadonlySet<TrackId>,
    ) =>
      outputs[kind].sendControls?.(
        run,
        passthroughMessages(state, range, tracks),
      ),
    sendPassthroughChase: (
      run: RunId,
      kind: SoundOutput,
      state: PlayingState,
      at: AudioSeconds,
      tracks: ReadonlySet<TrackId>,
    ) => outputs[kind].sendControls?.(run, passthroughChase(state, at, tracks)),
    sendSoundFontAuditionChase: (
      run: RunId,
      project: Project,
      tick: Tick,
      at: AudioSeconds,
      tracks: ReadonlySet<TrackId>,
    ) =>
      outputs.soundfont.sendControls?.(
        run,
        passthroughChaseAt(project, tick, at, tracks),
      ),
    stopExternal: (kind: SoundOutput, at: AudioSeconds) =>
      outputs[kind].stop?.(at),
  });
}
