import { applyEdit } from '../../core/edit';
import type { EditCommand, EditError } from '../../core/edit';
import type { NoteId, Project, Tick, TrackId } from '../../core/model';
import type { GridSpec } from '../../core/timeline';
export type SceneSize = Readonly<{ width: number; height: number }>;

export type HeadAfterInsert = 'drag-start' | 'drag-end';

export type EditorViewport = Readonly<{
  scrollTick: Tick;
  pixelsPerTick: number;
  pitchRowHeight: number;
  scrollY: number;
  tonnetzPanX: number;
}>;

export type EditorSession = Readonly<{
  editHead: Tick;
  selection: readonly NoteId[];
  editTrackId: TrackId;
  analysisTrack: 'all' | TrackId;
  headAfterInsert: HeadAfterInsert;
  snapEnabled: boolean;
  followPlayback: boolean;
  grid: GridSpec;
  viewport: EditorViewport;
}>;

export type EditSessionPatch = Readonly<{
  selection?: 'affected' | readonly NoteId[];
  editHead?: Tick;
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
    grid: Object.freeze({ ...session.grid }),
    viewport: Object.freeze({ ...session.viewport }),
  });
}

function createState(
  project: Project,
  session: EditorSession,
  history: EditHistory,
): EditorState {
  return Object.freeze({ project, session: createSession(session), history });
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
  const sessionChanged =
    !sameSelection(selection, state.session.selection) ||
    editHead !== state.session.editHead;

  if (!result.value.changed && !sessionChanged)
    return { ok: true, value: state };

  const nextSession: EditorSession = {
    ...state.session,
    selection,
    editHead,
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
      selection: entry.beforeSelection,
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
      selection: entry.afterSelection,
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
