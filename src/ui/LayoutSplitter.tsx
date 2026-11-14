import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import type { EditorIntent } from '../application/interaction';

type LayoutArea = 'trackPanel' | 'tonnetz' | 'keyboard' | 'velocity';
type LayoutSizeKey =
  | 'trackPanelWidthPx'
  | 'tonnetzWidthPx'
  | 'keyboardWidthPx'
  | 'velocityLaneHeightPx';
type SplitterOrientation = 'vertical' | 'horizontal';

type SplitterPlacement = Readonly<{
  left: number;
  top?: number;
  width?: number;
}>;

const AREA_CONFIG: Readonly<
  Record<
    LayoutArea,
    Readonly<{
      sizeKey: LayoutSizeKey;
      label: string;
      testId: string;
      orientation: SplitterOrientation;
    }>
  >
> = Object.freeze({
  trackPanel: Object.freeze({
    sizeKey: 'trackPanelWidthPx',
    label: 'トラック一覧の幅',
    testId: 'layout-splitter-trackPanel',
    orientation: 'vertical',
  }),
  tonnetz: Object.freeze({
    sizeKey: 'tonnetzWidthPx',
    label: 'トネッツ図の幅',
    testId: 'layout-splitter-tonnetz',
    orientation: 'vertical',
  }),
  keyboard: Object.freeze({
    sizeKey: 'keyboardWidthPx',
    label: '鍵盤の幅',
    testId: 'layout-splitter-keyboard',
    orientation: 'vertical',
  }),
  velocity: Object.freeze({
    sizeKey: 'velocityLaneHeightPx',
    label: 'ベロシティレーンの高さ',
    testId: 'layout-splitter-velocity',
    orientation: 'horizontal',
  }),
});

type LayoutSplitterProps = Readonly<{
  area: LayoutArea;
  placement: SplitterPlacement | null;
  displaySize: number;
  minSize: number;
  growLimitPx: number;
  keyboardStepPx: number;
  gestureActive: boolean;
  onIntent: (intent: EditorIntent) => void;
}>;

type ActiveDrag = {
  pointerId: number;
  startCoordinate: number;
  startSize: number;
  minSize: number;
  maxSize: number;
  lastSize: number;
  element: HTMLDivElement;
};

function constrainedSize(value: number, minSize: number, maxSize: number) {
  return Math.min(maxSize, Math.max(minSize, Math.round(value)));
}

function pointerCoordinate(
  event: ReactPointerEvent<HTMLDivElement>,
  orientation: SplitterOrientation,
): number {
  return orientation === 'vertical' ? event.clientX : -event.clientY;
}

export function LayoutSplitter({
  area,
  placement,
  displaySize,
  minSize,
  growLimitPx,
  keyboardStepPx,
  gestureActive,
  onIntent,
}: LayoutSplitterProps) {
  const config = AREA_CONFIG[area];
  const drag = useRef<ActiveDrag | null>(null);
  const [dragging, setDragging] = useState(false);
  const maxSize = Math.max(minSize, displaySize + growLimitPx);

  const cancelDrag = useCallback(() => {
    const active = drag.current;
    if (active === null) return;
    drag.current = null;
    setDragging(false);
    if (active.element.hasPointerCapture(active.pointerId))
      active.element.releasePointerCapture(active.pointerId);
    onIntent({ type: 'cancel-layout-preview' });
  }, [onIntent]);

  useEffect(() => {
    if (!dragging) return;
    window.addEventListener('blur', cancelDrag);
    return () => window.removeEventListener('blur', cancelDrag);
  }, [cancelDrag, dragging]);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || gestureActive || drag.current !== null) return;
    event.preventDefault();
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startCoordinate: pointerCoordinate(event, config.orientation),
      startSize: displaySize,
      minSize,
      maxSize,
      lastSize: displaySize,
      element: event.currentTarget,
    };
    setDragging(true);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active === null || active.pointerId !== event.pointerId) return;
    const size = constrainedSize(
      active.startSize +
        pointerCoordinate(event, config.orientation) -
        active.startCoordinate,
      active.minSize,
      active.maxSize,
    );
    if (size === active.lastSize) return;
    active.lastSize = size;
    onIntent({
      type: 'preview-layout',
      patch: { [config.sizeKey]: size },
    });
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active === null || active.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (active.lastSize === active.startSize) {
      onIntent({ type: 'cancel-layout-preview' });
      return;
    }
    onIntent({
      type: 'update-layout',
      patch: { [config.sizeKey]: active.lastSize },
    });
  }

  function onPointerCancel(event: ReactPointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId === event.pointerId) cancelDrag();
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active !== null) {
      if (event.key === 'Escape') {
        event.preventDefault();
        cancelDrag();
      }
      return;
    }
    const increasingKey =
      config.orientation === 'vertical' ? 'ArrowRight' : 'ArrowUp';
    const decreasingKey =
      config.orientation === 'vertical' ? 'ArrowLeft' : 'ArrowDown';
    if (
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey ||
      (event.key !== increasingKey && event.key !== decreasingKey)
    )
      return;
    event.preventDefault();
    const size = constrainedSize(
      displaySize +
        (event.key === increasingKey ? keyboardStepPx : -keyboardStepPx),
      minSize,
      maxSize,
    );
    if (size === Math.round(displaySize)) return;
    onIntent({ type: 'update-layout', patch: { [config.sizeKey]: size } });
  }

  return (
    <div
      className="layout-splitter"
      role="separator"
      aria-orientation={config.orientation}
      aria-label={config.label}
      aria-valuenow={Math.round(displaySize)}
      aria-valuemin={minSize}
      aria-valuemax={Math.round(maxSize)}
      tabIndex={0}
      data-testid={config.testId}
      data-area={area}
      data-dragging={dragging ? 'true' : undefined}
      style={placement ?? undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
      onKeyDown={onKeyDown}
    />
  );
}
