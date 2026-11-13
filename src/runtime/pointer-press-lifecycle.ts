import type {
  PointerContext,
  MousePreferences,
  PointerModifiers,
  ResolvedPointerBinding,
} from '../application/config';
import type { Point } from '../core/geometry';
import type { NoteId } from '../core/model';
import type { EditorArea, EditorScene, Hit } from '../application/scene';
import { resolvePointerBinding } from '../application/config';
import type { CancelReason, EditorIntent } from '../application/interaction';
import type { AppSnapshot } from '../application/interaction';
import type { EditorRuntimeContext } from './context';
import {
  exceedsDragThreshold,
  findAddedCancelButton,
  pointerButtonMask,
  pointerContextFor,
} from './pointer-press';
import { hitTest } from '../application/scene';
import type { GestureActionInput } from './pointer-gesture';

export type PointerPress = Readonly<{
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

type PointerDownIntent = Extract<EditorIntent, { type: 'pointer-down' }>;
type PointerMoveIntent = Extract<EditorIntent, { type: 'pointer-move' }>;
type PointerUpIntent = Extract<EditorIntent, { type: 'pointer-up' }>;
type PointerClickCountIntent = Extract<
  EditorIntent,
  { type: 'pointer-click-count' }
>;

type GestureOperations = Readonly<{
  apply(input: GestureActionInput): void;
  setConsumedInput(
    consumedModifiers: readonly ('ctrl' | 'shift' | 'alt' | 'meta')[],
    consumedKeys: readonly string[],
  ): void;
  setSettings(settings: null): void;
}>;

type NavigationOperations = Readonly<{
  begin(press: PointerPress): boolean;
  move(press: PointerPress, point: Point): boolean;
  end(
    pointerId: number,
    point: Point,
    released: PointerPress | null,
    current: PointerPress | null,
  ): void;
  cancel(): void;
}>;

type GestureStartOperations = Readonly<{
  beginInput(press: PointerPress, binding: ResolvedPointerBinding): void;
  beginInputAndEnd(press: PointerPress, binding: ResolvedPointerBinding): void;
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
  beginDragCandidate(press: PointerPress, currentPoint: Point): boolean;
  beginMarquee(press: PointerPress): void;
  beginTimeRange(press: PointerPress): void;
  beginLoopRange(point: Point, pointerId: number, scene: EditorScene): void;
}>;

type PointerActionOperations = Readonly<{
  execute(
    binding: ResolvedPointerBinding,
    press: PointerPress,
    phase: 'release' | 'double-click',
    onCommandRelease: () => void,
  ): void;
  afterRelease(press: PointerPress): void;
}>;

type HeadScrubOperations = Readonly<{
  beginScrub(pointerId: number, hitX: number, scene: EditorScene): void;
  isScrubbing(pointerId?: number): boolean;
  moveScrub(pointerId: number, x: number): boolean;
  endScrub(pointerId: number, x: number): boolean;
  cancelHeadScrub(): void;
}>;

type PointerPressLifecycleDependencies = Readonly<{
  context: EditorRuntimeContext;
  mouse(): MousePreferences;
  getSnapshot(): AppSnapshot;
  head: HeadScrubOperations;
  gesture: GestureOperations;
  navigation: NavigationOperations;
  resetVelocityWheel(): void;
  gestureStart: GestureStartOperations;
  actions: PointerActionOperations;
}>;

export function createPointerPressLifecycle(
  dependencies: PointerPressLifecycleDependencies,
): Readonly<{
  cancelGesture(reason: CancelReason): void;
  clearPress(): void;
  handleIntent(intent: EditorIntent): boolean;
}> {
  const { context } = dependencies;
  let pointerPress: PointerPress | null = null;
  let releasedPress: PointerPress | null = null;
  let previousClick: PointerPress | null = null;

  function resolvePress(
    intent: PointerDownIntent,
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

  function cancelGesture(reason: CancelReason): void {
    const hadPress = pointerPress !== null;
    if (context.state.gesture.status === 'active')
      dependencies.gesture.apply({ type: 'cancel', reason });
    pointerPress = null;
    dependencies.navigation.cancel();
    dependencies.gesture.setSettings(null);
    if (hadPress) {
      releasedPress = null;
      previousClick = null;
    }
  }

  function clearPress(): void {
    pointerPress = null;
    releasedPress = null;
    previousClick = null;
    dependencies.navigation.cancel();
    dependencies.gesture.setSettings(null);
    dependencies.resetVelocityWheel();
  }

  function beginDragCandidate(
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
      dependencies.gesture.apply({
        type: 'cancel',
        reason: 'pointer-cancel',
      });
    else if (cancelHeadClick) dependencies.head.cancelHeadScrub();
    const started = dependencies.gestureStart.beginDragCandidate(
      press,
      currentPoint,
    );
    return Object.freeze({ ...press, dragActionStarted: started });
  }

  function pointerDown(intent: PointerDownIntent): void {
    if (
      pointerPress !== null &&
      !pointerPress.cancelled &&
      pointerPress.pointerId === intent.pointerId &&
      intent.buttons === pointerButtonMask(intent.button)
    ) {
      cancelGesture('pointer-cancel');
      dependencies.head.cancelHeadScrub();
      pointerPress = null;
    }
    if (pointerPress?.cancelled) {
      if (intent.buttons !== pointerButtonMask(intent.button)) return;
      pointerPress = null;
    }
    if (pointerPress !== null) {
      if (
        pointerPress.pointerId === intent.pointerId &&
        (intent.buttons & ~pointerPress.buttons) !== 0
      ) {
        const cancelButton = findAddedCancelButton(
          pointerPress.mouse,
          pointerPress.buttons,
          intent.buttons,
          intent.modifiers,
        );
        pointerPress = Object.freeze({
          ...pointerPress,
          buttons: intent.buttons,
        });
        if (cancelButton !== null) {
          cancelGesture('right-button');
          dependencies.head.cancelHeadScrub();
        }
      }
      return;
    }
    if (context.isGestureActive()) return;
    dependencies.resetVelocityWheel();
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
    if (dependencies.navigation.begin(press))
      pointerPress = Object.freeze({ ...press, dragActionStarted: true });
    const activePress = pointerPress ?? press;
    if (press.click?.action.kind === 'input-note') {
      dependencies.gestureStart.beginInput(press, press.click);
      return;
    }
    if (dragAction?.kind === 'input-note') {
      dependencies.gestureStart.beginInput(press, press.drag!);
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
      dependencies.gestureStart.beginNoteEdit(press, intent, hit, scene);
      if (context.state.gesture.status === 'active')
        pointerPress = Object.freeze({
          ...activePress,
          dragActionStarted: true,
        });
      return;
    }
    if (intent.area === 'ruler' && dragAction?.kind === 'loop-range') {
      dependencies.gestureStart.beginLoopRange(
        intent.point,
        intent.pointerId,
        scene,
      );
      pointerPress = Object.freeze({ ...activePress, dragActionStarted: true });
      return;
    }
    if (intent.area === 'roll' && inRoll && dragAction?.kind === 'marquee') {
      dependencies.gestureStart.beginMarquee(press);
      pointerPress = Object.freeze({ ...activePress, dragActionStarted: true });
      return;
    }
    if (intent.area === 'ruler' && dragAction?.kind === 'time-range') {
      dependencies.gestureStart.beginTimeRange(press);
      pointerPress = Object.freeze({ ...activePress, dragActionStarted: true });
      return;
    }
    if (intent.area === 'velocity') {
      const action = press.drag?.action;
      if (action?.kind === 'velocity-drag') {
        if (hit?.kind === 'velocity-stem')
          dependencies.gestureStart.beginVelocityEdit(intent, hit, scene);
      } else if (action?.kind === 'velocity-curve') {
        dependencies.gestureStart.beginVelocityCurve(intent, scene);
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
    if (hit.kind === 'note' || hit.kind === 'timeline-mark') return;
    if (hit.kind === 'timeline') {
      if (
        press.click?.action.kind === 'head-scrub' &&
        dragAction?.kind === 'head-scrub'
      )
        dependencies.head.beginScrub(intent.pointerId, hit.x, scene);
      if (
        press.click?.action.kind === 'head-scrub' &&
        dragAction?.kind === 'head-scrub' &&
        dependencies.head.isScrubbing(intent.pointerId)
      )
        pointerPress = Object.freeze({
          ...activePress,
          dragActionStarted: true,
        });
      return;
    }
    if (hit.kind === 'velocity-stem') return;
  }

  function pointerMove(intent: PointerMoveIntent): void {
    const headPress = pointerPress;
    if (
      headPress !== null &&
      headPress.pointerId === intent.pointerId &&
      dependencies.head.isScrubbing(intent.pointerId)
    ) {
      if ((intent.buttons & pointerButtonMask(headPress.button)) === 0)
        dependencies.head.endScrub(intent.pointerId, intent.point.x);
      else dependencies.head.moveScrub(intent.pointerId, intent.point.x);
    }
    if (pointerPress !== null) {
      if (pointerPress.pointerId !== intent.pointerId) return;
      const press = pointerPress;
      if (press.cancelled) {
        if (intent.buttons === 0) pointerPress = null;
        else
          pointerPress = Object.freeze({
            ...press,
            buttons: intent.buttons,
            lastPoint: Object.freeze({ ...intent.point }),
          });
        return;
      }
      const addedButtons = intent.buttons & ~press.buttons;
      if (addedButtons !== 0) {
        const cancelButton = findAddedCancelButton(
          press.mouse,
          press.buttons,
          intent.buttons,
          intent.modifiers,
        );
        if (cancelButton !== null) {
          cancelGesture('right-button');
          dependencies.head.cancelHeadScrub();
          pointerPress = Object.freeze({
            ...press,
            buttons: intent.buttons,
            lastPoint: Object.freeze({ ...intent.point }),
            cancelled: true,
          });
          return;
        }
        pointerPress = Object.freeze({
          ...press,
          buttons: intent.buttons,
          lastPoint: Object.freeze({ ...intent.point }),
        });
      }
      const ownerMask = pointerButtonMask(press.button);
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
            exceedsDragThreshold(
              press.point,
              intent.point,
              context.initial.interaction.dragThresholdPx,
            ),
        });
        if (
          !press.dragged &&
          pointerPress.dragged &&
          press.click?.action.kind === 'input-note' &&
          press.drag?.action.kind === 'input-note'
        )
          dependencies.gesture.setConsumedInput(
            press.drag.consumedModifiers,
            press.drag.consumedKeys,
          );
        pointerPress = beginDragCandidate(pointerPress, intent.point);
        if (pointerPress.dragCandidate && !pointerPress.dragged) {
          if (context.state.gesture.status === 'active')
            dependencies.gesture.apply({
              type: 'cancel',
              reason: 'pointer-cancel',
            });
          pointerPress = Object.freeze({
            ...pointerPress,
            dragCandidate: false,
          });
        }
        return pointerUp({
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
          exceedsDragThreshold(
            press.point,
            intent.point,
            context.initial.interaction.dragThresholdPx,
          ),
      });
      if (
        !press.dragged &&
        pointerPress.dragged &&
        press.click?.action.kind === 'input-note' &&
        press.drag?.action.kind === 'input-note'
      )
        dependencies.gesture.setConsumedInput(
          press.drag.consumedModifiers,
          press.drag.consumedKeys,
        );
      pointerPress = beginDragCandidate(pointerPress, intent.point);
      if (dependencies.navigation.move(pointerPress, intent.point)) return;
    }
    dependencies.gesture.apply({
      type: 'move',
      pointerId: intent.pointerId,
      point: intent.point,
      modifiers: intent.modifiers,
    });
  }

  function pointerUp(intent: PointerUpIntent): void {
    const headPress = pointerPress;
    if (
      headPress !== null &&
      headPress.pointerId === intent.pointerId &&
      dependencies.head.isScrubbing(intent.pointerId) &&
      (intent.buttons & pointerButtonMask(headPress.button)) === 0
    )
      dependencies.head.endScrub(intent.pointerId, intent.point.x);
    if (pointerPress !== null && pointerPress.pointerId !== intent.pointerId)
      return;
    if (pointerPress?.cancelled) {
      if (intent.buttons === 0) pointerPress = null;
      else
        pointerPress = Object.freeze({
          ...pointerPress,
          buttons: intent.buttons,
        });
      return;
    }
    if (pointerPress !== null) {
      const ownerMask = pointerButtonMask(pointerPress.button);
      if ((intent.buttons & ownerMask) !== 0) {
        pointerPress = Object.freeze({
          ...pointerPress,
          buttons: intent.buttons,
        });
        return;
      }
    }
    if (pointerPress !== null)
      pointerPress = Object.freeze({
        ...pointerPress,
        lastPoint: Object.freeze({ ...intent.point }),
        dragged:
          pointerPress.dragged ||
          exceedsDragThreshold(
            pointerPress.point,
            intent.point,
            context.initial.interaction.dragThresholdPx,
          ),
      });
    const beforeSwitch = pointerPress;
    if (pointerPress !== null)
      pointerPress = beginDragCandidate(pointerPress, intent.point);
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
        dependencies.gesture.apply({
          type: 'cancel',
          reason: 'pointer-cancel',
        });
      pointerPress = Object.freeze({ ...pointerPress, dragCandidate: false });
    }
    const released = pointerPress;
    if (
      released?.dragged &&
      released.click?.action.kind === 'input-note' &&
      released.drag?.action.kind === 'input-note'
    )
      dependencies.gesture.setConsumedInput(
        released.drag.consumedModifiers,
        released.drag.consumedKeys,
      );
    releasedPress = null;
    dependencies.navigation.end(
      intent.pointerId,
      intent.point,
      released,
      pointerPress,
    );
    dependencies.gesture.apply({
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
      if (released.click !== null)
        dependencies.actions.execute(
          released.click,
          released,
          'release',
          () => {
            pointerPress = null;
          },
        );
      dependencies.actions.afterRelease(released);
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
  }

  function handleClickCount(intent: PointerClickCountIntent): void {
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
    dependencies.actions.execute(resolved.value, first, 'double-click', () => {
      pointerPress = null;
    });
  }

  function handleIntent(intent: EditorIntent): boolean {
    if (intent.type === 'pointer-modifiers') {
      const press = pointerPress;
      if (press === null || press.cancelled) return true;
      dependencies.gesture.apply({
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
    if (intent.type === 'pointer-down') {
      pointerDown(intent);
      return true;
    }
    if (intent.type === 'pointer-move') {
      pointerMove(intent);
      return true;
    }
    if (intent.type === 'pointer-up') {
      pointerUp(intent);
      return true;
    }
    if (intent.type === 'cancel-gesture') {
      cancelGesture(intent.reason);
      clearPress();
      if (dependencies.head.isScrubbing()) dependencies.head.cancelHeadScrub();
      return true;
    }
    if (intent.type === 'app-hidden') {
      cancelGesture('window-blur');
      clearPress();
      if (dependencies.head.isScrubbing()) dependencies.head.cancelHeadScrub();
      return true;
    }
    return false;
  }

  return Object.freeze({ cancelGesture, clearPress, handleIntent });
}
