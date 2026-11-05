import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent, SVGProps } from 'react';
import type {
  EditorIntent,
  GestureModifiers,
} from '../application/interaction';
import { hitTest } from '../application/scene';
import type { EditorArea, EditorScene } from '../application/scene';

type Point = Readonly<{ x: number; y: number }>;

type EditorSvgHandlers = Pick<
  SVGProps<SVGSVGElement>,
  | 'onPointerDown'
  | 'onPointerMove'
  | 'onPointerUp'
  | 'onDoubleClick'
  | 'onAuxClick'
  | 'onContextMenu'
  | 'onPointerCancel'
  | 'onLostPointerCapture'
>;

type UseEditorPointerInputProps = Readonly<{
  scene: EditorScene;
  gestureActive: boolean;
  onIntent: (intent: EditorIntent) => void;
  zoomWheelBase: number;
  zoomWheelDelta: number;
  dragThresholdPx: number;
}>;

export function useEditorPointerInput({
  scene,
  gestureActive,
  onIntent,
  zoomWheelBase,
  zoomWheelDelta,
  dragThresholdPx,
}: UseEditorPointerInputProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const rightPress = useRef<{
    pointerId: number;
    point: Point;
    dragged: boolean;
    released: boolean;
  } | null>(null);
  const middlePan = useRef<{
    pointerId: number;
    area: 'tonnetz' | 'keyboard' | 'roll';
    point: Point;
  } | null>(null);
  const [contextMenu, setContextMenu] = useState<Readonly<{
    x: number;
    y: number;
  }> | null>(null);
  const closeContextMenu = useCallback(() => setContextMenu(null), []);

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
  const modifiersFromEvent = (
    event: Pick<
      PointerEvent<SVGSVGElement>,
      'ctrlKey' | 'metaKey' | 'shiftKey' | 'altKey'
    >,
  ): GestureModifiers => ({
    ctrl: event.ctrlKey,
    shift: event.shiftKey,
    alt: event.altKey,
    meta: event.metaKey,
  });

  useEffect(() => {
    const svg = svgRef.current;
    if (svg === null) return;

    const onWheel = (event: WheelEvent) => {
      const bounds = svg.getBoundingClientRect();
      const point = {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
      };
      const area = areaAtPoint(scene, point);
      if (
        area !== 'tonnetz' &&
        area !== 'keyboard' &&
        area !== 'roll' &&
        area !== 'velocity'
      ) {
        return;
      }
      event.preventDefault();

      if (event.ctrlKey) {
        if ((area === 'roll' || area === 'velocity') && !event.shiftKey) {
          onIntent({
            type: 'zoom-time',
            factor: zoomWheelBase ** (-event.deltaY / zoomWheelDelta),
            anchorX: point.x,
          });
        } else {
          const delta = event.deltaY === 0 ? event.deltaX : event.deltaY;
          onIntent({
            type: 'zoom-pitch',
            factor: zoomWheelBase ** (-delta / zoomWheelDelta),
            anchorY: point.y,
          });
        }
        return;
      }

      if (event.shiftKey || event.deltaX !== 0) {
        const deltaX = event.shiftKey
          ? event.deltaY === 0
            ? event.deltaX
            : event.deltaY
          : event.deltaX;
        if (area === 'roll' || area === 'velocity')
          onIntent({ type: 'scroll-time', deltaX });
        if (area === 'tonnetz')
          onIntent({ type: 'pan-tonnetz', deltaX: -deltaX });
        return;
      }

      onIntent({ type: 'scroll-pitch', deltaY: event.deltaY });
    };

    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, [onIntent, scene, zoomWheelBase, zoomWheelDelta]);

  const svgHandlers: EditorSvgHandlers = {
    onPointerDown: (event) => {
      if (!event.isPrimary) return;
      event.currentTarget.focus({ preventScroll: true });
      const point = pointFromEvent(event);
      const area = areaAtPoint(scene, point);
      if (area === null) return;
      if (event.button === 1) {
        if (area !== 'tonnetz' && area !== 'keyboard' && area !== 'roll')
          return;
        event.preventDefault();
        rightPress.current = null;
        middlePan.current = { pointerId: event.pointerId, area, point };
        event.currentTarget.setPointerCapture(event.pointerId);
        return;
      }
      if (event.button !== 0 && event.button !== 2) return;
      if (event.button === 2 && area !== 'roll' && area !== 'ruler') return;
      if (event.button === 2 && area === 'roll')
        rightPress.current = {
          pointerId: event.pointerId,
          point,
          dragged: false,
          released: false,
        };
      else rightPress.current = null;
      event.currentTarget.setPointerCapture(event.pointerId);
      onIntent({
        type: 'pointer-down',
        area,
        point,
        pointerId: event.pointerId,
        button: event.button === 2 ? 'right' : 'left',
        modifiers: modifiersFromEvent(event),
      });
    },
    onPointerMove: (event) => {
      const point = pointFromEvent(event);
      const pan = middlePan.current;
      if (pan !== null && pan.pointerId === event.pointerId) {
        const deltaX = pan.point.x - point.x;
        const deltaY = pan.point.y - point.y;
        if (pan.area === 'roll' && deltaX !== 0)
          onIntent({ type: 'scroll-time', deltaX });
        if (deltaY !== 0) onIntent({ type: 'scroll-pitch', deltaY });
        middlePan.current = { ...pan, point };
        return;
      }
      const press = rightPress.current;
      if (press !== null && press.pointerId === event.pointerId) {
        if (
          Math.hypot(point.x - press.point.x, point.y - press.point.y) >
          dragThresholdPx
        )
          press.dragged = true;
      }
      if (!gestureActive) {
        const point = pointFromEvent(event);
        const area = areaAtPoint(scene, point);
        const hit =
          area === 'roll' || area === 'velocity'
            ? hitTest(scene, area, point)
            : null;
        event.currentTarget.style.cursor =
          hit?.kind === 'velocity-stem'
            ? 'ns-resize'
            : hit?.kind !== 'note'
              ? ''
              : hit.zone === 'body'
                ? 'move'
                : 'ew-resize';
      }
      onIntent({
        type: 'pointer-move',
        pointerId: event.pointerId,
        point,
        modifiers: modifiersFromEvent(event),
      });
    },
    onPointerUp: (event) => {
      if (middlePan.current?.pointerId === event.pointerId) {
        middlePan.current = null;
        return;
      }
      if (
        event.button === 2 &&
        rightPress.current?.pointerId === event.pointerId
      ) {
        rightPress.current.released = true;
        const point = pointFromEvent(event);
        if (
          Math.hypot(
            point.x - rightPress.current.point.x,
            point.y - rightPress.current.point.y,
          ) > dragThresholdPx
        )
          rightPress.current.dragged = true;
      }
      onIntent({
        type: 'pointer-up',
        pointerId: event.pointerId,
        point: pointFromEvent(event),
        modifiers: modifiersFromEvent(event),
      });
    },
    onDoubleClick: (event) => {
      const point = pointFromEvent(event);
      if (areaAtPoint(scene, point) === 'roll')
        onIntent({ type: 'note-double-click', point });
    },
    onAuxClick: (event) => {
      if (event.button === 1) event.preventDefault();
    },
    onContextMenu: (event) => {
      event.preventDefault();
      const press = rightPress.current;
      const point = pointFromEvent(event);
      if (
        areaAtPoint(scene, point) === 'roll' &&
        press !== null &&
        press.released &&
        !press.dragged &&
        Math.hypot(point.x - press.point.x, point.y - press.point.y) <=
          dragThresholdPx
      ) {
        onIntent({ type: 'select-note-at', point });
        setContextMenu({ x: event.clientX, y: event.clientY });
      } else {
        setContextMenu(null);
      }
      rightPress.current = null;
    },
    onPointerCancel: () => {
      if (middlePan.current !== null) middlePan.current = null;
      else onIntent({ type: 'cancel-gesture', reason: 'pointer-cancel' });
      rightPress.current = null;
    },
    onLostPointerCapture: () => {
      if (middlePan.current !== null) middlePan.current = null;
      else onIntent({ type: 'cancel-gesture', reason: 'capture-lost' });
    },
  };

  return { svgRef, svgHandlers, contextMenu, closeContextMenu };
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
