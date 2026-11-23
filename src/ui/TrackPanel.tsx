import { memo, useCallback, useEffect, useRef } from 'react';
import type {
  CSSProperties,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  ReactNode,
  RefObject,
} from 'react';
import type { TrackRow as TrackRowDto } from '../application/editor';
import type { PointerButton, PointerModifiers } from '../application/config';
import type { SoundOutput } from '../application/config';
import { pointerButtonMask } from '../application/config';
import type {
  EditorIntent,
  TrackPointerContext,
} from '../application/interaction';
import type { ColorPickerRanges } from './ColorField.types';
import { pointerModifiersFromEvent } from './pointerModifiers';
import { pointerButtonFromDom } from './pointerButtons';
import { Icon } from './Icon';
import { Menu, MenuCheckItem, MenuItem } from './Menu';
import { TrackRow, trackRowName } from './TrackRow';
import type { PointerHandlers } from './TrackRow';
import { useElementSize } from './useElementSize';
import { AREA_LABELS } from './areaLabels';
import { oklchCss } from './theme';

type TrackPanelRowsProps = Readonly<{
  rows: readonly TrackRowDto[];
  trackDrag: Readonly<{ trackId: TrackRowDto['id']; toIndex: number }> | null;
  renamingTrackId: TrackRowDto['id'] | null;
  minimized: boolean;
  soundDestination: SoundOutput;
  colorPickerRanges: ColorPickerRanges;
  pointerHandlers: (
    row: TrackRowDto,
    context: TrackPointerContext,
  ) => PointerHandlers;
  onIntent: (intent: EditorIntent) => void;
  rowsElement: RefObject<HTMLDivElement | null>;
}>;

const TrackPanelRows = memo(function TrackPanelRows({
  rows,
  trackDrag,
  renamingTrackId,
  minimized,
  soundDestination,
  colorPickerRanges,
  pointerHandlers,
  onIntent,
  rowsElement,
}: TrackPanelRowsProps) {
  const pitchedCount = rows.filter((row) => !row.percussion).length;

  return (
    <div className="track-panel-rows" aria-label="トラック" ref={rowsElement}>
      {minimized
        ? rows.map((row) => (
            <button
              key={row.id}
              className="track-panel-chip"
              type="button"
              data-track-id={row.id}
              aria-label={`${row.name} を編集対象にする`}
              aria-pressed={row.editTarget}
              title={trackRowName(row)}
              disabled={row.percussion}
              style={
                {
                  '--note-color': oklchCss(row.color),
                } as CSSProperties
              }
              {...pointerHandlers(row, 'track-row')}
            />
          ))
        : rows.map((row, index) => (
            <TrackRow
              key={row.id}
              row={row}
              dropBefore={trackDrag?.toIndex === index}
              renaming={renamingTrackId === row.id}
              pitchedCount={pitchedCount}
              soundDestination={soundDestination}
              colorPickerRanges={colorPickerRanges}
              pointerHandlers={pointerHandlers}
              onIntent={onIntent}
            />
          ))}
    </div>
  );
});

export type TrackPanelProps = Readonly<{
  rows: readonly TrackRowDto[];
  trackDrag: Readonly<{ trackId: TrackRowDto['id']; toIndex: number }> | null;
  renamingTrackId: TrackRowDto['id'] | null;
  minimized: boolean;
  soundDestination: SoundOutput;
  width: number;
  headerHeightPx: number;
  minWidth: number;
  minimizedWidth: number;
  widthSplitter: (
    panelSize: Readonly<{ width: number; height: number }>,
  ) => ReactNode;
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
  minimized,
  soundDestination,
  width,
  headerHeightPx,
  minWidth,
  minimizedWidth,
  widthSplitter,
  colorPickerRanges,
  pasteToSourceTrack,
  getPointerKeys,
  onPointerInputUsed,
  onIntent,
}: TrackPanelProps) {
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
    if (!minimized || renamingTrackId === null) return;
    onIntent({ type: 'cancel-track-rename' });
  }, [minimized, onIntent, renamingTrackId]);

  const pointerHandlers = useCallback(
    (row: TrackRowDto, context: TrackPointerContext): PointerHandlers => {
      function toIndex(event: ReactPointerEvent<HTMLButtonElement>): number {
        const rowElement = event.currentTarget.closest('.track-row');
        const container = rowsElement.current;
        if (rowElement === null || container === null) return 0;
        const rowHeight = rowElement.getBoundingClientRect().height;
        if (rowHeight <= 0) return 0;
        const top = container.getBoundingClientRect().top;
        const index = Math.floor(
          (event.clientY - top + container.scrollTop) / rowHeight,
        );
        return Math.max(0, Math.min(rows.length - 1, index));
      }

      function modifiersFromEvent(
        event:
          | ReactPointerEvent<HTMLButtonElement>
          | ReactMouseEvent<HTMLButtonElement>,
      ): PointerModifiers {
        return pointerModifiersFromEvent(event, getPointerKeys());
      }

      function reportClickCount(
        event: ReactMouseEvent<HTMLButtonElement>,
      ): void {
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
          if (
            currentOwner !== null &&
            currentOwner.pointerId !== event.pointerId
          )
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
          onIntent({
            type: 'track-pointer-cancel',
            pointerId: event.pointerId,
          });
        },
        onLostPointerCapture: (event) => {
          if (ownerPointer.current?.pointerId !== event.pointerId) return;
          ownerPointer.current = null;
          onIntent({
            type: 'track-pointer-cancel',
            pointerId: event.pointerId,
          });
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
      };
    },
    [getPointerKeys, onPointerInputUsed, onIntent, rows.length],
  );

  return (
    <aside
      ref={panelRef}
      className={`track-panel${minimized ? ' track-panel--minimized' : ''}`}
      style={{
        width: minimized ? minimizedWidth : width,
        minWidth: minimized ? minimizedWidth : minWidth,
      }}
      aria-label="トラック一覧"
      onWheel={onPointerInputUsed}
    >
      {minimized ? (
        <button
          className="track-panel-restore"
          type="button"
          aria-label={`${AREA_LABELS.trackPanel}を元に戻す`}
          title={`${AREA_LABELS.trackPanel}を元に戻す`}
          style={{ height: headerHeightPx, minHeight: headerHeightPx }}
          onClick={() =>
            onIntent({
              type: 'update-layout',
              patch: { trackPanelMinimized: false },
            })
          }
        >
          <Icon name="chevron-right" />
        </button>
      ) : (
        <>
          {widthSplitter({ width: size.width || width, height: size.height })}
          <header
            className="track-panel-header"
            style={{ height: headerHeightPx, minHeight: headerHeightPx }}
          >
            <div className="track-panel-header-main">
              <button
                className="icon-button"
                type="button"
                aria-label="トラックを追加"
                onClick={() => onIntent({ type: 'add-track' })}
              >
                <Icon name="plus" />
              </button>
              <div className="track-panel-header-actions">
                <Menu
                  label={<Icon name="more" />}
                  ariaLabel="トラック一覧のメニュー"
                >
                  <MenuItem
                    label="すべてのトラックを表示"
                    onSelect={() => onIntent({ type: 'show-all-tracks' })}
                  />
                  <MenuCheckItem
                    label="コピー元のトラックに貼り付け"
                    checked={pasteToSourceTrack}
                    onToggle={() =>
                      onIntent({
                        type: 'set-paste-to-source-track',
                        value: !pasteToSourceTrack,
                      })
                    }
                  />
                </Menu>
                <button
                  className="icon-button track-panel-minimize"
                  type="button"
                  aria-label="トラック一覧を最小化"
                  title="トラック一覧を最小化"
                  onClick={() => {
                    if (renamingTrackId !== null)
                      onIntent({ type: 'cancel-track-rename' });
                    onIntent({
                      type: 'update-layout',
                      patch: { trackPanelMinimized: true },
                    });
                  }}
                >
                  <Icon name="chevron-left" />
                </button>
              </div>
            </div>
          </header>
        </>
      )}
      <TrackPanelRows
        rows={rows}
        trackDrag={trackDrag}
        renamingTrackId={renamingTrackId}
        minimized={minimized}
        soundDestination={soundDestination}
        colorPickerRanges={colorPickerRanges}
        pointerHandlers={pointerHandlers}
        onIntent={onIntent}
        rowsElement={rowsElement}
      />
    </aside>
  );
}
