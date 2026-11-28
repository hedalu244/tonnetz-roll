import {
  commitEdit,
  isTrackEditable,
  trackViewOf,
} from '../application/editor';
import type { EditorIntent } from '../application/interaction';
import {
  pasteNotes,
  resolvePasteDestinations,
} from '../application/interaction';
import { isPercussionTrack } from '../core/model';
import type { Note, TrackId } from '../core/model';
import type { EditorRuntimeContext } from './context';
import type { createNoteCommands } from './note-commands';
import type { createTracks } from './tracks';

type ClipboardDependencies = Readonly<{
  noteCommands: Pick<
    ReturnType<typeof createNoteCommands>,
    'makeNoteIds' | 'commitNoteCommand' | 'noteCommandContext'
  >;
  tracks: Pick<ReturnType<typeof createTracks>, 'trackOf' | 'updateTrackViews'>;
}>;

type PendingPaste = Readonly<{
  lockedTrackIds: readonly TrackId[];
  notes: readonly Note[];
}>;

export function createClipboard(
  context: EditorRuntimeContext,
  dependencies: ClipboardDependencies,
): Readonly<{
  canPaste(): boolean;
  clipboardNotes(): readonly Note[];
  pendingPasteUnlock(): readonly TrackId[] | null;
  handleIntent(intent: EditorIntent): boolean;
  handleShortcut(intent: Extract<EditorIntent, { type: 'shortcut' }>): boolean;
}> {
  let clipboard: readonly Note[] = Object.freeze([]);
  let pendingPaste: PendingPaste | null = null;

  function selectedNotesInProjectOrder(): readonly Note[] {
    const selected = new Set(context.state.editor.session.selection);
    return context.state.editor.project.notes.filter((note) =>
      selected.has(note.id),
    );
  }

  function finishPaste(notes: readonly Note[]): void {
    const ids = dependencies.noteCommands.makeNoteIds(notes.length);
    if (ids === null) return;
    const destinations = resolvePasteDestinations(
      notes,
      context.state.editor.project.tracks,
      context.state.editor.session.editTrackId,
      context.state.editor.session.pasteToSourceTrack,
    );
    const routeByNote = new Map(
      notes.map((note, index) => [note, destinations.trackIds[index]]),
    );
    const commandContext = dependencies.noteCommands.noteCommandContext();
    if (commandContext === null) return;
    const commit = pasteNotes(
      notes,
      ids,
      context.state.editor.session.editHead,
      (note) =>
        routeByNote.get(note) ?? context.state.editor.session.editTrackId,
      commandContext,
    );
    if (
      !dependencies.noteCommands.commitNoteCommand(commit, undefined, {
        insertedInput: true,
      })
    )
      return;
    if (destinations.missingSource)
      context.addNotice(
        'コピー元のトラックがないノートを編集対象へ貼り付けました。',
        'info',
      );
  }

  function pasteFromClipboard(): void {
    if (context.isGestureActive() || clipboard.length === 0) return;
    const destinations = resolvePasteDestinations(
      clipboard,
      context.state.editor.project.tracks,
      context.state.editor.session.editTrackId,
      context.state.editor.session.pasteToSourceTrack,
    );
    const lockedTrackIds = [...new Set(destinations.trackIds)].filter((id) => {
      const track = dependencies.tracks.trackOf(id);
      return (
        track !== undefined &&
        !isTrackEditable(context.state.editor.session, track)
      );
    });
    if (lockedTrackIds.length > 0) {
      pendingPaste = Object.freeze({
        lockedTrackIds: Object.freeze(lockedTrackIds),
        notes: Object.freeze([...clipboard]),
      });
      return;
    }
    finishPaste(clipboard);
  }

  function copySelection(): void {
    const notes = selectedNotesInProjectOrder();
    if (notes.length === 0) return;
    clipboard = Object.freeze([...notes]);
  }

  function cutSelection(): void {
    const notes = selectedNotesInProjectOrder();
    if (notes.length === 0) return;
    clipboard = Object.freeze([...notes]);
    const result = commitEdit(
      context.state.editor,
      { type: 'delete-notes', ids: Object.freeze(notes.map(({ id }) => id)) },
      { selection: Object.freeze([]) },
    );
    if (result.ok) context.state.editor = result.value;
    else context.addNotice(result.error.message);
  }

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'set-paste-to-source-track':
        context.updateSession({ pasteToSourceTrack: intent.value });
        return true;
      case 'confirm-paste-unlock': {
        const pending = pendingPaste;
        if (pending === null) return true;
        pendingPaste = null;
        dependencies.tracks.updateTrackViews((views) => {
          for (const id of pending.lockedTrackIds) {
            const track = dependencies.tracks.trackOf(id);
            if (track === undefined || isPercussionTrack(track)) continue;
            views[id] = Object.freeze({
              ...trackViewOf(context.state.editor.session, id),
              locked: false,
              visible: true,
            });
          }
        });
        finishPaste(pending.notes);
        return true;
      }
      case 'cancel-paste-unlock':
        pendingPaste = null;
        return true;
      default:
        return false;
    }
  }

  function handleShortcut(
    intent: Extract<EditorIntent, { type: 'shortcut' }>,
  ): boolean {
    if (intent.command === 'copy') {
      copySelection();
      return true;
    }
    if (intent.command === 'cut') {
      cutSelection();
      return true;
    }
    if (intent.command === 'paste') {
      pasteFromClipboard();
      return true;
    }
    return false;
  }

  return Object.freeze({
    canPaste: () => clipboard.length > 0,
    clipboardNotes: () => clipboard,
    pendingPasteUnlock: () => pendingPaste?.lockedTrackIds ?? null,
    handleIntent,
    handleShortcut,
  });
}
