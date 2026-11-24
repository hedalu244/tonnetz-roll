import {
  err,
  isSafeNoteEnd,
  makeDuration,
  makeTick,
  makeVelocity,
  ok,
} from './values';
import type {
  Note,
  NoteError,
  NoteErrorCode,
  NoteId,
  NoteInput,
  Project,
  Result,
  TrackId,
} from './types';
import { isRecord } from './validation/shared';

function noteError(code: NoteErrorCode, message: string): NoteError {
  return Object.freeze({ code, message });
}

export function makeNote(
  input: NoteInput,
  project: Project,
): Result<Note, NoteError> {
  if (!isRecord(input)) {
    return err(
      noteError(
        'invalid-note-id',
        'note input はオブジェクトである必要があります。',
      ),
    );
  }

  const id = input.id;
  if (typeof id !== 'string') {
    return err(
      noteError('invalid-note-id', 'note ID は文字列である必要があります。'),
    );
  }
  if (id.length === 0) {
    return err(noteError('empty-note-id', 'note ID は空にできません。'));
  }
  const trackId = input.trackId;
  if (typeof trackId !== 'string') {
    return err(
      noteError('invalid-track-id', 'track ID は文字列である必要があります。'),
    );
  }
  if (trackId.length === 0) {
    return err(noteError('empty-track-id', 'track ID は空にできません。'));
  }
  if (!project.tracks.some((track) => track.id === trackId)) {
    return err(noteError('track-not-found', '参照先の track がありません。'));
  }

  const pitch = input.pitch;
  if (!isRecord(pitch)) {
    return err(
      noteError(
        'invalid-coordinate',
        'pitch はオブジェクトである必要があります。',
      ),
    );
  }
  if (
    Object.keys(pitch).length !== 2 ||
    !Object.hasOwn(pitch, 'two') ||
    !Object.hasOwn(pitch, 'three') ||
    !Number.isSafeInteger(pitch.two) ||
    !Number.isSafeInteger(pitch.three)
  ) {
    return err(
      noteError(
        'invalid-coordinate',
        '2 と 3 の指数は安全な整数である必要があります。',
      ),
    );
  }

  const checkedStart =
    typeof input.start === 'number' ? makeTick(input.start) : null;
  if (checkedStart === null || !checkedStart.ok) {
    return err(
      noteError(
        'invalid-start',
        'start は非負の安全な整数である必要があります。',
      ),
    );
  }
  const checkedDuration =
    typeof input.duration === 'number' ? makeDuration(input.duration) : null;
  if (checkedDuration === null || !checkedDuration.ok) {
    return err(
      noteError(
        'invalid-duration',
        'duration は正の安全な整数である必要があります。',
      ),
    );
  }
  if (!isSafeNoteEnd(checkedStart.value, checkedDuration.value)) {
    return err(
      noteError(
        'unsafe-note-end',
        'start + duration は安全な整数である必要があります。',
      ),
    );
  }
  const checkedVelocity =
    typeof input.velocity === 'number' ? makeVelocity(input.velocity) : null;
  if (checkedVelocity === null || !checkedVelocity.ok) {
    return err(
      noteError(
        'invalid-velocity',
        'velocity は 1..127 の整数である必要があります。',
      ),
    );
  }

  return ok({
    id: id as NoteId,
    trackId: trackId as TrackId,
    pitch: { two: pitch.two as number, three: pitch.three as number },
    start: checkedStart.value,
    duration: checkedDuration.value,
    velocity: checkedVelocity.value,
  });
}
