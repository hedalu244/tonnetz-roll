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

  function restoreSizes() {
    if (menu.current !== null) menu.current.open = false;
    onIntent({
      type: 'update-layout',
      patch: {
        trackPanelWidthPx: defaultLayout.trackPanelWidthPx,
        tonnetzWidthPx: defaultLayout.tonnetzWidthPx,
        keyboardWidthPx: defaultLayout.keyboardWidthPx,
        velocityLaneHeightPx: defaultLayout.velocityLaneHeightPx,
      },
    });
  }

  return (
    <details className="toolbar-menu" ref={menu}>
      <summary>表示</summary>
      <div className="toolbar-menu-items">
        <button
          type="button"
          aria-pressed={snapshot.layoutPreferences.tonnetzVisible}
          onClick={() =>
            onIntent({
              type: 'update-layout',
              patch: {
                tonnetzVisible: !snapshot.layoutPreferences.tonnetzVisible,
              },
            })
          }
        >
          トネッツ図
        </button>
        <button
          type="button"
          aria-pressed={snapshot.layoutPreferences.keyboardVisible}
          onClick={() =>
            onIntent({
              type: 'update-layout',
              patch: {
                keyboardVisible: !snapshot.layoutPreferences.keyboardVisible,
              },
            })
          }
        >
          鍵盤
        </button>
        <button type="button" onClick={restoreSizes}>
          領域の大きさを既定に戻す
        </button>
      </div>
    </details>
  );
}
