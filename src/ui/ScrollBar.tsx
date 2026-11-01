import { memo, useRef } from 'react';
import type { CSSProperties, PointerEvent } from 'react';
import type { EditorIntent } from '../application/interaction';
import type { ScrollExtent } from '../application/editor';
import type { Rect } from '../core/geometry';

type ScrollBarProps = Readonly<{
  axis: 'time' | 'pitch';
  extent: ScrollExtent;
  rect: Rect;
  onIntent: (intent: EditorIntent) => void;
}>;

type DragState = Readonly<{
  pointerId: number;
  grabOffset: number;
  trackLength: number;
}>;

export const ScrollBar = memo(function ScrollBar({
  axis,
  extent,
  rect,
  onIntent,
}: ScrollBarProps) {
  const drag = useRef<DragState | null>(null);
  const vertical = axis === 'pitch';
  const trackLength = vertical ? rect.height : rect.width;
  const thumbRatio = extent.total <= 0 ? 1 : extent.visible / extent.total;
  const thumbStart = extent.total <= 0 ? 0 : extent.position / extent.total;
  const movable = extent.visible < extent.total && trackLength > 0;
  const trackStyle: CSSProperties = {
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
  };
  const thumbStyle: CSSProperties = vertical
    ? {
        top: `${thumbStart * 100}%`,
        height: `${thumbRatio * 100}%`,
      }
    : {
        left: `${thumbStart * 100}%`,
        width: `${thumbRatio * 100}%`,
      };

  const positionFromEvent = (event: PointerEvent<HTMLDivElement>) => {
    const bounds = event.currentTarget.getBoundingClientRect();
    return vertical ? event.clientY - bounds.top : event.clientX - bounds.left;
  };

  const ratioAt = (position: number, grabOffset: number) => {
    if (trackLength <= 0) return 0;
    return (position - grabOffset) / trackLength;
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !event.isPrimary || !movable) return;
    event.preventDefault();
    const position = positionFromEvent(event);
    const thumbLength = thumbRatio * trackLength;
    const start = thumbStart * trackLength;
    const insideThumb = position >= start && position <= start + thumbLength;
    if (!insideThumb) {
      onIntent({
        type: 'scroll-to',
        axis,
        ratio: ratioAt(position - thumbLength / 2, 0),
      });
      return;
    }
    drag.current = Object.freeze({
      pointerId: event.pointerId,
      grabOffset: position - start,
      trackLength,
    });
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (active === null || active.pointerId !== event.pointerId) return;
    const position = positionFromEvent(event);
    onIntent({
      type: 'scroll-to',
      axis,
      ratio: (position - active.grabOffset) / active.trackLength,
    });
  };

  const finishDrag = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
  };

  return (
    <div
      className={`editor-scrollbar editor-scrollbar--${axis}`}
      style={trackStyle}
      role="scrollbar"
      aria-label={axis === 'time' ? '時間のスクロール' : '音高のスクロール'}
      aria-orientation={vertical ? 'vertical' : 'horizontal'}
      aria-valuemin={0}
      aria-valuemax={Math.max(0, extent.total - extent.visible)}
      aria-valuenow={extent.position}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={finishDrag}
      onPointerCancel={finishDrag}
      onLostPointerCapture={finishDrag}
    >
      {movable && (
        <div
          className="editor-scrollbar-thumb"
          style={thumbStyle}
          aria-hidden="true"
        />
      )}
    </div>
  );
});
