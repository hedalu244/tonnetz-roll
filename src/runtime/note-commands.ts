import {
  allTimelinePoints,
  commitEdit,
  editableSelection,
  isTrackEditable,
  redo,
  timelinePointDeletionCommands,
  undo,
  visibleTimelineLanes,
} from '../application/editor';
import type { EditCommand } from '../core/edit';
import type {
  EditorIntent,
  GestureCommit,
  NoteCommandContext,
  NoteEditTarget,
} from '../application/interaction';
import {
  changeNoteVelocity,
  duplicateNotes,
  joinNotes,
  moveNotesToTrack,
  notesCrossingHead,
  quantizeNotes,
  resizeNoteEnds,
  splitNotesAt,
  shiftSelection,
  transposeNotes,
} from '../application/interaction';
import { representativeProjection } from '../core/geometry';
import { makeDuration, makeNoteId } from '../core/model';
import type { Note, NoteId, Tick } from '../core/model';
import { resolvePitch, stepOffset } from '../core/pitch';
import { gridMap } from '../core/timeline';
import type { MousePreferences } from '../application/config';
import type { EditorRuntimeContext } from './context';
import type { createHead } from './head';
import type { createTracks } from './tracks';
import { commitEditWithOverlap } from './note-overlap';
import { insertedNoteStart } from './inserted-note-start';

type NoteCommandDependencies = Readonly<{
  head: Pick<
    ReturnType<typeof createHead>,
    'isScrubbing' | 'cancelHeadScrub' | 'revealHead'
  >;
  tracks: Pick<ReturnType<typeof createTracks>, 'trackOf'>;
  makeSnapshot(): import('../application/interaction').AppSnapshot;
  handleAudition(
    request: import('../application/interaction').AuditionRequest | null,
  ): void;
  mouse(): MousePreferences;
  cancelGesture(): void;
  isPlaying(): boolean;
  seekPlayback(head: Tick): boolean;
}>;

type NoteCommandOptions = Readonly<{
  overlap?: boolean;
  insertedInput?: boolean;
}>;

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
  noteCommandContext(): NoteCommandContext | null;
  commitNoteCommand(
    commit: GestureCommit | null,
    auditionNoteId?: NoteId,
    options?: NoteCommandOptions,
  ): boolean;
  handleShortcut(intent: Extract<EditorIntent, { type: 'shortcut' }>): boolean;
}> {
  function selectedNotesInSelectionOrder(): readonly Note[] {
    const notesById = new Map(
      context.state.editor.project.notes.map((note) => [note.id, note]),
    );
    return context.state.editor.session.selection.flatMap((id) => {
      const note = notesById.get(id);
      return note === undefined ? [] : [note];
    });
  }

  function noteEditTargets(
    ids: readonly NoteId[],
  ): readonly NoteEditTarget[] | null {
    const notesById = new Map(
      context.state.editor.project.notes.map((note) => [note.id, note]),
    );
    const targets: NoteEditTarget[] = [];
    for (const id of ids) {
      const note = notesById.get(id);
      if (note === undefined) continue;
      const pitch = resolvePitch(
        context.state.editor.project.space,
        note.pitch,
      );
      if (!pitch.ok) {
        context.addNotice(pitch.error.message);
        return null;
      }
      targets.push(Object.freeze({ note, step: pitch.value.stepFromOrigin }));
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
      pitchSystem: context.pitchSystem(),
      grid: gridMap(
        context.state.editor.project,
        context.state.editor.session.grid,
        context.initial.timelineDefaults,
      ),
      minDuration: minDuration.value,
      headAfterInsert: context.state.editor.session.headAfterInsert,
      headAfterEdit: dependencies.mouse().editing.headAfterEdit,
      snapEnabled: context.state.editor.session.snapEnabled,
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
    if (commit === null || commit.kind !== 'edit') return false;
    let result;
    if (options.overlap !== false) {
      const overlapResult = commitEditWithOverlap(
        context.state.editor,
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
      result = commitEdit(context.state.editor, commit.command, commit.after);
    }
    if (!result.ok) {
      context.addNotice(result.error.message);
      return false;
    }
    const insertedStart =
      options.insertedInput === true &&
      context.state.editor.session.playFromInsertedNotes &&
      dependencies.isPlaying() &&
      commit.kind === 'edit'
        ? insertedNoteStart(commit.command)
        : null;
    const changed = result.value !== context.state.editor;
    if (changed) context.state.editor = result.value;
    if (changed && commit.after.editHead !== undefined)
      dependencies.head.revealHead(context.state.editor.session.editHead);
    if (insertedStart !== null) dependencies.seekPlayback(insertedStart);
    if (!changed) return false;
    if (auditionNoteId !== undefined) {
      const note = context.state.editor.project.notes.find(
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
      context.state.editor.project,
      context.state.editor.session,
      ids,
    );
    if (editableIds.length === 0 || delta === 0) return false;
    const selected = new Set(editableIds);
    const notes = context.state.editor.project.notes.filter(({ id }) =>
      selected.has(id),
    );
    const commit = changeNoteVelocity(notes, delta);
    if (commit === null || commit.kind !== 'edit') return false;
    return commitNoteCommand(
      Object.freeze({
        ...commit,
        after: Object.freeze({
          ...commit.after,
          selection: context.state.editor.session.selection,
        }),
      }),
      undefined,
      { overlap: false },
    );
  }

  function editSelectedNotes(command: NoteEditCommand): void {
    if (context.isGestureActive()) return;
    const notes = selectedNotesInSelectionOrder();
    const movesSelection =
      command === 'move-selection-left' || command === 'move-selection-right';
    if (notes.length === 0 && !movesSelection) return;
    const commandContext = noteCommandContext();
    if (commandContext === null) return;
    if (command === 'quantize-selection') {
      commitNoteCommand(quantizeNotes(notes, commandContext));
      return;
    }
    if (command === 'split-at-head') {
      const head = context.state.editor.session.editHead;
      const splitTargets = notesCrossingHead(notes, head);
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
          track !== undefined &&
          isTrackEditable(context.state.editor.session, track)
        );
      });
      commitNoteCommand(
        moveNotesToTrack(
          editableNotes,
          context.state.editor.session.editTrackId,
        ),
      );
      return;
    }
    if (movesSelection) {
      commitNoteCommand(
        shiftSelection(
          {
            notes,
            timelinePoints: context.state.editor.session.timelineSelection,
            timelineMaps: context.state.editor.project,
          },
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
    const pitchSystem = commandContext.pitchSystem;
    const periodSteps = pitchSystem.stepsPerPeriod;
    if (
      pitchSystem.log2HzPerStep === null ||
      pitchSystem.editableStepRange === null ||
      ((command === 'transpose-octave-up' ||
        command === 'transpose-octave-down') &&
        periodSteps === null)
    ) {
      context.addNotice('現在の音律では音高のステップ移動ができません。');
      return;
    }
    if (targets.some(({ step }) => step === null)) {
      context.addNotice('選択中の音高をステップへ変換できません。');
      return;
    }
    const steps =
      command === 'transpose-up'
        ? 1
        : command === 'transpose-down'
          ? -1
          : command === 'transpose-octave-up'
            ? (periodSteps ?? 0)
            : -(periodSteps ?? 0);
    const offset = stepOffset(
      context.state.editor.project.space,
      steps,
      representativeProjection(transform),
    );
    if (!offset.ok) {
      context.addNotice(offset.error.message);
      return;
    }
    commitNoteCommand(
      transposeNotes(targets, steps, offset.value, commandContext),
      targets[0]?.note.id,
    );
  }

  function duplicateSelection(): void {
    if (context.isGestureActive()) return;
    const notes = selectedNotesInSelectionOrder();
    if (notes.length === 0) return;
    const ids = makeNoteIds(notes.length);
    if (ids === null) return;
    const commandContext = noteCommandContext();
    if (commandContext === null) return;
    commitNoteCommand(duplicateNotes(notes, ids, commandContext), undefined, {
      insertedInput: true,
    });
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
    if (
      context.state.editor.session.selection.length > 0 ||
      context.state.editor.session.timelineSelection.length > 0
    )
      context.updateSession({ selection: [], timelineSelection: [] });
  }

  function handleShortcut(
    intent: Extract<EditorIntent, { type: 'shortcut' }>,
  ): boolean {
    const command = intent.command;
    if (dependencies.head.isScrubbing() && command !== 'cancel') return true;
    if (command === 'delete-selection') {
      if (context.isGestureActive()) return true;
      const { project, session } = context.state.editor;
      const timelineCommands = timelinePointDeletionCommands(
        project,
        session.timelineSelection,
      );
      if (session.selection.length === 0 && timelineCommands.length === 0)
        return true;
      const commands: Extract<
        EditCommand,
        { type: 'compound' }
      >['commands'][number][] = [];
      if (session.selection.length > 0)
        commands.push({
          type: 'delete-notes',
          ids: session.selection,
        });
      commands.push(...timelineCommands);
      const result = commitEdit(
        context.state.editor,
        { type: 'compound', commands: Object.freeze(commands) },
        { selection: [], timelineSelection: [] },
      );
      if (result.ok) context.state.editor = result.value;
      else context.addNotice(result.error.message);
      return true;
    }
    if (command === 'select-all') {
      context.updateSession({
        selection: editableSelection(
          context.state.editor.project,
          context.state.editor.session,
          context.state.editor.project.notes.map(({ id }) => id),
        ),
        timelineSelection: allTimelinePoints(
          context.state.editor.project,
          visibleTimelineLanes(context.layoutPreferences()),
        ),
      });
      return true;
    }
    if (command === 'undo') {
      context.state.editor = undo(context.state.editor);
      return true;
    }
    if (command === 'redo') {
      context.state.editor = redo(context.state.editor);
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
      changeVelocity(context.state.editor.session.selection, delta);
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
    noteCommandContext,
    commitNoteCommand,
    handleShortcut,
  });
}
