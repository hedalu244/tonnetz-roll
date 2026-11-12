import {
  isTrackEditable,
  commitEdit,
  scrollExtents,
  scrollPitch,
  scrollTime,
  editorAreaLayout,
  panTonnetz,
  zoomPitch,
  zoomTime,
} from '../application/editor';
import type {
  AppSnapshot,
  AuditionRequest,
  CancelReason,
  EditorIntent,
  GestureInput,
  GestureModifiers,
  GestureState,
  LoopRangeStart,
  NoteInputStart,
  NoteEditStart,
  TimeRangeStart,
  VelocityCurveStart,
  VelocityEditStart,
} from '../application/interaction';
import {
  resolveGestureOptions,
  resolvePointerBinding,
  isButtonPointerInput,
} from '../application/config';
import type {
  GestureOptions,
  ModifierKey,
  MousePreferences,
  PointerModifiers,
  PointerContext,
  ResolvedPointerBinding,
  ShortcutCommand,
} from '../application/config';
import {
  gestureMarquee,
  isNoteMoveGesture,
  reduceGesture,
} from '../application/interaction';
import type { EditorArea, EditorScene, Hit } from '../application/scene';
import { editableNoteRects, hitTest } from '../application/scene';
import { representativeProjection, tickToX, xToTick } from '../core/geometry';
import type { Point, Rect, SnapPolicy } from '../core/geometry';
import { makeDuration, makeNoteId, makeVelocity } from '../core/model';
import type {
  LatticePitch,
  MidiNote,
  NoteId,
  Tick,
  TrackId,
} from '../core/model';
import { pitchFromMidi, pitchToMidi } from '../core/pitch';
import { gridCellAt, gridMap } from '../core/timeline';
import {
  noteChangedByCommit,
  notesAddedByCommit,
  rememberNote,
} from './input-memory';
import { commitEditWithOverlap } from './note-overlap';
import type { EditorRuntimeContext } from './context';
import type { createHead } from './head';
import type { createNoteCommands } from './note-commands';
import type { createTracks } from './tracks';

type AutoScrollScope = 'input' | 'move' | 'resize' | 'marquee' | 'time-range';

type AutoScrollState = {
  pointerId: number;
  point: Point;
  modifiers: GestureModifiers;
  scrollPitch: boolean;
  marginPx: number;
  maxSpeedPxPerFrame: number;
  offsetX: number;
  offsetY: number;
  cleanup: (() => void) | null;
};

type PointerPress = Readonly<{
  pointerId: number;
  area: EditorArea;
  button: 'left' | 'middle' | 'right';
  buttons: number;
  cancelled: boolean;
  dragged: boolean;
  dragActionStarted: boolean;
  dragCandidate: boolean;
  point: Point;
  lastPoint: Point;
  scene: EditorScene;
  hit: Hit | null;
  context: PointerContext;
  selection: readonly NoteId[];
  mouse: MousePreferences;
  modifiers: PointerModifiers;
  click: ResolvedPointerBinding | null;
  drag: ResolvedPointerBinding | null;
}>;

type SelectionOperation = Extract<
  ResolvedPointerBinding['action'],
  { kind: 'select' }
>['operation'];

function selectionForOperation(
  selection: readonly NoteId[],
  targets: readonly NoteId[],
  operation: SelectionOperation,
  selectedNoteClick: MousePreferences['editing']['selectedNoteClick'],
  clickedNoteId: NoteId | null,
): readonly NoteId[] {
  if (
    operation === 'replace' &&
    clickedNoteId !== null &&
    selectedNoteClick === 'preserve' &&
    selection.includes(clickedNoteId)
  )
    return selection;
  if (operation === 'replace') return Object.freeze([...targets]);
  if (operation === 'add') {
    const next = [...selection];
    for (const id of targets) if (!next.includes(id)) next.push(id);
    return Object.freeze(next);
  }
  const targetSet = new Set(targets);
  if (operation === 'remove')
    return Object.freeze(selection.filter((id) => !targetSet.has(id)));
  return Object.freeze([
    ...selection.filter((id) => !targetSet.has(id)),
    ...targets.filter((id) => !selection.includes(id)),
  ]);
}

type DragZoomState = Readonly<{
  pointerId: number;
  startPoint: Point;
  startViewport: AppSnapshot['editor']['session']['viewport'];
  anchor: Point;
  scale: number;
  inputAxis: 'x' | 'y';
  axis: 'time' | 'pitch';
  started: boolean;
}>;

type DragPanState = Readonly<{
  pointerId: number;
  startPoint: Point;
  lastPoint: Point;
  axis: 'time' | 'pitch' | 'both' | 'tonnetz-x';
  timeScale: number;
  pitchScale: number;
  tonnetzScale: number;
  started: boolean;
}>;

type ResolvedInputStart = Readonly<{
  pitch: LatticePitch;
  anchor: Tick;
  anchorOffsetPx: number;
  options: GestureOptions;
  pitchTracking: NoteInputStart['pitchTracking'];
}>;

type GestureActionInput =
  | Readonly<{
      type: 'move';
      pointerId: number;
      point: Point;
      modifiers: GestureModifiers;
    }>
  | Readonly<{
      type: 'end';
      pointerId: number;
      point: Point;
      modifiers: GestureModifiers;
    }>
  | Extract<GestureInput, { type: 'cancel' }>;

type PointerDependencies = Readonly<{
  head: Pick<
    ReturnType<typeof createHead>,
    'beginScrub' | 'moveHead' | 'moveScrub' | 'endScrub' | 'cancelHeadScrub'
  >;
  notes: Pick<
    ReturnType<typeof createNoteCommands>,
    'noteEditTargets' | 'makeNoteIds' | 'changeVelocity'
  >;
  tracks: Pick<ReturnType<typeof createTracks>, 'trackOf'>;
  getSnapshot(): AppSnapshot;
  makeScene(): EditorScene;
  handleAudition(request: AuditionRequest | null): void;
  viewportContext(): Parameters<typeof scrollExtents>[1];
  mouse(): MousePreferences;
  openContextMenu(point: Point, targetId: NoteId | null): void;
  runShortcut(command: ShortcutCommand): void;
}>;

function gestureOptions(
  mouse: MousePreferences,
  scope: 'input' | 'move' | 'resize' | 'marquee' | 'time-range',
  modifiers: PointerModifiers,
  snapEnabled: boolean,
  consumedModifiers: readonly ('ctrl' | 'shift' | 'alt' | 'meta')[] = [],
  consumedKeys: readonly string[] = [],
): GestureOptions {
  const result = resolveGestureOptions(mouse, {
    scope,
    modifiers,
    consumedModifiers,
    consumedKeys,
    snapEnabled,
    baseAxis: mouse.editing.moveAxis,
    baseSelectionOperation: 'replace',
  });
  return result.ok
    ? result.value
    : Object.freeze({
        duplicate: false,
        axis: mouse.editing.moveAxis,
        snap: snapEnabled,
        selectionOperation: 'replace',
      });
}

function samePoint(left: Point, right: Point): boolean {
  return left.x === right.x && left.y === right.y;
}

function navigationScale(
  response: MousePreferences['navigation']['scroll']['time'],
): number {
  return response.gain * (response.reverse ? -1 : 1);
}

function sameNoteSet(
  left: readonly NoteId[],
  right: readonly NoteId[],
): boolean {
  return left.length === right.length && left.every((id) => right.includes(id));
}

function sameRect(left: Rect, right: Rect): boolean {
  return (
    left.x === right.x &&
    left.y === right.y &&
    left.width === right.width &&
    left.height === right.height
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

type ActiveNoteEditState = Extract<GestureState, { kind: 'note-edit' }>;

function sameNoteEditResults(
  left: ActiveNoteEditState,
  right: ActiveNoteEditState,
): boolean {
  return (
    left.results.length === right.results.length &&
    left.results.every((note, index) => {
      const other = right.results[index];
      return (
        other !== undefined &&
        note.start === other.start &&
        note.duration === other.duration
      );
    })
  );
}

function sameGesturePreview(left: GestureState, right: GestureState): boolean {
  if (left.status !== 'active' || right.status !== 'active')
    return left.status === right.status;
  if (left.kind !== right.kind || left.context !== right.context) return false;
  if (left.kind === 'marquee' && right.kind === 'marquee') {
    return (
      (left.rect === null
        ? right.rect === null
        : right.rect !== null && sameRect(left.rect, right.rect)) &&
      sameSelection(left.selection, right.selection)
    );
  }
  if (left.kind === 'time-range' && right.kind === 'time-range') {
    return (
      (left.rect === null
        ? right.rect === null
        : right.rect !== null && sameRect(left.rect, right.rect)) &&
      sameSelection(left.selection, right.selection)
    );
  }
  if (left.kind === 'loop-range' && right.kind === 'loop-range') {
    return (
      (left.rect === null
        ? right.rect === null
        : right.rect !== null && sameRect(left.rect, right.rect)) &&
      left.loopRange?.start === right.loopRange?.start &&
      left.loopRange?.end === right.loopRange?.end
    );
  }
  if (left.kind === 'note-edit' && right.kind === 'note-edit') {
    if (left.context.kind !== right.context.kind) return false;
    if (isNoteMoveGesture(left))
      return (
        isNoteMoveGesture(right) &&
        left.dragged === right.dragged &&
        left.copy === right.copy &&
        left.initialAxis === right.initialAxis &&
        left.semitones === right.semitones &&
        sameNoteEditResults(left, right)
      );
    return (
      !isNoteMoveGesture(right) &&
      left.dragged === right.dragged &&
      left.resizeSide === right.resizeSide &&
      left.resizeNext === right.resizeNext &&
      sameNoteEditResults(left, right)
    );
  }
  if (left.kind === 'velocity-edit' && right.kind === 'velocity-edit') {
    return (
      left.results.length === right.results.length &&
      left.results.every(
        (note, index) => note.velocity === right.results[index]?.velocity,
      )
    );
  }
  if (left.kind !== 'input' || right.kind !== 'input') return false;
  return (
    left.dragged === right.dragged &&
    left.preview.direction === right.preview.direction &&
    left.preview.start === right.preview.start &&
    left.preview.duration === right.preview.duration &&
    left.preview.pitch.basisId === right.preview.pitch.basisId &&
    left.preview.pitch.coord.u === right.preview.pitch.coord.u &&
    left.preview.pitch.coord.v === right.preview.pitch.coord.v &&
    (left.preview.sourcePoint === null
      ? right.preview.sourcePoint === null
      : right.preview.sourcePoint !== null &&
        samePoint(left.preview.sourcePoint, right.preview.sourcePoint))
  );
}

export function createPointer(
  context: EditorRuntimeContext,
  dependencies: PointerDependencies,
): Readonly<{
  marquee(): Rect | null;
  applyGestureInput(input: GestureActionInput): void;
  cancelGesture(reason: CancelReason): void;
  clearPress(): void;
  isNavigationActive(): boolean;
  gestureOverlapPolicy(): MousePreferences['editing']['overlap'] | null;
  handleIntent(intent: EditorIntent): boolean;
}> {
  let autoScroll: AutoScrollState | null = null;
  let gestureMouse: MousePreferences | null = null;
  let consumedModifiers: readonly ModifierKey[] = Object.freeze([]);
  let consumedKeys: readonly string[] = Object.freeze([]);
  let gestureSnapEnabled = false;
  let pointerPress: PointerPress | null = null;
  let releasedPress: PointerPress | null = null;
  let previousClick: PointerPress | null = null;
  let dragZoom: DragZoomState | null = null;
  let dragPan: DragPanState | null = null;
  let velocityWheelRemainder = 0;
  let velocityWheelDirection: -1 | 1 | null = null;
  let velocityWheelTarget: readonly NoteId[] | null = null;
  let velocityWheelFine: boolean | null = null;

  function resetVelocityWheel(): void {
    velocityWheelRemainder = 0;
    velocityWheelDirection = null;
    velocityWheelTarget = null;
    velocityWheelFine = null;
  }

  function zoomAnchor(
    axis: 'time' | 'pitch',
    mouse: MousePreferences,
    point: Point,
    scene: EditorScene,
  ): Point {
    const roll = scene.geometry.layout.roll;
    if (axis === 'time') {
      const anchor = mouse.navigation.timeZoomAnchor;
      return Object.freeze({
        x:
          anchor === 'pointer'
            ? point.x
            : anchor === 'center'
              ? roll.x + roll.width / 2
              : tickToX(
                  scene.geometry.timeAxis,
                  context.editor.session.editHead,
                ),
        y: point.y,
      });
    }
    return Object.freeze({
      x: point.x,
      y:
        mouse.navigation.pitchZoomAnchor === 'pointer'
          ? point.y
          : roll.y + roll.height / 2,
    });
  }

  function velocityWheelTargets(hit: Hit | null): readonly NoteId[] | null {
    const noteId =
      hit?.kind === 'note' || hit?.kind === 'velocity-stem' ? hit.id : null;
    if (noteId === null) return null;
    const selection = context.editor.session.selection;
    if (selection.includes(noteId)) {
      const selected = new Set(selection);
      return Object.freeze(
        context.editor.project.notes
          .filter(({ id }) => selected.has(id))
          .map(({ id }) => id),
      );
    }
    return Object.freeze([noteId]);
  }

  function applyVelocityWheel(
    hit: Hit | null,
    fine: boolean,
    delta: number,
  ): void {
    const targets = velocityWheelTargets(hit);
    if (targets === null || targets.length === 0) {
      resetVelocityWheel();
      return;
    }
    if (
      velocityWheelFine !== fine ||
      velocityWheelTarget === null ||
      !sameNoteSet(velocityWheelTarget, targets)
    ) {
      velocityWheelRemainder = 0;
      velocityWheelDirection = null;
    }
    velocityWheelFine = fine;
    velocityWheelTarget = targets;

    const direction: -1 | 1 | null = delta < 0 ? 1 : delta > 0 ? -1 : null;
    if (
      direction !== null &&
      velocityWheelDirection !== null &&
      direction !== velocityWheelDirection
    )
      velocityWheelRemainder = 0;
    if (direction !== null) velocityWheelDirection = direction;

    const total =
      velocityWheelRemainder -
      delta / context.initial.interaction.velocityWheelStepPx;
    const steps = Math.trunc(total);
    velocityWheelRemainder = total - steps;
    if (steps === 0) return;
    const increment = fine ? 1 : context.initial.interaction.velocityKeyStep;
    dependencies.notes.changeVelocity(targets, steps * increment);
  }

  function marquee(): Rect | null {
    const rect = gestureMarquee(context.state.gesture);
    if (rect === null) return null;
    return Object.freeze({
      ...rect,
      x: rect.x - (autoScroll?.offsetX ?? 0),
      y: rect.y - (autoScroll?.offsetY ?? 0),
    });
  }

  function gestureOverlapPolicy():
    MousePreferences['editing']['overlap'] | null {
    const gesture = context.state.gesture;
    if (
      gesture.status !== 'active' ||
      (gesture.kind !== 'input' && gesture.kind !== 'note-edit') ||
      gestureMouse === null
    )
      return null;
    return gestureMouse.editing.overlap;
  }

  function stopAutoScroll(): void {
    const active = autoScroll;
    autoScroll = null;
    active?.cleanup?.();
  }

  function edgeSpeed(
    position: number,
    start: number,
    end: number,
    margin: number,
    maximum: number,
  ): number {
    if (position < start + margin)
      return -maximum * Math.min(1, (start + margin - position) / margin);
    if (position > end - margin)
      return maximum * Math.min(1, (position - (end - margin)) / margin);
    return 0;
  }

  function updateInputMemoryAfterGesture(
    previous: GestureState,
    before: AppSnapshot['editor']['project'],
    after: AppSnapshot['editor']['project'],
    startedWithMouse: MousePreferences | null,
  ): void {
    if (previous.status !== 'active') return;
    if (previous.kind === 'input') {
      const added = notesAddedByCommit(before, after);
      const note = added.find(({ id }) => id === previous.context.noteId);
      if (note !== undefined) rememberNote(context.state.inputMemory, note);
      return;
    }
    if (previous.kind === 'note-edit') {
      if (
        (previous.context.kind === 'resize-start' ||
          previous.context.kind === 'resize-end') &&
        startedWithMouse !== null &&
        startedWithMouse.editing.clickLength.kind === 'remember' &&
        startedWithMouse.editing.clickLength.from !== 'input'
      ) {
        const note = noteChangedByCommit(
          before,
          after,
          previous.context.grabbedId,
          'duration',
        );
        if (note !== null) context.state.inputMemory.length = note.duration;
      }
      return;
    }
    if (previous.kind === 'velocity-edit') {
      const note = noteChangedByCommit(
        before,
        after,
        previous.context.grabbedId,
        'velocity',
      );
      if (note !== null) context.state.inputMemory.velocity = note.velocity;
    }
  }

  function applyGestureInput(input: GestureActionInput): void {
    let adjustedPoint: Point | null = null;
    const auto = autoScroll;
    if (input.type === 'cancel') {
      stopAutoScroll();
    } else if (auto !== null && input.pointerId === auto.pointerId) {
      auto.point = input.point;
      auto.modifiers = input.modifiers;
      adjustedPoint = Object.freeze({
        x: input.point.x + auto.offsetX,
        y: input.point.y + auto.offsetY,
      });
      if (input.type === 'end') stopAutoScroll();
    }
    const previous = context.state.gesture;
    const startedWithMouse = gestureMouse;
    let transition;
    if (input.type === 'cancel') {
      transition = reduceGesture(previous, input);
    } else if (previous.status !== 'active') {
      transition = reduceGesture(previous, {
        type: input.type,
        pointerId: input.pointerId,
        point: input.point,
        options: Object.freeze({
          duplicate: false,
          axis: 'free',
          snap: false,
          selectionOperation: 'replace',
        }),
      });
    } else {
      const active = previous;
      let scope: 'input' | 'move' | 'resize' | 'marquee' | 'time-range' | null =
        null;
      let snap = false;
      if (active.kind === 'input') {
        scope = 'input';
        snap = gestureSnapEnabled;
      } else if (active.kind === 'note-edit') {
        scope = active.context.kind === 'move' ? 'move' : 'resize';
        snap = gestureSnapEnabled;
      } else if (active.kind === 'marquee' || active.kind === 'time-range') {
        scope = active.kind;
        snap = gestureSnapEnabled;
      }
      if (scope === null || gestureMouse === null) {
        transition = reduceGesture(previous, {
          type: input.type,
          pointerId: input.pointerId,
          point: input.point,
          options: Object.freeze({
            duplicate: false,
            axis: 'free',
            snap: false,
            selectionOperation: 'replace',
          }),
        });
      } else {
        const options = gestureOptions(
          gestureMouse,
          scope,
          input.modifiers,
          snap,
          consumedModifiers,
          consumedKeys,
        );
        transition = reduceGesture(previous, {
          type: input.type,
          pointerId: input.pointerId,
          point: adjustedPoint ?? input.point,
          options,
        });
      }
    }
    const nextGesture =
      input.type === 'move' && sameGesturePreview(previous, transition.state)
        ? previous
        : transition.state;
    context.state.gesture = nextGesture;
    if (nextGesture.status !== 'active') {
      stopAutoScroll();
      gestureMouse = null;
      consumedModifiers = Object.freeze([]);
      consumedKeys = Object.freeze([]);
      gestureSnapEnabled = false;
    }
    dependencies.handleAudition(transition.audition);

    if (transition.commit !== null) {
      if ('loopRange' in transition.commit) {
        if (transition.commit.loopRange === null)
          context.updateSession({ loop: null });
        else
          context.updateSession({
            loop: transition.commit.loopRange,
            loopEnabled: true,
          });
      } else if (transition.commit.command === null) {
        const selection = transition.commit.after.selection;
        if (
          selection !== undefined &&
          selection !== 'affected' &&
          selection !== 'add-affected'
        )
          context.updateSession({ selection });
      } else {
        const before = context.editor.project;
        const overlapPolicy =
          previous.status === 'active' &&
          (previous.kind === 'input' || previous.kind === 'note-edit') &&
          startedWithMouse !== null
            ? startedWithMouse.editing.overlap
            : 'preserve';
        const result = commitEditWithOverlap(
          context.editor,
          transition.commit.command,
          transition.commit.after,
          overlapPolicy,
        );
        if (result.ok) {
          context.editor = result.value;
          if (result.notice !== undefined) context.addNotice(result.notice);
          updateInputMemoryAfterGesture(
            previous,
            before,
            result.value.project,
            startedWithMouse,
          );
        } else context.addNotice(result.error.message);
      }
    }
  }

  function cancelGesture(reason: CancelReason): void {
    const hadPress = pointerPress !== null;
    if (context.state.gesture.status === 'active')
      applyGestureInput({ type: 'cancel', reason });
    pointerPress = null;
    dragZoom = null;
    dragPan = null;
    if (hadPress) {
      releasedPress = null;
      previousClick = null;
    }
  }

  function clearPress(): void {
    pointerPress = null;
    releasedPress = null;
    previousClick = null;
    dragZoom = null;
    dragPan = null;
    consumedModifiers = Object.freeze([]);
    consumedKeys = Object.freeze([]);
    resetVelocityWheel();
  }

  function runAutoScrollFrame(state: AutoScrollState): void {
    const gesture = context.state.gesture;
    if (
      autoScroll !== state ||
      gesture.status !== 'active' ||
      (gesture.kind !== 'input' &&
        gesture.kind !== 'note-edit' &&
        gesture.kind !== 'marquee' &&
        gesture.kind !== 'time-range')
    ) {
      stopAutoScroll();
      return;
    }
    const crossedThreshold =
      (gesture.kind === 'input' && gesture.dragged) ||
      (gesture.kind === 'note-edit' && gesture.dragged) ||
      ((gesture.kind === 'marquee' || gesture.kind === 'time-range') &&
        gesture.rect !== null);
    if (!crossedThreshold) return;
    const bounds = dependencies.makeScene().geometry.layout.roll;
    const marginX = Math.min(state.marginPx, bounds.width / 2);
    const marginY = Math.min(state.marginPx, bounds.height / 2);
    const maximum = state.maxSpeedPxPerFrame;
    if (
      !Number.isFinite(marginX) ||
      marginX <= 0 ||
      !Number.isFinite(marginY) ||
      marginY <= 0 ||
      !Number.isFinite(maximum) ||
      maximum <= 0
    )
      return;
    const deltaX = edgeSpeed(
      state.point.x,
      bounds.x,
      bounds.x + bounds.width,
      marginX,
      maximum,
    );
    const deltaY = state.scrollPitch
      ? edgeSpeed(
          state.point.y,
          bounds.y,
          bounds.y + bounds.height,
          marginY,
          maximum,
        )
      : 0;
    if (deltaX === 0 && deltaY === 0) return;

    const previousViewport = context.editor.session.viewport;
    const viewport = dependencies.viewportContext();
    const horizontal = scrollTime(previousViewport, viewport, deltaX);
    if (!horizontal.ok) return;
    const vertical = scrollPitch(horizontal.value, viewport, deltaY);
    if (!vertical.ok || vertical.value === previousViewport) return;
    context.updateSession({ viewport: vertical.value });
    state.offsetX +=
      (vertical.value.scrollTick - previousViewport.scrollTick) *
      previousViewport.pixelsPerTick;
    state.offsetY += vertical.value.scrollY - previousViewport.scrollY;
    applyGestureInput({
      type: 'move',
      pointerId: state.pointerId,
      point: state.point,
      modifiers: state.modifiers,
    });
    context.publishSnapshot();
  }

  function startAutoScroll(
    pointerId: number,
    point: Point,
    modifiers: GestureModifiers,
    mouse: MousePreferences,
    scope: AutoScrollScope,
    scrollPitch: boolean,
  ): void {
    const gesture = context.state.gesture;
    if (
      gesture.status !== 'active' ||
      (gesture.kind !== 'input' &&
        gesture.kind !== 'note-edit' &&
        gesture.kind !== 'marquee' &&
        gesture.kind !== 'time-range')
    )
      return;
    const settings = mouse.navigation.autoScroll;
    const enabled =
      scope === 'time-range' ? settings.timeRange : settings[scope];
    if (!enabled) return;
    stopAutoScroll();
    const state: AutoScrollState = {
      pointerId,
      point,
      modifiers,
      scrollPitch,
      marginPx: settings.marginPx,
      maxSpeedPxPerFrame: settings.maxSpeedPxPerFrame,
      offsetX: 0,
      offsetY: 0,
      cleanup: null,
    };
    autoScroll = state;
    try {
      state.cleanup = context.ports.timers.onFrame(() =>
        runAutoScrollFrame(state),
      );
    } catch {
      autoScroll = null;
      context.addNotice('自動スクロールを開始できませんでした。');
    }
  }

  function snapPolicy(rounding: SnapPolicy['rounding']): SnapPolicy {
    return {
      enabled: context.editor.session.snapEnabled,
      grid: gridMap(
        context.editor.project,
        context.editor.session.grid,
        context.initial.timelineDefaults,
      ),
      rounding,
    };
  }

  function beginGesture(
    point: Point,
    pointerId: number,
    pitch: LatticePitch,
    anchor: Tick,
    trackId: TrackId,
    scene: EditorScene,
    anchorOffsetPx: number,
    mousePreferences: MousePreferences,
    options: GestureOptions,
    consumed: readonly ModifierKey[] = Object.freeze([]),
    consumedKeyValues: readonly string[] = Object.freeze([]),
    pitchTracking: NoteInputStart['pitchTracking'] = null,
  ): void {
    const snap = snapPolicy('nearest');
    const gridDuration = gridCellAt(snap.grid, anchor);
    const editing = mousePreferences.editing;
    const clickLength = editing.clickLength;
    const rememberedDuration = context.state.inputMemory.length;
    const clickDurationValue =
      clickLength.kind === 'fixed'
        ? Math.max(
            1,
            Math.round(
              (context.editor.project.ppq * clickLength.beats.numerator) /
                clickLength.beats.denominator,
            ),
          )
        : clickLength.kind === 'remember' && rememberedDuration !== null
          ? rememberedDuration
          : gridDuration;
    const clickDuration = makeDuration(clickDurationValue);
    const minDuration = makeDuration(
      context.initial.interaction.minDurationTicks,
    );
    const velocity = makeVelocity(
      editing.inputVelocityMode === 'remember' &&
        context.state.inputMemory.velocity !== null
        ? context.state.inputMemory.velocity
        : editing.inputVelocity,
    );
    const noteId = makeNoteId(context.ports.nextNoteId());
    if (!clickDuration.ok) {
      context.addNotice(clickDuration.error.message);
      return;
    }
    if (!minDuration.ok) {
      context.addNotice(minDuration.error.message);
      return;
    }
    if (!velocity.ok) {
      context.addNotice(velocity.error.message);
      return;
    }
    if (!noteId.ok) {
      context.addNotice(noteId.error.message);
      return;
    }

    gestureMouse = mousePreferences;
    consumedModifiers = consumed;
    consumedKeys = consumedKeyValues;
    gestureSnapEnabled = context.editor.session.snapEnabled;
    const transition = reduceGesture(context.state.gesture, {
      type: 'begin',
      context: {
        kind: 'input',
        pointerId,
        startPoint: point,
        pitch,
        anchor,
        anchorOffsetPx,
        trackId,
        velocity: velocity.value,
        noteId: noteId.value,
        pixelsPerTick: scene.geometry.timeAxis.pixelsPerTick,
        durationPolicy: {
          clickDuration: clickDuration.value,
          minDuration: minDuration.value,
          dragThresholdPx: context.initial.interaction.dragThresholdPx,
          snap,
        },
        headAfterInsert: context.editor.session.headAfterInsert,
        afterInputSelection: mousePreferences.editing.afterInputSelection,
        direction: editing.inputDirection,
        pitchTracking,
        options,
      },
    });
    context.state.gesture = transition.state;
    dependencies.handleAudition(transition.audition);
  }

  function pitchForMidi(
    scene: EditorScene,
    midi: MidiNote,
  ): LatticePitch | null {
    const transform = scene.geometry.tonnetz;
    if (transform === null) {
      context.addNotice('現在の表示設定では音高の代表座標を求められません。');
      return null;
    }
    const result = pitchFromMidi(
      context.editor.project.space,
      midi,
      context.initial.midiReference,
      representativeProjection(transform),
    );
    if (!result.ok) {
      context.addNotice(result.error.message);
      return null;
    }
    return result.value;
  }

  function pointerContextFor(
    area: EditorArea,
    hit: Hit | null,
  ): PointerContext {
    if (hit?.kind === 'note')
      return hit.zone === 'start'
        ? 'note-left-edge'
        : hit.zone === 'end'
          ? 'note-right-edge'
          : 'note-body';
    if (hit?.kind === 'velocity-stem') return 'velocity-tip';
    if (area === 'velocity') return 'velocity-background';
    if (hit?.kind === 'timeline-mark') return 'time-marker';
    if (hit?.kind === 'timeline' || area === 'ruler') return 'time-axis';
    if (hit?.kind === 'key' || area === 'keyboard') return 'keyboard';
    if (hit?.kind === 'tonnetz-node' || area === 'tonnetz')
      return 'tonnetz-node';
    return 'roll-empty';
  }

  function resolvePress(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
    scene: EditorScene,
    hit: Hit | null,
  ): PointerPress {
    const mouse = dependencies.mouse();
    const contextTarget = pointerContextFor(intent.area, hit);
    const clickResult = resolvePointerBinding(mouse, {
      context: contextTarget,
      trigger: { kind: 'click', button: intent.button },
      modifiers: intent.modifiers,
    });
    const dragResult = resolvePointerBinding(mouse, {
      context: contextTarget,
      trigger: { kind: 'drag', button: intent.button },
      modifiers: intent.modifiers,
    });
    const point = Object.freeze({ ...intent.point });
    const press: PointerPress = Object.freeze({
      pointerId: intent.pointerId,
      area: intent.area,
      button: intent.button,
      buttons: intent.buttons,
      cancelled: false,
      dragged: false,
      dragActionStarted: false,
      dragCandidate: false,
      point,
      lastPoint: point,
      scene,
      hit,
      context: contextTarget,
      selection: Object.freeze([...context.editor.session.selection]),
      mouse,
      modifiers: Object.freeze({
        ...intent.modifiers,
        ...(intent.modifiers.keys === undefined
          ? {}
          : { keys: Object.freeze([...intent.modifiers.keys]) }),
      }),
      click:
        clickResult.ok && clickResult.value !== null ? clickResult.value : null,
      drag:
        dragResult.ok && dragResult.value !== null ? dragResult.value : null,
    });
    pointerPress = press;
    return press;
  }

  function handleWheel(
    intent: Extract<EditorIntent, { type: 'pointer-wheel' }>,
  ): void {
    if (context.isGestureActive()) return;
    const scene = dependencies.getSnapshot().scene;
    const hit = hitTest(scene, intent.area, intent.point);
    const mouse = dependencies.mouse();
    const resolved = resolvePointerBinding(mouse, {
      context: pointerContextFor(intent.area, hit),
      trigger: { kind: 'wheel' },
      modifiers: intent.modifiers,
      deltaX: intent.deltaX,
      deltaY: intent.deltaY,
    });
    if (!resolved.ok || resolved.value === null) return;
    const { action, trigger } = resolved.value;
    if (trigger.kind !== 'wheel') return;
    const source = trigger.source;
    if (action.kind !== 'velocity-wheel') resetVelocityWheel();
    if (action.kind === 'pan' || action.kind === 'zoom')
      context.suspendFollowPlayback();
    const deltaFor = (source: 'x' | 'y' | 'y-or-x' | 'xy'): number =>
      source === 'x'
        ? intent.deltaX
        : source === 'y'
          ? intent.deltaY
          : source === 'y-or-x'
            ? intent.deltaY === 0
              ? intent.deltaX
              : intent.deltaY
            : 0;
    if (action.kind === 'velocity-wheel') {
      applyVelocityWheel(hit, action.fine, deltaFor(source));
      return;
    }
    const previous = context.editor.session.viewport;
    const viewport = dependencies.viewportContext();
    let result: ReturnType<typeof scrollTime>;
    if (action.kind === 'pan') {
      const axis = source === 'xy' ? 'both' : action.axis;
      if (axis === 'time')
        result = scrollTime(
          previous,
          viewport,
          deltaFor(source) * navigationScale(mouse.navigation.scroll.time),
        );
      else if (axis === 'pitch')
        result = scrollPitch(
          previous,
          viewport,
          deltaFor(source) * navigationScale(mouse.navigation.scroll.pitch),
        );
      else if (axis === 'tonnetz-x')
        result = panTonnetz(
          previous,
          -deltaFor(source) * navigationScale(mouse.navigation.scroll.tonnetz),
        );
      else {
        const horizontal = scrollTime(
          previous,
          viewport,
          (source === 'xy' ? intent.deltaX : deltaFor(source)) *
            navigationScale(mouse.navigation.scroll.time),
        );
        if (!horizontal.ok) {
          context.addNotice(horizontal.error.message);
          return;
        }
        result = scrollPitch(
          horizontal.value,
          viewport,
          (source === 'xy' ? intent.deltaY : deltaFor(source)) *
            navigationScale(mouse.navigation.scroll.pitch),
        );
      }
    } else if (action.kind === 'zoom') {
      const delta = deltaFor(source);
      const factor =
        context.initial.view.zoomWheelBase **
        ((-delta / context.initial.view.zoomWheelDelta) *
          navigationScale(mouse.navigation.wheelZoom[action.axis]));
      const anchor = zoomAnchor(action.axis, mouse, intent.point, scene);
      result =
        action.axis === 'time'
          ? zoomTime(previous, viewport, factor, anchor.x)
          : zoomPitch(previous, viewport, factor, anchor.y);
    } else {
      return;
    }
    if (!result.ok) context.addNotice(result.error.message);
    else if (result.value !== previous)
      context.updateSession({ viewport: result.value });
  }

  function updateDragZoom(point: Point): void {
    const active = dragZoom;
    if (active === null) return;
    const distance = Math.hypot(
      point.x - active.startPoint.x,
      point.y - active.startPoint.y,
    );
    if (
      distance <= context.initial.interaction.dragThresholdPx &&
      !active.started
    )
      return;
    dragZoom = Object.freeze({
      ...active,
      started: active.started || distance > 0,
    });
    const delta =
      active.inputAxis === 'x'
        ? point.x - active.startPoint.x
        : point.y - active.startPoint.y;
    const factor =
      context.initial.view.zoomWheelBase **
      ((delta / context.initial.view.zoomWheelDelta) * active.scale);
    const viewport = dependencies.viewportContext();
    const result =
      active.axis === 'time'
        ? zoomTime(active.startViewport, viewport, factor, active.anchor.x)
        : zoomPitch(active.startViewport, viewport, factor, active.anchor.y);
    if (!result.ok) context.addNotice(result.error.message);
    else context.updateSession({ viewport: result.value });
  }

  function updateDragPan(point: Point): void {
    const active = dragPan;
    if (active === null) return;
    const distance = Math.hypot(
      point.x - active.startPoint.x,
      point.y - active.startPoint.y,
    );
    if (
      distance <= context.initial.interaction.dragThresholdPx &&
      !active.started
    )
      return;
    const previousPoint = active.started ? active.lastPoint : active.startPoint;
    dragPan = Object.freeze({ ...active, lastPoint: point, started: true });
    const viewport = dependencies.viewportContext();
    const dx = point.x - previousPoint.x;
    const dy = point.y - previousPoint.y;
    let result: ReturnType<typeof scrollTime>;
    if (active.axis === 'tonnetz-x') {
      result = panTonnetz(
        context.editor.session.viewport,
        dx * active.tonnetzScale,
      );
    } else {
      const horizontal =
        active.axis === 'pitch'
          ? { ok: true as const, value: context.editor.session.viewport }
          : scrollTime(
              context.editor.session.viewport,
              viewport,
              -dx * active.timeScale,
            );
      if (!horizontal.ok) {
        context.addNotice(horizontal.error.message);
        return;
      }
      result =
        active.axis === 'time'
          ? horizontal
          : scrollPitch(horizontal.value, viewport, -dy * active.pitchScale);
    }
    if (!result.ok) context.addNotice(result.error.message);
    else if (result.value !== context.editor.session.viewport)
      context.updateSession({ viewport: result.value });
  }

  function beginNoteEdit(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
    hit: Extract<Hit, { kind: 'note' }>,
    scene: EditorScene,
  ): void {
    const press = pointerPress;
    if (press === null || press.pointerId !== intent.pointerId) return;
    const mousePreferences = press.mouse;
    const clickAction = press.click?.action;
    const dragAction = press.drag?.action;
    const currentSelection = press.selection;
    const selected = currentSelection.includes(hit.id);
    let clickSelection: readonly NoteId[] | null = null;
    if (clickAction?.kind === 'select') {
      clickSelection = selectionForOperation(
        currentSelection,
        [hit.id],
        clickAction.operation,
        mousePreferences.editing.selectedNoteClick,
        hit.id,
      );
      if (
        !selected &&
        (clickAction.operation === 'replace' || clickAction.operation === 'add')
      )
        context.updateSession({ selection: clickSelection });
    }
    const transform = scene.geometry.tonnetz;
    if (transform === null) {
      context.addNotice('現在の表示設定では音高の代表座標を求められません。');
      return;
    }
    const targetIds = selected ? currentSelection : [hit.id];
    const orderedIds = [hit.id, ...targetIds.filter((id) => id !== hit.id)];
    const targets = dependencies.notes.noteEditTargets(orderedIds);
    if (targets === null) return;
    const grabbed = targets.find(({ note }) => note.id === hit.id);
    if (grabbed === undefined) return;
    const minDuration = makeDuration(
      context.initial.interaction.minDurationTicks,
    );
    if (!minDuration.ok) {
      context.addNotice(minDuration.error.message);
      return;
    }
    const kind =
      dragAction?.kind === 'resize-left'
        ? 'resize-start'
        : dragAction?.kind === 'resize-right'
          ? 'resize-end'
          : dragAction?.kind === 'move-note'
            ? 'move'
            : null;
    if (dragAction?.kind === 'velocity-drag') {
      beginVelocityEdit(intent, { kind: 'velocity-stem', id: hit.id }, scene);
      return;
    }
    if (kind === null) return;
    const copyIds =
      kind === 'move' ? dependencies.notes.makeNoteIds(targets.length) : [];
    if (copyIds === null) return;
    gestureMouse = mousePreferences;
    consumedModifiers = press.drag?.consumedModifiers ?? Object.freeze([]);
    consumedKeys = press.drag?.consumedKeys ?? Object.freeze([]);
    gestureSnapEnabled = context.editor.session.snapEnabled;
    const sharedContext = {
      pointerId: intent.pointerId,
      startPoint: intent.point,
      grabbedId: hit.id,
      targets,
      clickSelection,
      pixelsPerTick: scene.geometry.timeAxis.pixelsPerTick,
      grid: gridMap(
        context.editor.project,
        context.editor.session.grid,
        context.initial.timelineDefaults,
      ),
      dragThresholdPx: context.initial.interaction.dragThresholdPx,
      headAfterInsert: context.editor.session.headAfterInsert,
      velocity: grabbed.note.velocity,
    };
    const gestureContext: NoteEditStart =
      kind === 'move'
        ? Object.freeze({
            ...sharedContext,
            kind,
            copyIds: Object.freeze(copyIds),
            rowHeight: scene.geometry.pitchAxis.pixelsPerOctave / 12,
            moveSnap: mousePreferences.editing.moveSnap,
            space: context.editor.project.space,
            projection: representativeProjection(transform),
            options: gestureOptions(
              mousePreferences,
              'move',
              intent.modifiers,
              context.editor.session.snapEnabled,
              consumedModifiers,
              consumedKeys,
            ),
          })
        : Object.freeze({
            ...sharedContext,
            kind,
            resizeSnap: mousePreferences.editing.resizeSnap,
            resizeCrossing: mousePreferences.editing.singleNoteResizeCrossing,
            resizeMinimum: mousePreferences.editing.resizeMinimum,
            minDuration: minDuration.value,
          });
    const transition = reduceGesture(context.state.gesture, {
      type: 'begin',
      context: gestureContext,
    });
    context.state.gesture = transition.state;
    dependencies.handleAudition(transition.audition);
    startAutoScroll(
      intent.pointerId,
      intent.point,
      intent.modifiers,
      mousePreferences,
      kind === 'move' ? 'move' : 'resize',
      true,
    );
  }

  function beginVelocityEdit(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
    hit: Extract<Hit, { kind: 'velocity-stem' }>,
    scene: EditorScene,
  ): void {
    const currentSelection = context.editor.session.selection;
    const selected = currentSelection.includes(hit.id);
    if (!selected && currentSelection.length > 0)
      context.updateSession({ selection: [hit.id] });
    const ids = selected
      ? [hit.id, ...currentSelection.filter((id) => id !== hit.id)]
      : [hit.id];
    const notesById = new Map(
      context.editor.project.notes.map((note) => [note.id, note]),
    );
    const targets = ids.flatMap((id) => {
      const note = notesById.get(id);
      return note === undefined ? [] : [note];
    });
    const area =
      scene.velocity?.area ??
      editorAreaLayout(context.initial.view, context.size, true).velocity;
    if (targets.length === 0 || area.height <= 0) return;
    const gestureContext: VelocityEditStart = Object.freeze({
      kind: 'velocity',
      pointerId: intent.pointerId,
      startPoint: intent.point,
      grabbedId: hit.id,
      targets: Object.freeze(targets),
      area,
    });
    context.state.gesture = reduceGesture(context.state.gesture, {
      type: 'begin',
      context: gestureContext,
    }).state;
  }

  function beginVelocityCurve(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
    scene: EditorScene,
  ): void {
    const velocity = scene.velocity;
    if (velocity === null) return;
    const selection = context.editor.session.selection;
    const masked = selection.length > 0;
    const notesById = new Map(
      context.editor.project.notes.map((note) => [note.id, note]),
    );
    const stems = velocity.stems.flatMap((stem) => {
      if (!stem.editable || (masked && !stem.selected)) return [];
      const note = notesById.get(stem.id);
      return note === undefined ? [] : [Object.freeze({ x: stem.x, note })];
    });
    const gestureContext: VelocityCurveStart = Object.freeze({
      kind: 'velocity-curve',
      pointerId: intent.pointerId,
      startPoint: intent.point,
      stems: Object.freeze(stems),
      area: velocity.area,
    });
    context.state.gesture = reduceGesture(context.state.gesture, {
      type: 'begin',
      context: gestureContext,
    }).state;
  }

  function resolveInputStart(
    press: PointerPress,
    binding: ResolvedPointerBinding,
  ): ResolvedInputStart | null {
    const hit = press.hit;
    if (hit === null || binding.action.kind !== 'input-note') return null;
    if (
      hit.kind !== 'tonnetz-node' &&
      hit.kind !== 'key' &&
      hit.kind !== 'roll-background'
    )
      return null;
    let pitch: LatticePitch | null;
    let anchor = context.editor.session.editHead;
    let anchorOffsetPx = 0;
    const options = gestureOptions(
      press.mouse,
      'input',
      press.modifiers,
      context.editor.session.snapEnabled,
      binding.consumedModifiers,
      binding.consumedKeys,
    );
    if (hit.kind === 'tonnetz-node') {
      pitch = {
        basisId: context.editor.project.space.basis.id,
        coord: hit.coord,
      };
    } else if (hit.kind === 'key') {
      pitch = pitchForMidi(press.scene, hit.midi);
    } else {
      pitch = pitchForMidi(press.scene, hit.midi);
      anchor = xToTick(press.scene.geometry.timeAxis, hit.x, {
        ...snapPolicy(press.mouse.editing.inputStartSnap),
        enabled: options.snap,
      });
      // ポインタとグリッド線の位置関係が見えているので、基準時刻から測る。
      anchorOffsetPx = hit.x - tickToX(press.scene.geometry.timeAxis, anchor);
    }
    if (pitch === null) return null;
    let pitchTracking: NoteInputStart['pitchTracking'] = null;
    if (
      hit.kind === 'roll-background' &&
      press.mouse.editing.inputPitch === 'end'
    ) {
      const transform = press.scene.geometry.tonnetz;
      if (transform === null) return null;
      pitchTracking = Object.freeze({
        pitchAxis: press.scene.geometry.pitchAxis,
        midiReference: context.initial.midiReference,
        space: context.editor.project.space,
        projection: representativeProjection(transform),
      });
    }
    return Object.freeze({
      pitch,
      anchor,
      anchorOffsetPx,
      options,
      pitchTracking,
    });
  }

  function beginInput(
    press: PointerPress,
    binding: ResolvedPointerBinding,
  ): void {
    const input = resolveInputStart(press, binding);
    if (input === null) return;
    beginGesture(
      press.point,
      press.pointerId,
      input.pitch,
      input.anchor,
      context.editor.session.editTrackId,
      press.scene,
      input.anchorOffsetPx,
      press.mouse,
      input.options,
      binding.consumedModifiers,
      binding.consumedKeys,
      input.pitchTracking,
    );
    if (
      press.area === 'roll' &&
      press.hit?.kind === 'roll-background' &&
      context.state.gesture.status === 'active'
    )
      startAutoScroll(
        press.pointerId,
        press.point,
        press.modifiers,
        press.mouse,
        'input',
        input.pitchTracking !== null,
      );
  }

  function beginDragCandidate(
    press: PointerPress,
    currentPoint: Point = press.point,
  ): boolean {
    const action = press.drag?.action;
    if (action === undefined) return false;
    const intent: Extract<EditorIntent, { type: 'pointer-down' }> = {
      type: 'pointer-down',
      area: press.area,
      point: press.point,
      pointerId: press.pointerId,
      button: press.button,
      buttons: press.buttons,
      modifiers: press.modifiers,
    };
    if (action.kind === 'input-note') {
      const binding = press.drag;
      if (binding === null) return false;
      beginInput(press, binding);
      return context.state.gesture.status === 'active';
    }
    if (
      action.kind === 'head-scrub' &&
      (press.hit?.kind === 'timeline' || press.hit?.kind === 'timeline-mark')
    ) {
      dependencies.head.beginScrub(
        press.pointerId,
        press.point.x,
        press.scene,
        { left: 1, middle: 4, right: 2 }[press.button],
      );
      if (currentPoint.x !== press.point.x)
        dependencies.head.moveScrub(press.pointerId, currentPoint.x);
      return true;
    }
    if (
      press.area === 'roll' &&
      press.hit?.kind === 'note' &&
      (action.kind === 'move-note' ||
        action.kind === 'resize-left' ||
        action.kind === 'resize-right' ||
        action.kind === 'velocity-drag')
    ) {
      beginNoteEdit(intent, press.hit, press.scene);
      return true;
    }
    if (press.area === 'ruler' && action.kind === 'loop-range') {
      beginLoopRange(press.point, press.pointerId, press.scene);
      return true;
    }
    if (press.area === 'ruler' && action.kind === 'time-range') {
      beginTimeRange(press);
      return true;
    }
    if (press.area === 'roll' && action.kind === 'marquee') {
      beginMarquee(press);
      return true;
    }
    if (press.area === 'velocity' && action.kind === 'velocity-drag') {
      if (press.hit?.kind !== 'velocity-stem') return false;
      beginVelocityEdit(intent, press.hit, press.scene);
      return true;
    }
    if (press.area === 'velocity' && action.kind === 'velocity-curve') {
      beginVelocityCurve(intent, press.scene);
      return true;
    }
    return action.kind === 'pan' || action.kind === 'zoom';
  }

  function switchToDragCandidate(
    press: PointerPress,
    currentPoint: Point,
  ): PointerPress {
    const sameInput =
      press.click?.action.kind === 'input-note' &&
      press.drag?.action.kind === 'input-note';
    const cancelHeadClick =
      press.click?.action.kind === 'head-scrub' &&
      press.drag?.action.kind !== 'head-scrub';
    if (!press.dragged || sameInput || press.dragActionStarted) return press;
    if (
      context.state.gesture.status === 'active' &&
      context.state.gesture.kind === 'input'
    )
      applyGestureInput({ type: 'cancel', reason: 'pointer-cancel' });
    else if (cancelHeadClick) dependencies.head.cancelHeadScrub();
    const started = beginDragCandidate(press, currentPoint);
    return Object.freeze({ ...press, dragActionStarted: started });
  }

  function pointerDown(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
  ): void {
    if (
      pointerPress !== null &&
      !pointerPress.cancelled &&
      pointerPress.pointerId === intent.pointerId &&
      intent.buttons === { left: 1, right: 2, middle: 4 }[intent.button]
    ) {
      cancelGesture('pointer-cancel');
      dependencies.head.cancelHeadScrub();
      pointerPress = null;
    }
    if (pointerPress?.cancelled) {
      if (intent.buttons !== { left: 1, right: 2, middle: 4 }[intent.button])
        return;
      pointerPress = null;
    }
    if (pointerPress !== null) {
      if (
        pointerPress.pointerId === intent.pointerId &&
        (intent.buttons & ~pointerPress.buttons) !== 0
      ) {
        const activeBinding = resolvePointerBinding(pointerPress.mouse, {
          context: 'active-gesture',
          trigger: { kind: 'press', button: intent.button },
          modifiers: intent.modifiers,
        });
        pointerPress = Object.freeze({
          ...pointerPress,
          buttons: intent.buttons,
        });
        if (activeBinding.ok && activeBinding.value?.action.kind === 'cancel') {
          cancelGesture('right-button');
          dependencies.head.cancelHeadScrub();
        }
      }
      return;
    }
    if (context.isGestureActive()) return;
    resetVelocityWheel();
    const scene = dependencies.getSnapshot().scene;
    const bounds = scene.geometry.layout.roll;
    const inRoll =
      intent.point.x >= bounds.x &&
      intent.point.x < bounds.x + bounds.width &&
      intent.point.y >= bounds.y &&
      intent.point.y < bounds.y + bounds.height;
    const hit = hitTest(scene, intent.area, intent.point);
    const press = resolvePress(intent, scene, hit);
    const dragAction = press.drag?.action;
    if (
      press.drag !== null &&
      isButtonPointerInput(press.drag) &&
      press.drag.action.kind === 'zoom'
    ) {
      dragZoom = Object.freeze({
        pointerId: intent.pointerId,
        startPoint: intent.point,
        startViewport: context.editor.session.viewport,
        anchor: zoomAnchor(
          press.drag.action.axis,
          press.mouse,
          intent.point,
          scene,
        ),
        scale: navigationScale(
          press.mouse.navigation.dragZoom[press.drag.action.axis],
        ),
        inputAxis: press.drag.action.inputAxis,
        axis: press.drag.action.axis,
        started: false,
      });
      pointerPress = Object.freeze({ ...press, dragActionStarted: true });
    }
    if (press.drag?.action.kind === 'pan') {
      dragPan = Object.freeze({
        pointerId: intent.pointerId,
        startPoint: intent.point,
        lastPoint: intent.point,
        axis: press.drag.action.axis,
        timeScale: navigationScale(press.mouse.navigation.pan.time),
        pitchScale: navigationScale(press.mouse.navigation.pan.pitch),
        tonnetzScale: navigationScale(press.mouse.navigation.pan.tonnetz),
        started: false,
      });
      pointerPress = Object.freeze({ ...press, dragActionStarted: true });
    }
    const activePress = pointerPress ?? press;
    if (press.click?.action.kind === 'input-note') {
      beginInput(press, press.click);
      return;
    }
    if (dragAction?.kind === 'input-note') {
      beginInput(press, press.drag!);
      pointerPress = Object.freeze({
        ...activePress,
        dragActionStarted: true,
        dragCandidate: true,
      });
      return;
    }
    if (
      intent.area === 'roll' &&
      hit?.kind === 'note' &&
      (dragAction?.kind === 'move-note' ||
        dragAction?.kind === 'resize-left' ||
        dragAction?.kind === 'resize-right' ||
        dragAction?.kind === 'velocity-drag')
    ) {
      beginNoteEdit(intent, hit, scene);
      if (context.state.gesture.status === 'active')
        pointerPress = Object.freeze({
          ...activePress,
          dragActionStarted: true,
        });
      return;
    }
    if (intent.area === 'ruler' && dragAction?.kind === 'loop-range') {
      beginLoopRange(intent.point, intent.pointerId, scene);
      pointerPress = Object.freeze({ ...activePress, dragActionStarted: true });
      return;
    }
    if (intent.area === 'roll' && inRoll && dragAction?.kind === 'marquee') {
      beginMarquee(press);
      pointerPress = Object.freeze({ ...activePress, dragActionStarted: true });
      return;
    }
    if (intent.area === 'ruler' && dragAction?.kind === 'time-range') {
      beginTimeRange(press);
      pointerPress = Object.freeze({ ...activePress, dragActionStarted: true });
      return;
    }
    if (intent.area === 'velocity') {
      const action = press.drag?.action;
      if (action?.kind === 'velocity-drag') {
        if (hit?.kind === 'velocity-stem')
          beginVelocityEdit(intent, hit, scene);
      } else if (action?.kind === 'velocity-curve') {
        beginVelocityCurve(intent, scene);
      }
      if (context.state.gesture.status === 'active')
        pointerPress = Object.freeze({
          ...activePress,
          dragActionStarted: true,
        });
      return;
    }
    if (intent.area === 'tonnetz' && scene.geometry.tonnetz === null) {
      context.addNotice(
        'トネッツの表示変換を利用できないため、入力できません。',
      );
      return;
    }
    if (hit === null) return;

    if (hit.kind === 'note') {
      return;
    }
    if (hit.kind === 'timeline-mark') return;
    if (hit.kind === 'timeline') {
      if (
        press.click?.action.kind === 'head-scrub' &&
        dragAction?.kind === 'head-scrub'
      )
        dependencies.head.beginScrub(
          intent.pointerId,
          hit.x,
          scene,
          { left: 1, middle: 4, right: 2 }[intent.button],
        );
      if (
        press.click?.action.kind === 'head-scrub' &&
        dragAction?.kind === 'head-scrub' &&
        context.state.headScrub.status === 'active'
      )
        pointerPress = Object.freeze({
          ...activePress,
          dragActionStarted: true,
        });
      return;
    }
    if (hit.kind === 'velocity-stem') return;
  }

  function beginMarquee(press: PointerPress): void {
    const point = press.point;
    const pointerId = press.pointerId;
    const mousePreferences = press.mouse;
    gestureMouse = mousePreferences;
    consumedModifiers = press.drag?.consumedModifiers ?? Object.freeze([]);
    consumedKeys = press.drag?.consumedKeys ?? Object.freeze([]);
    gestureSnapEnabled = context.editor.session.snapEnabled;
    const extent = scrollExtents(
      context.editor.session.viewport,
      dependencies.viewportContext(),
    );
    const timeScale = press.scene.geometry.timeAxis.pixelsPerTick;
    const visibleBounds = press.scene.geometry.layout.roll;
    const bounds = extent.ok
      ? Object.freeze({
          x:
            visibleBounds.x -
            context.editor.session.viewport.scrollTick * timeScale,
          y: visibleBounds.y - context.editor.session.viewport.scrollY,
          width: extent.value.time.total * timeScale,
          height: extent.value.pitch.total,
        })
      : visibleBounds;
    context.state.gesture = reduceGesture(context.state.gesture, {
      type: 'begin',
      context: {
        kind: 'marquee',
        pointerId,
        startPoint: point,
        button: press.button,
        selectionHit: mousePreferences.editing.selectionHit,
        baseSelection: press.selection,
        candidates: editableNoteRects({
          project: context.editor.project,
          session: context.editor.session,
          view: context.initial.view,
          noteEditing: mousePreferences.editing,
          midiReference: context.initial.midiReference,
          size: context.size,
        }),
        bounds,
        dragThresholdPx: context.initial.interaction.dragThresholdPx,
        options: gestureOptions(
          mousePreferences,
          'marquee',
          press.modifiers,
          context.editor.session.snapEnabled,
          consumedModifiers,
          consumedKeys,
        ),
      },
    }).state;
    startAutoScroll(
      pointerId,
      point,
      press.modifiers,
      mousePreferences,
      'marquee',
      true,
    );
  }

  function beginTimeRange(press: PointerPress): void {
    const point = press.point;
    const pointerId = press.pointerId;
    const scene = press.scene;
    const mousePreferences = press.mouse;
    gestureMouse = mousePreferences;
    consumedModifiers = press.drag?.consumedModifiers ?? Object.freeze([]);
    consumedKeys = press.drag?.consumedKeys ?? Object.freeze([]);
    gestureSnapEnabled = context.editor.session.snapEnabled;
    const visibleBounds = scene.geometry.layout.roll;
    const viewport = context.editor.session.viewport;
    const extent = scrollExtents(viewport, dependencies.viewportContext());
    const bounds = extent.ok
      ? Object.freeze({
          x:
            visibleBounds.x -
            viewport.scrollTick * scene.geometry.timeAxis.pixelsPerTick,
          y: visibleBounds.y,
          width:
            extent.value.time.total * scene.geometry.timeAxis.pixelsPerTick,
          height: visibleBounds.height,
        })
      : visibleBounds;
    const gestureContext: TimeRangeStart = Object.freeze({
      kind: 'time-range',
      pointerId,
      startPoint: point,
      selectionHit: mousePreferences.editing.selectionHit,
      baseSelection: press.selection,
      candidates: Object.freeze(
        context.editor.project.notes.flatMap((note) => {
          const track = dependencies.tracks.trackOf(note.trackId);
          return track !== undefined &&
            isTrackEditable(context.editor.session, track)
            ? [
                Object.freeze({
                  id: note.id,
                  start: note.start,
                  end: (note.start + note.duration) as Tick,
                }),
              ]
            : [];
        }),
      ),
      bounds,
      originTick: extent.ok ? (0 as Tick) : scene.geometry.timeAxis.originTick,
      pixelsPerTick: scene.geometry.timeAxis.pixelsPerTick,
      dragThresholdPx: context.initial.interaction.dragThresholdPx,
      options: gestureOptions(
        mousePreferences,
        'time-range',
        press.modifiers,
        context.editor.session.snapEnabled,
        consumedModifiers,
        consumedKeys,
      ),
    });
    context.state.gesture = reduceGesture(context.state.gesture, {
      type: 'begin',
      context: gestureContext,
    }).state;
    startAutoScroll(
      pointerId,
      point,
      press.modifiers,
      mousePreferences,
      'time-range',
      false,
    );
  }

  function beginLoopRange(
    point: Point,
    pointerId: number,
    scene: EditorScene,
  ): void {
    const gestureContext: LoopRangeStart = Object.freeze({
      kind: 'loop-range',
      pointerId,
      startPoint: point,
      timeAxis: scene.geometry.timeAxis,
      snap: snapPolicy('nearest'),
      bounds: scene.geometry.layout.ruler,
      dragThresholdPx: context.initial.interaction.dragThresholdPx,
    });
    context.state.gesture = reduceGesture(context.state.gesture, {
      type: 'begin',
      context: gestureContext,
    }).state;
  }

  function executeResolvedAction(
    binding: ResolvedPointerBinding,
    press: PointerPress,
  ): void {
    const action = binding.action;
    const hit = press.hit;
    const targetId = hit?.kind === 'note' ? hit.id : null;
    if (action.kind === 'delete-note' && targetId !== null) {
      const result = commitEdit(
        context.editor,
        { type: 'delete-notes', ids: Object.freeze([targetId]) },
        { selection: Object.freeze([]) },
      );
      if (result.ok) context.editor = result.value;
      else context.addNotice(result.error.message);
      return;
    }
    if (action.kind === 'menu') {
      if (
        targetId !== null &&
        !context.editor.session.selection.includes(targetId)
      )
        context.updateSession({ selection: [targetId] });
      dependencies.openContextMenu(press.point, targetId);
      return;
    }
    if (action.kind === 'command') {
      dependencies.runShortcut(action.command);
      return;
    }
    if (action.kind === 'clear-selection') {
      context.updateSession({ selection: Object.freeze([]) });
      return;
    }
    if (action.kind === 'select') {
      const selection = press.selection;
      const targetNote =
        targetId === null
          ? undefined
          : context.editor.project.notes.find(({ id }) => id === targetId);
      const targetTrack =
        targetNote === undefined
          ? undefined
          : dependencies.tracks.trackOf(targetNote.trackId);
      const targets =
        targetId !== null
          ? targetTrack !== undefined &&
            isTrackEditable(context.editor.session, targetTrack)
            ? [targetId]
            : []
          : hit?.kind === 'key'
            ? context.editor.project.notes.flatMap((note) => {
                const track = dependencies.tracks.trackOf(note.trackId);
                if (
                  track === undefined ||
                  !isTrackEditable(context.editor.session, track)
                )
                  return [];
                const midi = pitchToMidi(
                  context.editor.project.space,
                  note.pitch,
                  context.initial.midiReference,
                );
                return midi.ok && midi.value === hit.midi ? [note.id] : [];
              })
            : hit?.kind === 'tonnetz-node'
              ? context.editor.project.notes.flatMap((note) => {
                  const track = dependencies.tracks.trackOf(note.trackId);
                  if (
                    track === undefined ||
                    !isTrackEditable(context.editor.session, track)
                  )
                    return [];
                  const midi = pitchToMidi(
                    context.editor.project.space,
                    note.pitch,
                    context.initial.midiReference,
                  );
                  return midi.ok && midi.value === hit.midi ? [note.id] : [];
                })
              : [];
      const next = selectionForOperation(
        selection,
        targets,
        action.operation,
        press.mouse.editing.selectedNoteClick,
        targetId,
      );
      context.updateSession({ selection: next });
      return;
    }
    if (action.kind === 'head-scrub') {
      if (hit?.kind === 'timeline-mark') dependencies.head.moveHead(hit.tick);
      else if (hit?.kind === 'timeline')
        dependencies.head.moveHead(
          xToTick(press.scene.geometry.timeAxis, hit.x, snapPolicy('nearest')),
        );
      return;
    }
    if (action.kind === 'loop-clear') {
      context.updateSession({ loop: null });
      return;
    }
    if (action.kind !== 'input-note') return;
    const input = resolveInputStart(press, binding);
    if (input === null) return;
    beginGesture(
      press.point,
      press.pointerId,
      input.pitch,
      input.anchor,
      context.editor.session.editTrackId,
      press.scene,
      input.anchorOffsetPx,
      press.mouse,
      input.options,
      binding.consumedModifiers,
      binding.consumedKeys,
      input.pitchTracking,
    );
    applyGestureInput({
      type: 'end',
      pointerId: press.pointerId,
      point: press.point,
      modifiers: press.modifiers,
    });
  }

  function handleClickCount(
    intent: Extract<EditorIntent, { type: 'pointer-click-count' }>,
  ): void {
    if (!Number.isInteger(intent.detail) || intent.detail < 1) return;
    const released = releasedPress;
    releasedPress = null;
    const validRelease =
      released !== null &&
      !released.cancelled &&
      !released.dragged &&
      released.pointerId === intent.pointerId &&
      released.button === intent.button;
    if (intent.detail % 2 === 1) {
      previousClick = validRelease ? released : null;
      return;
    }
    const first = previousClick;
    previousClick = null;
    if (
      !validRelease ||
      released === null ||
      first === null ||
      first.pointerId !== released.pointerId ||
      first.button !== released.button
    )
      return;
    const resolved = resolvePointerBinding(first.mouse, {
      context: first.context,
      trigger: { kind: 'double-click', button: first.button },
      modifiers: first.modifiers,
    });
    if (!resolved.ok || resolved.value === null) return;
    executeResolvedAction(resolved.value, first);
  }

  function handleIntent(intent: EditorIntent): boolean {
    if (intent.type === 'pointer-modifiers') {
      const press = pointerPress;
      if (press === null || press.cancelled) return true;
      applyGestureInput({
        type: 'move',
        pointerId: press.pointerId,
        point: press.lastPoint,
        modifiers: intent.modifiers,
      });
      return true;
    }
    if (intent.type === 'pointer-click-count') {
      handleClickCount(intent);
      return true;
    }
    if (intent.type === 'pointer-wheel') {
      handleWheel(intent);
      return true;
    }
    if (intent.type === 'pointer-down') {
      pointerDown(intent);
      return true;
    }
    if (intent.type === 'pointer-move') {
      if (pointerPress !== null) {
        if (pointerPress.pointerId !== intent.pointerId) return true;
        const press = pointerPress;
        if (press.cancelled) {
          if (intent.buttons === 0) pointerPress = null;
          else
            pointerPress = Object.freeze({
              ...press,
              buttons: intent.buttons,
              lastPoint: Object.freeze({ ...intent.point }),
            });
          return true;
        }
        const addedButtons = intent.buttons & ~press.buttons;
        if (addedButtons !== 0) {
          for (const [mask, button] of [
            [1, 'left'],
            [2, 'right'],
            [4, 'middle'],
          ] as const) {
            if ((addedButtons & mask) === 0) continue;
            const activeBinding = resolvePointerBinding(press.mouse, {
              context: 'active-gesture',
              trigger: { kind: 'press', button },
              modifiers: intent.modifiers,
            });
            if (
              activeBinding.ok &&
              activeBinding.value?.action.kind === 'cancel'
            ) {
              cancelGesture('right-button');
              dependencies.head.cancelHeadScrub();
              pointerPress = Object.freeze({
                ...press,
                buttons: intent.buttons,
                lastPoint: Object.freeze({ ...intent.point }),
                cancelled: true,
              });
              return true;
            }
          }
          pointerPress = Object.freeze({
            ...press,
            buttons: intent.buttons,
            lastPoint: Object.freeze({ ...intent.point }),
          });
        }
        const ownerMask = { left: 1, right: 2, middle: 4 }[press.button];
        if (
          (press.buttons & ownerMask) !== 0 &&
          (intent.buttons & ownerMask) === 0
        ) {
          pointerPress = Object.freeze({
            ...press,
            buttons: intent.buttons,
            lastPoint: Object.freeze({ ...intent.point }),
            dragged:
              press.dragged ||
              Math.hypot(
                intent.point.x - press.point.x,
                intent.point.y - press.point.y,
              ) > context.initial.interaction.dragThresholdPx,
          });
          if (
            !press.dragged &&
            pointerPress.dragged &&
            press.click?.action.kind === 'input-note' &&
            press.drag?.action.kind === 'input-note'
          ) {
            consumedModifiers = press.drag.consumedModifiers;
            consumedKeys = press.drag.consumedKeys;
          }
          pointerPress = switchToDragCandidate(pointerPress, intent.point);
          if (pointerPress.dragCandidate && !pointerPress.dragged) {
            if (context.state.gesture.status === 'active')
              applyGestureInput({ type: 'cancel', reason: 'pointer-cancel' });
            pointerPress = Object.freeze({
              ...pointerPress,
              dragCandidate: false,
            });
          }
          if (
            context.state.headScrub.status === 'active' &&
            context.state.headScrub.pointerId === intent.pointerId &&
            (intent.buttons &
              { left: 1, middle: 4, right: 2 }[press.button]) ===
              0
          )
            dependencies.head.endScrub(intent.pointerId, intent.point.x);
          return handleIntent({
            type: 'pointer-up',
            pointerId: intent.pointerId,
            point: intent.point,
            buttons: intent.buttons,
            modifiers: intent.modifiers,
          });
        }
        pointerPress = Object.freeze({
          ...press,
          buttons: intent.buttons,
          lastPoint: Object.freeze({ ...intent.point }),
          dragged:
            press.dragged ||
            Math.hypot(
              intent.point.x - press.point.x,
              intent.point.y - press.point.y,
            ) > context.initial.interaction.dragThresholdPx,
        });
        if (
          !press.dragged &&
          pointerPress.dragged &&
          press.click?.action.kind === 'input-note' &&
          press.drag?.action.kind === 'input-note'
        ) {
          consumedModifiers = press.drag.consumedModifiers;
          consumedKeys = press.drag.consumedKeys;
        }
        pointerPress = switchToDragCandidate(pointerPress, intent.point);
        if (dragZoom?.pointerId === intent.pointerId) {
          if (pointerPress.dragged)
            consumedModifiers =
              pointerPress.drag?.consumedModifiers ?? Object.freeze([]);
          if (pointerPress.dragged)
            consumedKeys = pointerPress.drag?.consumedKeys ?? Object.freeze([]);
          if (
            pointerPress.dragged &&
            context.state.gesture.status === 'active' &&
            context.state.gesture.kind === 'input'
          )
            applyGestureInput({ type: 'cancel', reason: 'pointer-cancel' });
          updateDragZoom(intent.point);
          return true;
        }
        if (dragPan?.pointerId === intent.pointerId) {
          if (
            pointerPress.dragged &&
            context.state.gesture.status === 'active' &&
            context.state.gesture.kind === 'input'
          )
            applyGestureInput({ type: 'cancel', reason: 'pointer-cancel' });
          updateDragPan(intent.point);
          return true;
        }
      }
      applyGestureInput({
        type: 'move',
        pointerId: intent.pointerId,
        point: intent.point,
        modifiers: intent.modifiers,
      });
      return true;
    }
    if (intent.type === 'pointer-up') {
      if (pointerPress !== null && pointerPress.pointerId !== intent.pointerId)
        return true;
      if (pointerPress?.cancelled) {
        if (intent.buttons === 0) pointerPress = null;
        else
          pointerPress = Object.freeze({
            ...pointerPress,
            buttons: intent.buttons,
          });
        return true;
      }
      if (pointerPress !== null) {
        const ownerMask = {
          left: 1,
          right: 2,
          middle: 4,
        }[pointerPress.button];
        if ((intent.buttons & ownerMask) !== 0) {
          pointerPress = Object.freeze({
            ...pointerPress,
            buttons: intent.buttons,
          });
          return true;
        }
      }
      if (pointerPress !== null) {
        pointerPress = Object.freeze({
          ...pointerPress,
          lastPoint: Object.freeze({ ...intent.point }),
          dragged:
            pointerPress.dragged ||
            Math.hypot(
              intent.point.x - pointerPress.point.x,
              intent.point.y - pointerPress.point.y,
            ) > context.initial.interaction.dragThresholdPx,
        });
      }
      const beforeSwitch = pointerPress;
      if (pointerPress !== null)
        pointerPress = switchToDragCandidate(pointerPress, intent.point);
      if (
        beforeSwitch !== null &&
        pointerPress !== null &&
        !beforeSwitch.dragActionStarted &&
        pointerPress.dragActionStarted &&
        pointerPress.drag?.action.kind === 'head-scrub' &&
        intent.buttons === 0
      )
        dependencies.head.endScrub(pointerPress.pointerId, intent.point.x);
      if (pointerPress?.dragCandidate && !pointerPress.dragged) {
        if (context.state.gesture.status === 'active')
          applyGestureInput({ type: 'cancel', reason: 'pointer-cancel' });
        pointerPress = Object.freeze({ ...pointerPress, dragCandidate: false });
      }
      const released = pointerPress;
      if (
        released?.dragged &&
        released.click?.action.kind === 'input-note' &&
        released.drag?.action.kind === 'input-note'
      ) {
        consumedModifiers = released.drag.consumedModifiers;
        consumedKeys = released.drag.consumedKeys;
      }
      releasedPress = null;
      if (dragZoom?.pointerId === intent.pointerId) {
        if (
          released?.dragged &&
          context.state.gesture.status === 'active' &&
          context.state.gesture.kind === 'input'
        )
          applyGestureInput({ type: 'cancel', reason: 'pointer-cancel' });
        updateDragZoom(intent.point);
        dragZoom = null;
      }
      if (dragPan?.pointerId === intent.pointerId) {
        if (
          pointerPress?.dragged &&
          context.state.gesture.status === 'active' &&
          context.state.gesture.kind === 'input'
        )
          applyGestureInput({ type: 'cancel', reason: 'pointer-cancel' });
        updateDragPan(intent.point);
        dragPan = null;
      }
      applyGestureInput({
        type: 'end',
        pointerId: intent.pointerId,
        point: intent.point,
        modifiers: intent.modifiers,
      });
      if (
        released !== null &&
        intent.buttons === 0 &&
        !released.cancelled &&
        !released.dragged
      ) {
        releasedPress = released;
        const action = released.click?.action;
        const targetId = released.hit?.kind === 'note' ? released.hit.id : null;
        if (action?.kind === 'menu') {
          if (
            targetId !== null &&
            !context.editor.session.selection.includes(targetId)
          )
            context.updateSession({ selection: [targetId] });
          dependencies.openContextMenu(intent.point, targetId);
        } else if (action?.kind === 'clear-selection') {
          context.updateSession({ selection: Object.freeze([]) });
        } else if (action?.kind === 'delete-note' && targetId !== null) {
          const result = commitEdit(
            context.editor,
            { type: 'delete-notes', ids: Object.freeze([targetId]) },
            { selection: Object.freeze([]) },
          );
          if (result.ok) context.editor = result.value;
          else context.addNotice(result.error.message);
        } else if (action?.kind === 'command') {
          pointerPress = null;
          dependencies.runShortcut(action.command);
        } else if (
          action?.kind === 'loop-clear' ||
          action?.kind === 'head-scrub' ||
          action?.kind === 'select'
        ) {
          if (released.click !== null)
            executeResolvedAction(released.click, released);
          if (
            released.click?.action.kind === 'select' &&
            released.click.action.operation === 'replace' &&
            released.mouse.editing.clickLength.kind === 'remember' &&
            released.mouse.editing.clickLength.from === 'selection' &&
            targetId !== null &&
            context.editor.session.selection.includes(targetId)
          ) {
            const selectedNote = context.editor.project.notes.find(
              ({ id }) => id === targetId,
            );
            if (selectedNote !== undefined)
              context.state.inputMemory.length = selectedNote.duration;
          }
        }
      }
      pointerPress =
        pointerPress !== null && intent.buttons !== 0
          ? Object.freeze({
              ...pointerPress,
              buttons: intent.buttons,
              lastPoint: Object.freeze({ ...intent.point }),
              cancelled: true,
            })
          : null;
      return true;
    }
    if (intent.type === 'cancel-gesture') {
      cancelGesture(intent.reason);
      clearPress();
      return true;
    }
    if (intent.type === 'app-hidden') {
      cancelGesture('window-blur');
      clearPress();
      return true;
    }
    return false;
  }

  return Object.freeze({
    marquee,
    applyGestureInput,
    cancelGesture,
    clearPress,
    isNavigationActive: () => dragPan !== null || dragZoom !== null,
    gestureOverlapPolicy,
    handleIntent,
  });
}
