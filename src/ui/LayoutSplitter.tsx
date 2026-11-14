import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import type { LayoutSizeKey } from '../application/config';
import type { LayoutResizeRange } from '../application/editor';
import type { EditorIntent } from '../application/interaction';

type SplitterOrientation = 'vertical' | 'horizontal';

export type SplitterLine = Readonly<{
  position: number;
  start: number;
  length: number;
}>;

const SPLITTER_CONFIG: Readonly<
  Record<
    LayoutSizeKey,
    Readonly<{
      label: string;
      testId: string;
      orientation: SplitterOrientation;
    }>
  >
> = Object.freeze({
  trackPanelWidthPx: Object.freeze({
    label: 'トラック一覧の幅',
    testId: 'layout-splitter-trackPanel',
    orientation: 'vertical',
  }),
  tonnetzWidthPx: Object.freeze({
    label: 'トネッツ図の幅',
    testId: 'layout-splitter-tonnetz',
    orientation: 'vertical',
  }),
  keyboardWidthPx: Object.freeze({
    label: '鍵盤の幅',
    testId: 'layout-splitter-keyboard',
    orientation: 'vertical',
  }),
  velocityLaneHeightPx: Object.freeze({
    label: 'ベロシティレーンの高さ',
    testId: 'layout-splitter-velocity',
    orientation: 'horizontal',
  }),
});

type LayoutSplitterProps = Readonly<{
  sizeKey: LayoutSizeKey;
  line: SplitterLine;
  displaySize: number;
  range: LayoutResizeRange;
  hitSizePx: number;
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
  sizeKey,
  line,
  displaySize,
  range,
  hitSizePx,
  keyboardStepPx,
  gestureActive,
  onIntent,
}: LayoutSplitterProps) {
  const config = SPLITTER_CONFIG[sizeKey];
  const drag = useRef<ActiveDrag | null>(null);
  const [dragging, setDragging] = useState(false);
  const style =
    config.orientation === 'vertical'
      ? {
          left: line.position - hitSizePx / 2,
          top: line.start,
          width: hitSizePx,
          height: line.length,
        }
      : {
          left: line.start,
          top: line.position - hitSizePx / 2,
          width: line.length,
          height: hitSizePx,
        };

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
      minSize: range.min,
      maxSize: range.max,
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
      patch: { [sizeKey]: size },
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
      patch: { [sizeKey]: active.lastSize },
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
      range.min,
      range.max,
    );
    if (size === Math.round(displaySize)) return;
    onIntent({ type: 'update-layout', patch: { [sizeKey]: size } });
  }

  return (
    <div
      className="layout-splitter"
      role="separator"
      aria-orientation={config.orientation}
      aria-label={config.label}
      aria-valuenow={Math.round(displaySize)}
      aria-valuemin={range.min}
      aria-valuemax={Math.round(range.max)}
      tabIndex={0}
      data-testid={config.testId}
      data-dragging={dragging ? 'true' : undefined}
      style={style}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
      onKeyDown={onKeyDown}
    />
  );
}
