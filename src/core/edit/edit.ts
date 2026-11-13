import {
  err,
  makeNote,
  makeOklchColor,
  MIDI_CHANNEL_MAX,
  ok,
  validateProject,
} from '../model';
import type {
  Note,
  NoteId,
  MeterPoint,
  Project,
  Result,
  ScalePoint,
  TempoPoint,
  Track,
  TrackId,
} from '../model';
import type { EditCommand, EditError, EditResult } from './types';

function error(
  code: EditError['code'],
  noteId: string,
  message: string,
): EditError {
  return Object.freeze({ code, noteId, message });
}

function trackError(message: string): EditError {
  return Object.freeze({ code: 'InvalidTrack', message });
}

function readNoteId(note: unknown): string {
  if (typeof note === 'object' && note !== null && 'id' in note) {
    const id = note.id;
    if (typeof id === 'string') return id;
  }
  return '';
}

function isCompoundCommand(value: unknown): boolean {
  return (
    typeof value === 'object' &&
    value !== null &&
    Reflect.get(value, 'type') === 'compound'
  );
}

function sameContent(left: Note, right: Note): boolean {
  return (
    left.trackId === right.trackId &&
    left.pitch.basisId === right.pitch.basisId &&
    left.pitch.coord.u === right.pitch.coord.u &&
    left.pitch.coord.v === right.pitch.coord.v &&
    left.start === right.start &&
    left.duration === right.duration &&
    left.velocity === right.velocity
  );
}

export function sameNote(left: Note, right: Note): boolean {
  return left.id === right.id && sameContent(left, right);
}

function unique(ids: readonly NoteId[]): readonly NoteId[] {
  return Object.freeze([...new Set(ids)]);
}

function validateNote(
  note: Note,
  project: Project,
):
  | Readonly<{ ok: true; note: Note }>
  | Readonly<{
      ok: false;
      error: EditError;
    }> {
  const result = makeNote(note, project);
  if (result.ok) return Object.freeze({ ok: true, note: result.value });
  return Object.freeze({
    ok: false,
    error: error('InvalidNote', readNoteId(note), result.error.message),
  });
}

function applyInsert(
  project: Project,
  notes: readonly Note[],
): Result<EditResult, EditError> {
  const seenIds = new Set<string>();
  const existingIds = new Set<string>(project.notes.map(({ id }) => id));
  const allNotes = [...project.notes];
  const affectedIds: NoteId[] = [];
  const inserted: Note[] = [];

  for (const note of notes) {
    const noteId = readNoteId(note);
    if (existingIds.has(noteId) || seenIds.has(noteId)) {
      return err(
        error(
          'DuplicateNoteId',
          noteId,
          'note ID は既存のノートと重複しています。',
        ),
      );
    }
    seenIds.add(noteId);

    const validated = validateNote(note, project);
    if (!validated.ok) return err(validated.error);

    const duplicate = allNotes.find((candidate) =>
      sameContent(candidate, validated.note),
    );
    if (duplicate !== undefined) {
      affectedIds.push(duplicate.id);
      continue;
    }

    inserted.push(validated.note);
    allNotes.push(validated.note);
    affectedIds.push(validated.note.id);
  }

  if (inserted.length === 0) {
    return ok({
      project,
      changed: false,
      affectedIds: unique(affectedIds),
    });
  }

  return ok({
    project: { ...project, notes: [...project.notes, ...inserted] },
    changed: true,
    affectedIds: unique(affectedIds),
  });
}

function applyDelete(
  project: Project,
  ids: readonly NoteId[],
): Result<EditResult, EditError> {
  const affectedIds = unique(ids);
  const existingIds = new Set(project.notes.map(({ id }) => id));
  const missingId = affectedIds.find((id) => !existingIds.has(id));
  if (missingId !== undefined) {
    return err(
      error('UnknownNote', missingId, '削除対象のノートがありません。'),
    );
  }
  if (affectedIds.length === 0) {
    return ok({ project, changed: false, affectedIds });
  }

  const deletedIds = new Set(affectedIds);
  return ok({
    project: {
      ...project,
      notes: project.notes.filter(({ id }) => !deletedIds.has(id)),
    },
    changed: true,
    affectedIds,
  });
}

function applyReplace(
  project: Project,
  notes: readonly Note[],
): Result<EditResult, EditError> {
  const existingById = new Map<string, Note>(
    project.notes.map((note) => [note.id, note]),
  );
  const replacements = new Map<string, Note>();
  const affectedIds: NoteId[] = [];

  for (const note of notes) {
    const noteId = readNoteId(note);
    if (replacements.has(noteId)) {
      return err(
        error(
          'DuplicateNoteId',
          noteId,
          '置換対象の note ID が重複しています。',
        ),
      );
    }
    if (!existingById.has(noteId)) {
      return err(
        error('UnknownNote', noteId, '置換対象のノートがありません。'),
      );
    }

    const validated = validateNote(note, project);
    if (!validated.ok) return err(validated.error);
    replacements.set(validated.note.id, validated.note);
    affectedIds.push(validated.note.id);
  }

  const changed = project.notes.some((current) => {
    const replacement = replacements.get(current.id);
    return replacement !== undefined && !sameNote(current, replacement);
  });
  if (!changed) {
    return ok({ project, changed: false, affectedIds: unique(affectedIds) });
  }

  return ok({
    project: {
      ...project,
      notes: project.notes.map(
        (current) => replacements.get(current.id) ?? current,
      ),
    },
    changed: true,
    affectedIds: unique(affectedIds),
  });
}

function sameTrack(left: Track, right: Track): boolean {
  return (
    left.id === right.id &&
    left.name === right.name &&
    left.midiChannel === right.midiChannel &&
    left.colorIndex === right.colorIndex &&
    ((left.color === null && right.color === null) ||
      (left.color !== null &&
        right.color !== null &&
        left.color.l === right.color.l &&
        left.color.c === right.color.c &&
        left.color.h === right.color.h &&
        left.color.alpha === right.color.alpha)) &&
    left.passthrough === right.passthrough
  );
}

function applyTracks(
  project: Project,
  tracks: readonly Track[],
  deletedIds: readonly TrackId[],
): Result<EditResult, EditError> {
  if (tracks.length === 0)
    return err(trackError('トラックを空にはできません。'));

  const originalIds = new Set(project.tracks.map(({ id }) => id));
  const nextIds = new Set<TrackId>();
  const deleted = new Set<TrackId>();
  const normalizedTracks: Track[] = [];
  for (const id of deletedIds) {
    if (!originalIds.has(id))
      return err(trackError('削除対象のトラックがありません。'));
    deleted.add(id);
  }
  for (const track of tracks) {
    if (typeof track !== 'object' || track === null)
      return err(trackError('トラックの内容が不正です。'));
    if (typeof track.id !== 'string' || track.id.length === 0)
      return err(trackError('トラック ID が不正です。'));
    if (nextIds.has(track.id))
      return err(trackError('トラック ID が重複しています。'));
    nextIds.add(track.id);
    if (
      typeof track.name !== 'string' ||
      !Number.isInteger(track.midiChannel) ||
      track.midiChannel < 0 ||
      track.midiChannel > MIDI_CHANNEL_MAX ||
      !Number.isSafeInteger(track.colorIndex) ||
      track.colorIndex < 0
    ) {
      return err(trackError('トラックの内容が不正です。'));
    }
    const color = track.color === null ? null : makeOklchColor(track.color);
    if (color !== null && !color.ok)
      return err(trackError('トラックの色が不正です。'));
    normalizedTracks.push({
      ...track,
      color: color === null ? null : color.value,
    });
    if (deleted.has(track.id))
      return err(trackError('削除対象のトラックが変更後にも存在します。'));
  }
  for (const track of project.tracks) {
    if (!nextIds.has(track.id) && !deleted.has(track.id))
      return err(trackError('既存のトラックが変更結果から抜けています。'));
  }

  const changed =
    tracks.length !== project.tracks.length ||
    normalizedTracks.some((track, index) => {
      const previous = project.tracks[index];
      return previous === undefined || !sameTrack(previous, track);
    });
  if (!changed)
    return ok({ project, changed: false, affectedIds: Object.freeze([]) });

  const removed = new Set(deletedIds);
  const ownedTracks = Object.freeze(
    normalizedTracks.map((track) =>
      Object.freeze({
        ...track,
        color: track.color === null ? null : Object.freeze({ ...track.color }),
      }),
    ),
  );
  return ok({
    project: {
      ...project,
      tracks: ownedTracks,
      notes:
        removed.size === 0
          ? project.notes
          : Object.freeze(
              project.notes.filter((note) => !removed.has(note.trackId)),
            ),
    },
    changed: true,
    affectedIds: Object.freeze([]),
  });
}

function sameTempoPoint(left: TempoPoint, right: TempoPoint): boolean {
  return (
    left.at === right.at &&
    left.microsecondsPerQuarter === right.microsecondsPerQuarter
  );
}

function sameMeterPoint(left: MeterPoint, right: MeterPoint): boolean {
  return (
    left.at === right.at &&
    left.numerator === right.numerator &&
    left.denominator === right.denominator
  );
}

function sameScalePoint(left: ScalePoint, right: ScalePoint): boolean {
  return (
    left.at === right.at &&
    left.scale.fifths === right.scale.fifths &&
    left.scale.mode === right.scale.mode
  );
}

function applyTimeMap(
  project: Project,
  nextProject: Project,
  sameMap: (left: Project, right: Project) => boolean,
  field: 'tempoMap' | 'meterMap' | 'scaleMap',
): Result<EditResult, EditError> {
  const validated = validateProject(nextProject);
  if (!validated.ok) {
    return err(
      Object.freeze({
        code: 'InvalidTimeMap',
        message: '変化点が不正です。',
      }),
    );
  }
  if (sameMap(project, validated.value)) {
    return ok({ project, changed: false, affectedIds: Object.freeze([]) });
  }
  return ok({
    project: { ...project, [field]: validated.value[field] },
    changed: true,
    affectedIds: Object.freeze([]),
  });
}

function applyTempoMap(
  project: Project,
  tempoMap: readonly TempoPoint[],
): Result<EditResult, EditError> {
  return applyTimeMap(
    project,
    { ...project, tempoMap },
    (left, right) =>
      left.tempoMap.length === right.tempoMap.length &&
      left.tempoMap.every((point, index) => {
        const candidate = right.tempoMap[index];
        return candidate !== undefined && sameTempoPoint(point, candidate);
      }),
    'tempoMap',
  );
}

function applyMeterMap(
  project: Project,
  meterMap: readonly MeterPoint[],
): Result<EditResult, EditError> {
  return applyTimeMap(
    project,
    { ...project, meterMap },
    (left, right) =>
      left.meterMap.length === right.meterMap.length &&
      left.meterMap.every((point, index) => {
        const candidate = right.meterMap[index];
        return candidate !== undefined && sameMeterPoint(point, candidate);
      }),
    'meterMap',
  );
}

function applyScaleMap(
  project: Project,
  scaleMap: readonly ScalePoint[],
): Result<EditResult, EditError> {
  return applyTimeMap(
    project,
    { ...project, scaleMap },
    (left, right) =>
      left.scaleMap.length === right.scaleMap.length &&
      left.scaleMap.every((point, index) => {
        const candidate = right.scaleMap[index];
        return candidate !== undefined && sameScalePoint(point, candidate);
      }),
    'scaleMap',
  );
}

export function applyEdit(
  project: Project,
  command: EditCommand,
): Result<EditResult, EditError> {
  if (command.type === 'compound') {
    let current = project;
    let changed = false;
    const affectedIds: NoteId[] = [];
    for (const child of command.commands) {
      if (isCompoundCommand(child))
        return err(
          Object.freeze({
            code: 'NestedCompound',
            message: 'compound コマンドは入れ子にできません。',
          }),
        );
      const result = applyEdit(current, child);
      if (!result.ok) return result;
      current = result.value.project;
      changed ||= result.value.changed;
      affectedIds.push(...result.value.affectedIds);
    }
    return ok({
      project: current,
      changed,
      affectedIds: unique(affectedIds),
    });
  }
  switch (command.type) {
    case 'insert-notes':
      return applyInsert(project, command.notes);
    case 'delete-notes':
      return applyDelete(project, command.ids);
    case 'replace-notes':
      return applyReplace(project, command.notes);
    case 'set-tracks':
      return applyTracks(project, command.tracks, command.deletedIds);
    case 'set-tempo-map':
      return applyTempoMap(project, command.tempoMap);
    case 'set-meter-map':
      return applyMeterMap(project, command.meterMap);
    case 'set-scale-map':
      return applyScaleMap(project, command.scaleMap);
  }
}
