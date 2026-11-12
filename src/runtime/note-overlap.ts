import { commitEdit } from '../application/editor';
import type { EditSessionPatch, EditorState } from '../application/editor';
import {
  gestureHiddenNoteIds,
  gestureNoteCommit,
  gesturePreviews,
  planNoteOverlap,
} from '../application/interaction';
import type {
  GestureState,
  NoteOverlapPlan,
  NoteOverlapPolicy,
} from '../application/interaction';
import { applyEdit } from '../core/edit';
import type { EditCommand, EditError } from '../core/edit';
import type { Note, NoteId, Project, Result } from '../core/model';
import { err, ok } from '../core/model';
import type { NoteOverlapError } from '../application/interaction';
import type { NotePreview } from '../application/scene';

type NoteOverlapPreparation = Readonly<{
  candidate: Project;
  primaryIds: readonly NoteId[];
  plan: NoteOverlapPlan;
}>;

type NoteOverlapPreparationError = EditError | NoteOverlapError;

type NoteOverlapCommitResult =
  | Readonly<{ ok: true; value: EditorState; notice?: string }>
  | Readonly<{ ok: false; error: NoteOverlapPreparationError }>;

type NoteOverlapGesturePreview = Readonly<{
  previews: readonly NotePreview[];
  hiddenNoteIds: readonly NoteId[];
}>;

function emptyPlan(): NoteOverlapPlan {
  return Object.freeze({ kind: 'none' });
}

function prepareNoteOverlap(
  project: Project,
  command: EditCommand,
  policy: NoteOverlapPolicy,
): Result<NoteOverlapPreparation, NoteOverlapPreparationError> {
  const applied = applyEdit(project, command);
  if (!applied.ok) return applied;
  const noteIds = new Set(applied.value.project.notes.map(({ id }) => id));
  const primaryIds = Object.freeze(
    applied.value.affectedIds.filter((id) => noteIds.has(id)),
  );
  if (!applied.value.changed || primaryIds.length === 0)
    return ok(
      Object.freeze({
        candidate: applied.value.project,
        primaryIds,
        plan: emptyPlan(),
      }),
    );

  const planned = planNoteOverlap({
    before: project,
    candidate: applied.value.project,
    changedIds: primaryIds,
    primaryIds,
    policy,
  });
  if (!planned.ok) return planned;
  return ok(
    Object.freeze({
      candidate: applied.value.project,
      primaryIds,
      plan: planned.value,
    }),
  );
}

function flatten(command: EditCommand): readonly EditCommand[] {
  if (command.type !== 'compound') return Object.freeze([command]);
  return Object.freeze(command.commands.flatMap((item) => flatten(item)));
}

function selectedAfterOverlap(
  state: EditorState,
  after: EditSessionPatch,
  primaryIds: readonly NoteId[],
  deletedIds: readonly NoteId[],
): EditSessionPatch {
  if (after.selection === undefined) return after;
  const deleted = new Set(deletedIds);
  let selection: readonly NoteId[];
  if (after.selection === 'affected') {
    selection = primaryIds;
  } else if (after.selection === 'add-affected') {
    const selected = state.session.selection.filter((id) => !deleted.has(id));
    for (const id of primaryIds) {
      if (!selected.includes(id)) selected.push(id);
    }
    selection = Object.freeze(selected);
  } else {
    selection = Object.freeze(after.selection.filter((id) => !deleted.has(id)));
  }
  return Object.freeze({ ...after, selection });
}

function commitPrimary(
  state: EditorState,
  command: EditCommand,
  after: EditSessionPatch,
): NoteOverlapCommitResult {
  const result = commitEdit(state, command, after);
  return result.ok ? result : err(result.error);
}

export function commitEditWithOverlap(
  state: EditorState,
  command: EditCommand,
  after: EditSessionPatch,
  policy: NoteOverlapPolicy,
): NoteOverlapCommitResult {
  if (policy === 'preserve') return commitPrimary(state, command, after);

  const prepared = prepareNoteOverlap(state.project, command, policy);
  if (!prepared.ok) {
    if (prepared.error.code === 'UnsupportedPitchSpace') {
      const committed = commitPrimary(state, command, after);
      if (!committed.ok) return committed;
      return Object.freeze({
        ...committed,
        notice: prepared.error.message,
      });
    }
    return err(prepared.error);
  }

  const { plan, primaryIds } = prepared.value;
  if (plan.kind === 'none') return commitPrimary(state, command, after);

  const commands = [...flatten(command)];
  if (plan.kind === 'truncate')
    commands.push(
      Object.freeze({ type: 'replace-notes', notes: plan.truncated }),
    );
  if (plan.kind === 'replace')
    commands.push(
      Object.freeze({ type: 'delete-notes', ids: plan.deletedIds }),
    );
  const compound: EditCommand = Object.freeze({
    type: 'compound',
    commands: Object.freeze(commands),
  });
  const deletedIds = plan.kind === 'replace' ? plan.deletedIds : [];
  const patchedAfter = selectedAfterOverlap(
    state,
    after,
    primaryIds,
    deletedIds,
  );
  return commitPrimary(state, compound, patchedAfter);
}

function overlapPreviewNotes(
  preparation: NoteOverlapPreparation,
): ReadonlyMap<NoteId, Note> {
  const notes = new Map(
    preparation.candidate.notes.map((note) => [note.id, note]),
  );
  if (preparation.plan.kind === 'truncate') {
    for (const note of preparation.plan.truncated) notes.set(note.id, note);
  } else if (preparation.plan.kind === 'replace') {
    for (const id of preparation.plan.deletedIds) notes.delete(id);
  }
  return notes;
}

export function gestureOverlapPreviews(
  project: Project,
  gesture: GestureState,
  policy: NoteOverlapPolicy | null,
): NoteOverlapGesturePreview {
  let previews = gesturePreviews(gesture);
  const hiddenNoteIds = [...gestureHiddenNoteIds(gesture)];
  const result = (): NoteOverlapGesturePreview =>
    Object.freeze({
      previews,
      hiddenNoteIds: Object.freeze([...new Set(hiddenNoteIds)]),
    });
  if (
    policy === null ||
    policy === 'preserve' ||
    gesture.status !== 'active' ||
    (gesture.kind !== 'input' && gesture.kind !== 'note-edit')
  )
    return result();

  const mainCommit = gestureNoteCommit(gesture);
  if (mainCommit === null || mainCommit.command === null) return result();

  const preparation = prepareNoteOverlap(project, mainCommit.command, policy);
  if (!preparation.ok || preparation.value.plan.kind === 'none')
    return result();

  const adjusted = overlapPreviewNotes(preparation.value);
  const primary = new Map(
    preparation.value.primaryIds.flatMap((id) => {
      const note = adjusted.get(id);
      return note === undefined ? [] : [[id, note] as const];
    }),
  );
  previews = gesturePreviews(gesture, primary);
  const primaryIds = new Set(preparation.value.primaryIds);
  if (preparation.value.plan.kind === 'truncate') {
    for (const note of preparation.value.plan.truncated) {
      if (primaryIds.has(note.id)) continue;
      hiddenNoteIds.push(note.id);
      previews = Object.freeze([
        ...previews,
        Object.freeze({
          trackId: note.trackId,
          pitch: note.pitch,
          direction: 'forward' as const,
          start: note.start,
          duration: note.duration,
          velocity: note.velocity,
          sourcePoint: null,
        }),
      ]);
    }
  } else if (preparation.value.plan.kind === 'replace') {
    hiddenNoteIds.push(...preparation.value.plan.deletedIds);
  }
  return result();
}
