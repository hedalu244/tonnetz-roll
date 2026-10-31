import {
  canRedo,
  canUndo,
  commitEdit,
  createEditorState,
  redo,
  undo,
} from '../application/editor';
import type { EditorSession, EditorState } from '../application/editor';
import type { InteractionConfig, ViewConfig } from '../application/config';
import { buildScene, hitTest } from '../application/scene';
import type { EditorScene, SceneSize } from '../application/scene';
import { reduceGesture } from '../application/interaction';
import type {
  AppSnapshot,
  CancelReason,
  EditorController,
  EditorIntent,
  GestureState,
  Notice,
} from '../application/interaction';
import {
  makeDuration,
  makeNoteId,
  makeTick,
  makeVelocity,
} from '../core/model';
import type {
  LatticePitch,
  MidiNote,
  NoteId,
  Project,
  Tick,
  TrackId,
} from '../core/model';
import {
  representativeProjection,
  snapGridTicks,
  xToTick,
} from '../core/geometry';
import type { Point, SnapPolicy } from '../core/geometry';
import { pitchFromMidi } from '../core/pitch';
import type { MidiPitchReference } from '../core/pitch';

export type EditorPorts = Readonly<{
  nextNoteId: () => string;
}>;

export type EditorInitialState = Readonly<{
  project: Project;
  session: EditorSession;
  view: ViewConfig;
  interaction: InteractionConfig;
  midiReference: MidiPitchReference;
  size: SceneSize;
}>;

const IDLE_GESTURE: GestureState = Object.freeze({ status: 'idle' });

function samePoint(left: Point, right: Point): boolean {
  return left.x === right.x && left.y === right.y;
}

function sameGesturePreview(left: GestureState, right: GestureState): boolean {
  if (left.status !== 'active' || right.status !== 'active')
    return left.status === right.status;
  return (
    left.context === right.context &&
    left.preview.start === right.preview.start &&
    left.preview.duration === right.preview.duration &&
    left.preview.pitch.basisId === right.preview.pitch.basisId &&
    left.preview.pitch.coord.u === right.preview.pitch.coord.u &&
    left.preview.pitch.coord.v === right.preview.pitch.coord.v &&
    samePoint(left.preview.sourcePoint, right.preview.sourcePoint)
  );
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

function sameSize(left: SceneSize, right: SceneSize): boolean {
  return left.width === right.width && left.height === right.height;
}

export function createEditor(
  initial: EditorInitialState,
  ports: EditorPorts,
): EditorController {
  let editor = createEditorState(initial.project, initial.session);
  let gesture: GestureState = IDLE_GESTURE;
  let size: SceneSize = Object.freeze({ ...initial.size });
  let notices: readonly Notice[] = Object.freeze([]);
  let noticeIndex = 0;
  let disposed = false;
  const listeners = new Set<() => void>();

  function currentPreview() {
    return gesture.status === 'active' ? gesture.preview : null;
  }

  function makeScene(): EditorScene {
    return buildScene({
      project: editor.project,
      session: editor.session,
      preview: currentPreview(),
      auditionMidi: [],
      displayHead: editor.session.editHead,
      playHead: null,
      view: initial.view,
      midiReference: initial.midiReference,
      size,
    });
  }

  function makeSnapshot(): AppSnapshot {
    return Object.freeze({
      editor,
      scene: makeScene(),
      gestureActive: gesture.status === 'active',
      canUndo: canUndo(editor),
      canRedo: canRedo(editor),
      notices,
    });
  }

  let snapshot = makeSnapshot();

  function publishIfChanged(
    previousEditor: EditorState,
    previousGesture: GestureState,
    previousSize: SceneSize,
    previousNotices: readonly Notice[],
  ): void {
    if (
      previousEditor === editor &&
      previousGesture === gesture &&
      sameSize(previousSize, size) &&
      previousNotices === notices
    ) {
      return;
    }
    snapshot = makeSnapshot();
    for (const listener of [...listeners]) {
      if (listeners.has(listener)) listener();
    }
  }

  function addNotice(
    message: string,
    severity: Notice['severity'] = 'warning',
  ) {
    noticeIndex += 1;
    notices = Object.freeze([
      ...notices,
      Object.freeze({
        id: `notice-${noticeIndex}`,
        severity,
        message,
      }),
    ]);
  }

  function updateSession(changes: Partial<EditorSession>): void {
    const nextSelection = changes.selection ?? editor.session.selection;
    const sessionChanged = Object.entries(changes).some(([key, value]) => {
      if (key === 'selection')
        return !sameSelection(editor.session.selection, nextSelection);
      return editor.session[key as keyof EditorSession] !== value;
    });
    if (!sessionChanged) return;

    const session: EditorSession = Object.freeze({
      ...editor.session,
      ...changes,
      selection: Object.freeze([...nextSelection]),
    });
    editor = Object.freeze({ ...editor, session });
  }

  function updateHead(head: Tick): void {
    updateSession({ editHead: head });
  }

  function applyGestureInput(
    input:
      | Readonly<{ type: 'move'; pointerId: number; point: Point }>
      | Readonly<{ type: 'end'; pointerId: number; point: Point }>
      | Readonly<{ type: 'cancel'; reason: CancelReason }>,
  ): void {
    const transition = reduceGesture(gesture, input);
    const nextGesture =
      input.type === 'move' && sameGesturePreview(gesture, transition.state)
        ? gesture
        : transition.state;
    gesture = nextGesture;

    if (transition.commit !== null) {
      const result = commitEdit(
        editor,
        transition.commit.command,
        transition.commit.after,
      );
      if (result.ok) editor = result.value;
      else addNotice(result.error.message);
    }
  }

  function snapGridInterval(): number | null {
    const interval = snapGridTicks(
      editor.project.ppq,
      editor.session.snapQuarters,
    );
    if (!Number.isFinite(interval) || interval <= 0) {
      addNotice('スナップ間隔の設定が無効です。');
      return null;
    }
    return interval;
  }

  function snapPolicy(rounding: SnapPolicy['rounding']): SnapPolicy | null {
    const gridTicks = snapGridInterval();
    if (gridTicks === null) return null;
    return {
      enabled: editor.session.snapEnabled,
      gridTicks,
      rounding,
    };
  }

  function beginGesture(
    source: 'tonnetz' | 'keyboard' | 'roll',
    point: Point,
    pointerId: number,
    pitch: LatticePitch,
    midi: MidiNote,
    start: Tick,
    trackId: TrackId,
    scene: EditorScene,
  ): void {
    const snap = snapPolicy('nearest');
    if (snap === null) return;

    const defaultDurationValue = Math.round(
      initial.interaction.defaultNoteQuarters * editor.project.ppq,
    );
    const defaultDuration = makeDuration(defaultDurationValue);
    const minDuration = makeDuration(initial.interaction.minDurationTicks);
    const velocity = makeVelocity(initial.interaction.defaultVelocity);
    const noteId = makeNoteId(ports.nextNoteId());
    if (!defaultDuration.ok) {
      addNotice(defaultDuration.error.message);
      return;
    }
    if (!minDuration.ok) {
      addNotice(minDuration.error.message);
      return;
    }
    if (!velocity.ok) {
      addNotice(velocity.error.message);
      return;
    }
    if (!noteId.ok) {
      addNotice(noteId.error.message);
      return;
    }

    const transition = reduceGesture(gesture, {
      type: 'begin',
      context: {
        source,
        pointerId,
        startPoint: point,
        pitch,
        midi,
        start,
        trackId,
        velocity: velocity.value,
        noteId: noteId.value,
        pixelsPerTick: scene.geometry.timeAxis.pixelsPerTick,
        durationPolicy: {
          defaultDuration: defaultDuration.value,
          minDuration: minDuration.value,
          dragThresholdPx: initial.interaction.dragThresholdPx,
          snap,
        },
        headAfterInsert: editor.session.headAfterInsert,
      },
    });
    gesture = transition.state;
  }

  function pitchForMidi(
    scene: EditorScene,
    midi: MidiNote,
  ): LatticePitch | null {
    const transform = scene.geometry.tonnetz;
    if (transform === null) {
      addNotice('現在の表示設定では音高の代表座標を求められません。');
      return null;
    }
    const result = pitchFromMidi(
      editor.project.space,
      midi,
      initial.midiReference,
      representativeProjection(transform),
    );
    if (!result.ok) {
      addNotice(result.error.message);
      return null;
    }
    return result.value;
  }

  function pointerDown(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
  ): void {
    if (gesture.status === 'active') return;
    const scene = snapshot.scene;
    if (intent.area === 'tonnetz' && scene.geometry.tonnetz === null) {
      addNotice('トネッツの表示変換を利用できないため、入力できません。');
      return;
    }
    const hit = hitTest(scene, intent.area, intent.point);
    if (hit === null) return;

    if (hit.kind === 'note') {
      updateSession({ selection: [hit.id] });
      return;
    }
    if (hit.kind === 'timeline') {
      const snap = snapPolicy('nearest');
      if (snap === null) return;
      updateHead(xToTick(scene.geometry.timeAxis, hit.x, snap));
      return;
    }

    let source: 'tonnetz' | 'keyboard' | 'roll';
    let pitch: LatticePitch | null;
    let start = editor.session.editHead;
    let midi: MidiNote;
    if (hit.kind === 'tonnetz-node') {
      source = 'tonnetz';
      pitch = {
        basisId: editor.project.space.basis.id,
        coord: hit.coord,
      };
      midi = hit.midi;
    } else if (hit.kind === 'key') {
      source = 'keyboard';
      midi = hit.midi;
      pitch = pitchForMidi(scene, hit.midi);
    } else {
      source = 'roll';
      midi = hit.midi;
      pitch = pitchForMidi(scene, hit.midi);
      const snap = snapPolicy('floor');
      if (snap === null) return;
      start = xToTick(scene.geometry.timeAxis, hit.x, snap);
    }
    if (pitch === null) return;
    beginGesture(
      source,
      intent.point,
      intent.pointerId,
      pitch,
      midi,
      start,
      editor.session.editTrackId,
      scene,
    );
  }

  function seek(direction: -1 | 1): void {
    const interval = snapGridInterval();
    if (interval === null) return;
    const current = editor.session.editHead;
    const multiple =
      direction < 0
        ? Math.max(0, Math.ceil((current - 0.5) / interval) - 1)
        : Math.max(1, Math.ceil((current + 0.5) / interval));
    const tick = Math.floor(multiple * interval + 0.5);
    const next = makeTick(tick);
    if (!next.ok) {
      addNotice(next.error.message);
      return;
    }
    if (
      (direction > 0 && next.value <= current) ||
      (direction < 0 && current > 0 && next.value >= current)
    ) {
      const adjustedMultiple = multiple + direction;
      const adjustedTick = Math.floor(adjustedMultiple * interval + 0.5);
      const adjusted = makeTick(adjustedTick);
      if (!adjusted.ok) {
        addNotice(adjusted.error.message);
        return;
      }
      updateHead(adjusted.value);
      return;
    }
    updateHead(next.value);
  }

  function cancelSelectionOrGesture(): void {
    if (gesture.status === 'active') {
      applyGestureInput({ type: 'cancel', reason: 'escape' });
      return;
    }
    if (editor.session.selection.length > 0) updateSession({ selection: [] });
  }

  function shortcut(
    command: Extract<EditorIntent, { type: 'shortcut' }>,
  ): void {
    switch (command.command) {
      case 'delete-selection': {
        if (editor.session.selection.length === 0) return;
        const result = commitEdit(
          editor,
          { type: 'delete-notes', ids: editor.session.selection },
          { selection: [] },
        );
        if (result.ok) editor = result.value;
        else addNotice(result.error.message);
        return;
      }
      case 'undo':
        editor = undo(editor);
        return;
      case 'redo':
        editor = redo(editor);
        return;
      case 'seek-previous-grid':
        seek(-1);
        return;
      case 'seek-next-grid':
        seek(1);
        return;
      case 'cancel':
        cancelSelectionOrGesture();
        return;
      case 'toggle-playback':
        return;
    }
  }

  return {
    getSnapshot(): AppSnapshot {
      return snapshot;
    },
    subscribe(listener: () => void): () => void {
      if (disposed) return () => undefined;
      listeners.add(listener);
      let subscribed = true;
      return () => {
        if (!subscribed) return;
        subscribed = false;
        listeners.delete(listener);
      };
    },
    dispatch(intent: EditorIntent): void {
      if (disposed) return;
      const previousEditor = editor;
      const previousGesture = gesture;
      const previousSize = size;
      const previousNotices = notices;

      switch (intent.type) {
        case 'pointer-down':
          pointerDown(intent);
          break;
        case 'pointer-move':
          applyGestureInput({
            type: 'move',
            pointerId: intent.pointerId,
            point: intent.point,
          });
          break;
        case 'pointer-up':
          applyGestureInput({
            type: 'end',
            pointerId: intent.pointerId,
            point: intent.point,
          });
          break;
        case 'cancel-gesture':
          applyGestureInput({ type: 'cancel', reason: intent.reason });
          break;
        case 'shortcut':
          shortcut(intent);
          break;
        case 'set-head-after-insert':
          updateSession({ headAfterInsert: intent.value });
          break;
        case 'set-snap-enabled':
          updateSession({ snapEnabled: intent.value });
          break;
        case 'resize':
          if (!sameSize(size, intent.size))
            size = Object.freeze({ ...intent.size });
          break;
      }
      publishIfChanged(
        previousEditor,
        previousGesture,
        previousSize,
        previousNotices,
      );
    },
    dispose(): void {
      if (disposed) return;
      disposed = true;
      listeners.clear();
    },
  };
}
