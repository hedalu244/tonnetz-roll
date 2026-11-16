import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { EditorIntent } from '../application/interaction';
import type { ShortcutCommand } from '../application/config';

export type ContextMenuSelection = Readonly<{
  notes: number;
  timelinePoints: number;
}>;

export type ContextMenuProps = Readonly<{
  position: Readonly<{ x: number; y: number }>;
  selection: ContextMenuSelection;
  canPaste: boolean;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;

const MENU_ITEMS: readonly Readonly<{
  command: ShortcutCommand;
  label: string;
}>[] = Object.freeze([
  Object.freeze({ command: 'cut', label: '切り取り' }),
  Object.freeze({ command: 'copy', label: 'コピー' }),
  Object.freeze({ command: 'paste', label: '貼り付け' }),
  Object.freeze({ command: 'duplicate', label: '複製' }),
  Object.freeze({ command: 'delete-selection', label: '削除' }),
  Object.freeze({ command: 'quantize-selection', label: 'クォンタイズ' }),
  Object.freeze({ command: 'split-at-head', label: 'ヘッドで分割' }),
  Object.freeze({ command: 'join-selection', label: '結合' }),
  Object.freeze({
    command: 'move-selection-to-edit-track',
    label: '編集対象トラックへ移す',
  }),
  Object.freeze({ command: 'select-all', label: 'すべて選択' }),
]);

function commandEnabled(
  command: ShortcutCommand,
  selection: ContextMenuSelection,
  canPaste: boolean,
): boolean {
  switch (command) {
    case 'cut':
    case 'copy':
    case 'duplicate':
    case 'quantize-selection':
    case 'split-at-head':
    case 'join-selection':
    case 'move-selection-to-edit-track':
      return selection.notes > 0;
    case 'delete-selection':
      return selection.notes > 0 || selection.timelinePoints > 0;
    case 'paste':
      return canPaste;
    case 'select-all':
      return true;
    default:
      return false;
  }
}

export function ContextMenu({
  position,
  selection,
  canPaste,
  onIntent,
  onClose,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);
  const [adjustedPosition, setAdjustedPosition] = useState(position);

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (menu === null) return;
    const clampPosition = () => {
      const bounds = menu.getBoundingClientRect();
      const next = Object.freeze({
        x: Math.max(
          8,
          Math.min(position.x, window.innerWidth - bounds.width - 8),
        ),
        y: Math.max(
          8,
          Math.min(position.y, window.innerHeight - bounds.height - 8),
        ),
      });
      setAdjustedPosition((current) =>
        current.x === next.x && current.y === next.y ? current : next,
      );
    };
    clampPosition();
    window.addEventListener('resize', clampPosition);
    return () => window.removeEventListener('resize', clampPosition);
  }, [position.x, position.y]);

  useEffect(() => {
    firstItemRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => window.removeEventListener('pointerdown', onPointerDown, true);
  }, [onClose]);

  return (
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      aria-label="編集メニュー"
      style={{ left: adjustedPosition.x, top: adjustedPosition.y }}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        onClose();
      }}
    >
      {MENU_ITEMS.map(({ command, label }, index) => {
        const disabled = !commandEnabled(command, selection, canPaste);
        return (
          <button
            key={command}
            ref={index === 0 ? firstItemRef : undefined}
            type="button"
            role="menuitem"
            disabled={disabled}
            onClick={() => {
              onIntent({ type: 'shortcut', command });
              onClose();
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );
}
