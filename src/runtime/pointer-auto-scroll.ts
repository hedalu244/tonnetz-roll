import { scrollPitch, scrollTime } from '../application/editor';
import type { GestureModifiers } from '../application/interaction';
import type { MousePreferences } from '../application/config';
import type { EditorScene } from '../application/scene';
import type { Point, Rect } from '../core/geometry';
import type { EditorRuntimeContext } from './context';
import type { GestureActionInput } from './pointer-gesture';

export type AutoScrollScope =
  'input' | 'move' | 'resize' | 'marquee' | 'time-range';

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
  applyMove(input: GestureActionInput): void;
};

type AutoScrollDependencies = Readonly<{
  makeScene(): EditorScene;
  viewportContext(): Parameters<typeof scrollTime>[1];
  onStartFailed(): void;
}>;

export type AutoScrollRequest = Readonly<{
  pointerId: number;
  point: Point;
  modifiers: GestureModifiers;
  mouse: MousePreferences;
  scope: AutoScrollScope;
  scrollPitch: boolean;
}>;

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

export function createPointerAutoScroll(
  context: EditorRuntimeContext,
  dependencies: AutoScrollDependencies,
): Readonly<{
  start(
    request: AutoScrollRequest,
    applyMove: (input: GestureActionInput) => void,
  ): void;
  stop(): void;
  prepareInput(input: GestureActionInput): Point | null;
  adjustMarquee(rect: Rect | null): Rect | null;
}> {
  let autoScroll: AutoScrollState | null = null;

  function stop(): void {
    const active = autoScroll;
    autoScroll = null;
    active?.cleanup?.();
  }

  function adjustMarquee(rect: Rect | null): Rect | null {
    if (rect === null) return null;
    return Object.freeze({
      ...rect,
      x: rect.x - (autoScroll?.offsetX ?? 0),
      y: rect.y - (autoScroll?.offsetY ?? 0),
    });
  }

  function prepareInput(input: GestureActionInput): Point | null {
    let adjustedPoint: Point | null = null;
    const active = autoScroll;
    if (input.type === 'cancel') {
      stop();
    } else if (active !== null && input.pointerId === active.pointerId) {
      active.point = input.point;
      active.modifiers = input.modifiers;
      adjustedPoint = Object.freeze({
        x: input.point.x + active.offsetX,
        y: input.point.y + active.offsetY,
      });
      if (input.type === 'end') stop();
    }
    return adjustedPoint;
  }

  function runFrame(state: AutoScrollState): void {
    const gesture = context.state.gesture;
    if (
      autoScroll !== state ||
      gesture.status !== 'active' ||
      (gesture.kind !== 'input' &&
        gesture.kind !== 'note-edit' &&
        gesture.kind !== 'marquee' &&
        gesture.kind !== 'time-range')
    ) {
      stop();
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
    state.applyMove({
      type: 'move',
      pointerId: state.pointerId,
      point: state.point,
      modifiers: state.modifiers,
    });
    context.publishSnapshot();
  }

  function start(
    request: AutoScrollRequest,
    applyMove: (input: GestureActionInput) => void,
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
    const settings = request.mouse.navigation.autoScroll;
    const enabled =
      request.scope === 'time-range'
        ? settings.timeRange
        : settings[request.scope];
    if (!enabled) return;
    stop();
    const state: AutoScrollState = {
      pointerId: request.pointerId,
      point: request.point,
      modifiers: request.modifiers,
      scrollPitch: request.scrollPitch,
      marginPx: settings.marginPx,
      maxSpeedPxPerFrame: settings.maxSpeedPxPerFrame,
      offsetX: 0,
      offsetY: 0,
      cleanup: null,
      applyMove,
    };
    autoScroll = state;
    try {
      state.cleanup = context.ports.timers.onFrame(() => runFrame(state));
    } catch {
      autoScroll = null;
      dependencies.onStartFailed();
    }
  }

  return Object.freeze({ start, stop, prepareInput, adjustMarquee });
}
