import { compactMidiControls, pitchToMidi } from '../../core/midi';
import type {
  MidiControlMessage,
  MidiPitchMappingError,
  MidiPitchReference,
} from '../../core/midi';
import {
  err,
  makeAudioSeconds,
  makeTick,
  MIDI_CHANNEL_MAX,
  ok,
} from '../../core/model';
import type {
  AudioSeconds,
  MidiNote,
  Project,
  Result,
  Tick,
  TrackId,
  PassthroughEvent,
} from '../../core/model';
import { tickToSeconds } from '../../core/timeline';
import type {
  NoteVoicePlan,
  TimedMidiControlMessage,
  TimedMidiOutputMessage,
} from '../../ports';
import type { AudioTimeRange, LoopSeconds, PlayingState } from './types';
import { playbackPosition, playbackSegments } from './transport';
import type { PlaybackSegment } from './transport';

type ChaseBoundary = Readonly<{ tick: Tick; includesTick: boolean }>;

type TimedPassthroughMessage = Readonly<{
  at: AudioSeconds;
  message: TimedMidiControlMessage['message'];
  chase: boolean;
  trackOrder: number;
  messageOrder: number;
}>;

function integerInRange(
  value: unknown,
  minimum: number,
  maximum: number,
): number | null {
  return typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= minimum &&
    value <= maximum
    ? value
    : null;
}

function passthroughMessage(
  event: PassthroughEvent['event'],
): MidiControlMessage | null {
  if (event.type === 'controller') {
    const controller = integerInRange(event.controllerType, 0, 127);
    const value = integerInRange(event.value, 0, 127);
    if (controller === null || value === null) return null;
    return Object.freeze({ type: 'control-change', controller, value });
  }
  if (event.type === 'programChange') {
    const program = integerInRange(event.programNumber, 0, 127);
    if (program === null) return null;
    return Object.freeze({ type: 'program-change', program });
  }
  if (event.type === 'pitchBend') {
    const value = integerInRange(event.value, -8192, 8191);
    if (value === null) return null;
    return Object.freeze({ type: 'pitch-bend', value: value + 8192 });
  }
  return null;
}

function isLoopStartSegment(
  segment: PlaybackSegment,
  loop: LoopSeconds,
): boolean {
  return (
    segment.repeated &&
    segment.from === segment.audioOrigin &&
    segment.chartFrom === loop.startSeconds
  );
}

function collectChase(
  messages: TimedPassthroughMessage[],
  project: Project,
  tracks: ReadonlySet<TrackId>,
  boundary: ChaseBoundary,
  at: AudioSeconds,
): void {
  const channels = new Map<
    number,
    {
      trackOrder: number;
      events: {
        event: PassthroughEvent;
        trackOrder: number;
        eventOrder: number;
      }[];
    }
  >();

  project.tracks.forEach((track, trackOrder) => {
    if (!tracks.has(track.id)) return;
    let channel = channels.get(track.midiChannel);
    if (channel === undefined) {
      channel = { trackOrder, events: [] };
      channels.set(track.midiChannel, channel);
    }
    track.passthrough.forEach((event, eventOrder) => {
      if (
        event.tick < boundary.tick ||
        (boundary.includesTick && event.tick === boundary.tick)
      ) {
        channel.events.push({ event, trackOrder, eventOrder });
      }
    });
  });

  for (const [midiChannel, channel] of channels) {
    channel.events.sort(
      (left, right) =>
        left.event.tick - right.event.tick ||
        left.trackOrder - right.trackOrder ||
        left.eventOrder - right.eventOrder,
    );
    const controls: MidiControlMessage[] = [];
    for (const { event } of channel.events) {
      const message = passthroughMessage(event.event);
      if (message !== null) controls.push(message);
    }

    compactMidiControls(controls).forEach((message, messageOrder) => {
      messages.push(
        Object.freeze({
          at,
          message: Object.freeze({ ...message, channel: midiChannel }),
          chase: true,
          trackOrder: channel.trackOrder,
          messageOrder,
        }),
      );
    });
  }
}

function orderedPassthroughMessages(
  messages: TimedPassthroughMessage[],
): readonly TimedMidiControlMessage[] {
  messages.sort(
    (left, right) =>
      left.at - right.at ||
      Number(right.chase) - Number(left.chase) ||
      left.trackOrder - right.trackOrder ||
      left.messageOrder - right.messageOrder,
  );
  return Object.freeze(
    messages.map(({ at, message }) => Object.freeze({ at, message })),
  );
}

export function passthroughChase(
  state: PlayingState,
  at: AudioSeconds,
  tracks: ReadonlySet<TrackId>,
): readonly TimedMidiControlMessage[] {
  const position = playbackPosition(state, at);
  if (!position.ok || position.value === null) return Object.freeze([]);
  const startTick = makeTick(Math.floor(position.value.tick));
  if (!startTick.ok) return Object.freeze([]);

  const boundary = Object.freeze({
    tick: startTick.value,
    includesTick: false,
  });
  const messages: TimedPassthroughMessage[] = [];
  collectChase(messages, state.project, tracks, boundary, at);
  return orderedPassthroughMessages(messages);
}

export function passthroughChaseAt(
  project: Project,
  tick: Tick,
  at: AudioSeconds,
  tracks: ReadonlySet<TrackId>,
): readonly TimedMidiControlMessage[] {
  const boundary = Object.freeze({ tick, includesTick: true });
  const messages: TimedPassthroughMessage[] = [];
  collectChase(messages, project, tracks, boundary, at);
  return orderedPassthroughMessages(messages);
}

export function passthroughMessages(
  state: PlayingState,
  range: AudioTimeRange,
  tracks: ReadonlySet<TrackId>,
): readonly TimedMidiControlMessage[] {
  const messages: TimedPassthroughMessage[] = [];
  for (const segment of playbackSegments(state, range)) {
    const initialStart = !segment.repeated && range.initial;
    const loopStart =
      state.loop !== null && isLoopStartSegment(segment, state.loop);
    const chaseTick: Tick | null = initialStart
      ? state.startTick
      : loopStart && state.loop !== null
        ? state.loop.startTick
        : null;
    if (chaseTick !== null) {
      const chaseAt = makeAudioSeconds(segment.audioOrigin);
      if (chaseAt.ok) {
        const boundary = Object.freeze({
          tick: chaseTick,
          includesTick: false,
        });
        collectChase(messages, state.project, tracks, boundary, chaseAt.value);
      }
    }

    state.project.tracks.forEach((track, trackOrder) => {
      if (!tracks.has(track.id)) return;
      track.passthrough.forEach((event, eventOrder) => {
        const chartSeconds = tickToSeconds(
          state.project,
          event.tick,
          state.timelineDefaults,
        );
        if (chartSeconds < segment.chartFrom || chartSeconds >= segment.chartTo)
          return;
        const at = makeAudioSeconds(
          segment.audioOrigin + (chartSeconds - segment.chartOrigin),
        );
        if (!at.ok) return;
        const parsed = passthroughMessage(event.event);
        if (parsed === null) return;
        messages.push(
          Object.freeze({
            at: at.value,
            message: Object.freeze({ ...parsed, channel: track.midiChannel }),
            chase: false,
            trackOrder,
            messageOrder: eventOrder,
          }),
        );
      });
    });
  }

  return orderedPassthroughMessages(messages);
}

export type MidiNoteTargetError =
  MidiPitchMappingError | Readonly<{ code: 'UnknownTrack'; message: string }>;

export function voiceMidiNote(
  project: Project,
  voice: Pick<NoteVoicePlan, 'trackId' | 'pitch'>,
  reference: MidiPitchReference,
): Result<Readonly<{ channel: number; note: MidiNote }>, MidiNoteTargetError> {
  const track = project.tracks.find(({ id }) => id === voice.trackId);
  if (track === undefined)
    return err(
      Object.freeze({
        code: 'UnknownTrack',
        message: '発音先のトラックが見つかりません。',
      }),
    );
  const note = pitchToMidi(project.space, voice.pitch, reference);
  if (!note.ok) return err(note.error);
  return ok(Object.freeze({ channel: track.midiChannel, note: note.value }));
}

export function silenceMessages(
  at: AudioSeconds,
): readonly TimedMidiOutputMessage[] {
  const messages: TimedMidiOutputMessage[] = [];
  for (let channel = 0; channel <= MIDI_CHANNEL_MAX; channel += 1) {
    messages.push(
      Object.freeze({
        at,
        message: Object.freeze({
          type: 'control-change',
          channel,
          controller: 123,
          value: 0,
        }),
      }),
      Object.freeze({
        at,
        message: Object.freeze({
          type: 'control-change',
          channel,
          controller: 64,
          value: 0,
        }),
      }),
    );
  }
  return Object.freeze(messages);
}
