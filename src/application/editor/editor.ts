import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import { applyEdit } from '../../core/edit';
import type { EditCommand, EditError } from '../../core/edit';
import type { NoteId, Project, Tick } from '../../core/model';
import { editableSelection, validEditTrackId } from './tracks';
import type { EditorSession } from './session';
import type { TimelinePointRef } from './session';
import { existingTimelinePoints, sameTimelinePoints } from './timeline-points';

export type {
  EditorSession,
  EditorViewport,
  HeadAfterInsert,
  LoopRange,
  TimelinePointRef,
} from './session';
export type SceneSize = Readonly<{ width: number; height: number }>;

export type EditSessionPatch = Readonly<{
  selection?: 'affected' | 'add-affected' | readonly NoteId[];
  timelineSelection?: readonly TimelinePointRef[];
  editHead?: Tick;
  editTrackId?: EditorSession['editTrackId'];
}>;

type EditHistoryEntry = Readonly<{
  beforeProject: Project;
  afterProject: Project;
  beforeSelection: readonly NoteId[];
  afterSelection: readonly NoteId[];
  beforeTimelineSelection: readonly TimelinePointRef[];
  afterTimelineSelection: readonly TimelinePointRef[];
  beforeEditHead: Tick;
  afterEditHead: Tick;
}>;

type EditHistory = Readonly<{
  past: readonly EditHistoryEntry[];
  future: readonly EditHistoryEntry[];
}>;

export type EditorState = Readonly<{
  project: Project;
  session: EditorSession;
  history: EditHistory;
}>;

export type HistoryError = Readonly<{
  code: 'InvalidHistoryCheckpoint';
  message: string;
}>;

function createHistory(
  past: readonly EditHistoryEntry[] = [],
  future: readonly EditHistoryEntry[] = [],
): EditHistory {
  return Object.freeze({
    past: Object.freeze([...past]),
    future: Object.freeze([...future]),
  });
}

function createSession(session: EditorSession): EditorSession {
  return Object.freeze({
    ...session,
    selection: Object.freeze([...session.selection]),
    timelineSelection: Object.freeze(
      session.timelineSelection.map((reference) =>
        Object.freeze({ ...reference }),
      ),
    ),
    trackViews: Object.freeze(
      Object.fromEntries(
        Object.entries(session.trackViews).map(([id, view]) => [
          id,
          Object.freeze({ ...view }),
        ]),
      ),
    ),
    grid: Object.freeze({ ...session.grid }),
    loop: session.loop === null ? null : Object.freeze({ ...session.loop }),
    viewport: Object.freeze({ ...session.viewport }),
  });
}

function createState(
  project: Project,
  session: EditorSession,
  history: EditHistory,
): EditorState {
  return Object.freeze({
    project,
    session: createSession({
      ...session,
      editTrackId: validEditTrackId(project, session.editTrackId),
    }),
    history,
  });
}

export function sameOrderedIds(
  left: readonly NoteId[],
  right: readonly NoteId[],
): boolean {
  return (
    left.length === right.length &&
    left.every((id, index) => id === right[index])
  );
}

function sameSelection(
  left: readonly NoteId[],
  right: readonly NoteId[],
): boolean {
  return sameOrderedIds(left, right);
}

function hasNote(project: Project, id: NoteId): boolean {
  return project.notes.some((note) => note.id === id);
}

export function createEditorState(
  project: Project,
  session: EditorSession,
): EditorState {
  return createState(project, session, createHistory());
}

export function commitEdit(
  state: EditorState,
  command: EditCommand,
  after: EditSessionPatch,
):
  | Readonly<{ ok: true; value: EditorState }>
  | Readonly<{
      ok: false;
      error: EditError;
    }> {
  const result = applyEdit(state.project, command);
  if (!result.ok) return result;

  let selection: readonly NoteId[];
  if (after.selection === 'affected') {
    selection = result.value.affectedIds;
  } else if (after.selection === 'add-affected') {
    const selected = state.session.selection.filter((id) =>
      hasNote(result.value.project, id),
    );
    for (const id of result.value.affectedIds) {
      if (!selected.includes(id)) selected.push(id);
    }
    selection = Object.freeze(selected);
  } else if (after.selection !== undefined) {
    selection = after.selection;
  } else {
    selection = state.session.selection.filter((id) =>
      hasNote(result.value.project, id),
    );
  }
  const editHead = after.editHead ?? state.session.editHead;
  const editTrackId = validEditTrackId(
    result.value.project,
    after.editTrackId ?? state.session.editTrackId,
  );
  const requestedTimelineSelection =
    after.timelineSelection ??
    (after.selection === 'affected'
      ? Object.freeze([])
      : state.session.timelineSelection);
  const timelineSelection = existingTimelinePoints(
    requestedTimelineSelection,
    result.value.project,
  );
  const sessionChanged =
    !sameSelection(selection, state.session.selection) ||
    !sameTimelinePoints(timelineSelection, state.session.timelineSelection) ||
    editHead !== state.session.editHead ||
    editTrackId !== state.session.editTrackId;

  if (!result.value.changed && !sessionChanged)
    return { ok: true, value: state };

  const nextSession: EditorSession = {
    ...state.session,
    selection,
    timelineSelection,
    editHead,
    editTrackId,
  };
  let history = state.history;
  if (result.value.changed) {
    const entry: EditHistoryEntry = Object.freeze({
      beforeProject: state.project,
      afterProject: result.value.project,
      beforeSelection: Object.freeze([...state.session.selection]),
      afterSelection: Object.freeze([...selection]),
      beforeTimelineSelection: Object.freeze(
        state.session.timelineSelection.map((reference) =>
          Object.freeze({ ...reference }),
        ),
      ),
      afterTimelineSelection: Object.freeze(
        timelineSelection.map((reference) => Object.freeze({ ...reference })),
      ),
      beforeEditHead: state.session.editHead,
      afterEditHead: editHead,
    });
    history = createHistory([...state.history.past, entry]);
  }

  return {
    ok: true,
    value: createState(result.value.project, nextSession, history),
  };
}

export function collapseEditsSince(
  current: EditorState,
  checkpoint: EditorState,
): Result<EditorState, HistoryError> {
  const prefixLength = checkpoint.history.past.length;
  const prefixMatches = checkpoint.history.past.every(
    (entry, index) => current.history.past[index] === entry,
  );
  const addedEntries = current.history.past.slice(prefixLength);
  const validCheckpoint =
    prefixMatches &&
    current.history.past.length >= prefixLength &&
    (addedEntries.length === 0
      ? current.project === checkpoint.project
      : addedEntries[0]?.beforeProject === checkpoint.project);

  if (!validCheckpoint) {
    return err(
      Object.freeze({
        code: 'InvalidHistoryCheckpoint',
        message: '履歴の基準状態が現在の履歴にありません。',
      }),
    );
  }
  if (addedEntries.length === 0) return ok(current);

  const entry: EditHistoryEntry = Object.freeze({
    beforeProject: checkpoint.project,
    afterProject: current.project,
    beforeSelection: Object.freeze([...checkpoint.session.selection]),
    afterSelection: Object.freeze([...current.session.selection]),
    beforeTimelineSelection: Object.freeze(
      checkpoint.session.timelineSelection.map((reference) =>
        Object.freeze({ ...reference }),
      ),
    ),
    afterTimelineSelection: Object.freeze(
      current.session.timelineSelection.map((reference) =>
        Object.freeze({ ...reference }),
      ),
    ),
    beforeEditHead: checkpoint.session.editHead,
    afterEditHead: current.session.editHead,
  });

  return ok(
    createState(
      current.project,
      current.session,
      createHistory([...checkpoint.history.past, entry]),
    ),
  );
}

export function undo(state: EditorState): EditorState {
  const entry = state.history.past.at(-1);
  if (entry === undefined) return state;
  return createState(
    entry.beforeProject,
    {
      ...state.session,
      selection: editableSelection(
        entry.beforeProject,
        state.session,
        entry.beforeSelection,
      ),
      timelineSelection: entry.beforeTimelineSelection,
      editHead: entry.beforeEditHead,
    },
    createHistory(state.history.past.slice(0, -1), [
      ...state.history.future,
      entry,
    ]),
  );
}

export function redo(state: EditorState): EditorState {
  const entry = state.history.future.at(-1);
  if (entry === undefined) return state;
  return createState(
    entry.afterProject,
    {
      ...state.session,
      selection: editableSelection(
        entry.afterProject,
        state.session,
        entry.afterSelection,
      ),
      timelineSelection: entry.afterTimelineSelection,
      editHead: entry.afterEditHead,
    },
    createHistory(
      [...state.history.past, entry],
      state.history.future.slice(0, -1),
    ),
  );
}

export function canUndo(state: EditorState): boolean {
  return state.history.past.length > 0;
}

export function canRedo(state: EditorState): boolean {
  return state.history.future.length > 0;
}
