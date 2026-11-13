import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ButtonHTMLAttributes, CSSProperties } from 'react';
import type { TrackRow as TrackRowDto } from '../application/editor';
import type { OklchValue } from '../application/config';
import type {
  EditorIntent,
  TrackPointerContext,
} from '../application/interaction';
import { oklchCss } from './theme';
import { ColorField } from './ColorField';
import type { ColorPickerRanges } from './ColorField.types';
import { sameOklchColor } from './sameOklchColor';

type ColorDraft = Readonly<{
  color: OklchValue;
  colorIndex: number;
  sourceColor: OklchValue | null;
  sourceResolvedColor: OklchValue;
}>;

type PointerHandlers = Pick<
  ButtonHTMLAttributes<HTMLButtonElement>,
  | 'onPointerDown'
  | 'onPointerMove'
  | 'onPointerUp'
  | 'onPointerCancel'
  | 'onLostPointerCapture'
  | 'onClick'
  | 'onAuxClick'
  | 'onContextMenu'
>;

export function TrackRow({
  row,
  collapsed,
  dropBefore,
  renaming,
  pitchedCount,
  colorPickerRanges,
  pointerHandlers,
  onIntent,
}: Readonly<{
  row: TrackRowDto;
  collapsed: boolean;
  dropBefore: boolean;
  renaming: boolean;
  pitchedCount: number;
  colorPickerRanges: ColorPickerRanges;
  pointerHandlers: (context: TrackPointerContext) => PointerHandlers;
  onIntent: (intent: EditorIntent) => void;
}>) {
  const [colorDraft, setColorDraft] = useState<ColorDraft | null>(null);
  const [editingName, setEditingName] = useState<string | null>(null);
  const editingActive = useRef(false);
  const color = colorDraft?.color ?? row.resolvedColor;
  const rowName = row.percussion
    ? `${row.name} (打楽器: 分析対象外)`
    : row.name;

  useLayoutEffect(() => {
    setColorDraft((draft) => {
      if (
        draft === null ||
        row.colorIndex !== draft.colorIndex ||
        !sameOklchColor(row.color, draft.sourceColor) ||
        !sameOklchColor(row.resolvedColor, draft.sourceResolvedColor)
      )
        return null;
      return draft;
    });
  }, [row]);

  useEffect(() => {
    if (!renaming) {
      editingActive.current = false;
      setEditingName(null);
      return;
    }
    editingActive.current = true;
    setEditingName((current) => current ?? row.name);
  }, [renaming, row.name]);

  function finishRename(value: string): void {
    if (!editingActive.current) return;
    editingActive.current = false;
    setEditingName(null);
    onIntent({ type: 'rename-track', trackId: row.id, name: value });
  }

  function cancelRename(): void {
    if (!editingActive.current) return;
    editingActive.current = false;
    setEditingName(null);
    onIntent({ type: 'cancel-track-rename' });
  }

  return (
    <div
      className={`track-row${row.editTarget ? ' track-row--edit-target' : ''}`}
      data-track-id={row.id}
      data-edit-target={row.editTarget}
      data-drop-before={dropBefore}
      style={{ '--note-color': oklchCss(color) } as CSSProperties}
    >
      <button
        className="track-row-color"
        type="button"
        aria-label={`${row.name} を編集対象にする（ドラッグで並べ替え）`}
        aria-pressed={row.editTarget}
        {...pointerHandlers('track-row')}
      />
      {!collapsed &&
        (renaming ? (
          <input
            className="track-row-name-input"
            aria-label={`${row.name} の名前`}
            value={editingName ?? row.name}
            autoFocus
            onChange={(event) => setEditingName(event.currentTarget.value)}
            onBlur={(event) => finishRename(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.currentTarget.blur();
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                cancelRename();
              }
            }}
          />
        ) : (
          <button
            className="track-row-name"
            type="button"
            aria-pressed={row.editTarget}
            disabled={row.percussion}
            {...pointerHandlers('track-row')}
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
            {...pointerHandlers('track-visibility')}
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
            {...pointerHandlers('track-solo')}
          >
            S
          </button>
        </div>
      )}
      {!collapsed && (
        <div className="track-row-management">
          <ColorField
            label={row.name}
            color={color}
            alpha
            compact
            ranges={colorPickerRanges}
            onChange={(nextColor) =>
              setColorDraft({
                color: nextColor,
                colorIndex: row.colorIndex,
                sourceColor: row.color,
                sourceResolvedColor: row.resolvedColor,
              })
            }
            onCommit={(nextColor) => {
              if (!sameOklchColor(row.resolvedColor, nextColor))
                onIntent({
                  type: 'set-track-color',
                  trackId: row.id,
                  color: nextColor,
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
            onClick={() => onIntent({ type: 'delete-track', trackId: row.id })}
          >
            削除
          </button>
        </div>
      )}
    </div>
  );
}
