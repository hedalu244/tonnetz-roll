import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type {
  LayoutPreferences,
  LayoutSizeKey,
} from '../../application/config';
import type { JSX } from 'react';
import { Menu, MenuCheckItem, MenuItem, MenuSeparator } from '../Menu';

type LayoutMenuProps = Readonly<{
  snapshot: AppSnapshot;
  defaultLayout: LayoutPreferences;
  onIntent: (intent: EditorIntent) => void;
}>;

export function LayoutMenu({
  snapshot,
  defaultLayout,
  onIntent,
}: LayoutMenuProps): JSX.Element {
  function restoreSizes() {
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
    <Menu label="表示">
      <MenuCheckItem
        label="トネッツ図"
        checked={snapshot.layoutPreferences.tonnetzVisible}
        onToggle={() =>
          onIntent({
            type: 'update-layout',
            patch: {
              tonnetzVisible: !snapshot.layoutPreferences.tonnetzVisible,
            },
          })
        }
      />
      <MenuCheckItem
        label="鍵盤"
        checked={snapshot.layoutPreferences.keyboardVisible}
        onToggle={() =>
          onIntent({
            type: 'update-layout',
            patch: {
              keyboardVisible: !snapshot.layoutPreferences.keyboardVisible,
            },
          })
        }
      />
      <MenuCheckItem
        label="ベロシティレーン"
        checked={snapshot.editor.session.velocityLaneVisible}
        onToggle={() =>
          onIntent({
            type: 'set-velocity-lane-visible',
            value: !snapshot.editor.session.velocityLaneVisible,
          })
        }
      />
      <MenuSeparator />
      <MenuItem label="領域の大きさを既定に戻す" onSelect={restoreSizes} />
    </Menu>
  );
}
