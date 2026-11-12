import { resolvePitch } from '../../core/pitch';
import type {
  MusicalSpace,
  Note,
  NoteId,
  Project,
  Result,
  TrackId,
} from '../../core/model';
import { err, makeDuration, ok } from '../../core/model';
import type { PointerEditingPreferences } from '../config';

export type NoteOverlapPolicy = PointerEditingPreferences['overlap'];

export type NoteOverlapInput = Readonly<{
  before: Project;
  candidate: Project;
  changedIds: readonly NoteId[];
  primaryIds: readonly NoteId[];
  policy: NoteOverlapPolicy;
}>;

export type NoteOverlapPlan =
  | Readonly<{ kind: 'none' }>
  | Readonly<{ kind: 'truncate'; truncated: readonly Note[] }>
  | Readonly<{ kind: 'replace'; deletedIds: readonly NoteId[] }>;

export type NoteOverlapError = Readonly<{
  code: 'InvalidOverlapInput' | 'UnsupportedPitchSpace';
  message: string;
}>;

type ResolvedNote = Readonly<{
  note: Note;
  step: number;
  end: number;
}>;

type NoteGroup = {
  notes: ResolvedNote[];
  triggers: ResolvedNote[];
};

function overlapError(
  code: NoteOverlapError['code'],
  message: string,
): NoteOverlapError {
  return Object.freeze({ code, message });
}

function invalidInput(): NoteOverlapError {
  return overlapError('InvalidOverlapInput', '重なり補正の入力が不正です。');
}

function emptyPlan(): Result<NoteOverlapPlan, NoteOverlapError> {
  return ok(Object.freeze({ kind: 'none' }));
}

function sameRatio(
  left: Readonly<{ numerator: number; denominator: number }>,
  right: Readonly<{ numerator: number; denominator: number }>,
): boolean {
  return (
    left.numerator === right.numerator && left.denominator === right.denominator
  );
}

function sameTuning(
  left: MusicalSpace['tuning'],
  right: MusicalSpace['tuning'],
): boolean {
  if (left.kind !== right.kind || left.originHz !== right.originHz)
    return false;
  if (left.kind === 'equal-step' && right.kind === 'equal-step') {
    return (
      left.stepsPerPeriod === right.stepsPerPeriod &&
      left.generatorSteps[0] === right.generatorSteps[0] &&
      left.generatorSteps[1] === right.generatorSteps[1] &&
      sameRatio(left.periodRatio, right.periodRatio)
    );
  }
  if (left.kind === 'generator-ratios' && right.kind === 'generator-ratios') {
    return (
      sameRatio(left.generators[0], right.generators[0]) &&
      sameRatio(left.generators[1], right.generators[1])
    );
  }
  return false;
}

function sameMusicalSpace(left: MusicalSpace, right: MusicalSpace): boolean {
  return (
    left.basis.id === right.basis.id && sameTuning(left.tuning, right.tuning)
  );
}

function notePitchChanged(left: Note, right: Note): boolean {
  return (
    left.pitch.basisId !== right.pitch.basisId ||
    left.pitch.coord.u !== right.pitch.coord.u ||
    left.pitch.coord.v !== right.pitch.coord.v
  );
}

function resolveNote(
  project: Project,
  note: Note,
): Result<ResolvedNote, NoteOverlapError> {
  const pitch = resolvePitch(project.space, note.pitch);
  const end = note.start + note.duration;
  if (
    !pitch.ok ||
    pitch.value.stepFromOrigin === null ||
    !Number.isSafeInteger(end)
  ) {
    return err(invalidInput());
  }
  return ok(Object.freeze({ note, step: pitch.value.stepFromOrigin, end }));
}

function groupsWithTriggers(
  groups: ReadonlyMap<TrackId, ReadonlyMap<number, NoteGroup>>,
): readonly NoteGroup[] {
  const result: NoteGroup[] = [];
  for (const pitchGroups of groups.values()) {
    for (const group of pitchGroups.values()) {
      if (group.triggers.length > 0) result.push(group);
    }
  }
  return result;
}

function sortedStarts(notes: readonly ResolvedNote[]): readonly number[] {
  return Object.freeze(
    [...new Set(notes.map(({ note }) => note.start))].sort(
      (left, right) => left - right,
    ),
  );
}

function firstStartAfter(
  starts: readonly number[],
  start: number,
): number | null {
  let low = 0;
  let high = starts.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    const candidate = starts[middle];
    if (candidate !== undefined && candidate <= start) low = middle + 1;
    else high = middle;
  }
  return starts[low] ?? null;
}

function hasTriggerOverlap(
  candidate: ResolvedNote,
  triggersByStart: readonly ResolvedNote[],
  prefixMaximumEnd: readonly number[],
): boolean {
  let low = 0;
  let high = triggersByStart.length;
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2);
    const trigger = triggersByStart[middle];
    if (trigger !== undefined && trigger.note.start < candidate.end)
      low = middle + 1;
    else high = middle;
  }
  return (
    low > 0 && (prefixMaximumEnd[low - 1] ?? -Infinity) > candidate.note.start
  );
}

export function planNoteOverlap(
  input: NoteOverlapInput,
): Result<NoteOverlapPlan, NoteOverlapError> {
  if (!sameMusicalSpace(input.before.space, input.candidate.space))
    return err(invalidInput());

  const candidateById = new Map(
    input.candidate.notes.map((note) => [note.id, note]),
  );
  const primaryIds = new Set(input.primaryIds);
  if (input.primaryIds.some((id) => !candidateById.has(id)))
    return err(invalidInput());

  for (const id of input.changedIds) {
    if (candidateById.has(id) && !primaryIds.has(id))
      return err(invalidInput());
  }

  if (
    input.policy !== 'preserve' &&
    input.policy !== 'truncate-earlier' &&
    input.policy !== 'replace-existing'
  ) {
    return err(invalidInput());
  }
  if (input.policy === 'preserve') return emptyPlan();
  if (input.before.space.tuning.kind !== 'equal-step') {
    return err(
      overlapError(
        'UnsupportedPitchSpace',
        '重なり補正には離散ステップのある音律が必要です。',
      ),
    );
  }

  const beforeById = new Map(input.before.notes.map((note) => [note.id, note]));
  const changedNoteIds = new Set<NoteId>();
  for (const id of input.changedIds) {
    const candidateNote = candidateById.get(id);
    if (candidateNote === undefined) continue;
    const beforeNote = beforeById.get(id);
    if (
      beforeNote === undefined ||
      beforeNote.trackId !== candidateNote.trackId ||
      notePitchChanged(beforeNote, candidateNote) ||
      beforeNote.start !== candidateNote.start ||
      beforeNote.duration !== candidateNote.duration
    ) {
      changedNoteIds.add(id);
    }
  }
  if (changedNoteIds.size === 0) return emptyPlan();

  const triggerById = new Map<NoteId, ResolvedNote>();
  const relatedTrackIds = new Set<TrackId>();
  for (const id of changedNoteIds) {
    const note = candidateById.get(id);
    if (note === undefined) continue;
    const resolved = resolveNote(input.candidate, note);
    if (!resolved.ok) return resolved;
    triggerById.set(id, resolved.value);
    relatedTrackIds.add(note.trackId);
  }

  const groupsByTrack = new Map<TrackId, Map<number, NoteGroup>>();
  for (const note of input.candidate.notes) {
    if (!relatedTrackIds.has(note.trackId)) continue;
    let resolved = triggerById.get(note.id);
    if (resolved === undefined) {
      const result = resolveNote(input.candidate, note);
      if (!result.ok) return result;
      resolved = result.value;
    }
    let pitchGroups = groupsByTrack.get(note.trackId);
    if (pitchGroups === undefined) {
      pitchGroups = new Map();
      groupsByTrack.set(note.trackId, pitchGroups);
    }
    let group = pitchGroups.get(resolved.step);
    if (group === undefined) {
      group = { notes: [], triggers: [] };
      pitchGroups.set(resolved.step, group);
    }
    group.notes.push(resolved);
    if (changedNoteIds.has(note.id)) group.triggers.push(resolved);
  }
  const groups = groupsWithTriggers(groupsByTrack);

  if (input.policy === 'truncate-earlier') {
    const endByNoteId = new Map<NoteId, number>();
    for (const group of groups) {
      const everyStart = sortedStarts(group.notes);
      const triggerStarts = sortedStarts(group.triggers);
      for (const note of group.notes) {
        const cutoff = firstStartAfter(
          changedNoteIds.has(note.note.id) ? everyStart : triggerStarts,
          note.note.start,
        );
        if (cutoff !== null && cutoff < note.end)
          endByNoteId.set(note.note.id, cutoff);
      }
    }

    const truncated: Note[] = [];
    for (const note of input.candidate.notes) {
      const newEnd = endByNoteId.get(note.id);
      if (newEnd === undefined || newEnd >= note.start + note.duration)
        continue;
      const duration = makeDuration(newEnd - note.start);
      if (!duration.ok) return err(invalidInput());
      truncated.push(Object.freeze({ ...note, duration: duration.value }));
    }
    return truncated.length === 0
      ? emptyPlan()
      : ok(
          Object.freeze({
            kind: 'truncate',
            truncated: Object.freeze(truncated),
          }),
        );
  }

  const deletedIdSet = new Set<NoteId>();
  for (const group of groups) {
    const triggersByStart = [...group.triggers].sort(
      (left, right) => left.note.start - right.note.start,
    );
    const prefixMaximumEnd: number[] = [];
    for (let index = 0; index < triggersByStart.length; index += 1) {
      const previousMaximum = prefixMaximumEnd[index - 1] ?? -Infinity;
      const trigger = triggersByStart[index];
      if (trigger !== undefined)
        prefixMaximumEnd.push(Math.max(previousMaximum, trigger.end));
    }
    for (const candidateNote of group.notes) {
      if (
        !primaryIds.has(candidateNote.note.id) &&
        hasTriggerOverlap(candidateNote, triggersByStart, prefixMaximumEnd)
      ) {
        deletedIdSet.add(candidateNote.note.id);
      }
    }
  }
  const deletedIds = input.candidate.notes
    .filter(({ id }) => deletedIdSet.has(id))
    .map(({ id }) => id);
  return deletedIds.length === 0
    ? emptyPlan()
    : ok(
        Object.freeze({
          kind: 'replace',
          deletedIds: Object.freeze(deletedIds),
        }),
      );
}
