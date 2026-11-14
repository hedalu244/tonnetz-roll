import type { EditorAreaLayout, AreaDisplay } from '../application/editor';
import type { LayoutFlagKey } from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { TIMELINE_LANES } from '../application/editor';
import type { TimelineLane } from '../application/editor';
import type { CSSProperties, JSX } from 'react';
import { Icon } from './Icon';
import { AREA_LABELS } from './areaLabels';

const TIMELINE_LANE_LABELS: Readonly<Record<TimelineLane, string>> =
  Object.freeze({
    tempo: 'テンポ',
    meter: '拍子',
    scale: '調',
  });

type AreaHeadersProps = Readonly<{
  layout: EditorAreaLayout;
  tonnetz: AreaDisplay;
  keyboard: AreaDisplay;
  velocity: AreaDisplay;
  onIntent: (intent: EditorIntent) => void;
}>;

function rectStyle(
  rect: Readonly<{
    x: number;
    y: number;
    width: number;
    height: number;
  }>,
): CSSProperties {
  return {
    left: rect.x,
    top: rect.y,
    width: rect.width,
    height: rect.height,
  };
}

function hasArea(rect: Readonly<{ width: number; height: number }>): boolean {
  return rect.width > 0 && rect.height > 0;
}

export function AreaHeaders({
  layout,
  tonnetz,
  keyboard,
  velocity,
  onIntent,
}: AreaHeadersProps): JSX.Element {
  function updateMinimized(flag: LayoutFlagKey, value: boolean): void {
    onIntent({ type: 'update-layout', patch: { [flag]: value } });
  }

  function column(
    name: 'tonnetz' | 'keyboard',
    display: AreaDisplay,
    minimizedFlag: 'tonnetzMinimized' | 'keyboardMinimized',
  ): JSX.Element | null {
    if (display === 'hidden') return null;
    const headerRect = layout.columnHeaders[name];
    const stripRect = layout.minimizedStrips[name];
    if (!hasArea(headerRect)) return null;
    const label = AREA_LABELS[name];
    const restoreLabel = `${label}を元に戻す`;
    const minimizeLabel = `${label}を最小化`;

    return (
      <>
        <div
          className={`editor-area-header${
            display === 'minimized' ? ' editor-area-header--restore' : ''
          }`}
          style={rectStyle(headerRect)}
          data-testid={`area-header-${name}`}
        >
          <button
            className="editor-area-header-button"
            type="button"
            aria-label={display === 'minimized' ? restoreLabel : minimizeLabel}
            title={display === 'minimized' ? restoreLabel : minimizeLabel}
            data-area-header-control={name}
            onClick={() =>
              updateMinimized(minimizedFlag, display !== 'minimized')
            }
          >
            <Icon
              name={display === 'minimized' ? 'chevron-right' : 'chevron-left'}
            />
          </button>
        </div>
        {display === 'minimized' && hasArea(stripRect) && (
          <button
            className="editor-area-strip editor-area-strip--vertical"
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            style={rectStyle(stripRect)}
            data-testid={`area-strip-${name}`}
            onClick={() => updateMinimized(minimizedFlag, false)}
          >
            <span>{label}</span>
          </button>
        )}
      </>
    );
  }

  function velocityArea(): JSX.Element | null {
    if (velocity === 'shown' && hasArea(layout.velocityMinimizeButton)) {
      const minimizeLabel = `${AREA_LABELS.velocity}を最小化`;
      return (
        <button
          className="editor-area-header-button editor-area-header-button--velocity"
          type="button"
          aria-label={minimizeLabel}
          title={minimizeLabel}
          style={rectStyle(layout.velocityMinimizeButton)}
          data-testid="area-header-velocity"
          onClick={() =>
            onIntent({
              type: 'set-velocity-lane-minimized',
              value: true,
            })
          }
        >
          <Icon name="chevron-down" />
        </button>
      );
    }

    if (velocity === 'minimized' && hasArea(layout.minimizedStrips.velocity)) {
      return (
        <button
          className="editor-area-strip editor-area-strip--velocity"
          type="button"
          aria-label={`${AREA_LABELS.velocity}を元に戻す`}
          title={`${AREA_LABELS.velocity}を元に戻す`}
          style={rectStyle(layout.minimizedStrips.velocity)}
          data-testid="area-strip-velocity"
          onClick={() =>
            onIntent({
              type: 'set-velocity-lane-minimized',
              value: false,
            })
          }
        >
          <Icon name="chevron-up" />
          <span>{AREA_LABELS.velocity}</span>
        </button>
      );
    }

    return null;
  }

  return (
    <>
      {TIMELINE_LANES.map((lane) => (
        <div
          key={lane}
          className="ruler-lane-header"
          style={rectStyle(layout.rulerLaneHeaders[lane])}
        >
          <button
            className="ruler-lane-header-button"
            type="button"
            aria-label={`編集ヘッドの位置で${TIMELINE_LANE_LABELS[lane]}を編集`}
            title={`編集ヘッドの位置で${TIMELINE_LANE_LABELS[lane]}を編集`}
            onClick={() => onIntent({ type: 'open-timeline-editor', lane })}
          >
            {TIMELINE_LANE_LABELS[lane]}
          </button>
        </div>
      ))}
      {column('tonnetz', tonnetz, 'tonnetzMinimized')}
      {column('keyboard', keyboard, 'keyboardMinimized')}
      {velocityArea()}
    </>
  );
}
