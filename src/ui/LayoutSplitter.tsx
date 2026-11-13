import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import type { EditorIntent } from '../application/interaction';

type LayoutArea = 'trackPanel' | 'tonnetz' | 'keyboard';
type LayoutWidthKey =
  'trackPanelWidthPx' | 'tonnetzWidthPx' | 'keyboardWidthPx';

const AREA_CONFIG: Readonly<
  Record<
    LayoutArea,
    Readonly<{ widthKey: LayoutWidthKey; label: string; testId: string }>
  >
> = Object.freeze({
  trackPanel: Object.freeze({
    widthKey: 'trackPanelWidthPx',
    label: 'トラック一覧の幅',
    testId: 'layout-splitter-trackPanel',
  }),
  tonnetz: Object.freeze({
    widthKey: 'tonnetzWidthPx',
    label: 'トネッツ図の幅',
    testId: 'layout-splitter-tonnetz',
  }),
  keyboard: Object.freeze({
    widthKey: 'keyboardWidthPx',
    label: '鍵盤の幅',
    testId: 'layout-splitter-keyboard',
  }),
});

type LayoutSplitterProps = Readonly<{
  area: LayoutArea;
  left: number | null;
  displayWidth: number;
  minWidth: number;
  growLimitPx: number;
  keyboardStepPx: number;
  gestureActive: boolean;
  onIntent: (intent: EditorIntent) => void;
}>;

type ActiveDrag = {
  pointerId: number;
  startX: number;
  startWidth: number;
  minWidth: number;
  maxWidth: number;
  lastWidth: number;
  element: HTMLDivElement;
};

function constrainedWidth(value: number, minWidth: number, maxWidth: number) {
  return Math.min(maxWidth, Math.max(minWidth, Math.round(value)));
}

export function LayoutSplitter({
  area,
  left,
  displayWidth,
  minWidth,
  growLimitPx,
  keyboardStepPx,
  gestureActive,
  onIntent,
}: LayoutSplitterProps) {
  const config = AREA_CONFIG[area];
  const drag = useRef<ActiveDrag | null>(null);
  const [dragging, setDragging] = useState(false);
  const maxWidth = Math.max(minWidth, displayWidth + growLimitPx);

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
      startX: event.clientX,
      startWidth: displayWidth,
      minWidth,
      maxWidth,
      lastWidth: displayWidth,
      element: event.currentTarget,
    };
    setDragging(true);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active === null || active.pointerId !== event.pointerId) return;
    const width = constrainedWidth(
      active.startWidth + event.clientX - active.startX,
      active.minWidth,
      active.maxWidth,
    );
    if (width === active.lastWidth) return;
    active.lastWidth = width;
    onIntent({
      type: 'preview-layout',
      patch: { [config.widthKey]: width },
    });
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (active === null || active.pointerId !== event.pointerId) return;
    drag.current = null;
    setDragging(false);
    if (active.lastWidth === active.startWidth) {
      onIntent({ type: 'cancel-layout-preview' });
      return;
    }
    onIntent({
      type: 'update-layout',
      patch: { [config.widthKey]: active.lastWidth },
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
    if (
      event.ctrlKey ||
      event.altKey ||
      event.metaKey ||
      event.shiftKey ||
      (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')
    )
      return;
    event.preventDefault();
    const width = constrainedWidth(
      displayWidth +
        (event.key === 'ArrowRight' ? keyboardStepPx : -keyboardStepPx),
      minWidth,
      maxWidth,
    );
    if (width === Math.round(displayWidth)) return;
    onIntent({ type: 'update-layout', patch: { [config.widthKey]: width } });
  }

  return (
    <div
      className="layout-splitter"
      role="separator"
      aria-orientation="vertical"
      aria-label={config.label}
      aria-valuenow={Math.round(displayWidth)}
      aria-valuemin={minWidth}
      aria-valuemax={Math.round(maxWidth)}
      tabIndex={0}
      data-testid={config.testId}
      data-area={area}
      data-dragging={dragging ? 'true' : undefined}
      style={left === null ? undefined : { left }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onLostPointerCapture={onPointerCancel}
      onKeyDown={onKeyDown}
    />
  );
}
