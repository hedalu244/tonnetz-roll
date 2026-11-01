import { applyEdit } from '../../core/edit';
import type { EditCommand, EditError } from '../../core/edit';
import { makeTick, ok } from '../../core/model';
import type {
  NoteId,
  Project,
  Result,
  Tick,
  ValueError,
} from '../../core/model';
import {
  barLineAfter,
  barLineAtOrBefore,
  lastNoteEnd,
} from '../../core/timeline';
import { editableSelection, validEditTrackId } from './tracks';
import type { EditorSession, LoopRange } from './session';

export type {
  EditorSession,
  EditorViewport,
  HeadAfterInsert,
  LoopRange,
} from './session';
export type SceneSize = Readonly<{ width: number; height: number }>;

export type EditSessionPatch = Readonly<{
  selection?: 'affected' | readonly NoteId[];
  editHead?: Tick;
  editTrackId?: EditorSession['editTrackId'];
}>;

type EditHistoryEntry = Readonly<{
  beforeProject: Project;
  afterProject: Project;
  beforeSelection: readonly NoteId[];
  afterSelection: readonly NoteId[];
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

function sameSelection(
  left: readonly NoteId[],
  right: readonly NoteId[],
): boolean {
  return (
    left.length === right.length &&
    left.every((id, index) => id === right[index])
  );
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

export function defaultLoopRange(
  project: Project,
): Result<LoopRange, ValueError> {
  const noteEnd = makeTick(lastNoteEnd(project));
  if (!noteEnd.ok) return noteEnd;

  let end: Tick;
  if (noteEnd.value === 0) {
    end = barLineAfter(project, noteEnd.value);
  } else {
    const precedingBarLine = barLineAtOrBefore(project, noteEnd.value);
    end =
      precedingBarLine === noteEnd.value
        ? precedingBarLine
        : barLineAfter(project, noteEnd.value);
  }

  return ok(Object.freeze({ start: 0 as Tick, end }));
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
  const sessionChanged =
    !sameSelection(selection, state.session.selection) ||
    editHead !== state.session.editHead ||
    editTrackId !== state.session.editTrackId;

  if (!result.value.changed && !sessionChanged)
    return { ok: true, value: state };

  const nextSession: EditorSession = {
    ...state.session,
    selection,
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
