import {
  VELOCITY_MIN,
  isSafeNoteEnd,
  makeDuration,
  makeTick,
  makeVelocity,
} from '../values';
import type {
  BasisId,
  LatticeCoord,
  LatticePitch,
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
  projectBasisId: string | undefined,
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
    readNote(
      rawNote,
      `notes[${index}]`,
      issues,
      trackIds,
      projectBasisId,
      (id, path) => {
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
      },
    ),
  );
}

function readNote(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
  trackIds: ReadonlySet<string>,
  projectBasisId: string | undefined,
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
  const basisIdValue = pitchRecord.basisId;
  let basisId = '';
  if (typeof basisIdValue !== 'string') {
    addIssue(
      issues,
      `${path}.pitch.basisId`,
      'invalid-pitch-basis-id',
      'pitch basisId は文字列である必要があります。',
    );
  } else if (basisIdValue.length === 0) {
    addIssue(
      issues,
      `${path}.pitch.basisId`,
      'empty-basis-id',
      'pitch basisId は空にできません。',
    );
  } else {
    basisId = basisIdValue;
    if (projectBasisId !== undefined && basisIdValue !== projectBasisId) {
      addIssue(
        issues,
        `${path}.pitch.basisId`,
        'basis-mismatch',
        'note basisId が space の basis ID と一致しません。',
      );
    }
  }
  const coordRecord = readRecord(
    pitchRecord.coord,
    `${path}.pitch.coord`,
    'invalid-coordinate',
    'coord はオブジェクトである必要があります。',
    issues,
  );
  const u = readSafeInteger(
    coordRecord.u,
    `${path}.pitch.coord.u`,
    'invalid-coordinate',
    '座標 u',
    issues,
  );
  const v = readSafeInteger(
    coordRecord.v,
    `${path}.pitch.coord.v`,
    'invalid-coordinate',
    '座標 v',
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
    pitch: {
      basisId: basisId as BasisId,
      coord: { u, v } satisfies LatticeCoord,
    } satisfies LatticePitch,
    start: checkedStart?.ok ? checkedStart.value : (0 as Tick),
    duration: checkedDuration?.ok ? checkedDuration.value : (1 as TickDuration),
    velocity: checkedVelocity?.ok
      ? checkedVelocity.value
      : (VELOCITY_MIN as Velocity),
  };
}
