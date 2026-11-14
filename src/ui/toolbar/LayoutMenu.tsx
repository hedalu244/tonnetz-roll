import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type {
  LayoutPreferences,
  LayoutSizeKey,
} from '../../application/config';
import { ToolbarMenu } from './ToolbarMenu';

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
  function restoreSizes(close: () => void) {
    close();
    onIntent({
      type: 'update-layout',
      patch: {
        trackPanelWidthPx: defaultLayout.trackPanelWidthPx,
        tonnetzWidthPx: defaultLayout.tonnetzWidthPx,
        keyboardWidthPx: defaultLayout.keyboardWidthPx,
        velocityLaneHeightPx: defaultLayout.velocityLaneHeightPx,
      } satisfies Pick<LayoutPreferences, LayoutSizeKey>,
    });
  }

  return (
    <ToolbarMenu label="表示">
      {(close) => (
        <>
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
          <button type="button" onClick={() => restoreSizes(close)}>
            領域の大きさを既定に戻す
          </button>
        </>
      )}
    </ToolbarMenu>
  );
}
