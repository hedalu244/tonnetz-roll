import {
  panTonnetz,
  scrollPitch,
  scrollTime,
  zoomPitch,
  zoomTime,
} from '../application/editor';
import type { EditorIntent } from '../application/interaction';
import type {
  MousePreferences,
  ResolvedPointerBinding,
} from '../application/config';
import { isButtonPointerInput } from '../application/config';
import type { EditorScene } from '../application/scene';
import type { Point } from '../core/geometry';
import { tickToX } from '../core/geometry';
import type { AppSnapshot } from '../application/interaction';
import type { EditorRuntimeContext } from './context';
import type { createPointerGesture } from './pointer-gesture';
import type { PointerPress } from './pointer-press-lifecycle';
import { exceedsDragThreshold } from './pointer-press';

type PanAction = Extract<ResolvedPointerBinding['action'], { kind: 'pan' }>;
type ZoomAction = Extract<ResolvedPointerBinding['action'], { kind: 'zoom' }>;
type PanOrZoomAction = PanAction | ZoomAction;
type WheelIntent = Extract<EditorIntent, { type: 'pointer-wheel' }>;
type WheelSource = 'x' | 'y' | 'y-or-x' | 'xy';

type DragNavigationState =
  | Readonly<{
      kind: 'pan';
      pointerId: number;
      startPoint: Point;
      lastPoint: Point;
      axis: 'time' | 'pitch' | 'both' | 'tonnetz-x';
      timeScale: number;
      pitchScale: number;
      tonnetzScale: number;
      started: boolean;
    }>
  | Readonly<{
      kind: 'zoom';
      pointerId: number;
      startPoint: Point;
      startViewport: AppSnapshot['editor']['session']['viewport'];
      anchor: Point;
      scale: number;
      inputAxis: 'x' | 'y';
      axis: 'time' | 'pitch';
      started: boolean;
    }>;

type NavigationDependencies = Readonly<{
  viewportContext(): Parameters<typeof scrollTime>[1];
  gesture: Pick<
    ReturnType<typeof createPointerGesture>,
    'setConsumedInput' | 'apply'
  >;
}>;

function navigationScale(
  response: MousePreferences['navigation']['scroll']['time'],
): number {
  return response.gain * (response.reverse ? -1 : 1);
}

export function createPointerNavigation(
  context: EditorRuntimeContext,
  dependencies: NavigationDependencies,
): Readonly<{
  begin(press: PointerPress): boolean;
  move(press: PointerPress, point: Point): boolean;
  end(
    pointerId: number,
    point: Point,
    released: PointerPress | null,
    current: PointerPress | null,
  ): void;
  cancel(): void;
  isActive(): boolean;
  wheel(
    action: PanOrZoomAction,
    source: WheelSource,
    intent: WheelIntent,
    mouse: MousePreferences,
    scene: EditorScene,
  ): void;
}> {
  let active: DragNavigationState | null = null;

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

  function begin(press: PointerPress): boolean {
    if (
      press.drag !== null &&
      isButtonPointerInput(press.drag) &&
      press.drag.action.kind === 'zoom'
    ) {
      const action = press.drag.action;
      active = Object.freeze({
        kind: 'zoom',
        pointerId: press.pointerId,
        startPoint: press.point,
        startViewport: context.editor.session.viewport,
        anchor: zoomAnchor(action.axis, press.mouse, press.point, press.scene),
        scale: navigationScale(press.mouse.navigation.dragZoom[action.axis]),
        inputAxis: action.inputAxis,
        axis: action.axis,
        started: false,
      });
      return true;
    }
    if (press.drag?.action.kind !== 'pan') return false;
    const action = press.drag.action;
    active = Object.freeze({
      kind: 'pan',
      pointerId: press.pointerId,
      startPoint: press.point,
      lastPoint: press.point,
      axis: action.axis,
      timeScale: navigationScale(press.mouse.navigation.pan.time),
      pitchScale: navigationScale(press.mouse.navigation.pan.pitch),
      tonnetzScale: navigationScale(press.mouse.navigation.pan.tonnetz),
      started: false,
    });
    return true;
  }

  function updateZoom(point: Point): void {
    const state = active;
    if (state === null || state.kind !== 'zoom') return;
    if (
      !state.started &&
      !exceedsDragThreshold(
        state.startPoint,
        point,
        context.initial.interaction.dragThresholdPx,
      )
    )
      return;
    active = Object.freeze({ ...state, started: true });
    const delta =
      state.inputAxis === 'x'
        ? point.x - state.startPoint.x
        : point.y - state.startPoint.y;
    const factor =
      context.initial.view.zoomWheelBase **
      ((delta / context.initial.view.zoomWheelDelta) * state.scale);
    const viewport = dependencies.viewportContext();
    const result =
      state.axis === 'time'
        ? zoomTime(state.startViewport, viewport, factor, state.anchor.x)
        : zoomPitch(state.startViewport, viewport, factor, state.anchor.y);
    if (!result.ok) context.addNotice(result.error.message);
    else context.updateSession({ viewport: result.value });
  }

  function updatePan(point: Point): void {
    const state = active;
    if (state === null || state.kind !== 'pan') return;
    if (
      !state.started &&
      !exceedsDragThreshold(
        state.startPoint,
        point,
        context.initial.interaction.dragThresholdPx,
      )
    )
      return;
    const previousPoint = state.started ? state.lastPoint : state.startPoint;
    active = Object.freeze({ ...state, lastPoint: point, started: true });
    const viewport = dependencies.viewportContext();
    const dx = point.x - previousPoint.x;
    const dy = point.y - previousPoint.y;
    let result: ReturnType<typeof scrollTime>;
    if (state.axis === 'tonnetz-x') {
      result = panTonnetz(
        context.editor.session.viewport,
        dx * state.tonnetzScale,
      );
    } else {
      const horizontal =
        state.axis === 'pitch'
          ? { ok: true as const, value: context.editor.session.viewport }
          : scrollTime(
              context.editor.session.viewport,
              viewport,
              -dx * state.timeScale,
            );
      if (!horizontal.ok) {
        context.addNotice(horizontal.error.message);
        return;
      }
      result =
        state.axis === 'time'
          ? horizontal
          : scrollPitch(horizontal.value, viewport, -dy * state.pitchScale);
    }
    if (!result.ok) context.addNotice(result.error.message);
    else if (result.value !== context.editor.session.viewport)
      context.updateSession({ viewport: result.value });
  }

  function move(press: PointerPress, point: Point): boolean {
    const state = active;
    if (state === null || state.pointerId !== press.pointerId) return false;
    if (state.kind === 'zoom') {
      if (press.dragged)
        dependencies.gesture.setConsumedInput(
          press.drag?.consumedModifiers ?? Object.freeze([]),
          press.drag?.consumedKeys ?? Object.freeze([]),
        );
      if (
        press.dragged &&
        context.state.gesture.status === 'active' &&
        context.state.gesture.kind === 'input'
      )
        dependencies.gesture.apply({
          type: 'cancel',
          reason: 'pointer-cancel',
        });
      updateZoom(point);
      return true;
    }
    if (
      press.dragged &&
      context.state.gesture.status === 'active' &&
      context.state.gesture.kind === 'input'
    )
      dependencies.gesture.apply({ type: 'cancel', reason: 'pointer-cancel' });
    updatePan(point);
    return true;
  }

  function end(
    pointerId: number,
    point: Point,
    released: PointerPress | null,
    current: PointerPress | null,
  ): void {
    const state = active;
    if (state === null || state.pointerId !== pointerId) return;
    if (state.kind === 'zoom') {
      if (
        released?.dragged &&
        context.state.gesture.status === 'active' &&
        context.state.gesture.kind === 'input'
      )
        dependencies.gesture.apply({
          type: 'cancel',
          reason: 'pointer-cancel',
        });
      updateZoom(point);
    } else {
      if (
        current?.dragged &&
        context.state.gesture.status === 'active' &&
        context.state.gesture.kind === 'input'
      )
        dependencies.gesture.apply({
          type: 'cancel',
          reason: 'pointer-cancel',
        });
      updatePan(point);
    }
    active = null;
  }

  function wheel(
    action: PanOrZoomAction,
    source: WheelSource,
    intent: WheelIntent,
    mouse: MousePreferences,
    scene: EditorScene,
  ): void {
    const previous = context.editor.session.viewport;
    const viewport = dependencies.viewportContext();
    const deltaFor = (axis: 'x' | 'y' | 'y-or-x' | 'xy'): number =>
      axis === 'x'
        ? intent.deltaX
        : axis === 'y'
          ? intent.deltaY
          : axis === 'y-or-x'
            ? intent.deltaY === 0
              ? intent.deltaX
              : intent.deltaY
            : 0;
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
    } else {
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
    }
    if (!result.ok) context.addNotice(result.error.message);
    else if (result.value !== previous)
      context.updateSession({ viewport: result.value });
  }

  return Object.freeze({
    begin,
    move,
    end,
    cancel(): void {
      active = null;
    },
    isActive: () => active !== null,
    wheel,
  });
}
