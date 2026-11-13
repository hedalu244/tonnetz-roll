import {
  err,
  isSafeNoteEnd,
  makeDuration,
  makeTick,
  makeVelocity,
  ok,
} from './values';
import type {
  BasisId,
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
        'invalid-basis-id',
        'pitch はオブジェクトである必要があります。',
      ),
    );
  }
  const basisId = pitch.basisId;
  if (typeof basisId !== 'string') {
    return err(
      noteError('invalid-basis-id', 'basis ID は文字列である必要があります。'),
    );
  }
  if (basisId.length === 0) {
    return err(noteError('empty-basis-id', 'basis ID は空にできません。'));
  }
  if (basisId !== project.space.basis.id) {
    return err(
      noteError('basis-mismatch', 'pitch basis ID が Project と一致しません。'),
    );
  }
  const coord = pitch.coord;
  if (
    !isRecord(coord) ||
    !Number.isSafeInteger(coord.u) ||
    !Number.isSafeInteger(coord.v)
  ) {
    return err(
      noteError('invalid-coordinate', '座標は安全な整数である必要があります。'),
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
    pitch: {
      basisId: basisId as BasisId,
      coord: { u: coord.u as number, v: coord.v as number },
    },
    start: checkedStart.value,
    duration: checkedDuration.value,
    velocity: checkedVelocity.value,
  });
}
