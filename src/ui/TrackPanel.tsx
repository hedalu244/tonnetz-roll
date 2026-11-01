import { useState } from 'react';
import type { CSSProperties } from 'react';
import type { TrackRow } from '../application/editor';
import type { EditorIntent } from '../application/interaction';

export type TrackPanelProps = Readonly<{
  rows: readonly TrackRow[];
  width: number;
  collapsedWidth: number;
  notePaletteLength: number;
  pasteToSourceTrack: boolean;
  onIntent: (intent: EditorIntent) => void;
}>;

export function TrackPanel({
  rows,
  width,
  collapsedWidth,
  notePaletteLength,
  pasteToSourceTrack,
  onIntent,
}: TrackPanelProps) {
  const [collapsed, setCollapsed] = useState(false);
  const paletteLength = Math.max(1, notePaletteLength);

  return (
    <aside
      className={`track-panel${collapsed ? ' track-panel--collapsed' : ''}`}
      style={{ width: collapsed ? collapsedWidth : width }}
      aria-label="トラック一覧"
    >
      <header className="track-panel-header">
        <div className="track-panel-header-main">
          {!collapsed && <h2>トラック</h2>}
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
      <div className="track-panel-rows" aria-label="トラック">
        {rows.map((row) => {
          const color =
            ((row.colorIndex % paletteLength) + paletteLength) % paletteLength;
          const colorStyle = {
            '--note-color': `var(--color-note-${color})`,
          } as CSSProperties;
          const rowName = row.percussion
            ? `${row.name} (打楽器: 分析対象外)`
            : row.name;
          return (
            <div
              className={`track-row${row.editTarget ? ' track-row--edit-target' : ''}`}
              key={row.id}
              data-track-id={row.id}
              data-edit-target={row.editTarget}
              style={colorStyle}
            >
              <span className="track-row-color" aria-hidden="true" />
              {!collapsed && (
                <button
                  className="track-row-name"
                  type="button"
                  aria-pressed={row.editTarget}
                  disabled={row.percussion}
                  onClick={() =>
                    onIntent({ type: 'set-edit-track', trackId: row.id })
                  }
                  title={rowName}
                >
                  {rowName}
                </button>
              )}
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
            </div>
          );
        })}
      </div>
    </aside>
  );
}
