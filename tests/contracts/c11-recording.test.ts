import { describe, expect, test } from 'vitest';
import {
  emptyRecordingState,
  finishRecording,
  recordingPreviews,
  reduceRecording,
} from '../../src/application/interaction';
import type {
  RecordingContext,
  RecordingState,
} from '../../src/application/interaction';
import {
  makeAudioSeconds,
  makeMidiNote,
  makeVelocity,
} from '../../src/core/model';
import type { MusicalSpace, Project, Tick } from '../../src/core/model';
import type { LoopRange } from '../../src/application/editor';
import type { PlaybackPosition } from '../../src/application/transport';
import type { MidiInputEvent } from '../../src/ports';
import {
  createDefaultProject,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const projectionFor = (project: Project) =>
  Object.freeze({
    basisId: project.space.basis.id,
    horizontalForm: Object.freeze([1, 0]) as readonly [number, number],
  });

function audioTime(seconds: number) {
  const result = makeAudioSeconds(seconds);
  if (!result.ok) throw new Error('audio time fixture is invalid');
  return result.value;
}

function makeProject(): Project {
  return { ...createDefaultProject(), ppq: 480 };
}

function context(
  position: PlaybackPosition = { tick: 0, pass: 0 },
  loop: LoopRange | null = null,
  project: Project = makeProject(),
): RecordingContext {
  return deepFreeze({
    position: { ...position },
    loop,
    trackId: project.tracks[0]!.id,
    space: project.space,
    projection: projectionFor(project),
    midiReference: DEFAULT_MIDI_REFERENCE,
  });
}

function loopRange(start = 0, end = 960): LoopRange {
  return deepFreeze({ start: start as Tick, end: end as Tick });
}

function noteOn(
  noteNumber: number,
  channel = 0,
  velocityNumber = 96,
): Extract<MidiInputEvent, { type: 'note-on' }> {
  const note = makeMidiNote(noteNumber);
  const velocity = makeVelocity(velocityNumber);
  if (!note.ok || !velocity.ok)
    throw new Error('fixture MIDI data must be valid');
  return deepFreeze({
    type: 'note-on',
    deviceId: 'device-1',
    channel,
    note: note.value,
    velocity: velocity.value,
    receivedAt: audioTime(100),
  });
}

function noteOff(
  noteNumber: number,
  channel = 0,
): Extract<MidiInputEvent, { type: 'note-off' }> {
  const note = makeMidiNote(noteNumber);
  if (!note.ok) throw new Error('fixture MIDI note must be valid');
  return deepFreeze({
    type: 'note-off',
    deviceId: 'device-1',
    channel,
    note: note.value,
    receivedAt: audioTime(200),
  });
}

function apply(
  state: RecordingState,
  event: Extract<MidiInputEvent, { type: 'note-on' | 'note-off' }>,
  inputContext: RecordingContext,
) {
  return reduceRecording(state, deepFreeze(event), deepFreeze(inputContext));
}

function noteDurations(
  notes: readonly Readonly<{ start: number; duration: number }>[],
) {
  return notes.map(({ start, duration }) => ({ start, duration }));
}

describe('C11 recording', () => {
  test('rounds the note-on and note-off positions without snapping', () => {
    const project = makeProject();
    const pressed = apply(
      emptyRecordingState(),
      noteOn(60, 0, 103),
      context({ tick: 100.4, pass: 0 }, null, project),
    );
    const released = apply(
      pressed.state,
      noteOff(60),
      context({ tick: 340.6, pass: 0 }, null, project),
    );

    expect(released.notes).toHaveLength(1);
    expect(released.notes[0]).toMatchObject({
      trackId: project.tracks[0]!.id,
      pitch: {
        basisId: project.space.basis.id,
        coord: { u: 0, v: 0 },
      },
      start: 100,
      duration: 241,
      velocity: 103,
    });
  });

  test('keeps a minimum duration when pressed and released at the same tick', () => {
    const inputContext = context({ tick: 42.2, pass: 0 });
    const pressed = apply(emptyRecordingState(), noteOn(60), inputContext);
    const released = apply(
      pressed.state,
      noteOff(60),
      context({ tick: 42.4, pass: 0 }),
    );

    expect(noteDurations(released.notes)).toEqual([{ start: 42, duration: 1 }]);
  });

  test('records each chord key at its own release time', () => {
    let state = emptyRecordingState();
    state = apply(
      state,
      noteOn(60, 0, 70),
      context({ tick: 10, pass: 0 }),
    ).state;
    state = apply(
      state,
      noteOn(64, 0, 112),
      context({ tick: 30, pass: 0 }),
    ).state;

    const first = apply(state, noteOff(60), context({ tick: 80, pass: 0 }));
    const second = apply(
      first.state,
      noteOff(64),
      context({ tick: 120, pass: 0 }),
    );

    expect(noteDurations(first.notes)).toEqual([{ start: 10, duration: 70 }]);
    expect(noteDurations(second.notes)).toEqual([{ start: 30, duration: 90 }]);
    expect(first.notes[0]?.velocity).toBe(70);
    expect(second.notes[0]?.velocity).toBe(112);
  });

  test('closes a repeated key before starting its new audition', () => {
    const first = apply(
      emptyRecordingState(),
      noteOn(60, 0, 96),
      context({ tick: 100, pass: 0 }),
    );
    const repeated = apply(
      first.state,
      noteOn(60, 5, 72),
      context({ tick: 200, pass: 0 }),
    );

    expect(noteDurations(repeated.notes)).toEqual([
      { start: 100, duration: 100 },
    ]);
    expect([...repeated.state.held.values()][0]).toMatchObject({
      start: 200,
      velocity: 72,
    });
    expect(repeated.auditions).toEqual([
      { type: 'stop-voice', key: 'record:60', mode: 'cut' },
      {
        type: 'start-voice',
        key: 'record:60',
        trackId: context().trackId,
        pitch: {
          basisId: context().space.basis.id,
          coord: { u: 0, v: 0 },
        },
        velocity: 72,
      },
    ]);
  });

  test('ignores a note-off for a key that is not held', () => {
    const state = apply(
      emptyRecordingState(),
      noteOn(60),
      context({ tick: 10, pass: 0 }),
    ).state;
    const ignored = apply(state, noteOff(64), context({ tick: 20, pass: 0 }));

    expect(ignored.state).toBe(state);
    expect(ignored.notes).toEqual([]);
    expect(ignored.auditions).toEqual([]);
  });

  test('matches note-on and note-off by note number across MIDI channels', () => {
    const pressed = apply(
      emptyRecordingState(),
      noteOn(60, 0),
      context({ tick: 10, pass: 0 }),
    );
    const released = apply(
      pressed.state,
      noteOff(60, 5),
      context({ tick: 40, pass: 0 }),
    );

    expect(noteDurations(released.notes)).toEqual([
      { start: 10, duration: 30 },
    ]);
    expect(released.auditions).toEqual([
      { type: 'stop-voice', key: 'record:60', mode: 'finish' },
    ]);
  });

  test('splits held notes across loop passes', () => {
    const loop = loopRange();
    const press = () =>
      apply(
        emptyRecordingState(),
        noteOn(60),
        context({ tick: 840, pass: 0 }, loop),
      );

    const onePass = apply(
      press().state,
      noteOff(60),
      context({ tick: 120, pass: 1 }, loop),
    );
    const twoPasses = apply(
      press().state,
      noteOff(60),
      context({ tick: 120, pass: 2 }, loop),
    );
    const releaseAtStart = apply(
      press().state,
      noteOff(60),
      context({ tick: 0, pass: 1 }, loop),
    );

    expect(noteDurations(onePass.notes)).toEqual([
      { start: 840, duration: 120 },
      { start: 0, duration: 120 },
    ]);
    expect(noteDurations(twoPasses.notes)).toEqual([
      { start: 840, duration: 120 },
      { start: 0, duration: 960 },
      { start: 0, duration: 120 },
    ]);
    expect(noteDurations(releaseAtStart.notes)).toEqual([
      { start: 840, duration: 120 },
    ]);
  });

  test('records one note when there is no loop', () => {
    const pressed = apply(
      emptyRecordingState(),
      noteOn(60),
      context({ tick: 840, pass: 0 }),
    );
    const released = apply(
      pressed.state,
      noteOff(60),
      context({ tick: 120, pass: 0 }),
    );

    expect(noteDurations(released.notes)).toEqual([
      { start: 840, duration: 1 },
    ]);
  });

  test('finishes every held key and returns an empty state', () => {
    let state = emptyRecordingState();
    state = apply(state, noteOn(60), context({ tick: 20, pass: 0 })).state;
    state = apply(state, noteOn(64), context({ tick: 50, pass: 0 })).state;
    const finished = finishRecording(
      state,
      deepFreeze({
        position: { tick: 200, pass: 0 },
        loop: null,
        trackId: context().trackId,
      }),
    );
    const emptyFinish = finishRecording(
      emptyRecordingState(),
      deepFreeze({
        position: { tick: 200, pass: 0 },
        loop: null,
        trackId: context().trackId,
      }),
    );

    expect(noteDurations(finished.notes)).toEqual([
      { start: 20, duration: 180 },
      { start: 50, duration: 150 },
    ]);
    expect(finished.auditions).toEqual([
      { type: 'stop-voice', key: 'record:60', mode: 'finish' },
      { type: 'stop-voice', key: 'record:64', mode: 'finish' },
    ]);
    expect(finished.state.held.size).toBe(0);
    expect(emptyFinish.notes).toEqual([]);
    expect(emptyFinish.auditions).toEqual([]);
  });

  test('returns MIDI pitch mapping errors without holding or auditioning', () => {
    const project = makeProject();
    const unsupported: MusicalSpace = deepFreeze({
      ...project.space,
      tuning: {
        kind: 'generator-ratios',
        originHz: project.space.tuning.originHz,
        generators: [
          { numerator: 3, denominator: 2 },
          { numerator: 5, denominator: 4 },
        ],
      },
    });
    const inputContext = deepFreeze({
      ...context({ tick: 10, pass: 0 }, null, project),
      space: unsupported,
    });
    const result = apply(emptyRecordingState(), noteOn(60), inputContext);

    expect(result.state.held.size).toBe(0);
    expect(result.notes).toEqual([]);
    expect(result.auditions).toEqual([]);
    expect(result.error?.code).toBe('UnsupportedTuning');
  });

  test('previews the current note tail with a minimum duration', () => {
    const samePass = apply(
      emptyRecordingState(),
      noteOn(60, 0, 91),
      context({ tick: 100.4, pass: 0 }),
    );
    const loop = loopRange();
    const acrossPasses = apply(
      emptyRecordingState(),
      noteOn(64, 0, 80),
      context({ tick: 840, pass: 0 }, loop),
    );
    const samePassPreview = recordingPreviews(
      samePass.state,
      context({ tick: 340.6, pass: 0 }),
    );
    const acrossPassesPreview = recordingPreviews(
      acrossPasses.state,
      context({ tick: 120, pass: 1 }, loop),
    );
    const boundaryPreview = recordingPreviews(
      acrossPasses.state,
      context({ tick: 0, pass: 1 }, loop),
    );

    expect(samePassPreview).toMatchObject([
      {
        start: 100,
        duration: 241,
        velocity: 91,
        direction: 'forward',
        sourcePoint: null,
      },
    ]);
    expect(acrossPassesPreview).toMatchObject([
      {
        start: 0,
        duration: 120,
        velocity: 80,
        direction: 'forward',
        sourcePoint: null,
      },
    ]);
    expect(boundaryPreview).toMatchObject([
      {
        start: 0,
        duration: 1,
        velocity: 80,
        direction: 'forward',
        sourcePoint: null,
      },
    ]);
  });

  test('freezes returned values and leaves frozen inputs unchanged', () => {
    const initial = emptyRecordingState();
    const event = noteOn(60);
    const inputContext = context({ tick: 100, pass: 0 });
    const result = apply(initial, event, inputContext);
    const held = [...result.state.held.values()][0];

    expect(Object.isFrozen(event)).toBe(true);
    expect(Object.isFrozen(inputContext)).toBe(true);
    expect(initial.held.size).toBe(0);
    expect(Object.isFrozen(result)).toBe(true);
    expect(Object.isFrozen(result.state)).toBe(true);
    expect(Object.isFrozen(result.state.held)).toBe(true);
    expect(Object.isFrozen(held)).toBe(true);
    expect(Object.isFrozen(held?.pitch)).toBe(true);
    expect(Object.isFrozen(held?.pitch.coord)).toBe(true);
    expect(Object.isFrozen(result.notes)).toBe(true);
    expect(Object.isFrozen(result.auditions)).toBe(true);
    expect(Object.isFrozen(result.auditions[0])).toBe(true);
  });
});
