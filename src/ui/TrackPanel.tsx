import { useEffect, useRef, useState } from 'react';
import type {
  ButtonHTMLAttributes,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import type { TrackRow as TrackRowDto } from '../application/editor';
import type { PointerButton, PointerModifiers } from '../application/config';
import { pointerButtonMask } from '../application/config';
import type {
  EditorIntent,
  TrackPointerContext,
} from '../application/interaction';
import type { ColorPickerRanges } from './ColorField.types';
import { LayoutSplitter } from './LayoutSplitter';
import { pointerModifiersFromEvent } from './pointerModifiers';
import { pointerButtonFromDom } from './pointerButtons';
import { TrackRow } from './TrackRow';
import { useElementSize } from './useElementSize';

export type TrackPanelProps = Readonly<{
  rows: readonly TrackRowDto[];
  trackDrag: Readonly<{ trackId: TrackRowDto['id']; toIndex: number }> | null;
  renamingTrackId: TrackRowDto['id'] | null;
  width: number;
  minWidth: number;
  collapsedWidth: number;
  growLimitPx: number;
  keyboardStepPx: number;
  gestureActive: boolean;
  colorPickerRanges: ColorPickerRanges;
  pasteToSourceTrack: boolean;
  getPointerKeys: () => readonly string[];
  onPointerInputUsed: () => void;
  onIntent: (intent: EditorIntent) => void;
}>;

export function TrackPanel({
  rows,
  trackDrag,
  renamingTrackId,
  width,
  minWidth,
  collapsedWidth,
  growLimitPx,
  keyboardStepPx,
  gestureActive,
  colorPickerRanges,
  pasteToSourceTrack,
  getPointerKeys,
  onPointerInputUsed,
  onIntent,
}: TrackPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const { ref: panelRef, size } = useElementSize<HTMLElement>();
  const rowsElement = useRef<HTMLDivElement | null>(null);
  const ownerPointer = useRef<Readonly<{
    pointerId: number;
    trackId: TrackRowDto['id'];
    context: TrackPointerContext;
    button: PointerButton;
    element: HTMLButtonElement;
  }> | null>(null);
  const releasedPointer = useRef<Readonly<{
    pointerId: number;
    trackId: TrackRowDto['id'];
    context: TrackPointerContext;
    button: PointerButton;
    element: HTMLButtonElement;
  }> | null>(null);
  const pitchedCount = rows.filter((row) => !row.percussion).length;

  useEffect(() => {
    const clearPointers = () => {
      ownerPointer.current = null;
      releasedPointer.current = null;
    };
    const clearWhenHidden = () => {
      if (document.visibilityState === 'hidden') clearPointers();
    };
    window.addEventListener('blur', clearPointers);
    document.addEventListener('visibilitychange', clearWhenHidden);
    return () => {
      window.removeEventListener('blur', clearPointers);
      document.removeEventListener('visibilitychange', clearWhenHidden);
    };
  }, []);

  useEffect(() => {
    if (!collapsed || renamingTrackId === null) return;
    onIntent({ type: 'cancel-track-rename' });
  }, [collapsed, onIntent, renamingTrackId]);

  function toIndex(event: ReactPointerEvent<HTMLButtonElement>): number {
    const row = event.currentTarget.closest('.track-row');
    const container = rowsElement.current;
    if (row === null || container === null) return 0;
    const rowHeight = row.getBoundingClientRect().height;
    if (rowHeight <= 0) return 0;
    const top = container.getBoundingClientRect().top;
    const index = Math.floor(
      (event.clientY - top + container.scrollTop) / rowHeight,
    );
    return Math.max(0, Math.min(rows.length - 1, index));
  }

  function pointerHandlers(
    row: TrackRowDto,
    context: TrackPointerContext,
  ): Pick<
    ButtonHTMLAttributes<HTMLButtonElement>,
    | 'onPointerDown'
    | 'onPointerMove'
    | 'onPointerUp'
    | 'onPointerCancel'
    | 'onLostPointerCapture'
    | 'onClick'
    | 'onAuxClick'
    | 'onContextMenu'
  > {
    function modifiersFromEvent(
      event:
        | ReactPointerEvent<HTMLButtonElement>
        | ReactMouseEvent<HTMLButtonElement>,
    ): PointerModifiers {
      return pointerModifiersFromEvent(event, getPointerKeys());
    }

    function reportClickCount(event: ReactMouseEvent<HTMLButtonElement>): void {
      const released = releasedPointer.current;
      const button = pointerButtonFromDom(event.button);
      if (
        event.detail < 1 ||
        released === null ||
        released.element !== event.currentTarget ||
        released.trackId !== row.id ||
        released.context !== context ||
        released.button !== button
      )
        return;
      releasedPointer.current = null;
      onIntent({
        type: 'track-click-count',
        trackId: released.trackId,
        context: released.context,
        pointerId: released.pointerId,
        button: released.button,
        detail: event.detail,
      });
    }

    function keyboardClick(): void {
      if (context === 'track-row')
        onIntent({ type: 'set-edit-track', trackId: row.id });
      if (context === 'track-visibility')
        onIntent({
          type: 'set-track-view',
          trackId: row.id,
          changes: { visible: !row.visible },
        });
      if (context === 'track-solo')
        onIntent({
          type: 'set-track-view',
          trackId: row.id,
          changes: { soloed: !row.soloed },
        });
    }

    return {
      onPointerDown: (event) => {
        const button = pointerButtonFromDom(event.button);
        if (button === null) return;
        const currentOwner = ownerPointer.current;
        if (currentOwner !== null && currentOwner.pointerId !== event.pointerId)
          return;
        event.preventDefault();
        if (event.currentTarget.disabled) return;
        const freshDown = event.buttons === pointerButtonMask(button);
        if (currentOwner === null || freshDown) {
          ownerPointer.current = {
            pointerId: event.pointerId,
            trackId: row.id,
            context,
            button,
            element: event.currentTarget,
          };
          releasedPointer.current = null;
        }
        event.currentTarget.setPointerCapture(event.pointerId);
        onPointerInputUsed();
        onIntent({
          type: 'track-pointer-down',
          trackId: row.id,
          context,
          point: { x: event.clientX, y: event.clientY },
          pointerId: event.pointerId,
          button,
          buttons: event.buttons,
          modifiers: modifiersFromEvent(event),
        });
      },
      onPointerMove: (event) => {
        if (ownerPointer.current?.pointerId !== event.pointerId) return;
        onIntent({
          type: 'track-pointer-move',
          pointerId: event.pointerId,
          point: { x: event.clientX, y: event.clientY },
          buttons: event.buttons,
          modifiers: modifiersFromEvent(event),
          toIndex: toIndex(event),
        });
      },
      onPointerUp: (event) => {
        const owner = ownerPointer.current;
        if (owner?.pointerId !== event.pointerId) return;
        const button = pointerButtonFromDom(event.button);
        const point = { x: event.clientX, y: event.clientY };
        onIntent({
          type: 'track-pointer-up',
          pointerId: event.pointerId,
          point,
          buttons: event.buttons,
          modifiers: modifiersFromEvent(event),
          toIndex: toIndex(event),
        });
        if (button === owner.button && event.buttons === 0)
          releasedPointer.current = owner;
        if (event.buttons === 0) ownerPointer.current = null;
      },
      onPointerCancel: (event) => {
        if (ownerPointer.current?.pointerId !== event.pointerId) return;
        ownerPointer.current = null;
        if (releasedPointer.current?.pointerId === event.pointerId)
          releasedPointer.current = null;
        onIntent({ type: 'track-pointer-cancel', pointerId: event.pointerId });
      },
      onLostPointerCapture: (event) => {
        if (ownerPointer.current?.pointerId !== event.pointerId) return;
        ownerPointer.current = null;
        onIntent({ type: 'track-pointer-cancel', pointerId: event.pointerId });
      },
      onClick: (event) => {
        if (event.currentTarget.disabled) return;
        if (event.detail === 0) keyboardClick();
        else reportClickCount(event);
      },
      onAuxClick: (event) => {
        event.preventDefault();
        if (!event.currentTarget.disabled) reportClickCount(event);
      },
      onContextMenu: (event) => event.preventDefault(),
    };
  }

  return (
    <aside
      ref={panelRef}
      className={`track-panel${collapsed ? ' track-panel--collapsed' : ''}`}
      style={{
        width: collapsed ? collapsedWidth : width,
        minWidth: collapsed ? collapsedWidth : minWidth,
      }}
      aria-label="トラック一覧"
      onWheel={onPointerInputUsed}
    >
      {!collapsed && (
        <LayoutSplitter
          area="trackPanel"
          placement={null}
          displaySize={size.width || width}
          minSize={minWidth}
          growLimitPx={growLimitPx}
          keyboardStepPx={keyboardStepPx}
          gestureActive={gestureActive}
          onIntent={onIntent}
        />
      )}
      <header className="track-panel-header">
        <div className="track-panel-header-main">
          {!collapsed && <h2>トラック</h2>}
          {!collapsed && (
            <button
              type="button"
              aria-label="トラックを追加"
              onClick={() => onIntent({ type: 'add-track' })}
            >
              ＋
            </button>
          )}
          <button
            type="button"
            aria-label={
              collapsed ? 'トラック一覧を広げる' : 'トラック一覧を畳む'
            }
            title={collapsed ? 'トラック一覧を広げる' : 'トラック一覧を畳む'}
            onClick={() => {
              if (!collapsed && renamingTrackId !== null)
                onIntent({ type: 'cancel-track-rename' });
              setCollapsed(!collapsed);
            }}
          >
            {collapsed ? '›' : '‹'}
          </button>
        </div>
        <div className="track-panel-header-actions">
          {!collapsed && (
            <button
              type="button"
              aria-label="コピー元のトラックに貼り付け"
              title="コピー元のトラックに貼り付け"
              aria-pressed={pasteToSourceTrack}
              onClick={() =>
                onIntent({
                  type: 'set-paste-to-source-track',
                  value: !pasteToSourceTrack,
                })
              }
            >
              コピー元へ貼付
            </button>
          )}
          <button
            type="button"
            aria-label="すべて表示"
            title="すべて表示"
            onClick={() => onIntent({ type: 'show-all-tracks' })}
          >
            {collapsed ? '全' : 'すべて表示'}
          </button>
        </div>
      </header>
      <div className="track-panel-rows" aria-label="トラック" ref={rowsElement}>
        {rows.map((row, index) => (
          <TrackRow
            key={row.id}
            row={row}
            collapsed={collapsed}
            dropBefore={trackDrag?.toIndex === index}
            renaming={renamingTrackId === row.id}
            pitchedCount={pitchedCount}
            colorPickerRanges={colorPickerRanges}
            pointerHandlers={(context) => pointerHandlers(row, context)}
            onIntent={onIntent}
          />
        ))}
      </div>
    </aside>
  );
}
