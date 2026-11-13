import { useRef } from 'react';
import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type { LayoutPreferences } from '../../application/config';

type LayoutMenuProps = Readonly<{
  snapshot: AppSnapshot;
  defaultLayout: LayoutPreferences;
  onIntent: (intent: EditorIntent) => void;
}>;

export function LayoutMenu({
  snapshot,
  defaultLayout,
  onIntent,
}: LayoutMenuProps) {
  const menu = useRef<HTMLDetailsElement>(null);

  function restoreWidths() {
    if (menu.current !== null) menu.current.open = false;
    onIntent({
      type: 'update-layout',
      patch: {
        trackPanelWidthPx: defaultLayout.trackPanelWidthPx,
        tonnetzWidthPx: defaultLayout.tonnetzWidthPx,
        keyboardWidthPx: defaultLayout.keyboardWidthPx,
      },
    });
  }

  return (
    <details className="toolbar-menu" ref={menu}>
      <summary>表示</summary>
      <div className="toolbar-menu-items">
        <button
          type="button"
          aria-pressed={snapshot.layout.tonnetzVisible}
          onClick={() =>
            onIntent({
              type: 'update-layout',
              patch: { tonnetzVisible: !snapshot.layout.tonnetzVisible },
            })
          }
        >
          トネッツ図
        </button>
        <button
          type="button"
          aria-pressed={snapshot.layout.keyboardVisible}
          onClick={() =>
            onIntent({
              type: 'update-layout',
              patch: { keyboardVisible: !snapshot.layout.keyboardVisible },
            })
          }
        >
          鍵盤
        </button>
        <button type="button" onClick={restoreWidths}>
          領域の幅を既定に戻す
        </button>
      </div>
    </details>
  );
}
