import { memo } from 'react';
import type { EditorIntent } from '../../application/interaction';
import type {
  LayoutPreferences,
  LayoutSizeKey,
} from '../../application/config';
import {
  TIMELINE_LANE_VISIBILITY_KEYS,
  TIMELINE_LANES,
} from '../../application/editor';
import type { TimelineLane } from '../../application/editor';
import type { JSX } from 'react';
import { Menu, MenuCheckItem, MenuItem, MenuSeparator } from '../Menu';
import { AREA_LABELS, TIMELINE_LANE_LABELS } from '../areaLabels';

type LayoutMenuProps = Readonly<{
  trackPanelVisible: boolean;
  tonnetzSpelledLabels: boolean;
  tonnetzVisible: boolean;
  keyboardVisible: boolean;
  velocityLaneVisible: boolean;
  tempoLaneVisible: boolean;
  meterLaneVisible: boolean;
  scaleLaneVisible: boolean;
  defaultLayout: LayoutPreferences;
  onShapeOpen: () => void;
  onIntent: (intent: EditorIntent) => void;
}>;

export const LayoutMenu = memo(function LayoutMenu({
  trackPanelVisible,
  tonnetzSpelledLabels,
  tonnetzVisible,
  keyboardVisible,
  velocityLaneVisible,
  tempoLaneVisible,
  meterLaneVisible,
  scaleLaneVisible,
  defaultLayout,
  onShapeOpen,
  onIntent,
}: LayoutMenuProps): JSX.Element {
  const laneVisible: Readonly<Record<TimelineLane, boolean>> = {
    tempo: tempoLaneVisible,
    meter: meterLaneVisible,
    scale: scaleLaneVisible,
  };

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
      <MenuItem label="トネッツ図の形…" onSelect={onShapeOpen} />
      <MenuCheckItem
        label="トネッツ図の音名で異名同音を区別"
        checked={tonnetzSpelledLabels}
        onToggle={() =>
          onIntent({
            type: 'update-layout',
            patch: { tonnetzSpelledLabels: !tonnetzSpelledLabels },
          })
        }
      />
      <MenuSeparator />
      <MenuCheckItem
        label={AREA_LABELS.trackPanel}
        checked={trackPanelVisible}
        onToggle={() =>
          onIntent({
            type: 'update-layout',
            patch: {
              trackPanelVisible: !trackPanelVisible,
            },
          })
        }
      />
      <MenuCheckItem
        label={AREA_LABELS.tonnetz}
        checked={tonnetzVisible}
        onToggle={() =>
          onIntent({
            type: 'update-layout',
            patch: {
              tonnetzVisible: !tonnetzVisible,
            },
          })
        }
      />
      <MenuCheckItem
        label={AREA_LABELS.keyboard}
        checked={keyboardVisible}
        onToggle={() =>
          onIntent({
            type: 'update-layout',
            patch: {
              keyboardVisible: !keyboardVisible,
            },
          })
        }
      />
      <MenuCheckItem
        label={AREA_LABELS.velocity}
        checked={velocityLaneVisible}
        onToggle={() =>
          onIntent({
            type: 'set-velocity-lane-visible',
            value: !velocityLaneVisible,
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
            checked={laneVisible[lane]}
            onToggle={() =>
              onIntent({
                type: 'update-layout',
                patch: { [key]: !laneVisible[lane] },
              })
            }
          />
        );
      })}
      <MenuSeparator />
      <MenuItem label="領域の大きさを既定に戻す" onSelect={restoreSizes} />
    </Menu>
  );
});
