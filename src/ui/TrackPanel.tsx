import { useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import type { CSSProperties } from 'react';
import type { TrackRow } from '../application/editor';
import type { OklchValue } from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { oklchCss } from './theme';
import { ColorField } from './ColorField';
import type { ColorPickerRanges } from './ColorField.types';

function sameColor(left: OklchValue | null, right: OklchValue | null): boolean {
  return (
    left === right ||
    (left !== null &&
      right !== null &&
      left.l === right.l &&
      left.c === right.c &&
      left.h === right.h &&
      left.alpha === right.alpha)
  );
}

export type TrackPanelProps = Readonly<{
  rows: readonly TrackRow[];
  width: number;
  collapsedWidth: number;
  colorPickerRanges: ColorPickerRanges;
  pasteToSourceTrack: boolean;
  onIntent: (intent: EditorIntent) => void;
}>;

export function TrackPanel({
  rows,
  width,
  collapsedWidth,
  colorPickerRanges,
  pasteToSourceTrack,
  onIntent,
}: TrackPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [editing, setEditing] = useState<Readonly<{
    id: TrackRow['id'];
    value: string;
  }> | null>(null);
  const editingId = useRef<TrackRow['id'] | null>(null);
  const rowsElement = useRef<HTMLDivElement | null>(null);
  const [drag, setDrag] = useState<Readonly<{
    id: TrackRow['id'];
    pointerId: number;
    toIndex: number;
  }> | null>(null);
  const [colorDraft, setColorDraft] = useState<Readonly<{
    id: TrackRow['id'];
    color: OklchValue;
    colorIndex: number;
    sourceColor: OklchValue | null;
    sourceResolvedColor: OklchValue;
  }> | null>(null);
  const pitchedCount = rows.filter((row) => !row.percussion).length;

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

  function beginRename(id: TrackRow['id'], value: string): void {
    editingId.current = id;
    setEditing({ id, value });
  }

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
  }

  function updateDropIndex(
    event: ReactPointerEvent<HTMLButtonElement>,
    id: TrackRow['id'],
  ): void {
    if (drag === null || drag.id !== id || drag.pointerId !== event.pointerId)
      return;
    const row = event.currentTarget.closest('.track-row');
    const container = rowsElement.current;
    if (row === null || container === null) return;
    const rowHeight = row.getBoundingClientRect().height;
    if (rowHeight <= 0) return;
    const top = container.getBoundingClientRect().top;
    const index = Math.floor(
      (event.clientY - top + container.scrollTop) / rowHeight,
    );
    setDrag({
      ...drag,
      toIndex: Math.max(0, Math.min(rows.length - 1, index)),
    });
  }

  return (
    <aside
      className={`track-panel${collapsed ? ' track-panel--collapsed' : ''}`}
      style={{ width: collapsed ? collapsedWidth : width }}
      aria-label="トラック一覧"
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
            onClick={() => setCollapsed(!collapsed)}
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
              style={colorStyle}
            >
              <button
                className="track-row-color"
                type="button"
                aria-label={`${row.name} の並べ替え`}
                data-drop-before={drag?.toIndex === index}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setDrag({
                    id: row.id,
                    pointerId: event.pointerId,
                    toIndex: index,
                  });
                }}
                onPointerMove={(event) => updateDropIndex(event, row.id)}
                onPointerUp={(event) => {
                  if (drag?.id !== row.id || drag.pointerId !== event.pointerId)
                    return;
                  onIntent({
                    type: 'move-track',
                    trackId: row.id,
                    toIndex: drag.toIndex,
                  });
                  setDrag(null);
                }}
                onPointerCancel={() => setDrag(null)}
                onLostPointerCapture={() => setDrag(null)}
              />
              {!collapsed &&
                (editing?.id === row.id ? (
                  <input
                    className="track-row-name-input"
                    aria-label={`${row.name} の名前`}
                    value={editing.value}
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
                      if (event.key === 'Escape') cancelRename(row.id);
                    }}
                  />
                ) : (
                  <button
                    className="track-row-name"
                    type="button"
                    aria-pressed={row.editTarget}
                    disabled={row.percussion}
                    onClick={() =>
                      onIntent({ type: 'set-edit-track', trackId: row.id })
                    }
                    onDoubleClick={() => beginRename(row.id, row.name)}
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
                    onClick={(event) =>
                      onIntent(
                        event.shiftKey
                          ? { type: 'show-only-track', trackId: row.id }
                          : {
                              type: 'set-track-view',
                              trackId: row.id,
                              changes: { visible: !row.visible },
                            },
                      )
                    }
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
                    onClick={(event) =>
                      onIntent(
                        event.altKey
                          ? {
                              type: 'set-track-solo-exclusive',
                              trackId: row.id,
                            }
                          : {
                              type: 'set-track-view',
                              trackId: row.id,
                              changes: { soloed: !row.soloed },
                            },
                      )
                    }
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
                      if (
                        row.color?.l !== color.l ||
                        row.color?.c !== color.c ||
                        row.color?.h !== color.h ||
                        row.color?.alpha !== color.alpha
                      )
                        onIntent({
                          type: 'set-track-color',
                          trackId: row.id,
                          color,
                        });
                      setColorDraft(null);
                    }}
                    onCancel={() => setColorDraft(null)}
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
