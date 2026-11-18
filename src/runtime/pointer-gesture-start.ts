import {
  allTimelinePoints,
  isTrackEditable,
  sameTimelinePoint,
  scrollExtents,
  visibleTimelineLanes,
} from '../application/editor';
import type {
  AuditionRequest,
  EditorSelection,
  MoveGrab,
} from '../application/interaction';
import type {
  GestureOptions,
  GestureModifierScope,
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
import type { LatticePitch, Tick } from '../core/model';
import { representGridStep } from '../core/pitch';
import { gridCellAt, gridMap } from '../core/timeline';
import type {
  LoopRangeStart,
  NoteEditStart,
  NoteInputStart,
  TimeRangeStart,
  NoteEditMoveStart,
  VelocityCurveStart,
  VelocityEditStart,
} from '../application/interaction';
import type { EditorRuntimeContext } from './context';
import { currentSnapPolicy } from './snap-policy';
import { selectionForOperation } from '../application/interaction';
import type { createNoteCommands } from './note-commands';
import type { createTracks } from './tracks';
import type { createPointerGesture } from './pointer-gesture';
import type { createPointerAutoScroll } from './pointer-auto-scroll';
import { pressSelection } from './pointer-press';
import type { PointerPress } from './pointer-press';

type ResolvedInputStart = Readonly<{
  pitch: LatticePitch;
  anchor: Tick;
  anchorOffsetPx: number;
  options: GestureOptions;
  pitchTracking: NoteInputStart['pitchTracking'];
}>;

type NoteEditStartFields = Pick<
  NoteEditMoveStart,
  | 'pointerId'
  | 'startPoint'
  | 'targets'
  | 'clickSelection'
  | 'pixelsPerTick'
  | 'grid'
  | 'dragThresholdPx'
  | 'headAfterInsert'
  | 'headAfterEdit'
>;

type ConsumedPointerInput = Readonly<{
  consumedModifiers: readonly ModifierKey[];
  consumedKeys: readonly string[];
}>;

type GestureStartDependencies = Readonly<{
  gesture: ReturnType<typeof createPointerGesture>;
  autoScroll: ReturnType<typeof createPointerAutoScroll>;
  notes: Pick<
    ReturnType<typeof createNoteCommands>,
    'noteEditTargets' | 'makeNoteIds'
  >;
  tracks: Pick<ReturnType<typeof createTracks>, 'trackOf'>;
  handleAudition(request: AuditionRequest | null): void;
  viewportContext(): Parameters<typeof scrollExtents>[1];
}>;

function noteEditKind(
  action: ResolvedPointerBinding['action'] | undefined,
): 'resize-start' | 'resize-end' | 'move' | null {
  switch (action?.kind) {
    case 'resize-left':
      return 'resize-start';
    case 'resize-right':
      return 'resize-end';
    case 'move-note':
      return 'move';
    default:
      return null;
  }
}

export function createPointerGestureStart(
  context: EditorRuntimeContext,
  dependencies: GestureStartDependencies,
): Readonly<{
  beginNoteEdit(press: PointerPress, hit: Extract<Hit, { kind: 'note' }>): void;
  beginTimelinePointMove(
    press: PointerPress,
    hit: Extract<Hit, { kind: 'timeline-mark' }>,
  ): void;
  beginVelocityEdit(
    press: PointerPress,
    hit: Extract<Hit, { kind: 'velocity-stem' }>,
  ): void;
  beginVelocityCurve(press: PointerPress): void;
  beginInput(press: PointerPress, binding: ResolvedPointerBinding): void;
  beginInputAndEnd(press: PointerPress, binding: ResolvedPointerBinding): void;
  snapPolicy(rounding: SnapPolicy['rounding']): SnapPolicy;
  beginMarquee(press: PointerPress): void;
  beginTimeRange(press: PointerPress): void;
  beginLoopRange(press: PointerPress): void;
}> {
  function snapPolicy(rounding: SnapPolicy['rounding']): SnapPolicy {
    return currentSnapPolicy(context, rounding);
  }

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
        snapEnabled: context.state.editor.session.snapEnabled,
      }),
    );
  }

  function startAutoScroll(
    pointerId: number,
    point: Point,
    modifiers: PointerPress['modifiers'],
    mouse: MousePreferences,
    scope: GestureModifierScope,
    scrollPitch: boolean,
  ): void {
    dependencies.autoScroll.start(
      { pointerId, point, modifiers, mouse, scope, scrollPitch },
      dependencies.gesture.apply,
    );
  }

  function noteEditStartFields(
    press: PointerPress,
    targets: NoteEditMoveStart['targets'],
    clickSelection: EditorSelection | null,
  ): NoteEditStartFields {
    const project = context.state.editor.project;
    const session = context.state.editor.session;
    return Object.freeze({
      pointerId: press.pointerId,
      startPoint: press.point,
      targets,
      clickSelection,
      pixelsPerTick: press.scene.geometry.timeAxis.pixelsPerTick,
      grid: gridMap(project, session.grid, context.initial.timelineDefaults),
      dragThresholdPx: context.initial.interaction.dragThresholdPx,
      headAfterInsert: session.headAfterInsert,
      headAfterEdit: press.mouse.editing.headAfterEdit,
    });
  }

  function consumedPointerInput(press: PointerPress): ConsumedPointerInput {
    return Object.freeze({
      consumedModifiers: press.drag?.consumedModifiers ?? Object.freeze([]),
      consumedKeys: press.drag?.consumedKeys ?? Object.freeze([]),
    });
  }

  function beginNoteEditGesture(
    input: Readonly<{
      press: PointerPress;
      gestureContext: NoteEditStart;
      scope: GestureModifierScope;
      scrollPitch: boolean;
      consumedInput: ConsumedPointerInput;
    }>,
  ): void {
    const { press, gestureContext, scope, scrollPitch, consumedInput } = input;
    const mousePreferences = press.mouse;
    setGestureSettings(
      mousePreferences,
      consumedInput.consumedModifiers,
      consumedInput.consumedKeys,
    );
    const transition = dependencies.gesture.begin({
      type: 'begin',
      context: gestureContext,
    });
    dependencies.handleAudition(transition.audition);
    startAutoScroll(
      press.pointerId,
      press.point,
      press.modifiers,
      mousePreferences,
      scope,
      scrollPitch,
    );
  }

  function startInput(
    press: PointerPress,
    binding: ResolvedPointerBinding,
  ): ResolvedInputStart | null {
    const input = resolveInputStart(press, binding);
    if (input === null) return null;
    const point = press.point;
    const pointerId = press.pointerId;
    const { pitch, anchor, anchorOffsetPx, options, pitchTracking } = input;
    const trackId = context.state.editor.session.editTrackId;
    const scene = press.scene;
    const mousePreferences = press.mouse;
    const consumed = binding.consumedModifiers;
    const consumedKeyValues = binding.consumedKeys;
    const snap = currentSnapPolicy(context, 'nearest');
    const gridDuration = gridCellAt(snap.grid, anchor);
    const editing = mousePreferences.editing;
    const clickLength = editing.clickLength;
    const rememberedDuration = context.state.inputMemory.length;
    const clickDurationValue =
      clickLength.kind === 'fixed'
        ? Math.max(
            1,
            Math.round(
              (context.state.editor.project.ppq * clickLength.beats.numerator) /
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
      return null;
    }
    if (!minDuration.ok) {
      context.addNotice(minDuration.error.message);
      return null;
    }
    if (!velocity.ok) {
      context.addNotice(velocity.error.message);
      return null;
    }
    if (!noteId.ok) {
      context.addNotice(noteId.error.message);
      return null;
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
        headAfterInsert: context.state.editor.session.headAfterInsert,
        afterInputSelection: mousePreferences.editing.afterInputSelection,
        direction: editing.inputDirection,
        pitchTracking,
        options,
      },
    });
    dependencies.handleAudition(transition.audition);
    return input;
  }

  function pitchForStep(scene: EditorScene, step: number): LatticePitch | null {
    const transform = scene.geometry.tonnetz;
    if (transform === null) {
      context.addNotice('現在の表示設定では音高の代表座標を求められません。');
      return null;
    }
    const pitchSystem = context.pitchSystem();
    const range = pitchSystem.editableStepRange;
    if (
      pitchSystem.log2HzPerStep === null ||
      range === null ||
      !Number.isSafeInteger(step) ||
      step < range.min ||
      step > range.max
    )
      return null;
    const result = representGridStep(
      context.state.editor.project.space,
      step,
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
    hit: Extract<Hit, { kind: 'note' }>,
  ): void {
    const scene = press.scene;
    const mousePreferences = press.mouse;
    const clickAction = press.click?.action;
    const dragAction = press.drag?.action;
    const currentSelection = press.selection;
    const selected = currentSelection.includes(hit.id);
    let clickSelection: EditorSelection | null = null;
    if (clickAction?.kind === 'select') {
      clickSelection = selectionForOperation(
        pressSelection(press),
        Object.freeze({ notes: [hit.id], timelinePoints: [] }),
        clickAction.operation,
        mousePreferences.editing.selectedNoteClick,
        hit.id,
      );
      if (
        !selected &&
        (clickAction.operation === 'replace' || clickAction.operation === 'add')
      )
        context.updateSession({
          selection: clickSelection.notes,
          timelineSelection: clickSelection.timelinePoints,
        });
    }
    const transform = scene.geometry.tonnetz;
    const pitchSystem = context.pitchSystem();
    const targetIds = selected ? currentSelection : [hit.id];
    const orderedIds = [hit.id, ...targetIds.filter((id) => id !== hit.id)];
    const targets = dependencies.notes.noteEditTargets(orderedIds);
    if (targets === null) return;
    const kind = noteEditKind(dragAction);
    if (dragAction?.kind === 'velocity-drag') {
      beginVelocityEdit(press, { kind: 'velocity-stem', id: hit.id });
      return;
    }
    if (kind === null) return;
    const timelinePoints = selected ? press.timelineSelection : [];
    if (kind === 'move') {
      beginMoveEdit({
        press,
        targets,
        grab: Object.freeze({ kind: 'note', id: hit.id }),
        timelinePoints,
        pitch:
          transform !== null &&
          pitchSystem.log2HzPerStep !== null &&
          pitchSystem.editableStepRange !== null &&
          targets.every(
            ({ step }) => step !== null && Number.isSafeInteger(step),
          )
            ? Object.freeze({
                rowHeight:
                  scene.geometry.pitchAxis.pixelsPerOctave *
                  pitchSystem.log2HzPerStep,
                space: context.state.editor.project.space,
                projection: representativeProjection(transform),
                pitchSystem,
              })
            : null,
        clickSelection,
      });
      return;
    }
    const minDuration = makeDuration(
      context.initial.interaction.minDurationTicks,
    );
    if (!minDuration.ok) {
      context.addNotice(minDuration.error.message);
      return;
    }
    const consumedInput = consumedPointerInput(press);
    const gestureContext: NoteEditStart = Object.freeze({
      ...noteEditStartFields(press, targets, clickSelection),
      kind,
      grabbedId: hit.id,
      resizeSnap: mousePreferences.editing.resizeSnap,
      resizeCrossing: mousePreferences.editing.singleNoteResizeCrossing,
      resizeMinimum: mousePreferences.editing.resizeMinimum,
      minDuration: minDuration.value,
    });
    beginNoteEditGesture({
      press,
      gestureContext,
      scope: 'resize',
      scrollPitch: true,
      consumedInput,
    });
  }

  function beginMoveEdit(
    input: Readonly<{
      press: PointerPress;
      targets: NoteEditStart['targets'];
      grab: MoveGrab;
      timelinePoints: NoteEditMoveStart['timelinePoints'];
      pitch: NoteEditMoveStart['pitch'];
      clickSelection: EditorSelection | null;
    }>,
  ): void {
    const { press, targets } = input;
    const mousePreferences = press.mouse;
    const consumedInput = consumedPointerInput(press);
    const copyIds = dependencies.notes.makeNoteIds(targets.length);
    if (copyIds === null) return;
    const gestureContext: NoteEditMoveStart = Object.freeze({
      ...noteEditStartFields(press, input.targets, input.clickSelection),
      kind: 'move',
      timelineMaps: context.state.editor.project,
      grab: input.grab,
      timelinePoints: Object.freeze([...input.timelinePoints]),
      pitch: input.pitch,
      copyIds,
      moveSnap: mousePreferences.editing.moveSnap,
      options: dependencies.gesture.options(
        mousePreferences,
        'move',
        press.modifiers,
        context.state.editor.session.snapEnabled,
        consumedInput.consumedModifiers,
        consumedInput.consumedKeys,
      ),
    });
    beginNoteEditGesture({
      press,
      gestureContext,
      scope: 'move',
      scrollPitch: input.pitch !== null,
      consumedInput,
    });
  }

  function beginTimelinePointMove(
    press: PointerPress,
    hit: Extract<Hit, { kind: 'timeline-mark' }>,
  ): void {
    const point = Object.freeze({ lane: hit.lane, at: hit.tick });
    const selected = press.timelineSelection.some((reference) =>
      sameTimelinePoint(reference, point),
    );
    if (!selected)
      context.updateSession({ selection: [], timelineSelection: [point] });
    const targets = selected
      ? dependencies.notes.noteEditTargets(press.selection)
      : Object.freeze([]);
    if (targets === null) return;
    beginMoveEdit({
      press,
      targets,
      grab: Object.freeze({ kind: 'timeline-point', point }),
      timelinePoints: selected ? press.timelineSelection : [point],
      pitch: null,
      clickSelection: null,
    });
  }

  function beginVelocityEdit(
    press: PointerPress,
    hit: Extract<Hit, { kind: 'velocity-stem' }>,
  ): void {
    const scene = press.scene;
    const currentSelection = context.state.editor.session.selection;
    const selected = currentSelection.includes(hit.id);
    if (!selected && currentSelection.length > 0)
      context.updateSession({ selection: [hit.id], timelineSelection: [] });
    const ids = selected
      ? [hit.id, ...currentSelection.filter((id) => id !== hit.id)]
      : [hit.id];
    const notesById = new Map(
      context.state.editor.project.notes.map((note) => [note.id, note]),
    );
    const targets = ids.flatMap((id) => {
      const note = notesById.get(id);
      return note === undefined ? [] : [note];
    });
    const area = scene.geometry.velocityValueArea;
    if (targets.length === 0 || area.height <= 0) return;
    const gestureContext: VelocityEditStart = Object.freeze({
      kind: 'velocity',
      pointerId: press.pointerId,
      startPoint: press.point,
      grabbedId: hit.id,
      targets: Object.freeze(targets),
      area,
    });
    dependencies.gesture.begin({ type: 'begin', context: gestureContext });
  }

  function beginVelocityCurve(press: PointerPress): void {
    const scene = press.scene;
    const velocity = scene.velocity;
    if (velocity === null) return;
    const selection = context.state.editor.session.selection;
    const masked = selection.length > 0;
    const notesById = new Map(
      context.state.editor.project.notes.map((note) => [note.id, note]),
    );
    const stems = velocity.stems.flatMap((stem) => {
      if (!stem.editable || (masked && !stem.selected)) return [];
      const note = notesById.get(stem.id);
      return note === undefined ? [] : [Object.freeze({ x: stem.x, note })];
    });
    const gestureContext: VelocityCurveStart = Object.freeze({
      kind: 'velocity-curve',
      pointerId: press.pointerId,
      startPoint: press.point,
      stems: Object.freeze(stems),
      area: press.scene.geometry.velocityValueArea,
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
    let anchor = context.state.editor.session.editHead;
    let anchorOffsetPx = 0;
    const options = dependencies.gesture.options(
      press.mouse,
      'input',
      press.modifiers,
      context.state.editor.session.snapEnabled,
      binding.consumedModifiers,
      binding.consumedKeys,
    );
    if (hit.kind === 'tonnetz-node') {
      const pitchSystem = context.pitchSystem();
      const range = pitchSystem.editableStepRange;
      pitch =
        pitchSystem.log2HzPerStep !== null &&
        range !== null &&
        Number.isSafeInteger(hit.step) &&
        hit.step >= range.min &&
        hit.step <= range.max
          ? {
              basisId: context.state.editor.project.space.basis.id,
              coord: hit.coord,
            }
          : null;
    } else if (hit.kind === 'key') {
      pitch = pitchForStep(press.scene, hit.step);
    } else {
      pitch = pitchForStep(press.scene, hit.step);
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
        pitchSystem: context.pitchSystem(),
        space: context.state.editor.project.space,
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

  function beginMarquee(press: PointerPress): void {
    const point = press.point;
    const pointerId = press.pointerId;
    const mousePreferences = press.mouse;
    const consumedModifiers =
      press.drag?.consumedModifiers ?? Object.freeze([]);
    const consumedKeys = press.drag?.consumedKeys ?? Object.freeze([]);
    setGestureSettings(mousePreferences, consumedModifiers, consumedKeys);
    const extent = scrollExtents(
      context.state.editor.session.viewport,
      dependencies.viewportContext(),
    );
    const timeScale = press.scene.geometry.timeAxis.pixelsPerTick;
    const visibleBounds = press.scene.geometry.layout.roll;
    const bounds = extent.ok
      ? Object.freeze({
          x:
            visibleBounds.x -
            context.state.editor.session.viewport.scrollTick * timeScale,
          y: visibleBounds.y - context.state.editor.session.viewport.scrollY,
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
        baseSelection: pressSelection(press),
        candidates: editableNoteRects({
          project: context.state.editor.project,
          session: context.state.editor.session,
          view: context.viewConfig(),
          noteEditing: mousePreferences.editing,
          midiReference: context.initial.midiReference,
          pitchSystem: context.pitchSystem(),
          size: context.state.size,
          layoutPreferences: context.layoutPreferences(),
        }),
        bounds,
        dragThresholdPx: context.initial.interaction.dragThresholdPx,
        options: dependencies.gesture.options(
          mousePreferences,
          'marquee',
          press.modifiers,
          context.state.editor.session.snapEnabled,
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
    const viewport = context.state.editor.session.viewport;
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
      baseSelection: pressSelection(press),
      candidates: Object.freeze(
        context.state.editor.project.notes.flatMap((note) => {
          const track = dependencies.tracks.trackOf(note.trackId);
          return track !== undefined &&
            isTrackEditable(context.state.editor.session, track)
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
      timelineCandidates: allTimelinePoints(
        context.state.editor.project,
        visibleTimelineLanes(context.layoutPreferences()),
      ),
      bounds,
      originTick: extent.ok ? (0 as Tick) : scene.geometry.timeAxis.originTick,
      pixelsPerTick: scene.geometry.timeAxis.pixelsPerTick,
      dragThresholdPx: context.initial.interaction.dragThresholdPx,
      options: dependencies.gesture.options(
        mousePreferences,
        'time-range',
        press.modifiers,
        context.state.editor.session.snapEnabled,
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

  function beginLoopRange(press: PointerPress): void {
    const hit = press.hit?.kind === 'loop-edge' ? press.hit : null;
    const loop = press.scene.ruler.loop;
    const gestureContext: LoopRangeStart = Object.freeze({
      kind: 'loop-range',
      pointerId: press.pointerId,
      startPoint: press.point,
      timeAxis: press.scene.geometry.timeAxis,
      snap: snapPolicy('nearest'),
      bounds: press.scene.geometry.layout.ruler,
      dragThresholdPx: context.initial.interaction.dragThresholdPx,
      fixedTick:
        hit === null || loop === null
          ? null
          : hit.edge === 'start'
            ? loop.endTick
            : loop.startTick,
    });
    dependencies.gesture.begin({ type: 'begin', context: gestureContext });
  }

  return Object.freeze({
    beginNoteEdit,
    beginTimelinePointMove,
    beginVelocityEdit,
    beginVelocityCurve,
    beginInput,
    beginInputAndEnd,
    snapPolicy,
    beginMarquee,
    beginTimeRange,
    beginLoopRange,
  });
}
