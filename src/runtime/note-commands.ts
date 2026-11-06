import {
  commitEdit,
  editableSelection,
  isTrackEditable,
  redo,
  trackViewOf,
  undo,
} from '../application/editor';
import type {
  EditorIntent,
  GestureCommit,
  NoteEditTarget,
} from '../application/interaction';
import {
  changeNoteVelocity,
  duplicateNotes,
  joinNotes,
  moveNotesToTrack,
  pasteNotes,
  quantizeNotes,
  resizeNoteEnds,
  splitNotesAt,
  shiftNotes,
  transposeNotes,
} from '../application/interaction';
import { representativeProjection } from '../core/geometry';
import { isPercussionTrack, makeDuration, makeNoteId } from '../core/model';
import type { Note, NoteId, TrackId } from '../core/model';
import { pitchOffset, pitchToMidi } from '../core/pitch';
import { gridMap } from '../core/timeline';
import type { MousePreferences } from '../application/config';
import type { EditorRuntimeContext } from './context';
import type { createHead } from './head';
import type { createTracks } from './tracks';
import { commitEditWithOverlap } from './note-overlap';

type NoteCommandDependencies = Readonly<{
  head: Pick<
    ReturnType<typeof createHead>,
    'isScrubbing' | 'cancelHeadScrub' | 'revealHead'
  >;
  tracks: Pick<ReturnType<typeof createTracks>, 'trackOf' | 'updateTrackViews'>;
  makeSnapshot(): import('../application/interaction').AppSnapshot;
  handleAudition(
    request: import('../application/interaction').AuditionRequest | null,
  ): void;
  mouse(): MousePreferences;
  cancelGesture(): void;
}>;

type NoteCommandOptions = Readonly<{ overlap?: boolean }>;

type NoteEditCommand =
  | 'transpose-up'
  | 'transpose-down'
  | 'transpose-octave-up'
  | 'transpose-octave-down'
  | 'move-selection-left'
  | 'move-selection-right'
  | 'shorten-selection'
  | 'lengthen-selection'
  | 'quantize-selection'
  | 'split-at-head'
  | 'join-selection'
  | 'move-selection-to-edit-track';

export function createNoteCommands(
  context: EditorRuntimeContext,
  dependencies: NoteCommandDependencies,
): Readonly<{
  noteEditTargets(ids: readonly NoteId[]): readonly NoteEditTarget[] | null;
  makeNoteIds(count: number): readonly NoteId[] | null;
  changeVelocity(ids: readonly NoteId[], delta: number): boolean;
  commitNoteCommand(
    commit: GestureCommit | null,
    auditionNoteId?: NoteId,
    options?: NoteCommandOptions,
  ): boolean;
  finishPaste(notes: readonly Note[]): void;
  cancelSelectionOrGesture(): void;
  handleIntent(intent: EditorIntent): boolean;
  handleShortcut(intent: Extract<EditorIntent, { type: 'shortcut' }>): boolean;
}> {
  function selectedNotesInProjectOrder(): readonly Note[] {
    const selected = new Set(context.editor.session.selection);
    return context.editor.project.notes.filter((note) => selected.has(note.id));
  }

  function selectedNotesInSelectionOrder(): readonly Note[] {
    const notesById = new Map(
      context.editor.project.notes.map((note) => [note.id, note]),
    );
    return context.editor.session.selection.flatMap((id) => {
      const note = notesById.get(id);
      return note === undefined ? [] : [note];
    });
  }

  function noteEditTargets(
    ids: readonly NoteId[],
  ): readonly NoteEditTarget[] | null {
    const notesById = new Map(
      context.editor.project.notes.map((note) => [note.id, note]),
    );
    const targets: NoteEditTarget[] = [];
    for (const id of ids) {
      const note = notesById.get(id);
      if (note === undefined) continue;
      const midi = pitchToMidi(
        context.editor.project.space,
        note.pitch,
        context.initial.midiReference,
      );
      if (!midi.ok) {
        context.addNotice(midi.error.message);
        return null;
      }
      targets.push(Object.freeze({ note, midi: midi.value }));
    }
    return Object.freeze(targets);
  }

  function noteCommandContext() {
    const minDuration = makeDuration(
      context.initial.interaction.minDurationTicks,
    );
    if (!minDuration.ok) {
      context.addNotice(minDuration.error.message);
      return null;
    }
    return Object.freeze({
      grid: gridMap(
        context.editor.project,
        context.editor.session.grid,
        context.initial.timelineDefaults,
      ),
      minDuration: minDuration.value,
      headAfterInsert: context.editor.session.headAfterInsert,
    });
  }

  function makeNoteIds(count: number): readonly NoteId[] | null {
    const ids: NoteId[] = [];
    try {
      for (let index = 0; index < count; index += 1) {
        const id = makeNoteId(context.ports.nextNoteId());
        if (!id.ok) {
          context.addNotice(id.error.message);
          return null;
        }
        ids.push(id.value);
      }
    } catch {
      context.addNotice('ノートの ID を作成できませんでした。');
      return null;
    }
    return Object.freeze(ids);
  }

  function commitNoteCommand(
    commit: GestureCommit | null,
    auditionNoteId?: NoteId,
    options: NoteCommandOptions = {},
  ): boolean {
    if (commit === null || commit.command === null) return false;
    let result;
    if (options.overlap !== false) {
      const overlapResult = commitEditWithOverlap(
        context.editor,
        commit.command,
        commit.after,
        dependencies.mouse().editing.overlap,
      );
      if (!overlapResult.ok) {
        context.addNotice(overlapResult.error.message);
        return false;
      }
      if (overlapResult.notice !== undefined)
        context.addNotice(overlapResult.notice);
      result = overlapResult;
    } else {
      result = commitEdit(context.editor, commit.command, commit.after);
    }
    if (!result.ok) {
      context.addNotice(result.error.message);
      return false;
    }
    if (result.value === context.editor) return false;
    context.editor = result.value;
    if (commit.after.editHead !== undefined)
      dependencies.head.revealHead(context.editor.session.editHead);
    if (auditionNoteId !== undefined) {
      const note = context.editor.project.notes.find(
        ({ id }) => id === auditionNoteId,
      );
      if (note !== undefined) {
        dependencies.handleAudition({
          type: 'start',
          pitch: note.pitch,
          velocity: note.velocity,
        });
        dependencies.handleAudition({ type: 'stop', mode: 'finish' });
      }
    }
    return true;
  }

  function changeVelocity(ids: readonly NoteId[], delta: number): boolean {
    const editableIds = editableSelection(
      context.editor.project,
      context.editor.session,
      ids,
    );
    if (editableIds.length === 0 || delta === 0) return false;
    const selected = new Set(editableIds);
    const notes = context.editor.project.notes.filter(({ id }) =>
      selected.has(id),
    );
    const commit = changeNoteVelocity(notes, delta);
    if (commit === null) return false;
    return commitNoteCommand(
      Object.freeze({
        ...commit,
        after: Object.freeze({
          ...commit.after,
          selection: context.editor.session.selection,
        }),
      }),
      undefined,
      { overlap: false },
    );
  }

  function editSelectedNotes(command: NoteEditCommand): void {
    if (context.isGestureActive()) return;
    const notes = selectedNotesInSelectionOrder();
    if (notes.length === 0) return;
    const commandContext = noteCommandContext();
    if (commandContext === null) return;
    if (command === 'quantize-selection') {
      commitNoteCommand(quantizeNotes(notes, commandContext));
      return;
    }
    if (command === 'split-at-head') {
      const head = context.editor.session.editHead;
      const splitTargets = notes.filter(
        (note) => note.start < head && head < note.start + note.duration,
      );
      if (splitTargets.length === 0) return;
      const ids = makeNoteIds(splitTargets.length);
      if (ids === null) return;
      commitNoteCommand(splitNotesAt(notes, head, ids), undefined, {
        overlap: false,
      });
      return;
    }
    if (command === 'join-selection') {
      const targets = noteEditTargets(notes.map(({ id }) => id));
      if (targets === null) return;
      commitNoteCommand(joinNotes(targets, commandContext), undefined, {
        overlap: false,
      });
      return;
    }
    if (command === 'move-selection-to-edit-track') {
      const editableNotes = notes.filter((note) => {
        const track = dependencies.tracks.trackOf(note.trackId);
        return (
          track !== undefined && isTrackEditable(context.editor.session, track)
        );
      });
      commitNoteCommand(
        moveNotesToTrack(editableNotes, context.editor.session.editTrackId),
      );
      return;
    }
    if (
      command === 'move-selection-left' ||
      command === 'move-selection-right'
    ) {
      commitNoteCommand(
        shiftNotes(
          notes,
          command === 'move-selection-left' ? -1 : 1,
          commandContext,
        ),
      );
      return;
    }
    if (command === 'shorten-selection' || command === 'lengthen-selection') {
      commitNoteCommand(
        resizeNoteEnds(
          notes,
          command === 'shorten-selection' ? -1 : 1,
          commandContext,
        ),
      );
      return;
    }

    const targets = noteEditTargets(notes.map(({ id }) => id));
    if (targets === null || targets.length === 0) return;
    const transform = dependencies.makeSnapshot().scene.geometry.tonnetz;
    if (transform === null) {
      context.addNotice('現在の表示設定では音高の代表座標を求められません。');
      return;
    }
    const semitones =
      command === 'transpose-up'
        ? 1
        : command === 'transpose-down'
          ? -1
          : command === 'transpose-octave-up'
            ? 12
            : -12;
    const offset = pitchOffset(
      context.editor.project.space,
      semitones,
      representativeProjection(transform),
    );
    if (!offset.ok) {
      context.addNotice(offset.error.message);
      return;
    }
    commitNoteCommand(
      transposeNotes(targets, semitones, offset.value, commandContext),
      targets[0]?.note.id,
    );
  }

  function pasteRoutes(notes: readonly Note[]): Readonly<{
    tracks: readonly TrackId[];
    missingSource: boolean;
  }> {
    let missingSource = false;
    const routes = notes.map((note) => {
      if (!context.editor.session.pasteToSourceTrack)
        return context.editor.session.editTrackId;
      const source = dependencies.tracks.trackOf(note.trackId);
      if (source !== undefined && !isPercussionTrack(source)) return source.id;
      if (source === undefined) missingSource = true;
      return context.editor.session.editTrackId;
    });
    return Object.freeze({ tracks: Object.freeze(routes), missingSource });
  }

  function finishPaste(notes: readonly Note[]): void {
    const ids = makeNoteIds(notes.length);
    if (ids === null) return;
    const routes = pasteRoutes(notes);
    const routeById = new Map(
      notes.map((note, index) => [note, routes.tracks[index]]),
    );
    const commandContext = noteCommandContext();
    if (commandContext === null) return;
    const commit = pasteNotes(
      notes,
      ids,
      context.editor.session.editHead,
      (note) => routeById.get(note) ?? context.editor.session.editTrackId,
      commandContext,
    );
    if (!commitNoteCommand(commit)) return;
    if (routes.missingSource)
      context.addNotice(
        'コピー元のトラックがないノートを編集対象へ貼り付けました。',
        'info',
      );
  }

  function pasteFromClipboard(): void {
    const clipboard = context.state.clipboard;
    if (context.isGestureActive() || clipboard.length === 0) return;
    const routes = pasteRoutes(clipboard);
    const lockedTrackIds = [...new Set(routes.tracks)].filter((id) => {
      const track = dependencies.tracks.trackOf(id);
      return (
        track !== undefined && !isTrackEditable(context.editor.session, track)
      );
    });
    if (lockedTrackIds.length > 0) {
      context.state.pendingPasteUnlock = Object.freeze(lockedTrackIds);
      context.state.pendingPasteNotes = Object.freeze([...clipboard]);
      return;
    }
    finishPaste(clipboard);
  }

  function copySelection(): void {
    const notes = selectedNotesInProjectOrder();
    if (notes.length === 0) return;
    context.state.clipboard = Object.freeze([...notes]);
  }

  function cutSelection(): void {
    const notes = selectedNotesInProjectOrder();
    if (notes.length === 0) return;
    context.state.clipboard = Object.freeze([...notes]);
    const result = commitEdit(
      context.editor,
      { type: 'delete-notes', ids: Object.freeze(notes.map(({ id }) => id)) },
      { selection: Object.freeze([]) },
    );
    if (result.ok) context.editor = result.value;
    else context.addNotice(result.error.message);
  }

  function duplicateSelection(): void {
    if (context.isGestureActive()) return;
    const notes = selectedNotesInSelectionOrder();
    if (notes.length === 0) return;
    const ids = makeNoteIds(notes.length);
    if (ids === null) return;
    const commandContext = noteCommandContext();
    if (commandContext === null) return;
    commitNoteCommand(duplicateNotes(notes, ids, commandContext));
  }

  function cancelSelectionOrGesture(): void {
    if (context.state.gesture.status === 'active') {
      dependencies.cancelGesture();
      return;
    }
    if (dependencies.head.isScrubbing()) {
      dependencies.head.cancelHeadScrub();
      return;
    }
    if (context.editor.session.selection.length > 0)
      context.updateSession({ selection: [] });
  }

  function handleIntent(intent: EditorIntent): boolean {
    switch (intent.type) {
      case 'set-paste-to-source-track':
        context.updateSession({ pasteToSourceTrack: intent.value });
        return true;
      case 'confirm-paste-unlock': {
        const trackIds = context.state.pendingPasteUnlock;
        if (trackIds === null) return true;
        const notes = context.state.pendingPasteNotes;
        context.state.pendingPasteUnlock = null;
        context.state.pendingPasteNotes = null;
        dependencies.tracks.updateTrackViews((views) => {
          for (const id of trackIds) {
            const track = dependencies.tracks.trackOf(id);
            if (track === undefined || isPercussionTrack(track)) continue;
            views[id] = Object.freeze({
              ...trackViewOf(context.editor.session, id),
              locked: false,
              visible: true,
            });
          }
        });
        if (notes !== null) finishPaste(notes);
        return true;
      }
      case 'cancel-paste-unlock':
        context.state.pendingPasteUnlock = null;
        context.state.pendingPasteNotes = null;
        return true;
      default:
        return false;
    }
  }

  function handleShortcut(
    intent: Extract<EditorIntent, { type: 'shortcut' }>,
  ): boolean {
    const command = intent.command;
    if (dependencies.head.isScrubbing() && command !== 'cancel') return true;
    if (command === 'delete-selection') {
      if (context.editor.session.selection.length === 0) return true;
      const result = commitEdit(
        context.editor,
        { type: 'delete-notes', ids: context.editor.session.selection },
        { selection: [] },
      );
      if (result.ok) context.editor = result.value;
      else context.addNotice(result.error.message);
      return true;
    }
    if (command === 'select-all') {
      context.updateSession({
        selection: editableSelection(
          context.editor.project,
          context.editor.session,
          context.editor.project.notes.map(({ id }) => id),
        ),
      });
      return true;
    }
    if (command === 'undo') {
      context.editor = undo(context.editor);
      return true;
    }
    if (command === 'redo') {
      context.editor = redo(context.editor);
      return true;
    }
    if (
      command === 'velocity-up' ||
      command === 'velocity-down' ||
      command === 'velocity-up-fine' ||
      command === 'velocity-down-fine'
    ) {
      if (context.isGestureActive()) return true;
      const step = context.initial.interaction.velocityKeyStep;
      const delta =
        command === 'velocity-up'
          ? step
          : command === 'velocity-down'
            ? -step
            : command === 'velocity-up-fine'
              ? 1
              : -1;
      changeVelocity(context.editor.session.selection, delta);
      return true;
    }
    if (
      command === 'quantize-selection' ||
      command === 'split-at-head' ||
      command === 'join-selection' ||
      command === 'move-selection-to-edit-track' ||
      command === 'transpose-up' ||
      command === 'transpose-down' ||
      command === 'transpose-octave-up' ||
      command === 'transpose-octave-down' ||
      command === 'move-selection-left' ||
      command === 'move-selection-right' ||
      command === 'shorten-selection' ||
      command === 'lengthen-selection'
    ) {
      editSelectedNotes(command);
      return true;
    }
    if (command === 'copy') {
      copySelection();
      return true;
    }
    if (command === 'cut') {
      cutSelection();
      return true;
    }
    if (command === 'paste') {
      pasteFromClipboard();
      return true;
    }
    if (command === 'duplicate') {
      duplicateSelection();
      return true;
    }
    if (command === 'cancel') {
      cancelSelectionOrGesture();
      return true;
    }
    return false;
  }

  return Object.freeze({
    noteEditTargets,
    makeNoteIds,
    changeVelocity,
    commitNoteCommand,
    finishPaste,
    cancelSelectionOrGesture,
    handleIntent,
    handleShortcut,
  });
}
