import type { MousePreferences } from '../application/config';
import type { Point } from '../core/geometry';
import type { EditorScene, Hit } from '../application/scene';
import {
  pointerButtonMask,
  resolvePointerBinding,
} from '../application/config';
import type { CancelReason, EditorIntent } from '../application/interaction';
import type { AppSnapshot } from '../application/interaction';
import type { EditorRuntimeContext } from './context';
import type { createHead } from './head';
import type { createPointerActions } from './pointer-actions';
import type { createPointerGesture } from './pointer-gesture';
import type { createPointerGestureStart } from './pointer-gesture-start';
import type { createPointerNavigation } from './pointer-navigation';
import {
  exceedsDragThreshold,
  findAddedCancelButton,
  pairClickCount,
  pointerContextFor,
} from './pointer-press';
import type { PointerPress, PointerPressState } from './pointer-press';
import { hitTest } from '../application/scene';
import type { createPointerWheel } from './pointer-wheel';

type PointerDownIntent = Extract<EditorIntent, { type: 'pointer-down' }>;
type PointerMoveIntent = Extract<EditorIntent, { type: 'pointer-move' }>;
type PointerUpIntent = Extract<EditorIntent, { type: 'pointer-up' }>;
type PointerClickCountIntent = Extract<
  EditorIntent,
  { type: 'pointer-click-count' }
>;

type PointerPressLifecycleDependencies = Readonly<{
  context: EditorRuntimeContext;
  mouse(): MousePreferences;
  getSnapshot(): AppSnapshot;
  head: Pick<
    ReturnType<typeof createHead>,
    'beginScrub' | 'isScrubbing' | 'moveScrub' | 'endScrub' | 'cancelHeadScrub'
  >;
  gesture: Pick<
    ReturnType<typeof createPointerGesture>,
    'apply' | 'setConsumedInput' | 'setSettings'
  >;
  navigation: Pick<
    ReturnType<typeof createPointerNavigation>,
    'begin' | 'move' | 'end' | 'cancel'
  >;
  resetVelocityWheel: Pick<
    ReturnType<typeof createPointerWheel>,
    'reset'
  >['reset'];
  gestureStart: Pick<
    ReturnType<typeof createPointerGestureStart>,
    | 'beginInput'
    | 'beginInputAndEnd'
    | 'beginNoteEdit'
    | 'beginTimelinePointMove'
    | 'beginVelocityEdit'
    | 'beginVelocityCurve'
    | 'beginMarquee'
    | 'beginTimeRange'
    | 'beginLoopRange'
  >;
  actions: Pick<
    ReturnType<typeof createPointerActions>,
    'execute' | 'afterRelease'
  >;
}>;

export function createPointerPressLifecycle(
  dependencies: PointerPressLifecycleDependencies,
): Readonly<{
  cancelGesture(reason: CancelReason): void;
  clearPress(): void;
  handleIntent(intent: EditorIntent): boolean;
}> {
  const { context } = dependencies;
  let pointerPress: PointerPressState = null;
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
      status: 'active',
      pointerId: intent.pointerId,
      area: intent.area,
      button: intent.button,
      buttons: intent.buttons,
      dragged: false,
      dragProgress: 'waiting',
      point,
      lastPoint: point,
      scene,
      hit,
      context: contextTarget,
      selection: Object.freeze([...context.state.editor.session.selection]),
      timelineSelection: Object.freeze(
        context.state.editor.session.timelineSelection.map((reference) =>
          Object.freeze({ ...reference }),
        ),
      ),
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

  function startDragAction(press: PointerPress, currentPoint: Point): boolean {
    const action = press.drag?.action;
    if (action === undefined) return false;
    if (press.dragProgress === 'started') return true;
    if (press.dragProgress === 'provisional') {
      if (press.dragged)
        pointerPress = Object.freeze({ ...press, dragProgress: 'started' });
      return true;
    }
    if (
      press.dragged &&
      press.click?.action.kind === 'input-note' &&
      action.kind === 'input-note'
    )
      return false;
    if (
      !press.dragged &&
      press.click?.action.kind === 'input-note' &&
      action.kind !== 'pan' &&
      action.kind !== 'zoom'
    )
      return false;
    if (
      action.kind === 'head-scrub' &&
      !press.dragged &&
      (press.click?.action.kind !== 'head-scrub' ||
        press.hit?.kind === 'timeline-mark' ||
        press.hit?.kind === 'loop-edge')
    )
      return false;
    if (
      action.kind === 'move-note' &&
      press.hit?.kind === 'timeline-mark' &&
      !press.dragged
    )
      return false;
    if (
      press.dragged &&
      press.click?.action.kind === 'input-note' &&
      context.state.gesture.status === 'active' &&
      context.state.gesture.kind === 'input'
    )
      dependencies.gesture.apply({
        type: 'cancel',
        reason: 'pointer-cancel',
      });
    let started = false;
    if (action.kind === 'input-note') {
      if (press.drag !== null)
        dependencies.gestureStart.beginInput(press, press.drag);
      started = context.state.gesture.status === 'active';
    } else if (action.kind === 'head-scrub') {
      if (
        press.hit?.kind === 'timeline' ||
        press.hit?.kind === 'timeline-mark' ||
        press.hit?.kind === 'loop-edge'
      ) {
        const startX =
          press.dragged ||
          press.hit.kind === 'timeline-mark' ||
          press.hit.kind === 'loop-edge'
            ? press.point.x
            : press.hit.x;
        dependencies.head.beginScrub(press.pointerId, startX, press.scene);
        if (press.dragged && currentPoint.x !== press.point.x)
          dependencies.head.moveScrub(press.pointerId, currentPoint.x);
        started = dependencies.head.isScrubbing(press.pointerId);
      }
    } else if (action.kind === 'pan' || action.kind === 'zoom') {
      started = dependencies.navigation.begin(press);
    } else if (
      press.area === 'roll' &&
      press.hit?.kind === 'note' &&
      (action.kind === 'move-note' ||
        action.kind === 'resize-left' ||
        action.kind === 'resize-right' ||
        action.kind === 'velocity-drag')
    ) {
      dependencies.gestureStart.beginNoteEdit(press, press.hit);
      started = context.state.gesture.status === 'active';
    } else if (
      press.area === 'ruler' &&
      press.hit?.kind === 'timeline-mark' &&
      action.kind === 'move-note'
    ) {
      dependencies.gestureStart.beginTimelinePointMove(press, press.hit);
      started = context.state.gesture.status === 'active';
    } else if (press.area === 'ruler' && action.kind === 'loop-range') {
      dependencies.gestureStart.beginLoopRange(press);
      started = context.state.gesture.status === 'active';
    } else if (press.area === 'ruler' && action.kind === 'time-range') {
      dependencies.gestureStart.beginTimeRange(press);
      started = context.state.gesture.status === 'active';
    } else if (press.area === 'roll' && action.kind === 'marquee') {
      dependencies.gestureStart.beginMarquee(press);
      started = context.state.gesture.status === 'active';
    } else if (press.area === 'velocity' && action.kind === 'velocity-drag') {
      if (press.hit?.kind === 'velocity-stem')
        dependencies.gestureStart.beginVelocityEdit(press, press.hit);
      started = context.state.gesture.status === 'active';
    } else if (press.area === 'velocity' && action.kind === 'velocity-curve') {
      dependencies.gestureStart.beginVelocityCurve(press);
      started = context.state.gesture.status === 'active';
    }
    if (started)
      pointerPress = Object.freeze({
        ...press,
        dragProgress:
          action.kind === 'input-note' && !press.dragged
            ? 'provisional'
            : 'started',
      });
    return started;
  }

  function updatePress(
    press: PointerPress,
    point: Point,
    buttons: number,
  ): PointerPress {
    const updated = Object.freeze({
      ...press,
      buttons,
      lastPoint: Object.freeze({ ...point }),
      dragged:
        press.dragged ||
        exceedsDragThreshold(
          press.point,
          point,
          context.initial.interaction.dragThresholdPx,
        ),
    });
    if (
      !press.dragged &&
      updated.dragged &&
      press.click?.action.kind === 'input-note' &&
      press.drag?.action.kind === 'input-note'
    )
      dependencies.gesture.setConsumedInput(
        press.drag.consumedModifiers,
        press.drag.consumedKeys,
      );
    return updated;
  }

  function pointerDown(intent: PointerDownIntent): void {
    if (
      pointerPress?.status === 'active' &&
      pointerPress.pointerId === intent.pointerId &&
      intent.buttons === pointerButtonMask(intent.button)
    ) {
      cancelGesture('pointer-cancel');
      dependencies.head.cancelHeadScrub();
      pointerPress = null;
    }
    if (pointerPress?.status === 'cancelled') {
      if (intent.buttons !== pointerButtonMask(intent.button)) return;
      pointerPress = null;
    }
    if (pointerPress?.status === 'active') {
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
    const hit = hitTest(scene, intent.area, intent.point);
    const press = resolvePress(intent, scene, hit);
    startDragAction(press, intent.point);
    if (press.click?.action.kind === 'input-note') {
      dependencies.gestureStart.beginInput(press, press.click);
      return;
    }
    if (intent.area === 'tonnetz' && scene.geometry.tonnetz === null) {
      context.addNotice(
        'トネッツの表示変換を利用できないため、入力できません。',
      );
      return;
    }
  }

  function pointerMove(intent: PointerMoveIntent): void {
    if (
      pointerPress?.status === 'active' &&
      pointerPress.pointerId === intent.pointerId &&
      (intent.buttons & pointerButtonMask(pointerPress.button)) !== 0 &&
      dependencies.head.isScrubbing(intent.pointerId)
    )
      dependencies.head.moveScrub(intent.pointerId, intent.point.x);
    if (pointerPress?.status === 'cancelled') {
      if (pointerPress.pointerId !== intent.pointerId) return;
      pointerPress =
        intent.buttons === 0
          ? null
          : Object.freeze({ ...pointerPress, buttons: intent.buttons });
      return;
    }
    if (pointerPress?.status === 'active') {
      if (pointerPress.pointerId !== intent.pointerId) return;
      const press = pointerPress;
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
            status: 'cancelled',
            pointerId: press.pointerId,
            buttons: intent.buttons,
          });
          return;
        }
      }
      const ownerMask = pointerButtonMask(press.button);
      if ((intent.buttons & ownerMask) === 0)
        return pointerUp({
          type: 'pointer-up',
          pointerId: intent.pointerId,
          point: intent.point,
          buttons: intent.buttons,
          modifiers: intent.modifiers,
        });
      pointerPress = updatePress(press, intent.point, intent.buttons);
      if (pointerPress.dragged) startDragAction(pointerPress, intent.point);
      if (
        pointerPress?.status === 'active' &&
        dependencies.navigation.move(pointerPress, intent.point)
      )
        return;
    }
    dependencies.gesture.apply({
      type: 'move',
      pointerId: intent.pointerId,
      point: intent.point,
      modifiers: intent.modifiers,
    });
  }

  function pointerUp(intent: PointerUpIntent): void {
    if (pointerPress !== null && pointerPress.pointerId !== intent.pointerId)
      return;
    if (pointerPress?.status === 'cancelled') {
      pointerPress =
        intent.buttons === 0
          ? null
          : Object.freeze({ ...pointerPress, buttons: intent.buttons });
      return;
    }
    if (pointerPress?.status === 'active') {
      const ownerMask = pointerButtonMask(pointerPress.button);
      if ((intent.buttons & ownerMask) !== 0) {
        pointerPress = Object.freeze({
          ...pointerPress,
          buttons: intent.buttons,
        });
        return;
      }
    }
    if (pointerPress?.status === 'active')
      pointerPress = updatePress(pointerPress, intent.point, intent.buttons);
    if (pointerPress?.status === 'active' && pointerPress.dragged)
      startDragAction(pointerPress, intent.point);
    if (dependencies.head.isScrubbing(intent.pointerId))
      dependencies.head.endScrub(intent.pointerId, intent.point.x);
    if (
      pointerPress?.status === 'active' &&
      pointerPress.dragProgress === 'provisional' &&
      !pointerPress.dragged
    ) {
      if (context.state.gesture.status === 'active')
        dependencies.gesture.apply({
          type: 'cancel',
          reason: 'pointer-cancel',
        });
    }
    const released = pointerPress?.status === 'active' ? pointerPress : null;
    releasedPress = null;
    dependencies.navigation.end(intent.pointerId, intent.point, released);
    dependencies.gesture.apply({
      type: 'end',
      pointerId: intent.pointerId,
      point: intent.point,
      modifiers: intent.modifiers,
    });
    if (released !== null && intent.buttons === 0 && !released.dragged) {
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
      pointerPress?.status === 'active' && intent.buttons !== 0
        ? Object.freeze({
            status: 'cancelled',
            pointerId: pointerPress.pointerId,
            buttons: intent.buttons,
          })
        : null;
  }

  function handleClickCount(intent: PointerClickCountIntent): void {
    if (!Number.isInteger(intent.detail) || intent.detail < 1) return;
    const released = releasedPress;
    releasedPress = null;
    const validRelease =
      released !== null &&
      !released.dragged &&
      released.pointerId === intent.pointerId &&
      released.button === intent.button;
    const pair = pairClickCount(
      previousClick,
      validRelease ? released : null,
      intent.detail,
      (first, second) =>
        first.pointerId === second.pointerId && first.button === second.button,
    );
    previousClick = pair.previous;
    const first = pair.doubleClick;
    if (first === null) return;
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
      if (press === null || press.status === 'cancelled') return true;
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
      dependencies.head.cancelHeadScrub();
      return true;
    }
    if (intent.type === 'app-hidden' || intent.type === 'app-blurred') {
      cancelGesture('window-blur');
      clearPress();
      dependencies.head.cancelHeadScrub();
      return true;
    }
    return false;
  }

  return Object.freeze({ cancelGesture, clearPress, handleIntent });
}
