import {
  editorAreaLayout,
  isTrackEditable,
  scrollExtents,
} from '../application/editor';
import type { AuditionRequest, EditorIntent } from '../application/interaction';
import type {
  GestureOptions,
  ModifierKey,
  MousePreferences,
  ResolvedPointerBinding,
} from '../application/config';
import {
  editableNoteRects,
  type EditorScene,
  type Hit,
} from '../application/scene';
import type { Point, SnapPolicy } from '../core/geometry';
import { representativeProjection, tickToX, xToTick } from '../core/geometry';
import { makeDuration, makeNoteId, makeVelocity } from '../core/model';
import type {
  LatticePitch,
  MidiNote,
  NoteId,
  Tick,
  TrackId,
} from '../core/model';
import { pitchFromMidi } from '../core/pitch';
import { gridCellAt, gridMap } from '../core/timeline';
import type {
  LoopRangeStart,
  NoteEditStart,
  NoteInputStart,
  TimeRangeStart,
  VelocityCurveStart,
  VelocityEditStart,
} from '../application/interaction';
import type { EditorRuntimeContext } from './context';
import type { createHead } from './head';
import type { createNoteCommands } from './note-commands';
import type { createTracks } from './tracks';
import type { createPointerGesture } from './pointer-gesture';
import type { createPointerAutoScroll } from './pointer-auto-scroll';
import type { PointerPress } from './pointer-press-lifecycle';

type PointerDownIntent = Extract<EditorIntent, { type: 'pointer-down' }>;
type SelectionOperation = Extract<
  ResolvedPointerBinding['action'],
  { kind: 'select' }
>['operation'];

type ResolvedInputStart = Readonly<{
  pitch: LatticePitch;
  anchor: Tick;
  anchorOffsetPx: number;
  options: GestureOptions;
  pitchTracking: NoteInputStart['pitchTracking'];
}>;

type GestureStartDependencies = Readonly<{
  gesture: ReturnType<typeof createPointerGesture>;
  autoScroll: ReturnType<typeof createPointerAutoScroll>;
  head: Pick<ReturnType<typeof createHead>, 'beginScrub' | 'moveScrub'>;
  notes: Pick<
    ReturnType<typeof createNoteCommands>,
    'noteEditTargets' | 'makeNoteIds'
  >;
  tracks: Pick<ReturnType<typeof createTracks>, 'trackOf'>;
  handleAudition(request: AuditionRequest | null): void;
  viewportContext(): Parameters<typeof scrollExtents>[1];
}>;

export function selectionForOperation(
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

export function createPointerGestureStart(
  context: EditorRuntimeContext,
  dependencies: GestureStartDependencies,
): Readonly<{
  beginNoteEdit(
    press: PointerPress,
    intent: PointerDownIntent,
    hit: Extract<Hit, { kind: 'note' }>,
    scene: EditorScene,
  ): void;
  beginVelocityEdit(
    intent: PointerDownIntent,
    hit: Extract<Hit, { kind: 'velocity-stem' }>,
    scene: EditorScene,
  ): void;
  beginVelocityCurve(intent: PointerDownIntent, scene: EditorScene): void;
  beginInput(press: PointerPress, binding: ResolvedPointerBinding): void;
  beginInputAndEnd(press: PointerPress, binding: ResolvedPointerBinding): void;
  snapPolicy(rounding: SnapPolicy['rounding']): SnapPolicy;
  beginDragCandidate(press: PointerPress, currentPoint?: Point): boolean;
  beginMarquee(press: PointerPress): void;
  beginTimeRange(press: PointerPress): void;
  beginLoopRange(point: Point, pointerId: number, scene: EditorScene): void;
}> {
  function setGestureSettings(
    mouse: MousePreferences,
    consumedModifiers: readonly ModifierKey[],
    consumedKeys: readonly string[],
  ): void {
    dependencies.gesture.setSettings(
      Object.freeze({
        mouse,
        consumedModifiers,
        consumedKeys,
        snapEnabled: context.editor.session.snapEnabled,
      }),
    );
  }

  function startAutoScroll(
    pointerId: number,
    point: Point,
    modifiers: PointerPress['modifiers'],
    mouse: MousePreferences,
    scope: 'input' | 'move' | 'resize' | 'marquee' | 'time-range',
    scrollPitch: boolean,
  ): void {
    dependencies.autoScroll.start(
      { pointerId, point, modifiers, mouse, scope, scrollPitch },
      dependencies.gesture.apply,
    );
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

    setGestureSettings(mousePreferences, consumed, consumedKeyValues);
    const transition = dependencies.gesture.begin({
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
    press: PointerPress,
    intent: PointerDownIntent,
    hit: Extract<Hit, { kind: 'note' }>,
    scene: EditorScene,
  ): void {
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
    const consumedModifiers =
      press.drag?.consumedModifiers ?? Object.freeze([]);
    const consumedKeys = press.drag?.consumedKeys ?? Object.freeze([]);
    setGestureSettings(mousePreferences, consumedModifiers, consumedKeys);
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
            options: dependencies.gesture.options(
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
    const transition = dependencies.gesture.begin({
      type: 'begin',
      context: gestureContext,
    });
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
    intent: PointerDownIntent,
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
    dependencies.gesture.begin({ type: 'begin', context: gestureContext });
  }

  function beginVelocityCurve(
    intent: PointerDownIntent,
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
    dependencies.gesture.begin({ type: 'begin', context: gestureContext });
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
    const options = dependencies.gesture.options(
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

  function startInput(
    press: PointerPress,
    binding: ResolvedPointerBinding,
  ): ResolvedInputStart | null {
    const input = resolveInputStart(press, binding);
    if (input === null) return null;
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
    return input;
  }

  function beginInput(
    press: PointerPress,
    binding: ResolvedPointerBinding,
  ): void {
    const input = startInput(press, binding);
    if (input === null) return;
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

  function beginInputAndEnd(
    press: PointerPress,
    binding: ResolvedPointerBinding,
  ): void {
    if (startInput(press, binding) === null) return;
    dependencies.gesture.apply({
      type: 'end',
      pointerId: press.pointerId,
      point: press.point,
      modifiers: press.modifiers,
    });
  }

  function beginDragCandidate(
    press: PointerPress,
    currentPoint: Point = press.point,
  ): boolean {
    const action = press.drag?.action;
    if (action === undefined) return false;
    const intent: PointerDownIntent = {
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
      dependencies.head.beginScrub(press.pointerId, press.point.x, press.scene);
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
      beginNoteEdit(press, intent, press.hit, press.scene);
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

  function beginMarquee(press: PointerPress): void {
    const point = press.point;
    const pointerId = press.pointerId;
    const mousePreferences = press.mouse;
    const consumedModifiers =
      press.drag?.consumedModifiers ?? Object.freeze([]);
    const consumedKeys = press.drag?.consumedKeys ?? Object.freeze([]);
    setGestureSettings(mousePreferences, consumedModifiers, consumedKeys);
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
    dependencies.gesture.begin({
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
        options: dependencies.gesture.options(
          mousePreferences,
          'marquee',
          press.modifiers,
          context.editor.session.snapEnabled,
          consumedModifiers,
          consumedKeys,
        ),
      },
    });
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
    const consumedModifiers =
      press.drag?.consumedModifiers ?? Object.freeze([]);
    const consumedKeys = press.drag?.consumedKeys ?? Object.freeze([]);
    setGestureSettings(mousePreferences, consumedModifiers, consumedKeys);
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
      options: dependencies.gesture.options(
        mousePreferences,
        'time-range',
        press.modifiers,
        context.editor.session.snapEnabled,
        consumedModifiers,
        consumedKeys,
      ),
    });
    dependencies.gesture.begin({ type: 'begin', context: gestureContext });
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
    dependencies.gesture.begin({ type: 'begin', context: gestureContext });
  }

  return Object.freeze({
    beginNoteEdit,
    beginVelocityEdit,
    beginVelocityCurve,
    beginInput,
    beginInputAndEnd,
    snapPolicy,
    beginDragCandidate,
    beginMarquee,
    beginTimeRange,
    beginLoopRange,
  });
}
