import {
  VELOCITY_MIN,
  isSafeNoteEnd,
  makeDuration,
  makeTick,
  makeVelocity,
} from '../values';
import type {
  Note,
  NoteId,
  Tick,
  TickDuration,
  TrackId,
  ValidationIssue,
  Velocity,
} from '../types';
import {
  addIssue,
  readArray,
  readRecord,
  readSafeInteger,
  readString,
} from './shared';

export function readNotes(
  value: unknown,
  issues: ValidationIssue[],
  trackIds: ReadonlySet<string>,
): readonly Note[] {
  const notes = readArray(
    value,
    'notes',
    'invalid-notes',
    'notes は配列である必要があります。',
    issues,
  );
  const seenIds = new Set<string>();

  return Array.from(notes, (rawNote, index) =>
    readNote(rawNote, `notes[${index}]`, issues, trackIds, (id, path) => {
      if (id.length === 0) return;
      if (seenIds.has(id)) {
        addIssue(
          issues,
          `${path}.id`,
          'duplicate-note-id',
          'note ID が重複しています。',
        );
      }
      seenIds.add(id);
    }),
  );
}

function readNote(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
  trackIds: ReadonlySet<string>,
  registerId: (id: string, path: string) => void,
): Note {
  const record = readRecord(
    value,
    path,
    'invalid-note',
    'note はオブジェクトである必要があります。',
    issues,
  );
  const id = readString(
    record.id,
    `${path}.id`,
    'invalid-note-id',
    'empty-note-id',
    'note ID',
    issues,
  );
  registerId(id, path);

  const trackIdValue = record.trackId;
  let trackId = '';
  if (typeof trackIdValue !== 'string') {
    addIssue(
      issues,
      `${path}.trackId`,
      'invalid-note-track-id',
      'note trackId は文字列である必要があります。',
    );
  } else if (trackIdValue.length === 0) {
    addIssue(
      issues,
      `${path}.trackId`,
      'empty-note-track-id',
      'note trackId は空にできません。',
    );
  } else {
    trackId = trackIdValue;
    if (!trackIds.has(trackIdValue)) {
      addIssue(
        issues,
        `${path}.trackId`,
        'unknown-track-id',
        '参照先の track がありません。',
      );
    }
  }

  const pitchRecord = readRecord(
    record.pitch,
    `${path}.pitch`,
    'invalid-pitch',
    'pitch はオブジェクトである必要があります。',
    issues,
  );
  if (
    Object.keys(pitchRecord).length !== 2 ||
    !Object.hasOwn(pitchRecord, 'two') ||
    !Object.hasOwn(pitchRecord, 'three')
  ) {
    addIssue(
      issues,
      `${path}.pitch`,
      'invalid-pitch',
      'pitch には two と three だけを指定できます。',
    );
  }
  const two = readSafeInteger(
    pitchRecord.two,
    `${path}.pitch.two`,
    'invalid-coordinate',
    '2 の指数',
    issues,
  );
  const three = readSafeInteger(
    pitchRecord.three,
    `${path}.pitch.three`,
    'invalid-coordinate',
    '3 の指数',
    issues,
  );

  const startValue = record.start;
  const checkedStart =
    typeof startValue === 'number' ? makeTick(startValue) : null;
  if (checkedStart === null || !checkedStart.ok) {
    addIssue(
      issues,
      `${path}.start`,
      'invalid-start',
      'start は非負の安全な整数である必要があります。',
    );
  }
  const durationValue = record.duration;
  const checkedDuration =
    typeof durationValue === 'number' ? makeDuration(durationValue) : null;
  if (checkedDuration === null || !checkedDuration.ok) {
    addIssue(
      issues,
      `${path}.duration`,
      'invalid-duration',
      'duration は正の安全な整数である必要があります。',
    );
  }
  if (
    checkedStart?.ok &&
    checkedDuration?.ok &&
    !isSafeNoteEnd(checkedStart.value, checkedDuration.value)
  ) {
    addIssue(
      issues,
      `${path}.duration`,
      'unsafe-note-end',
      'start + duration は安全な整数である必要があります。',
    );
  }
  const velocityValue = record.velocity;
  const checkedVelocity =
    typeof velocityValue === 'number' ? makeVelocity(velocityValue) : null;
  if (checkedVelocity === null || !checkedVelocity.ok) {
    addIssue(
      issues,
      `${path}.velocity`,
      'invalid-velocity',
      'velocity は 1..127 の整数である必要があります。',
    );
  }

  return {
    id: id as NoteId,
    trackId: trackId as TrackId,
    pitch: { two, three },
    start: checkedStart?.ok ? checkedStart.value : (0 as Tick),
    duration: checkedDuration?.ok ? checkedDuration.value : (1 as TickDuration),
    velocity: checkedVelocity?.ok
      ? checkedVelocity.value
      : (VELOCITY_MIN as Velocity),
  };
}
