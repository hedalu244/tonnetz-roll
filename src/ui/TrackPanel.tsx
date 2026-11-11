import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type {
  ButtonHTMLAttributes,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
} from 'react';
import type { CSSProperties } from 'react';
import type { TrackRow } from '../application/editor';
import type {
  OklchValue,
  PointerButton,
  PointerModifiers,
} from '../application/config';
import type {
  EditorIntent,
  TrackPointerContext,
} from '../application/interaction';
import { oklchCss } from './theme';
import { ColorField } from './ColorField';
import type { ColorPickerRanges } from './ColorField.types';

const BUTTON_MASK: Readonly<Record<PointerButton, number>> = Object.freeze({
  left: 1,
  right: 2,
  middle: 4,
});

function pointerButton(button: number): PointerButton | null {
  return button === 0
    ? 'left'
    : button === 1
      ? 'middle'
      : button === 2
        ? 'right'
        : null;
}

function sameColor(left: OklchValue | null, right: OklchValue | null): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      left.l === right.l &&
      left.c === right.c &&
      (left.h - right.h) % 360 === 0 &&
      left.alpha === right.alpha)
  );
}

export type TrackPanelProps = Readonly<{
  rows: readonly TrackRow[];
  trackDrag: Readonly<{ trackId: TrackRow['id']; toIndex: number }> | null;
  renamingTrackId: TrackRow['id'] | null;
  width: number;
  collapsedWidth: number;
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
  collapsedWidth,
  colorPickerRanges,
  pasteToSourceTrack,
  getPointerKeys,
  onPointerInputUsed,
  onIntent,
}: TrackPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [editing, setEditing] = useState<Readonly<{
    id: TrackRow['id'];
    value: string;
  }> | null>(null);
  const editingId = useRef<TrackRow['id'] | null>(null);
  const rowsElement = useRef<HTMLDivElement | null>(null);
  const ownerPointer = useRef<Readonly<{
    pointerId: number;
    trackId: TrackRow['id'];
    context: TrackPointerContext;
    button: PointerButton;
    element: HTMLButtonElement;
  }> | null>(null);
  const releasedPointer = useRef<Readonly<{
    pointerId: number;
    trackId: TrackRow['id'];
    context: TrackPointerContext;
    button: PointerButton;
    element: HTMLButtonElement;
  }> | null>(null);
  const [colorDraft, setColorDraft] = useState<Readonly<{
    id: TrackRow['id'];
    color: OklchValue;
    colorIndex: number;
    sourceColor: OklchValue | null;
    sourceResolvedColor: OklchValue;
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

  useLayoutEffect(() => {
    setColorDraft((draft) => {
      if (draft === null) return null;
      const row = rows.find(({ id }) => id === draft.id);
      if (
        row === undefined ||
        row.colorIndex !== draft.colorIndex ||
        !sameColor(row.color, draft.sourceColor) ||
        !sameColor(row.resolvedColor, draft.sourceResolvedColor)
      )
        return null;
      return draft;
    });
  }, [rows]);

  useEffect(() => {
    if (renamingTrackId === null) {
      editingId.current = null;
      setEditing(null);
      return;
    }
    const row = rows.find(({ id }) => id === renamingTrackId);
    if (row === undefined) return;
    editingId.current = renamingTrackId;
    setEditing((current) =>
      current?.id === renamingTrackId
        ? current
        : { id: renamingTrackId, value: row.name },
    );
  }, [renamingTrackId, rows]);

  useEffect(() => {
    if (!collapsed || renamingTrackId === null) return;
    editingId.current = null;
    setEditing(null);
    onIntent({ type: 'cancel-track-rename' });
  }, [collapsed, onIntent, renamingTrackId]);

  function finishRename(id: TrackRow['id'], value: string): void {
    if (editingId.current !== id) return;
    editingId.current = null;
    setEditing(null);
    onIntent({ type: 'rename-track', trackId: id, name: value });
  }

  function cancelRename(id: TrackRow['id']): void {
    if (editingId.current !== id) return;
    editingId.current = null;
    setEditing(null);
    onIntent({ type: 'cancel-track-rename' });
  }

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
    row: TrackRow,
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
      return Object.freeze({
        ctrl: event.ctrlKey,
        shift: event.shiftKey,
        alt: event.altKey,
        meta: event.metaKey,
        keys: getPointerKeys(),
      });
    }

    function reportClickCount(event: ReactMouseEvent<HTMLButtonElement>): void {
      const released = releasedPointer.current;
      const button = pointerButton(event.button);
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
        const button = pointerButton(event.button);
        if (button === null) return;
        const currentOwner = ownerPointer.current;
        if (currentOwner !== null && currentOwner.pointerId !== event.pointerId)
          return;
        event.preventDefault();
        if (event.currentTarget.disabled) return;
        const freshDown = event.buttons === BUTTON_MASK[button];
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
        const button = pointerButton(event.button);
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
      className={`track-panel${collapsed ? ' track-panel--collapsed' : ''}`}
      style={{ width: collapsed ? collapsedWidth : width }}
      aria-label="トラック一覧"
      onWheel={onPointerInputUsed}
    >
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
              if (!collapsed && renamingTrackId !== null) {
                editingId.current = null;
                setEditing(null);
                onIntent({ type: 'cancel-track-rename' });
              }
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
        {rows.map((row, index) => {
          const colorStyle = {
            '--note-color': oklchCss(
              colorDraft?.id === row.id ? colorDraft.color : row.resolvedColor,
            ),
          } as CSSProperties;
          const rowName = row.percussion
            ? `${row.name} (打楽器: 分析対象外)`
            : row.name;
          return (
            <div
              className={`track-row${
                row.editTarget ? ' track-row--edit-target' : ''
              }`}
              key={row.id}
              data-track-id={row.id}
              data-edit-target={row.editTarget}
              data-drop-before={trackDrag?.toIndex === index}
              style={colorStyle}
            >
              <button
                className="track-row-color"
                type="button"
                aria-label={`${row.name} の並べ替え`}
                {...pointerHandlers(row, 'track-row')}
              />
              {!collapsed &&
                (renamingTrackId === row.id ? (
                  <input
                    className="track-row-name-input"
                    aria-label={`${row.name} の名前`}
                    value={editing?.id === row.id ? editing.value : row.name}
                    autoFocus
                    onChange={(event) =>
                      setEditing({
                        id: row.id,
                        value: event.currentTarget.value,
                      })
                    }
                    onBlur={(event) =>
                      finishRename(row.id, event.currentTarget.value)
                    }
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') event.currentTarget.blur();
                      if (event.key === 'Escape') {
                        event.preventDefault();
                        event.stopPropagation();
                        cancelRename(row.id);
                      }
                    }}
                  />
                ) : (
                  <button
                    className="track-row-name"
                    type="button"
                    aria-pressed={row.editTarget}
                    disabled={row.percussion}
                    {...pointerHandlers(row, 'track-row')}
                    title={rowName}
                  >
                    {rowName}
                  </button>
                ))}
              {!collapsed && (
                <div className="track-row-controls">
                  <button
                    type="button"
                    aria-pressed={row.editTarget ? false : row.locked}
                    aria-label={`${row.name} をロック`}
                    title={
                      row.editTarget
                        ? '編集対象は常に編集できます'
                        : `${row.name} をロック`
                    }
                    disabled={row.percussion || row.editTarget}
                    onClick={() =>
                      onIntent({
                        type: 'set-track-view',
                        trackId: row.id,
                        changes: { locked: !row.locked },
                      })
                    }
                  >
                    {row.editTarget || !row.locked ? '🔓' : '🔒'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={row.editTarget ? true : row.visible}
                    aria-label={`${row.name} を表示`}
                    title={
                      row.editTarget
                        ? '編集対象は常に表示されます'
                        : `${row.name} を表示`
                    }
                    disabled={row.percussion || row.editTarget}
                    {...pointerHandlers(row, 'track-visibility')}
                  >
                    {row.editTarget || row.visible ? '◉' : '○'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={row.muted}
                    aria-label={`${row.name} をミュート`}
                    title={`${row.name} をミュート`}
                    disabled={row.percussion}
                    onClick={() =>
                      onIntent({
                        type: 'set-track-view',
                        trackId: row.id,
                        changes: { muted: !row.muted },
                      })
                    }
                  >
                    {row.muted ? '🔇' : '♫'}
                  </button>
                  <button
                    type="button"
                    aria-pressed={row.soloed}
                    aria-label={`${row.name} をソロ`}
                    title={`${row.name} をソロ`}
                    disabled={row.percussion}
                    {...pointerHandlers(row, 'track-solo')}
                  >
                    S
                  </button>
                </div>
              )}
              {!collapsed && (
                <div className="track-row-management">
                  <ColorField
                    label={row.name}
                    color={
                      colorDraft?.id === row.id
                        ? colorDraft.color
                        : row.resolvedColor
                    }
                    alpha
                    compact
                    ranges={colorPickerRanges}
                    onChange={(color) =>
                      setColorDraft({
                        id: row.id,
                        color,
                        colorIndex: row.colorIndex,
                        sourceColor: row.color,
                        sourceResolvedColor: row.resolvedColor,
                      })
                    }
                    onCommit={(color) => {
                      if (!sameColor(row.resolvedColor, color))
                        onIntent({
                          type: 'set-track-color',
                          trackId: row.id,
                          color,
                        });
                      setColorDraft(null);
                    }}
                  />
                  <button
                    type="button"
                    aria-label={`${row.name} を自動色に戻す`}
                    disabled={row.color === null}
                    onClick={() => {
                      setColorDraft(null);
                      onIntent({
                        type: 'set-track-color',
                        trackId: row.id,
                        color: null,
                      });
                    }}
                  >
                    自動色
                  </button>
                  <select
                    aria-label={`${row.name} のチャンネル`}
                    value={row.midiChannel + 1}
                    disabled={row.percussion}
                    onChange={(event) =>
                      onIntent({
                        type: 'set-track-channel',
                        trackId: row.id,
                        channel: Number(event.currentTarget.value) - 1,
                      })
                    }
                  >
                    {Array.from({ length: 16 }, (_, channel) => channel + 1)
                      .filter((channel) => channel !== 10)
                      .map((channel) => (
                        <option key={channel} value={channel}>
                          {channel}
                        </option>
                      ))}
                  </select>
                  <button
                    type="button"
                    aria-label={`${row.name} を削除`}
                    disabled={!row.percussion && pitchedCount <= 1}
                    onClick={() =>
                      onIntent({ type: 'delete-track', trackId: row.id })
                    }
                  >
                    削除
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}
