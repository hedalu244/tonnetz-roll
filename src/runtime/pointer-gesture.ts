import { commitEditWithOverlap } from './note-overlap';
import { insertedNoteStart } from './inserted-note-start';
import { rememberGestureCommit } from './input-memory';
import { sameOrderedIds, sameTimelinePoints } from '../application/editor';
import type { EditorRuntimeContext } from './context';
import type {
  AuditionRequest,
  GestureCommit,
  GestureInput,
  GestureModifiers,
  GestureState,
} from '../application/interaction';
import {
  gestureMarquee,
  isNoteMoveGesture,
  reduceGesture,
} from '../application/interaction';
import type {
  GestureModifierScope,
  GestureOptions,
  ModifierKey,
  MousePreferences,
  PointerModifiers,
} from '../application/config';
import { resolveGestureOptions } from '../application/config';
import { samePythagoreanMonzo } from '../core/model';
import type { Point, Rect } from '../core/geometry';
import type { Tick } from '../core/model';

export type GestureActionInput =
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

const DEFAULT_GESTURE_OPTIONS: GestureOptions = Object.freeze({
  duplicate: false,
  axis: 'free',
  snap: false,
  selectionOperation: 'replace',
});

type ActiveGestureSettings = Readonly<{
  mouse: MousePreferences;
  consumedModifiers: readonly ModifierKey[];
  consumedKeys: readonly string[];
  snapEnabled: boolean;
}>;

type GestureBeginInput = Extract<GestureInput, { type: 'begin' }>;

type GestureDependencies = Readonly<{
  handleAudition(request: AuditionRequest | null): void;
  stopAutoScroll(): void;
  prepareAutoScrollInput(input: GestureActionInput): Point | null;
  adjustAutoScrollMarquee(rect: Rect | null): Rect | null;
  isPlaying(): boolean;
  seekPlayback(head: Tick): boolean;
}>;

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

function sameOptionalRect(left: Rect | null, right: Rect | null): boolean {
  return left === null
    ? right === null
    : right !== null && sameRect(left, right);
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
      sameOptionalRect(left.rect, right.rect) &&
      sameOrderedIds(left.selection.notes, right.selection.notes) &&
      sameTimelinePoints(
        left.selection.timelinePoints,
        right.selection.timelinePoints,
      )
    );
  }
  if (left.kind === 'time-range' && right.kind === 'time-range') {
    return (
      sameOptionalRect(left.rect, right.rect) &&
      sameOrderedIds(left.selection.notes, right.selection.notes) &&
      sameTimelinePoints(
        left.selection.timelinePoints,
        right.selection.timelinePoints,
      )
    );
  }
  if (left.kind === 'loop-range' && right.kind === 'loop-range') {
    return (
      sameOptionalRect(left.rect, right.rect) &&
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
        left.steps === right.steps &&
        left.tickDelta === right.tickDelta &&
        left.head === right.head &&
        sameNoteEditResults(left, right)
      );
    return (
      !isNoteMoveGesture(right) &&
      left.dragged === right.dragged &&
      left.resizeSide === right.resizeSide &&
      left.resizeNext === right.resizeNext &&
      left.head === right.head &&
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
    samePythagoreanMonzo(left.preview.pitch, right.preview.pitch) &&
    (left.preview.sourcePoint === null
      ? right.preview.sourcePoint === null
      : right.preview.sourcePoint !== null &&
        samePoint(left.preview.sourcePoint, right.preview.sourcePoint))
  );
}

export function createPointerGesture(
  context: EditorRuntimeContext,
  dependencies: GestureDependencies,
): Readonly<{
  setSettings(settings: ActiveGestureSettings | null): void;
  setConsumedInput(
    consumedModifiers: readonly ModifierKey[],
    consumedKeys: readonly string[],
  ): void;
  options(
    mouse: MousePreferences,
    scope: GestureModifierScope,
    modifiers: PointerModifiers,
    snapEnabled: boolean,
    consumedModifiers?: readonly ModifierKey[],
    consumedKeys?: readonly string[],
  ): GestureOptions;
  begin(input: GestureBeginInput): ReturnType<typeof reduceGesture>;
  marquee(): Rect | null;
  overlapPolicy(): MousePreferences['editing']['overlap'] | null;
  apply(input: GestureActionInput): void;
}> {
  let settings: ActiveGestureSettings | null = null;

  function setSettings(next: ActiveGestureSettings | null): void {
    settings = next;
  }

  function setConsumedInput(
    consumedModifiers: readonly ModifierKey[],
    consumedKeys: readonly string[],
  ): void {
    if (settings === null) return;
    settings = Object.freeze({ ...settings, consumedModifiers, consumedKeys });
  }

  function options(
    mouse: MousePreferences,
    scope: GestureModifierScope,
    modifiers: PointerModifiers,
    snapEnabled: boolean,
    consumedModifiers: readonly ModifierKey[] = [],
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

  function begin(input: GestureBeginInput): ReturnType<typeof reduceGesture> {
    const transition = reduceGesture(context.state.gesture, input);
    context.state.gesture = transition.state;
    return transition;
  }

  function marquee(): Rect | null {
    return dependencies.adjustAutoScrollMarquee(
      gestureMarquee(context.state.gesture),
    );
  }

  function overlapPolicy(): MousePreferences['editing']['overlap'] | null {
    const gesture = context.state.gesture;
    if (
      gesture.status !== 'active' ||
      (gesture.kind !== 'input' && gesture.kind !== 'note-edit') ||
      settings === null
    )
      return null;
    return settings.mouse.editing.overlap;
  }

  function scopeForGesture(active: GestureState): GestureModifierScope | null {
    if (active.status !== 'active') return null;
    if (active.kind === 'input') return 'input';
    if (active.kind === 'note-edit')
      return active.context.kind === 'move' ? 'move' : 'resize';
    if (active.kind === 'marquee' || active.kind === 'time-range')
      return active.kind;
    return null;
  }

  function applyCommit(
    commit: GestureCommit,
    previous: GestureState,
    startedWithMouse: MousePreferences | null,
  ): void {
    if (commit.kind === 'loop-range') {
      if (commit.loopRange === null) context.updateSession({ loop: null });
      else context.updateSession({ loop: commit.loopRange, loopEnabled: true });
    } else if (commit.kind === 'selection') {
      const selection = commit.after.selection;
      const changes = {
        ...(selection !== undefined &&
        selection !== 'affected' &&
        selection !== 'add-affected'
          ? { selection }
          : {}),
        ...(commit.after.timelineSelection === undefined
          ? {}
          : { timelineSelection: commit.after.timelineSelection }),
      };
      if (Object.keys(changes).length > 0) context.updateSession(changes);
    } else {
      const before = context.state.editor.project;
      const overlapPolicy =
        previous.status === 'active' &&
        (previous.kind === 'input' || previous.kind === 'note-edit') &&
        startedWithMouse !== null
          ? startedWithMouse.editing.overlap
          : 'preserve';
      const result = commitEditWithOverlap(
        context.state.editor,
        commit.command,
        commit.after,
        overlapPolicy,
      );
      if (result.ok) {
        context.state.editor = result.value;
        const insertedStart =
          context.state.editor.session.playFromInsertedNotes &&
          dependencies.isPlaying() &&
          previous.status === 'active' &&
          (previous.kind === 'input' || previous.kind === 'note-edit')
            ? insertedNoteStart(commit.command)
            : null;
        if (insertedStart !== null) dependencies.seekPlayback(insertedStart);
        if (result.notice !== undefined) context.addNotice(result.notice);
        rememberGestureCommit(
          context.state.inputMemory,
          previous,
          before,
          result.value.project,
          startedWithMouse,
        );
      } else context.addNotice(result.error.message);
    }
  }

  function apply(input: GestureActionInput): void {
    const adjustedPoint = dependencies.prepareAutoScrollInput(input);
    const previous = context.state.gesture;
    const startedWithMouse = settings?.mouse ?? null;
    let transition;
    if (input.type === 'cancel') {
      transition = reduceGesture(previous, input);
    } else if (previous.status !== 'active') {
      transition = reduceGesture(previous, {
        type: input.type,
        pointerId: input.pointerId,
        point: input.point,
        options: DEFAULT_GESTURE_OPTIONS,
      });
    } else {
      const active = previous;
      const scope = scopeForGesture(active);
      if (scope === null || settings === null) {
        transition = reduceGesture(previous, {
          type: input.type,
          pointerId: input.pointerId,
          point: input.point,
          options: DEFAULT_GESTURE_OPTIONS,
        });
      } else {
        const gestureOptions = options(
          settings.mouse,
          scope,
          input.modifiers,
          settings.snapEnabled,
          settings.consumedModifiers,
          settings.consumedKeys,
        );
        transition = reduceGesture(previous, {
          type: input.type,
          pointerId: input.pointerId,
          point: adjustedPoint ?? input.point,
          options: gestureOptions,
        });
      }
    }
    const nextGesture =
      input.type === 'move' && sameGesturePreview(previous, transition.state)
        ? previous
        : transition.state;
    context.state.gesture = nextGesture;
    if (nextGesture.status !== 'active') {
      dependencies.stopAutoScroll();
      settings = null;
    }
    dependencies.handleAudition(transition.audition);

    if (transition.commit !== null)
      applyCommit(transition.commit, previous, startedWithMouse);
  }

  return Object.freeze({
    setSettings,
    setConsumedInput,
    options,
    begin,
    marquee,
    overlapPolicy,
    apply,
  });
}
