import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type {
  LayoutPreferences,
  LayoutSizeKey,
} from '../../application/config';
import {
  TIMELINE_LANE_VISIBILITY_KEYS,
  TIMELINE_LANES,
} from '../../application/editor';
import type { JSX } from 'react';
import { Menu, MenuCheckItem, MenuItem, MenuSeparator } from '../Menu';
import { AREA_LABELS, TIMELINE_LANE_LABELS } from '../areaLabels';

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
        label={AREA_LABELS.trackPanel}
        checked={snapshot.layoutPreferences.trackPanelVisible}
        onToggle={() =>
          onIntent({
            type: 'update-layout',
            patch: {
              trackPanelVisible: !snapshot.layoutPreferences.trackPanelVisible,
            },
          })
        }
      />
      <MenuCheckItem
        label={AREA_LABELS.tonnetz}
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
        label={AREA_LABELS.keyboard}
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
        label={AREA_LABELS.velocity}
        checked={snapshot.editor.session.velocityLaneVisible}
        onToggle={() =>
          onIntent({
            type: 'set-velocity-lane-visible',
            value: !snapshot.editor.session.velocityLaneVisible,
          })
        }
      />
      <MenuSeparator />
      {TIMELINE_LANES.map((lane) => {
        const key = TIMELINE_LANE_VISIBILITY_KEYS[lane];
        return (
          <MenuCheckItem
            key={lane}
            label={`${TIMELINE_LANE_LABELS[lane]}のレーン`}
            checked={snapshot.layoutPreferences[key]}
            onToggle={() =>
              onIntent({
                type: 'update-layout',
                patch: { [key]: !snapshot.layoutPreferences[key] },
              })
            }
          />
        );
      })}
      <MenuSeparator />
      <MenuItem label="領域の大きさを既定に戻す" onSelect={restoreSizes} />
    </Menu>
  );
}
