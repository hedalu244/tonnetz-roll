import { describe, expect, test } from 'vitest';
import {
  emptyStepInputState,
  reduceStepInput,
  stepInputCommitSize,
  stepInputPreviews,
} from '../../src/application/interaction';
import type {
  StepInputContext,
  StepInputState,
} from '../../src/application/interaction';
import {
  makeAudioSeconds,
  makeMidiNote,
  makeNoteId,
  makeVelocity,
} from '../../src/core/model';
import type { Project, Tick } from '../../src/core/model';
import {
  createDefaultProject,
  createDefaultSession,
  DEFAULT_MIDI_REFERENCE,
} from '../../src/composition/defaults';
import { gridMapWithDefaults as gridMap } from '../fixtures/timeline';
import { deepFreeze } from '../fixtures/project';
import { expectEditGestureCommit } from '../fixtures/gesture';

const projection = Object.freeze({
  basisId: createDefaultProject().space.basis.id,
  horizontalForm: Object.freeze([1, 0]) as readonly [number, number],
});

function audioTime(seconds: number) {
  const result = makeAudioSeconds(seconds);
  if (!result.ok) throw new Error('audio time fixture is invalid');
  return result.value;
}

function context(
  project: Project = createDefaultProject(),
  headAfterInsert: StepInputContext['headAfterInsert'] = 'drag-start',
  head = 240 as Tick,
  ids: readonly string[] = ['step-note-1', 'step-note-2'],
): StepInputContext {
  const validIds = ids.map((id) => {
    const result = makeNoteId(id);
    if (!result.ok) throw new Error('fixture note id must be valid');
    return result.value;
  });
  return deepFreeze({
    head,
    headAfterInsert,
    trackId: project.tracks[0]!.id,
    grid: gridMap(project, createDefaultSession(project).grid),
    space: project.space,
    projection: { ...projection, basisId: project.space.basis.id },
    midiReference: DEFAULT_MIDI_REFERENCE,
    ids: validIds,
  });
}

function noteOn(
  noteNumber: number,
  channel = 0,
  velocityNumber = 96,
): Extract<import('../../src/ports').MidiInputEvent, { type: 'note-on' }> {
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
): Extract<import('../../src/ports').MidiInputEvent, { type: 'note-off' }> {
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
  state: StepInputState,
  event: import('../../src/ports').MidiInputEvent,
  inputContext = context(),
) {
  return reduceStepInput(state, deepFreeze(event), inputContext);
}

describe('C11 step input', () => {
  test('reports the chord size only for its final matching note-off', () => {
    const inputContext = context();
    let state = emptyStepInputState();

    expect(stepInputCommitSize(state, noteOff(60))).toBeNull();
    state = apply(state, noteOn(60), inputContext).state;
    state = apply(state, noteOn(64), inputContext).state;

    expect(stepInputCommitSize(state, noteOff(60))).toBeNull();
    state = apply(state, noteOff(60), inputContext).state;
    expect(stepInputCommitSize(state, noteOff(64))).toBe(2);
  });

  test('matches identical pitches by channel when finding the final release', () => {
    const inputContext = context();
    let state = emptyStepInputState();
    state = apply(state, noteOn(60, 0), inputContext).state;
    state = apply(state, noteOn(60, 1), inputContext).state;

    expect(stepInputCommitSize(state, noteOff(60, 0))).toBeNull();
    state = apply(state, noteOff(60, 0), inputContext).state;
    expect(stepInputCommitSize(state, noteOff(60, 1))).toBe(1);
  });

  test.each([
    ['drag-start', 240],
    ['drag-end', 480],
  ] as const)('uses %s edit-head behavior', (setting, expectedHead) => {
    const inputContext = context(createDefaultProject(), setting);
    const pressed = apply(emptyStepInputState(), noteOn(60), inputContext);
    const released = apply(pressed.state, noteOff(60), inputContext);

    const commit = expectEditGestureCommit(released.commit);
    expect(commit.after.editHead).toBe(expectedHead);
    expect(commit.after.selection).toBe('affected');
  });

  test('keeps a chord pending until every key is released and commits once', () => {
    const inputContext = context();
    const first = apply(emptyStepInputState(), noteOn(60, 0, 72), inputContext);
    const second = apply(first.state, noteOn(64, 0, 111), inputContext);
    const firstRelease = apply(second.state, noteOff(60), inputContext);
    const finalRelease = apply(firstRelease.state, noteOff(64), inputContext);

    expect(first.audition).toEqual({
      type: 'start-voice',
      key: 'step:0:60',
      trackId: inputContext.trackId,
      pitch: { basisId: inputContext.space.basis.id, coord: { u: 0, v: 0 } },
      velocity: 72,
    });
    expect(second.audition).toEqual({
      type: 'start-voice',
      key: 'step:0:64',
      trackId: inputContext.trackId,
      pitch: { basisId: inputContext.space.basis.id, coord: { u: 0, v: 1 } },
      velocity: 111,
    });
    expect(firstRelease.commit).toBeNull();
    expect(firstRelease.audition).toEqual({
      type: 'stop-voice',
      key: 'step:0:60',
      mode: 'finish',
    });
    expect(Object.isFrozen(firstRelease.audition)).toBe(true);
    expect(finalRelease.audition).toEqual({
      type: 'stop-voice',
      key: 'step:0:64',
      mode: 'finish',
    });
    const commit = expectEditGestureCommit(finalRelease.commit);
    expect(commit.command.type).toBe('insert-notes');
    if (commit.command.type !== 'insert-notes')
      throw new Error('expected one insert-notes command');
    expect(commit.command.notes).toHaveLength(2);
    expect(commit.command.notes.map(({ velocity }) => velocity)).toEqual([
      72, 111,
    ]);
    expect(finalRelease.state.chord).toEqual([]);
  });

  test('creates one unlabeled forward preview for each held chord pitch', () => {
    const inputContext = context();
    const first = apply(emptyStepInputState(), noteOn(60), inputContext);
    const second = apply(first.state, noteOn(64), inputContext);
    const previews = stepInputPreviews(second.state, inputContext);

    expect(previews).toHaveLength(2);
    expect(previews.map(({ pitch }) => pitch.coord)).toEqual([
      { u: 0, v: 0 },
      { u: 0, v: 1 },
    ]);
    expect(
      previews.every(
        ({ trackId, direction, start, duration, sourcePoint }) =>
          trackId === inputContext.trackId &&
          direction === 'forward' &&
          start === inputContext.head &&
          duration === 240 &&
          sourcePoint === null,
      ),
    ).toBe(true);
  });

  test('ignores a repeated held key and does not duplicate its chord note', () => {
    const inputContext = context();
    const first = apply(emptyStepInputState(), noteOn(60), inputContext);
    const repeated = apply(first.state, noteOn(60, 0, 70), inputContext);
    const released = apply(repeated.state, noteOff(60), inputContext);

    expect(repeated.state).toBe(first.state);
    expect(repeated.audition).toBeNull();
    const commit = expectEditGestureCommit(released.commit);
    expect(commit.command.type).toBe('insert-notes');
    if (commit.command.type !== 'insert-notes')
      throw new Error('expected one insert-notes command');
    expect(commit.command.notes).toHaveLength(1);
  });

  test('identifies same-pitch voices by MIDI channel and releases only that key', () => {
    const inputContext = context();
    const channelZero = apply(
      emptyStepInputState(),
      noteOn(60, 0),
      inputContext,
    );
    const channelOne = apply(channelZero.state, noteOn(60, 1), inputContext);

    expect(channelZero.audition).toMatchObject({
      type: 'start-voice',
      key: 'step:0:60',
      trackId: inputContext.trackId,
    });
    expect(channelOne.audition).toMatchObject({
      type: 'start-voice',
      key: 'step:1:60',
      trackId: inputContext.trackId,
    });
    const releasedZero = apply(channelOne.state, noteOff(60, 0), inputContext);
    expect(releasedZero.audition).toEqual({
      type: 'stop-voice',
      key: 'step:0:60',
      mode: 'finish',
    });
    expect(releasedZero.commit).toBeNull();
    expect(releasedZero.state.held.has('1:60')).toBe(true);
  });

  test('separates identical pitches by channel while inserting one pitch', () => {
    const inputContext = context();
    const first = apply(emptyStepInputState(), noteOn(60, 0), inputContext);
    const second = apply(first.state, noteOn(60, 1), inputContext);
    const firstRelease = apply(second.state, noteOff(60, 0), inputContext);
    const finalRelease = apply(
      firstRelease.state,
      noteOff(60, 1),
      inputContext,
    );

    expect(second.state.held.size).toBe(2);
    expect(second.state.chord).toHaveLength(1);
    expect(firstRelease.commit).toBeNull();
    expect(expectEditGestureCommit(finalRelease.commit).command.type).toBe(
      'insert-notes',
    );
  });

  test('disconnection cuts audition and clears held notes without committing', () => {
    const pressed = apply(emptyStepInputState(), noteOn(60));
    const disconnected = apply(pressed.state, {
      type: 'disconnected',
      deviceId: 'device-1',
    });

    expect(disconnected.commit).toBeNull();
    expect(disconnected.audition).toEqual({ type: 'stop-all', mode: 'cut' });
    expect(Object.isFrozen(disconnected.audition)).toBe(true);
    expect(disconnected.state).toEqual(emptyStepInputState());
  });

  test('advances drag-end exactly once on the final note-off', () => {
    const inputContext = context(createDefaultProject(), 'drag-end');
    const first = apply(emptyStepInputState(), noteOn(60), inputContext);
    const second = apply(first.state, noteOn(67), inputContext);
    const oneReleased = apply(second.state, noteOff(60), inputContext);
    const allReleased = apply(oneReleased.state, noteOff(67), inputContext);

    expect(oneReleased.commit).toBeNull();
    expect(expectEditGestureCommit(allReleased.commit).after.editHead).toBe(
      480,
    );
    expect(allReleased.state.held.size).toBe(0);
  });

  test('returns representative-coordinate mapping errors without committing', () => {
    const project = createDefaultProject();
    const unsupported = deepFreeze({
      ...project.space,
      tuning: {
        kind: 'generator-ratios' as const,
        originHz: project.space.tuning.originHz,
        generators: [
          { numerator: 3, denominator: 2 },
          { numerator: 5, denominator: 4 },
        ] as const,
      },
    });
    const inputContext = deepFreeze({
      ...context(project),
      space: unsupported,
    });
    const pressed = apply(emptyStepInputState(), noteOn(60), inputContext);
    const released = apply(pressed.state, noteOff(60), inputContext);

    expect(stepInputPreviews(pressed.state, inputContext)).toEqual([]);
    expect(released.commit).toBeNull();
    expect(released.error?.code).toBe('UnsupportedTuning');
  });

  test('does not modify frozen input event, context, state, or held map', () => {
    const inputContext = context();
    const initial = emptyStepInputState();
    const event = noteOn(60);
    const heldBefore = [...initial.held.entries()];
    const result = reduceStepInput(initial, event, inputContext);

    expect(Object.isFrozen(event)).toBe(true);
    expect(Object.isFrozen(inputContext)).toBe(true);
    expect([...initial.held.entries()]).toEqual(heldBefore);
    expect(initial.chord).toEqual([]);
    expect(result.state).not.toBe(initial);
  });
});
