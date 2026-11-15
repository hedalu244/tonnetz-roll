import {
  commitEdit,
  hasTimelinePoint,
  isTrackEditable,
  sameTimelinePoint,
} from '../application/editor';
import type { TimelinePointRef } from '../application/editor';
import type {
  ResolvedPointerBinding,
  ShortcutCommand,
} from '../application/config';
import type { Point, SnapPolicy } from '../core/geometry';
import { xToTick } from '../core/geometry';
import type { NoteId } from '../core/model';
import type { Tick } from '../core/model';
import { pitchToMidi } from '../core/pitch';
import type { EditorRuntimeContext } from './context';
import { pressSelection } from './pointer-press';
import type { PointerPress } from './pointer-press';
import type { createHead } from './head';
import type { createTracks } from './tracks';
import { selectionForOperation } from './pointer-gesture-start';

type ActionPhase = 'release' | 'double-click';

type PointerActionDependencies = Readonly<{
  head: Pick<ReturnType<typeof createHead>, 'moveHead'>;
  tracks: Pick<ReturnType<typeof createTracks>, 'trackOf'>;
  openContextMenu(point: Point, targetId: NoteId | null): void;
  runShortcut(command: ShortcutCommand): void;
  snapPolicy(rounding: SnapPolicy['rounding']): SnapPolicy;
  moveTimelinePointHead(at: Tick): void;
  beginInputAndEnd(press: PointerPress, binding: ResolvedPointerBinding): void;
}>;

export function createPointerActions(
  context: EditorRuntimeContext,
  dependencies: PointerActionDependencies,
): Readonly<{
  execute(
    binding: ResolvedPointerBinding,
    press: PointerPress,
    phase: ActionPhase,
    onCommandRelease: () => void,
  ): void;
  afterRelease(press: PointerPress): void;
}> {
  function editableNotesAtMidi(midi: number): readonly NoteId[] {
    return context.state.editor.project.notes.flatMap((note) => {
      const track = dependencies.tracks.trackOf(note.trackId);
      if (
        track === undefined ||
        !isTrackEditable(context.state.editor.session, track)
      )
        return [];
      const noteMidi = pitchToMidi(
        context.state.editor.project.space,
        note.pitch,
        context.initial.midiReference,
      );
      return noteMidi.ok && noteMidi.value === midi ? [note.id] : [];
    });
  }

  function pressedTick(press: PointerPress): Tick | null {
    const hit = press.hit;
    if (hit?.kind === 'timeline-mark' || hit?.kind === 'loop-edge')
      return hit.tick;
    if (hit?.kind === 'timeline')
      return xToTick(
        press.scene.geometry.timeAxis,
        hit.x,
        dependencies.snapPolicy('nearest'),
      );
    return null;
  }

  function execute(
    binding: ResolvedPointerBinding,
    press: PointerPress,
    phase: ActionPhase,
    onCommandRelease: () => void,
  ): void {
    const action = binding.action;
    const hit = press.hit;
    const targetId = hit?.kind === 'note' ? hit.id : null;
    if (action.kind === 'delete-note' && targetId !== null) {
      const result = commitEdit(
        context.state.editor,
        { type: 'delete-notes', ids: Object.freeze([targetId]) },
        { selection: Object.freeze([]) },
      );
      if (result.ok) context.state.editor = result.value;
      else context.addNotice(result.error.message);
      return;
    }
    if (action.kind === 'menu') {
      if (
        targetId !== null &&
        !context.state.editor.session.selection.includes(targetId)
      )
        context.updateSession({ selection: [targetId], timelineSelection: [] });
      dependencies.openContextMenu(press.lastPoint, targetId);
      return;
    }
    if (action.kind === 'command') {
      if (phase === 'release') onCommandRelease();
      dependencies.runShortcut(action.command);
      return;
    }
    if (action.kind === 'clear-selection') {
      context.updateSession({
        selection: Object.freeze([]),
        timelineSelection: Object.freeze([]),
      });
      return;
    }
    if (action.kind === 'select') {
      const base = pressSelection(press);
      if (hit?.kind === 'timeline-mark') {
        const target: TimelinePointRef = Object.freeze({
          lane: hit.lane,
          at: hit.tick,
        });
        const next = selectionForOperation(
          base,
          Object.freeze({ notes: [], timelinePoints: [target] }),
          action.operation,
          press.mouse.editing.selectedNoteClick,
          null,
        );
        context.updateSession({
          selection: next.notes,
          timelineSelection: next.timelinePoints,
        });
        if (
          next.timelinePoints.some((reference) =>
            sameTimelinePoint(reference, target),
          )
        )
          dependencies.moveTimelinePointHead(hit.tick);
        return;
      }
      const targetNote =
        targetId === null
          ? undefined
          : context.state.editor.project.notes.find(
              ({ id }) => id === targetId,
            );
      const targetTrack =
        targetNote === undefined
          ? undefined
          : dependencies.tracks.trackOf(targetNote.trackId);
      const targets =
        targetId !== null
          ? targetTrack !== undefined &&
            isTrackEditable(context.state.editor.session, targetTrack)
            ? [targetId]
            : []
          : hit?.kind === 'key' || hit?.kind === 'tonnetz-node'
            ? editableNotesAtMidi(hit.midi)
            : [];
      const next = selectionForOperation(
        base,
        Object.freeze({ notes: targets, timelinePoints: [] }),
        action.operation,
        press.mouse.editing.selectedNoteClick,
        targetId,
      );
      context.updateSession({
        selection: next.notes,
        timelineSelection: next.timelinePoints,
      });
      return;
    }
    if (action.kind === 'head-scrub') {
      const tick = pressedTick(press);
      if (tick !== null) dependencies.head.moveHead(tick);
      return;
    }
    if (action.kind === 'edit-timeline-point') {
      const lane =
        hit?.kind === 'timeline-mark'
          ? hit.lane
          : hit?.kind === 'timeline' && hit.row !== 'bars'
            ? hit.row
            : null;
      if (lane === null) return;
      const tick = pressedTick(press);
      if (tick === null) return;
      const project = context.state.editor.project;
      const hasPoint = hasTimelinePoint(project, lane, tick);
      context.state.timelineEditor = Object.freeze({
        lane,
        at: tick,
        mode: hasPoint ? 'edit' : 'add',
      });
      if (
        hasPoint &&
        !context.state.editor.session.timelineSelection.some((reference) =>
          sameTimelinePoint(reference, { lane, at: tick }),
        )
      )
        context.updateSession({
          selection: Object.freeze([]),
          timelineSelection: Object.freeze([Object.freeze({ lane, at: tick })]),
        });
      if (hasPoint) dependencies.moveTimelinePointHead(tick);
      return;
    }
    if (action.kind === 'loop-clear') {
      context.updateSession({ loop: null });
      return;
    }
    if (action.kind !== 'input-note' || phase === 'release') return;
    dependencies.beginInputAndEnd(press, binding);
  }

  function afterRelease(press: PointerPress): void {
    const targetId = press.hit?.kind === 'note' ? press.hit.id : null;
    if (
      press.click?.action.kind !== 'select' ||
      press.click.action.operation !== 'replace' ||
      press.mouse.editing.clickLength.kind !== 'remember' ||
      press.mouse.editing.clickLength.from !== 'selection' ||
      targetId === null ||
      !context.state.editor.session.selection.includes(targetId)
    )
      return;
    const selectedNote = context.state.editor.project.notes.find(
      ({ id }) => id === targetId,
    );
    if (selectedNote !== undefined)
      context.state.inputMemory.length = selectedNote.duration;
  }

  return Object.freeze({ execute, afterRelease });
}
