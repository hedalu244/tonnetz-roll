import { pitchFromMidi } from '../../core/midi';
import type {
  MidiPitchMappingError,
  MidiPitchReference,
} from '../../core/midi';
import { makeDuration, makeTick } from '../../core/model';
import type {
  LatticePitch,
  MidiNote,
  MusicalSpace,
  Note,
  RepresentativeProjection,
  Tick,
  TickDuration,
  TrackId,
  Velocity,
} from '../../core/model';
import type { MidiInputEvent } from '../../ports';
import type { LoopRange } from '../editor';
import type { PlaybackPosition } from '../transport';
import type { NotePreview } from '../scene';
import type { AuditionRequest } from './gesture-types';

export type RecordingHeldKey = Readonly<{
  pitch: LatticePitch;
  velocity: Velocity;
  start: Tick;
  pass: number;
}>;

export type RecordingState = Readonly<{
  held: ReadonlyMap<MidiNote, RecordingHeldKey>;
}>;

export type RecordingClock = Readonly<{
  position: PlaybackPosition;
  loop: LoopRange | null;
}>;

export type RecordingContext = RecordingClock &
  Readonly<{
    trackId: TrackId;
    space: MusicalSpace;
    projection: RepresentativeProjection;
    midiReference: MidiPitchReference;
  }>;

export type RecordedNoteDraft = Readonly<Omit<Note, 'id'>>;

export type RecordingTransition = Readonly<{
  state: RecordingState;
  notes: readonly RecordedNoteDraft[];
  auditions: readonly AuditionRequest[];
  error: MidiPitchMappingError | null;
}>;

const EMPTY_NOTES: readonly RecordedNoteDraft[] = Object.freeze([]);
const EMPTY_AUDITIONS: readonly AuditionRequest[] = Object.freeze([]);

export function emptyRecordingState(): RecordingState {
  return Object.freeze({ held: Object.freeze(new Map()) });
}

function recordingState(
  held: ReadonlyMap<MidiNote, RecordingHeldKey>,
): RecordingState {
  return Object.freeze({ held: Object.freeze(new Map(held)) });
}

function transition(
  state: RecordingState,
  notes: readonly RecordedNoteDraft[] = EMPTY_NOTES,
  auditions: readonly AuditionRequest[] = EMPTY_AUDITIONS,
  error: MidiPitchMappingError | null = null,
): RecordingTransition {
  return Object.freeze({
    state,
    notes: Object.freeze([...notes]),
    auditions: Object.freeze([...auditions]),
    error,
  });
}

function auditionKey(note: MidiNote): string {
  return `record:${note}`;
}

function tick(value: number): Tick | null {
  const result = makeTick(value);
  return result.ok ? result.value : null;
}

function duration(value: number): TickDuration | null {
  const result = makeDuration(value);
  return result.ok ? result.value : null;
}

function noteDraft(
  held: RecordingHeldKey,
  trackId: TrackId,
  startValue: number,
  durationValue: number,
): RecordedNoteDraft | null {
  const start = tick(startValue);
  const noteDuration = duration(durationValue);
  if (start === null || noteDuration === null) return null;
  return Object.freeze({
    trackId,
    pitch: held.pitch,
    start,
    duration: noteDuration,
    velocity: held.velocity,
  });
}

function openSegmentStart(held: RecordingHeldKey, clock: RecordingClock): Tick {
  return clock.loop !== null && clock.position.pass > held.pass
    ? clock.loop.start
    : held.start;
}

function notesForHeldKey(
  held: RecordingHeldKey,
  context: RecordingClock & Readonly<{ trackId: TrackId }>,
): readonly RecordedNoteDraft[] {
  const start = held.start;
  const end = Math.round(context.position.tick);
  const loop = context.loop;
  const notes: RecordedNoteDraft[] = [];

  if (loop !== null && context.position.pass > held.pass) {
    const first = noteDraft(
      held,
      context.trackId,
      start,
      Math.max(1, loop.end - start),
    );
    if (first !== null) notes.push(first);

    for (let pass = held.pass + 1; pass < context.position.pass; pass += 1) {
      const middle = noteDraft(
        held,
        context.trackId,
        loop.start,
        Math.max(1, loop.end - loop.start),
      );
      if (middle !== null) notes.push(middle);
    }

    if (end > loop.start) {
      const lastStart = openSegmentStart(held, context);
      const last = noteDraft(
        held,
        context.trackId,
        lastStart,
        Math.max(1, end - lastStart),
      );
      if (last !== null) notes.push(last);
    }
    return Object.freeze(notes);
  }

  const singleStart = openSegmentStart(held, context);
  const single = noteDraft(
    held,
    context.trackId,
    singleStart,
    Math.max(1, end - singleStart),
  );
  if (single !== null) notes.push(single);
  return Object.freeze(notes);
}

function stopVoice(note: MidiNote, mode: 'finish' | 'cut'): AuditionRequest {
  return Object.freeze({ type: 'stop-voice', key: auditionKey(note), mode });
}

function startVoice(
  note: MidiNote,
  held: RecordingHeldKey,
  trackId: TrackId,
): AuditionRequest {
  return Object.freeze({
    type: 'start-voice',
    key: auditionKey(note),
    trackId,
    pitch: held.pitch,
    velocity: held.velocity,
  });
}

export function reduceRecording(
  state: RecordingState,
  event: Extract<MidiInputEvent, { type: 'note-on' | 'note-off' }>,
  context: RecordingContext,
): RecordingTransition {
  if (event.type === 'note-on') {
    const mapped = pitchFromMidi(
      context.space,
      event.note,
      context.midiReference,
      context.projection,
    );
    if (!mapped.ok)
      return transition(state, EMPTY_NOTES, EMPTY_AUDITIONS, mapped.error);

    const start = tick(Math.round(context.position.tick));
    if (start === null) return transition(state);

    const key: RecordingHeldKey = Object.freeze({
      pitch: Object.freeze({
        basisId: mapped.value.basisId,
        coord: Object.freeze({ ...mapped.value.coord }),
      }),
      velocity: event.velocity,
      start,
      pass: context.position.pass,
    });
    const previous = state.held.get(event.note);
    const held = new Map(state.held);
    held.set(event.note, key);
    const notes = previous ? notesForHeldKey(previous, context) : EMPTY_NOTES;
    const auditions = previous
      ? [
          stopVoice(event.note, 'cut'),
          startVoice(event.note, key, context.trackId),
        ]
      : [startVoice(event.note, key, context.trackId)];
    return transition(recordingState(held), notes, auditions);
  }

  const previous = state.held.get(event.note);
  if (previous === undefined) return transition(state);

  const held = new Map(state.held);
  held.delete(event.note);
  return transition(recordingState(held), notesForHeldKey(previous, context), [
    stopVoice(event.note, 'finish'),
  ]);
}

export function finishRecording(
  state: RecordingState,
  context: RecordingClock & Readonly<{ trackId: TrackId }>,
): RecordingTransition {
  const notes: RecordedNoteDraft[] = [];
  const auditions: AuditionRequest[] = [];
  for (const [note, held] of state.held) {
    notes.push(...notesForHeldKey(held, context));
    auditions.push(stopVoice(note, 'finish'));
  }
  return transition(emptyRecordingState(), notes, auditions);
}

export function recordingPreviews(
  state: RecordingState,
  context: RecordingClock & Readonly<{ trackId: TrackId }>,
): readonly NotePreview[] {
  const previews: NotePreview[] = [];
  for (const held of state.held.values()) {
    const start = openSegmentStart(held, context);
    const noteDuration = duration(
      Math.max(1, Math.round(context.position.tick) - start),
    );
    if (noteDuration === null) continue;
    previews.push(
      Object.freeze({
        trackId: context.trackId,
        pitch: held.pitch,
        direction: 'forward',
        start,
        duration: noteDuration,
        velocity: held.velocity,
        sourcePoint: null,
      }),
    );
  }
  return Object.freeze(previews);
}
