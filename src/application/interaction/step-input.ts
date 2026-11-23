import { pitchFromMidi } from '../../core/midi';
import type {
  MidiPitchMappingError,
  MidiPitchReference,
} from '../../core/midi';
import { makeDuration, makeTick } from '../../core/model';
import type {
  MidiNote,
  Note,
  NoteId,
  MusicalSpace,
  RepresentativeProjection,
  Tick,
  TrackId,
  Velocity,
} from '../../core/model';
import { gridCellAt } from '../../core/timeline';
import type { GridMap } from '../../core/timeline';
import type { MidiInputEvent } from '../../ports';
import type { HeadAfterInsert } from '../editor';
import type { AuditionRequest } from './gesture-types';
import type { GestureCommit } from './note-commands';
import type { NotePreview } from '../scene';

const STOP_ALL_AUDITION: AuditionRequest = Object.freeze({
  type: 'stop-all',
  mode: 'cut',
});

export type StepHeldNote = Readonly<{
  channel: number;
  note: MidiNote;
  velocity: Velocity;
}>;

export type StepInputState = Readonly<{
  held: ReadonlyMap<string, StepHeldNote>;
  chord: readonly StepHeldNote[];
}>;

export type StepInputContext = Readonly<{
  head: Tick;
  headAfterInsert: HeadAfterInsert;
  trackId: TrackId;
  grid: GridMap;
  space: MusicalSpace;
  projection: RepresentativeProjection;
  midiReference: MidiPitchReference;
  ids: readonly NoteId[];
}>;

export type StepInputTransition = Readonly<{
  state: StepInputState;
  commit: GestureCommit | null;
  audition: AuditionRequest | null;
  error: MidiPitchMappingError | null;
}>;

export function emptyStepInputState(): StepInputState {
  return Object.freeze({ held: new Map(), chord: Object.freeze([]) });
}

function transition(
  state: StepInputState,
  commit: GestureCommit | null = null,
  audition: AuditionRequest | null = null,
  error: MidiPitchMappingError | null = null,
): StepInputTransition {
  return Object.freeze({ state, commit, audition, error });
}

function heldKey(channel: number, note: MidiNote): string {
  return `${channel}:${note}`;
}

function auditionKey(channel: number, note: MidiNote): string {
  return `step:${heldKey(channel, note)}`;
}

export function stepInputCommitSize(
  state: StepInputState,
  event: MidiInputEvent,
): number | null {
  if (
    event.type !== 'note-off' ||
    !state.held.has(heldKey(event.channel, event.note)) ||
    state.held.size !== 1
  )
    return null;
  return state.chord.length;
}

function pitchForHeldNote(
  held: StepHeldNote,
  context: Pick<StepInputContext, 'space' | 'projection' | 'midiReference'>,
) {
  return pitchFromMidi(
    context.space,
    held.note,
    context.midiReference,
    context.projection,
  );
}

export function stepInputPreviews(
  state: StepInputState,
  context: Pick<
    StepInputContext,
    'head' | 'trackId' | 'grid' | 'space' | 'projection' | 'midiReference'
  >,
): readonly NotePreview[] {
  const duration = makeDuration(gridCellAt(context.grid, context.head));
  if (!duration.ok) return Object.freeze([]);
  const previews: NotePreview[] = [];
  for (const held of state.chord) {
    const pitch = pitchForHeldNote(held, context);
    if (!pitch.ok) continue;
    previews.push(
      Object.freeze({
        trackId: context.trackId,
        pitch: pitch.value,
        direction: 'forward',
        start: context.head,
        duration: duration.value,
        velocity: held.velocity,
        sourcePoint: null,
      }),
    );
  }
  return Object.freeze(previews);
}

function commitChord(
  chord: readonly StepHeldNote[],
  context: StepInputContext,
): Readonly<{
  commit: GestureCommit | null;
  error: MidiPitchMappingError | null;
}> {
  if (chord.length === 0 || context.ids.length < chord.length)
    return { commit: null, error: null };
  const duration = makeDuration(gridCellAt(context.grid, context.head));
  const end = duration.ok ? makeTick(context.head + duration.value) : null;
  if (!duration.ok || end === null || !end.ok)
    return { commit: null, error: null };

  const notes: Note[] = [];
  for (let index = 0; index < chord.length; index += 1) {
    const held = chord[index];
    const id = context.ids[index];
    if (held === undefined || id === undefined)
      return { commit: null, error: null };
    const pitch = pitchForHeldNote(held, context);
    if (!pitch.ok) return { commit: null, error: pitch.error };
    notes.push(
      Object.freeze({
        id,
        trackId: context.trackId,
        pitch: pitch.value,
        start: context.head,
        duration: duration.value,
        velocity: held.velocity,
      }),
    );
  }
  const editHead =
    context.headAfterInsert === 'drag-start' ? context.head : end.value;
  return {
    commit: Object.freeze({
      kind: 'edit',
      command: Object.freeze({
        type: 'insert-notes',
        notes: Object.freeze(notes),
      }),
      after: Object.freeze({ selection: 'affected', editHead }),
    }),
    error: null,
  };
}

export function reduceStepInput(
  state: StepInputState,
  event: MidiInputEvent,
  context: StepInputContext,
): StepInputTransition {
  if (event.type === 'disconnected')
    return transition(emptyStepInputState(), null, STOP_ALL_AUDITION);

  const key = heldKey(event.channel, event.note);
  if (event.type === 'note-on') {
    if (state.held.has(key)) return transition(state);
    const heldNote = Object.freeze({
      channel: event.channel,
      note: event.note,
      velocity: event.velocity,
    });
    const held = new Map(state.held);
    held.set(key, heldNote);
    const chord = state.chord.some(({ note }) => note === event.note)
      ? state.chord
      : Object.freeze([...state.chord, heldNote]);
    const pitch = pitchForHeldNote(heldNote, context);
    return transition(
      Object.freeze({ held, chord }),
      null,
      pitch.ok
        ? Object.freeze({
            type: 'start-voice',
            key: auditionKey(event.channel, event.note),
            trackId: context.trackId,
            pitch: pitch.value,
            velocity: event.velocity,
          })
        : null,
      pitch.ok ? null : pitch.error,
    );
  }

  if (!state.held.has(key)) return transition(state);
  const held = new Map(state.held);
  held.delete(key);
  const nextState = Object.freeze({ held, chord: state.chord });
  const commitSize = stepInputCommitSize(state, event);
  const audition: AuditionRequest = Object.freeze({
    type: 'stop-voice',
    key: auditionKey(event.channel, event.note),
    mode: 'finish',
  });
  if (commitSize === null) return transition(nextState, null, audition);

  const result = commitChord(state.chord, context);
  return transition(
    emptyStepInputState(),
    result.commit,
    audition,
    result.error,
  );
}
