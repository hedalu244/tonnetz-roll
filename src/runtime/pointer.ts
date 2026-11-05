import {
  isTrackEditable,
  commitEdit,
  scrollExtents,
  scrollPitch,
  scrollTime,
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
  NoteEditStart,
  TimeRangeStart,
  VelocityCurveStart,
  VelocityEditStart,
} from '../application/interaction';
import {
  resolveGestureOptions,
  resolvePointerBinding,
} from '../application/config';
import type {
  GestureOptions,
  ModifierKey,
  MousePreferences,
  PointerModifiers,
  PointerContext,
} from '../application/config';
import { gestureMarquee, reduceGesture } from '../application/interaction';
import type { EditorScene, Hit } from '../application/scene';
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
import type { EditorRuntimeContext } from './context';
import type { createHead } from './head';
import type { createNoteCommands } from './note-commands';
import type { createTracks } from './tracks';

type AutoScrollState = {
  pointerId: number;
  point: Point;
  modifiers: GestureModifiers;
  offsetX: number;
  offsetY: number;
  cleanup: (() => void) | null;
};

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
  head: Pick<ReturnType<typeof createHead>, 'beginScrub' | 'moveHead'>;
  notes: Pick<
    ReturnType<typeof createNoteCommands>,
    'noteEditTargets' | 'makeNoteIds'
  >;
  tracks: Pick<ReturnType<typeof createTracks>, 'trackOf'>;
  getSnapshot(): AppSnapshot;
  makeScene(): EditorScene;
  handleAudition(request: AuditionRequest | null): void;
  viewportContext(): Parameters<typeof scrollExtents>[1];
  mouse(): MousePreferences;
}>;

function gestureOptions(
  mouse: MousePreferences,
  scope: 'input' | 'move' | 'resize' | 'marquee' | 'time-range',
  modifiers: PointerModifiers,
  snapEnabled: boolean,
  consumedModifiers: readonly ('ctrl' | 'shift' | 'alt' | 'meta')[] = [],
): GestureOptions {
  const result = resolveGestureOptions(mouse.gestureModifiers, {
    scope,
    modifiers,
    consumedModifiers,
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

function controlEquivalent(modifiers: PointerModifiers): boolean {
  return modifiers.ctrl || modifiers.meta;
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
    return (
      left.dragged === right.dragged &&
      left.copy === right.copy &&
      left.initialAxis === right.initialAxis &&
      left.semitones === right.semitones &&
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
  handleIntent(intent: EditorIntent): boolean;
}> {
  let autoScroll: AutoScrollState | null = null;
  let gestureMouse: MousePreferences | null = null;
  let consumedModifiers: readonly ModifierKey[] = Object.freeze([]);
  let gestureSnapEnabled = false;

  function consumedFor(
    target: PointerContext,
    button: 'left' | 'right',
    modifiers: PointerModifiers,
  ): readonly ModifierKey[] {
    const resolved = resolvePointerBinding(dependencies.mouse().bindings, {
      context: target,
      trigger: { kind: 'drag', button },
      modifiers,
    });
    return resolved.ok && resolved.value !== null
      ? resolved.value.consumedModifiers
      : Object.freeze([]);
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
        if (selection !== undefined && selection !== 'affected')
          context.updateSession({ selection });
      } else {
        const result = commitEdit(
          context.editor,
          transition.commit.command,
          transition.commit.after,
        );
        if (result.ok) context.editor = result.value;
        else context.addNotice(result.error.message);
      }
    }
  }

  function cancelGesture(reason: CancelReason): void {
    if (context.state.gesture.status === 'active')
      applyGestureInput({ type: 'cancel', reason });
  }

  function runAutoScrollFrame(state: AutoScrollState): void {
    const gesture = context.state.gesture;
    if (
      autoScroll !== state ||
      gesture.status !== 'active' ||
      (gesture.kind !== 'note-edit' && gesture.kind !== 'marquee')
    ) {
      stopAutoScroll();
      return;
    }
    const bounds = dependencies.makeScene().geometry.layout.roll;
    const margin = context.initial.view.autoScrollMarginPx;
    const maximum = context.initial.view.autoScrollMaxSpeedPxPerFrame;
    if (
      !Number.isFinite(margin) ||
      margin <= 0 ||
      !Number.isFinite(maximum) ||
      maximum <= 0
    )
      return;
    const deltaX = edgeSpeed(
      state.point.x,
      bounds.x,
      bounds.x + bounds.width,
      margin,
      maximum,
    );
    const deltaY = edgeSpeed(
      state.point.y,
      bounds.y,
      bounds.y + bounds.height,
      margin,
      maximum,
    );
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
  ): void {
    const gesture = context.state.gesture;
    if (
      gesture.status !== 'active' ||
      (gesture.kind !== 'note-edit' && gesture.kind !== 'marquee')
    )
      return;
    stopAutoScroll();
    const state: AutoScrollState = {
      pointerId,
      point,
      modifiers,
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
  ): void {
    const snap = snapPolicy('nearest');
    const clickDuration = gridCellAt(snap.grid, anchor);
    const minDuration = makeDuration(
      context.initial.interaction.minDurationTicks,
    );
    const velocity = makeVelocity(context.initial.interaction.defaultVelocity);
    const noteId = makeNoteId(context.ports.nextNoteId());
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
    consumedModifiers = Object.freeze([]);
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
          clickDuration,
          minDuration: minDuration.value,
          dragThresholdPx: context.initial.interaction.dragThresholdPx,
          snap,
        },
        headAfterInsert: context.editor.session.headAfterInsert,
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

  function beginNoteEdit(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
    hit: Extract<Hit, { kind: 'note' }>,
    scene: EditorScene,
  ): void {
    const currentSelection = context.editor.session.selection;
    const selected = currentSelection.includes(hit.id);
    const toggle = (selection: readonly NoteId[]): readonly NoteId[] =>
      selection.includes(hit.id)
        ? selection.filter((id) => id !== hit.id)
        : [...selection, hit.id];
    let clickSelection: readonly NoteId[] | null = null;
    if (intent.modifiers.shift) {
      context.updateSession({ selection: toggle(currentSelection) });
      return;
    }
    if (controlEquivalent(intent.modifiers)) {
      clickSelection = toggle(currentSelection);
    } else if (!selected) {
      context.updateSession({ selection: [hit.id] });
    } else if (currentSelection.length > 1) {
      clickSelection = [hit.id];
    }
    const transform = scene.geometry.tonnetz;
    if (transform === null) {
      context.addNotice('現在の表示設定では音高の代表座標を求められません。');
      return;
    }
    const targetIds =
      controlEquivalent(intent.modifiers) && !selected
        ? [hit.id]
        : selected
          ? currentSelection
          : [hit.id];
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
      hit.zone === 'start'
        ? 'resize-start'
        : hit.zone === 'end'
          ? 'resize-end'
          : 'move';
    const copyIds =
      kind === 'move' ? dependencies.notes.makeNoteIds(targets.length) : [];
    if (copyIds === null) return;
    const mousePreferences = dependencies.mouse();
    gestureMouse = mousePreferences;
    consumedModifiers = Object.freeze([]);
    gestureSnapEnabled = context.editor.session.snapEnabled;
    const gestureContext: NoteEditStart = Object.freeze({
      kind,
      pointerId: intent.pointerId,
      startPoint: intent.point,
      grabbedId: hit.id,
      targets,
      copyIds: Object.freeze(copyIds),
      clickSelection,
      pixelsPerTick: scene.geometry.timeAxis.pixelsPerTick,
      rowHeight: scene.geometry.pitchAxis.pixelsPerOctave / 12,
      grid: gridMap(
        context.editor.project,
        context.editor.session.grid,
        context.initial.timelineDefaults,
      ),
      snapEnabled: context.editor.session.snapEnabled,
      minDuration: minDuration.value,
      dragThresholdPx: context.initial.interaction.dragThresholdPx,
      headAfterInsert: context.editor.session.headAfterInsert,
      space: context.editor.project.space,
      projection: representativeProjection(transform),
      velocity: grabbed.note.velocity,
      options: gestureOptions(
        mousePreferences,
        kind === 'move' ? 'move' : 'resize',
        intent.modifiers,
        context.editor.session.snapEnabled,
      ),
    });
    const transition = reduceGesture(context.state.gesture, {
      type: 'begin',
      context: gestureContext,
    });
    context.state.gesture = transition.state;
    dependencies.handleAudition(transition.audition);
    startAutoScroll(intent.pointerId, intent.point, intent.modifiers);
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
    const area = scene.velocity?.area;
    if (targets.length === 0 || area === undefined) return;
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

  function pointerDown(
    intent: Extract<EditorIntent, { type: 'pointer-down' }>,
  ): void {
    if (context.isGestureActive()) return;
    const scene = dependencies.getSnapshot().scene;
    const bounds = scene.geometry.layout.roll;
    const inRoll =
      intent.point.x >= bounds.x &&
      intent.point.x < bounds.x + bounds.width &&
      intent.point.y >= bounds.y &&
      intent.point.y < bounds.y + bounds.height;
    if (intent.button === 'right') {
      if (intent.area === 'ruler')
        beginLoopRange(intent.point, intent.pointerId, scene);
      if (intent.area === 'roll' && inRoll)
        beginMarquee(
          intent.point,
          intent.pointerId,
          'right',
          scene,
          intent.modifiers,
        );
      return;
    }
    if (intent.area === 'ruler' && controlEquivalent(intent.modifiers)) {
      beginTimeRange(intent.point, intent.pointerId, scene, intent.modifiers);
      return;
    }
    const hit = hitTest(scene, intent.area, intent.point);
    if (intent.area === 'velocity') {
      if (hit?.kind === 'velocity-stem') beginVelocityEdit(intent, hit, scene);
      else beginVelocityCurve(intent, scene);
      return;
    }
    if (intent.area === 'roll' && inRoll) {
      context.state.rollPresses = Object.freeze([
        context.state.rollPresses[1],
        hit?.kind === 'note' ? hit.id : null,
      ]);
    }
    if (intent.area === 'tonnetz' && scene.geometry.tonnetz === null) {
      context.addNotice(
        'トネッツの表示変換を利用できないため、入力できません。',
      );
      return;
    }
    if (
      intent.area === 'roll' &&
      inRoll &&
      controlEquivalent(intent.modifiers) &&
      (hit === null || hit.kind === 'roll-background')
    ) {
      beginMarquee(
        intent.point,
        intent.pointerId,
        'left',
        scene,
        intent.modifiers,
      );
      return;
    }
    if (hit === null) return;

    if (
      intent.area === 'keyboard' &&
      hit.kind === 'key' &&
      controlEquivalent(intent.modifiers)
    ) {
      const matching = context.editor.project.notes.flatMap((note) => {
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
      });
      context.updateSession({
        selection: intent.modifiers.shift
          ? [...new Set([...context.editor.session.selection, ...matching])]
          : matching,
      });
      return;
    }

    if (hit.kind === 'note') {
      beginNoteEdit(intent, hit, scene);
      return;
    }
    if (hit.kind === 'timeline-mark') {
      dependencies.head.moveHead(hit.tick);
      return;
    }
    if (hit.kind === 'timeline') {
      dependencies.head.beginScrub(intent.pointerId, hit.x, scene);
      return;
    }
    if (hit.kind === 'velocity-stem') return;

    let pitch: LatticePitch | null;
    let anchor = context.editor.session.editHead;
    let anchorOffsetPx = 0;
    const mousePreferences = dependencies.mouse();
    const inputOptions = gestureOptions(
      mousePreferences,
      'input',
      intent.modifiers,
      context.editor.session.snapEnabled,
    );
    if (hit.kind === 'tonnetz-node') {
      pitch = {
        basisId: context.editor.project.space.basis.id,
        coord: hit.coord,
      };
    } else if (hit.kind === 'key') {
      pitch = pitchForMidi(scene, hit.midi);
    } else {
      pitch = pitchForMidi(scene, hit.midi);
      anchor = xToTick(scene.geometry.timeAxis, hit.x, {
        ...snapPolicy('floor'),
        enabled: inputOptions.snap,
      });
      // ポインタとグリッド線の位置関係が見えているので、基準時刻から測る。
      anchorOffsetPx = hit.x - tickToX(scene.geometry.timeAxis, anchor);
    }
    if (pitch === null) return;
    beginGesture(
      intent.point,
      intent.pointerId,
      pitch,
      anchor,
      context.editor.session.editTrackId,
      scene,
      anchorOffsetPx,
      mousePreferences,
      inputOptions,
    );
  }

  function beginMarquee(
    point: Point,
    pointerId: number,
    button: 'left' | 'right',
    scene: EditorScene,
    modifiers: GestureModifiers,
  ): void {
    const mousePreferences = dependencies.mouse();
    gestureMouse = mousePreferences;
    consumedModifiers = consumedFor('roll-empty', button, modifiers);
    gestureSnapEnabled = context.editor.session.snapEnabled;
    const extent = scrollExtents(
      context.editor.session.viewport,
      dependencies.viewportContext(),
    );
    const timeScale = scene.geometry.timeAxis.pixelsPerTick;
    const visibleBounds = scene.geometry.layout.roll;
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
        button,
        baseSelection: context.editor.session.selection,
        candidates: editableNoteRects({
          project: context.editor.project,
          session: context.editor.session,
          view: context.initial.view,
          midiReference: context.initial.midiReference,
          size: context.size,
        }),
        bounds,
        dragThresholdPx: context.initial.interaction.dragThresholdPx,
        options: gestureOptions(
          mousePreferences,
          'marquee',
          modifiers,
          context.editor.session.snapEnabled,
          consumedModifiers,
        ),
      },
    }).state;
    startAutoScroll(pointerId, point, modifiers);
  }

  function beginTimeRange(
    point: Point,
    pointerId: number,
    scene: EditorScene,
    modifiers: GestureModifiers,
  ): void {
    const mousePreferences = dependencies.mouse();
    gestureMouse = mousePreferences;
    consumedModifiers = consumedFor('time-axis', 'left', modifiers);
    gestureSnapEnabled = context.editor.session.snapEnabled;
    const bounds = scene.geometry.layout.roll;
    const gestureContext: TimeRangeStart = Object.freeze({
      kind: 'time-range',
      pointerId,
      startPoint: point,
      baseSelection: context.editor.session.selection,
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
      originTick: scene.geometry.timeAxis.originTick,
      pixelsPerTick: scene.geometry.timeAxis.pixelsPerTick,
      dragThresholdPx: context.initial.interaction.dragThresholdPx,
      options: gestureOptions(
        mousePreferences,
        'time-range',
        modifiers,
        context.editor.session.snapEnabled,
        consumedModifiers,
      ),
    });
    context.state.gesture = reduceGesture(context.state.gesture, {
      type: 'begin',
      context: gestureContext,
    }).state;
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

  function noteDoubleClick(point: Point): void {
    const [previous, latest] = context.state.rollPresses;
    context.state.rollPresses = Object.freeze([null, null]);
    if (previous === null || previous !== latest) return;
    const hit = hitTest(dependencies.getSnapshot().scene, 'roll', point);
    if (hit?.kind !== 'note' || hit.id !== latest) return;
    const result = commitEdit(
      context.editor,
      { type: 'delete-notes', ids: Object.freeze([hit.id]) },
      { selection: Object.freeze([]) },
    );
    if (result.ok) context.editor = result.value;
    else context.addNotice(result.error.message);
  }

  function handleIntent(intent: EditorIntent): boolean {
    if (intent.type === 'pointer-down') {
      pointerDown(intent);
      return true;
    }
    if (intent.type === 'pointer-move') {
      applyGestureInput({
        type: 'move',
        pointerId: intent.pointerId,
        point: intent.point,
        modifiers: intent.modifiers,
      });
      return true;
    }
    if (intent.type === 'pointer-up') {
      applyGestureInput({
        type: 'end',
        pointerId: intent.pointerId,
        point: intent.point,
        modifiers: intent.modifiers,
      });
      return true;
    }
    if (intent.type === 'cancel-gesture') {
      cancelGesture(intent.reason);
      return true;
    }
    if (intent.type === 'app-hidden') {
      cancelGesture('window-blur');
      return true;
    }
    if (intent.type === 'note-double-click') {
      noteDoubleClick(intent.point);
      return true;
    }
    return false;
  }

  return Object.freeze({
    marquee,
    applyGestureInput,
    cancelGesture,
    handleIntent,
  });
}
