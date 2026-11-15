import { useCallback, useEffect, useRef } from 'react';
import type { PointerEvent, SVGProps } from 'react';
import type {
  AppSnapshot,
  EditorIntent,
  GestureModifiers,
} from '../application/interaction';
import type { PointerButton } from '../application/config';
import { hitTest } from '../application/scene';
import type { EditorArea, EditorScene } from '../application/scene';
import { pointerModifiersFromEvent } from './pointerModifiers';
import { pointerButtonFromDom } from './pointerButtons';
import { MOUSE_BINDING_SURFACE } from './mouseBindingSurface';

type Point = Readonly<{ x: number; y: number }>;
type PointerRecord = Readonly<{
  point: Point;
  buttons: number;
  area: EditorArea;
  ownerButton: PointerButton;
}>;
type ReleasedPointer = Readonly<{
  pointerId: number;
  button: PointerButton;
  area: EditorArea;
  point: Point;
  modifiers: GestureModifiers;
}>;

type EditorSvgHandlers = Pick<
  SVGProps<SVGSVGElement>,
  | 'onPointerDown'
  | 'onPointerMove'
  | 'onPointerUp'
  | 'onClick'
  | 'onAuxClick'
  | 'onPointerCancel'
  | 'onLostPointerCapture'
> &
  typeof MOUSE_BINDING_SURFACE;

type UseEditorPointerInputProps = Readonly<{
  scene: EditorScene;
  contextMenu: AppSnapshot['contextMenu'];
  gestureActive: boolean;
  wheelLinePx: number;
  getPointerKeys: () => readonly string[];
  onPointerInputUsed: () => void;
  onIntent: (intent: EditorIntent) => void;
}>;

export function useEditorPointerInput({
  scene,
  contextMenu,
  gestureActive,
  wheelLinePx,
  getPointerKeys,
  onPointerInputUsed,
  onIntent,
}: UseEditorPointerInputProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const activePointers = useRef(new Map<number, PointerRecord>());
  const ownerPointerId = useRef<number | null>(null);
  const releasedPointer = useRef<ReleasedPointer | null>(null);
  const closeContextMenu = useCallback(() => {
    onIntent({ type: 'close-context-menu' });
  }, [onIntent]);

  const pointFromEvent = (event: {
    clientX: number;
    clientY: number;
    currentTarget: SVGSVGElement;
  }): Point => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return Object.freeze({
      x: event.clientX - bounds.left,
      y: event.clientY - bounds.top,
    });
  };
  const modifiersFromEvent = useCallback(
    (
      event: Pick<
        PointerEvent<SVGSVGElement>,
        'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'
      >,
    ): GestureModifiers => pointerModifiersFromEvent(event, getPointerKeys()),
    [getPointerKeys],
  );

  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) return;

    const onWheel = (event: WheelEvent) => {
      const bounds = svg.getBoundingClientRect();
      const point = Object.freeze({
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      });
      const area = areaAtPoint(scene, point);
      if (
        area !== 'tonnetz' &&
        area !== 'keyboard' &&
        area !== 'roll' &&
        area !== 'velocity'
      )
        return;
      const multiplierX =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? wheelLinePx
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? bounds.width
            : 1;
      const multiplierY =
        event.deltaMode === WheelEvent.DOM_DELTA_LINE
          ? wheelLinePx
          : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? bounds.height
            : 1;
      event.preventDefault();
      onPointerInputUsed();
      onIntent({
        type: 'pointer-wheel',
        area,
        point,
        deltaX: event.deltaX * multiplierX,
        deltaY: event.deltaY * multiplierY,
        modifiers: modifiersFromEvent(event),
      });
    };
    const clearPointers = () => {
      activePointers.current.clear();
      ownerPointerId.current = null;
      releasedPointer.current = null;
    };
    const clearWhenHidden = () => {
      if (document.visibilityState === 'hidden') clearPointers();
    };

    svg.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('blur', clearPointers);
    document.addEventListener('visibilitychange', clearWhenHidden);
    return () => {
      svg.removeEventListener('wheel', onWheel);
      window.removeEventListener('blur', clearPointers);
      document.removeEventListener('visibilitychange', clearWhenHidden);
    };
  }, [modifiersFromEvent, onIntent, onPointerInputUsed, scene, wheelLinePx]);

  const clickCount = (event: {
    button: number;
    detail: number;
    clientX: number;
    clientY: number;
    currentTarget: SVGSVGElement;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
  }) => {
    const released = releasedPointer.current;
    const button = pointerButtonFromDom(event.button);
    if (released === null || button === null || released.button !== button)
      return;
    releasedPointer.current = null;
    const point = pointFromEvent(event);
    onIntent({
      type: 'pointer-click-count',
      area: released.area,
      point,
      pointerId: released.pointerId,
      button,
      detail: event.detail,
      modifiers: modifiersFromEvent(event),
    });
  };

  const svgHandlers: EditorSvgHandlers = {
    ...MOUSE_BINDING_SURFACE,
    onPointerDown: (event) => {
      if (
        ownerPointerId.current !== null &&
        ownerPointerId.current !== event.pointerId
      )
        return;
      const button = pointerButtonFromDom(event.button);
      if (button === null) return;
      const buttonMask = { left: 1, middle: 4, right: 2 }[button];
      const isFreshDown = event.buttons === buttonMask;
      const point = pointFromEvent(event);
      const area = areaAtPoint(scene, point);
      if (area === null) return;
      event.currentTarget.focus({ preventScroll: true });
      event.preventDefault();
      const active = activePointers.current.get(event.pointerId);
      if (ownerPointerId.current === null || isFreshDown) {
        ownerPointerId.current = event.pointerId;
        activePointers.current.set(event.pointerId, {
          point,
          buttons: event.buttons,
          area,
          ownerButton: button,
        });
        releasedPointer.current = null;
      } else if (active !== undefined) {
        activePointers.current.set(event.pointerId, {
          ...active,
          point,
          buttons: event.buttons,
        });
      }
      event.currentTarget.setPointerCapture(event.pointerId);
      onPointerInputUsed();
      onIntent({
        type: 'pointer-down',
        area,
        point,
        pointerId: event.pointerId,
        button,
        buttons: event.buttons,
        modifiers: modifiersFromEvent(event),
      });
    },
    onPointerMove: (event) => {
      const point = pointFromEvent(event);
      const active = activePointers.current.get(event.pointerId);
      if (active !== undefined)
        activePointers.current.set(event.pointerId, {
          ...active,
          point,
          buttons: event.buttons,
        });
      if (!gestureActive) {
        const area = areaAtPoint(scene, point);
        const hit =
          area === 'roll' || area === 'velocity' || area === 'ruler'
            ? hitTest(scene, area, point)
            : null;
        event.currentTarget.style.cursor =
          hit?.kind === 'loop-edge'
            ? 'col-resize'
            : hit?.kind === 'velocity-stem'
              ? 'ns-resize'
              : hit?.kind === 'timeline-mark'
                ? 'move'
                : hit?.kind === 'timeline'
                  ? 'ew-resize'
                  : hit?.kind === 'note'
                    ? hit.zone === 'body'
                      ? 'move'
                      : 'ew-resize'
                    : '';
      }
      onIntent({
        type: 'pointer-move',
        pointerId: event.pointerId,
        point,
        buttons: event.buttons,
        modifiers: modifiersFromEvent(event),
      });
    },
    onPointerUp: (event) => {
      if (ownerPointerId.current !== event.pointerId) return;
      const point = pointFromEvent(event);
      const button = pointerButtonFromDom(event.button);
      const active = activePointers.current.get(event.pointerId);
      const modifiers = modifiersFromEvent(event);
      onIntent({
        type: 'pointer-up',
        pointerId: event.pointerId,
        point,
        buttons: event.buttons,
        modifiers,
      });
      if (
        button !== null &&
        active !== undefined &&
        active.ownerButton === button &&
        event.buttons === 0
      )
        releasedPointer.current = {
          pointerId: event.pointerId,
          button,
          area: active.area,
          point,
          modifiers,
        };
      if (event.buttons === 0) {
        activePointers.current.delete(event.pointerId);
        ownerPointerId.current = null;
      } else if (active !== undefined)
        activePointers.current.set(event.pointerId, {
          ...active,
          point,
          buttons: event.buttons,
        });
    },
    onClick: (event) => clickCount(event),
    onAuxClick: (event) => {
      event.preventDefault();
      clickCount(event);
    },
    onPointerCancel: (event) => {
      if (ownerPointerId.current !== event.pointerId) return;
      if (!activePointers.current.delete(event.pointerId)) return;
      ownerPointerId.current = null;
      if (releasedPointer.current?.pointerId === event.pointerId)
        releasedPointer.current = null;
      onIntent({ type: 'cancel-gesture', reason: 'pointer-cancel' });
    },
    onLostPointerCapture: (event) => {
      if (ownerPointerId.current !== event.pointerId) return;
      if (!activePointers.current.delete(event.pointerId)) return;
      ownerPointerId.current = null;
      onIntent({ type: 'cancel-gesture', reason: 'capture-lost' });
    },
  };

  const bounds = svgRef.current?.getBoundingClientRect();
  const menuPosition =
    contextMenu === null || bounds === undefined
      ? null
      : {
          x: bounds.left + contextMenu.point.x,
          y: bounds.top + contextMenu.point.y,
        };

  return { svgRef, svgHandlers, contextMenu: menuPosition, closeContextMenu };
}

function containsPoint(
  rect: Readonly<{ x: number; y: number; width: number; height: number }>,
  point: Point,
): boolean {
  return (
    point.x >= rect.x &&
    point.x < rect.x + rect.width &&
    point.y >= rect.y &&
    point.y < rect.y + rect.height
  );
}

function areaAtPoint(scene: EditorScene, point: Point): EditorArea | null {
  const { layout } = scene.geometry;
  if (containsPoint(layout.tonnetz, point)) return 'tonnetz';
  if (containsPoint(layout.keyboard, point)) return 'keyboard';
  if (containsPoint(layout.roll, point)) return 'roll';
  if (containsPoint(layout.velocity, point)) return 'velocity';
  if (containsPoint(layout.ruler, point)) return 'ruler';
  return null;
}
