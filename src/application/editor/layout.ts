import type { Rect } from '../../core/geometry';
import type {
  LayoutFlagKey,
  LayoutPreferences,
  LayoutSizeKey,
  ViewConfig,
} from '../config';
import type { EditorSession, SceneSize } from './editor';
import { RULER_ROWS, TIMELINE_LANES } from './timeline-lanes';
import type { RulerRow, TimelineLane } from './timeline-lanes';

export const TIMELINE_LANE_VISIBILITY_KEYS = Object.freeze({
  tempo: 'tempoLaneVisible',
  meter: 'meterLaneVisible',
  scale: 'scaleLaneVisible',
} as const satisfies Readonly<Record<TimelineLane, LayoutFlagKey>>);

export function visibleTimelineLanes(
  preferences: LayoutPreferences,
): readonly TimelineLane[] {
  return Object.freeze(
    TIMELINE_LANES.filter(
      (lane) => preferences[TIMELINE_LANE_VISIBILITY_KEYS[lane]],
    ),
  );
}

export type EditorAreaLayout = Readonly<{
  tonnetz: Rect;
  keyboard: Rect;
  roll: Rect;
  velocity: Rect;
  ruler: Rect;
  timeScrollbar: Rect;
  pitchScrollbar: Rect;
  rulerRows: Readonly<Record<RulerRow, Rect>>;
  columnHeaders: Readonly<{ tonnetz: Rect; keyboard: Rect }>;
  minimizedStrips: Readonly<{
    tonnetz: Rect;
    keyboard: Rect;
    velocity: Rect;
  }>;
  velocityMinimizeButton: Rect;
}>;

export type AreaDisplay = 'shown' | 'minimized' | 'hidden';

type AreaSize = Readonly<{ minimum: number; preferred: number }>;

export type LayoutResizeRange = Readonly<{ min: number; max: number }>;

const TRACK_PANEL_LAYOUT_KEYS: ReadonlySet<keyof LayoutPreferences> = new Set([
  'trackPanelWidthPx',
  'trackPanelVisible',
  'trackPanelMinimized',
]);

// 配置計算はトラック一覧の設定と綴りの開始位置を使わないため。
export function sameEditorAreaPreferences(
  left: LayoutPreferences,
  right: LayoutPreferences,
): boolean {
  return (Object.keys(left) as (keyof LayoutPreferences)[]).every(
    (key) =>
      key === 'tonnetzFifthsStart' ||
      TRACK_PANEL_LAYOUT_KEYS.has(key) ||
      Object.is(left[key], right[key]),
  );
}

function layoutMinimums(
  view: ViewConfig,
): Readonly<Record<LayoutSizeKey, number>> {
  return {
    trackPanelWidthPx: view.trackPanelMinWidthPx,
    tonnetzWidthPx: view.tonnetzMinWidthPx,
    keyboardWidthPx: view.keyboardMinWidthPx,
    velocityLaneHeightPx: view.velocityLaneMinHeightPx,
  };
}

function nonNegativeSize(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

function areaDisplay(visible: boolean, minimized: boolean): AreaDisplay {
  if (!visible) return 'hidden';
  return minimized ? 'minimized' : 'shown';
}

export function velocityLaneDisplay(
  session: Pick<EditorSession, 'velocityLaneVisible' | 'velocityLaneMinimized'>,
): AreaDisplay {
  return areaDisplay(
    session.velocityLaneVisible,
    session.velocityLaneMinimized,
  );
}

export function columnDisplays(preferences: LayoutPreferences): Readonly<{
  trackPanel: AreaDisplay;
  tonnetz: AreaDisplay;
  keyboard: AreaDisplay;
}> {
  return Object.freeze({
    trackPanel: areaDisplay(
      preferences.trackPanelVisible,
      preferences.trackPanelMinimized,
    ),
    tonnetz: areaDisplay(
      preferences.tonnetzVisible,
      preferences.tonnetzMinimized,
    ),
    keyboard: areaDisplay(
      preferences.keyboardVisible,
      preferences.keyboardMinimized,
    ),
  });
}

function areaSize(
  display: AreaDisplay,
  minimum: number,
  preferred: number,
  maximum: number,
  minimizedSize: number,
): AreaSize {
  if (display === 'shown')
    return {
      minimum,
      preferred: Math.min(Math.max(preferred, minimum), maximum),
    };
  const size = display === 'minimized' ? minimizedSize : 0;
  return { minimum: size, preferred: size };
}

function displaySize(
  display: AreaDisplay,
  shownSize: number,
  minimizedSize = 0,
): number {
  if (display === 'shown') return shownSize;
  if (display === 'minimized') return minimizedSize;
  return 0;
}

// ほかの領域の最小寸法を保ち、表示範囲からあふれないようにするため。
function fitPreferred(area: AreaSize, space: number, maximum: number): number {
  return Math.min(area.preferred, Math.max(area.minimum, space), maximum);
}

export function editorAreaLayout(
  view: ViewConfig,
  preferences: LayoutPreferences,
  size: SceneSize,
  velocityLane: AreaDisplay,
): EditorAreaLayout {
  const minimums = layoutMinimums(view);
  const width = nonNegativeSize(size.width);
  const height = nonNegativeSize(size.height);
  const scrollbarSize = Math.min(view.scrollbarSizePx, width, height);
  const contentWidth = Math.max(0, width - scrollbarSize);
  const contentHeight = Math.max(0, height - scrollbarSize);
  const barRowHeight = Math.max(0, view.rulerBarRowHeightPx);
  const laneHeight = Math.max(0, view.rulerLaneHeightPx);
  const visibleLanes = visibleTimelineLanes(preferences);
  const rulerHeight = Math.min(
    barRowHeight + laneHeight * visibleLanes.length,
    contentHeight,
  );
  const displays = columnDisplays(preferences);
  const minimizedWidth = view.minimizedAreaSizePx;
  const tonnetz = areaSize(
    displays.tonnetz,
    minimums.tonnetzWidthPx,
    preferences.tonnetzWidthPx,
    Number.POSITIVE_INFINITY,
    minimizedWidth,
  );
  const keyboardMinimum = minimums.keyboardWidthPx;
  const keyboard = areaSize(
    displays.keyboard,
    keyboardMinimum,
    preferences.keyboardWidthPx,
    Math.max(keyboardMinimum, view.keyboardMaxWidthPx),
    minimizedWidth,
  );
  const rollMinimum = view.rollMinWidthPx;
  const tonnetzSpace = contentWidth - rollMinimum - keyboard.minimum;
  const tonnetzWidth = fitPreferred(
    tonnetz,
    tonnetzSpace,
    Math.max(contentWidth, displaySize(displays.tonnetz, 0, minimizedWidth)),
  );
  const keyboardSpace = contentWidth - rollMinimum - tonnetzWidth;
  const keyboardWidth = fitPreferred(
    keyboard,
    keyboardSpace,
    Math.max(
      contentWidth - tonnetzWidth,
      displaySize(displays.keyboard, 0, minimizedWidth),
    ),
  );
  const keyboardX = tonnetzWidth;
  const rollX = keyboardX + keyboardWidth;
  const rollWidth = Math.max(0, contentWidth - rollX);
  const availablePitchHeight = Math.max(0, contentHeight - rulerHeight);
  const velocity = areaSize(
    velocityLane,
    minimums.velocityLaneHeightPx,
    preferences.velocityLaneHeightPx,
    Number.POSITIVE_INFINITY,
    minimizedWidth,
  );
  const velocitySpace = availablePitchHeight - view.rollMinHeightPx;
  const velocityHeight = fitPreferred(
    velocity,
    velocitySpace,
    availablePitchHeight,
  );
  const pitchHeight = Math.max(0, availablePitchHeight - velocityHeight);
  const velocityY = rulerHeight + pitchHeight;
  const rect = (
    x: number,
    y: number,
    rectWidth: number,
    rectHeight: number,
  ): Rect => Object.freeze({ x, y, width: rectWidth, height: rectHeight });
  const rulerBarHeight = Math.min(barRowHeight, rulerHeight);
  let rulerLaneY = 0;
  let rulerLaneSpace = rulerHeight - rulerBarHeight;
  const rulerRows = Object.fromEntries(
    RULER_ROWS.map((row) => {
      const rowRect =
        row === 'bars'
          ? rect(rollX, rulerHeight - rulerBarHeight, rollWidth, rulerBarHeight)
          : rect(
              rollX,
              rulerLaneY,
              rollWidth,
              visibleLanes.includes(row)
                ? Math.min(laneHeight, rulerLaneSpace)
                : 0,
            );
      if (row !== 'bars') {
        rulerLaneY += rowRect.height;
        rulerLaneSpace -= rowRect.height;
      }
      return [row, rowRect];
    }),
  ) as Record<RulerRow, Rect>;
  return Object.freeze({
    tonnetz: rect(
      0,
      rulerHeight,
      displaySize(displays.tonnetz, tonnetzWidth),
      displaySize(displays.tonnetz, pitchHeight),
    ),
    keyboard: rect(
      keyboardX,
      rulerHeight,
      displaySize(displays.keyboard, keyboardWidth),
      displaySize(displays.keyboard, pitchHeight),
    ),
    roll: rect(rollX, rulerHeight, rollWidth, pitchHeight),
    velocity: rect(
      rollX,
      velocityY,
      rollWidth,
      displaySize(velocityLane, velocityHeight),
    ),
    ruler: rect(rollX, 0, rollWidth, rulerHeight),
    rulerRows: Object.freeze(rulerRows),
    timeScrollbar: rect(
      rollX,
      velocityY + velocityHeight,
      rollWidth,
      scrollbarSize,
    ),
    pitchScrollbar: rect(
      width - scrollbarSize,
      rulerHeight,
      scrollbarSize,
      pitchHeight,
    ),
    columnHeaders: Object.freeze({
      tonnetz: rect(0, rulerRows.bars.y, tonnetzWidth, rulerRows.bars.height),
      keyboard: rect(
        keyboardX,
        rulerRows.bars.y,
        keyboardWidth,
        rulerRows.bars.height,
      ),
    }),
    minimizedStrips: Object.freeze({
      tonnetz: rect(
        0,
        rulerHeight,
        displaySize(displays.tonnetz, 0, minimizedWidth),
        displaySize(displays.tonnetz, 0, pitchHeight),
      ),
      keyboard: rect(
        keyboardX,
        rulerHeight,
        displaySize(displays.keyboard, 0, minimizedWidth),
        displaySize(displays.keyboard, 0, pitchHeight),
      ),
      velocity: rect(
        rollX,
        velocityY,
        displaySize(velocityLane, 0, rollWidth),
        displaySize(velocityLane, 0, minimizedWidth),
      ),
    }),
    velocityMinimizeButton:
      velocityLane === 'shown'
        ? rect(
            rollX + rollWidth - minimizedWidth,
            velocityY,
            minimizedWidth,
            Math.min(minimizedWidth, velocityHeight),
          )
        : rect(rollX, velocityY, 0, 0),
  });
}

export function editorMinimumWidth(
  view: ViewConfig,
  preferences: LayoutPreferences,
): number {
  const minimums = layoutMinimums(view);
  const displays = columnDisplays(preferences);
  return (
    areaSize(
      displays.tonnetz,
      minimums.tonnetzWidthPx,
      preferences.tonnetzWidthPx,
      Number.POSITIVE_INFINITY,
      view.minimizedAreaSizePx,
    ).minimum +
    areaSize(
      displays.keyboard,
      minimums.keyboardWidthPx,
      preferences.keyboardWidthPx,
      Math.max(minimums.keyboardWidthPx, view.keyboardMaxWidthPx),
      view.minimizedAreaSizePx,
    ).minimum +
    view.rollMinWidthPx +
    view.scrollbarSizePx
  );
}

export function layoutResizeRange(
  view: ViewConfig,
  areas: Pick<EditorAreaLayout, 'roll'>,
  key: LayoutSizeKey,
  displaySize: number,
): LayoutResizeRange {
  const minimum = layoutMinimums(view)[key];
  const rollRemainder =
    key === 'velocityLaneHeightPx'
      ? Math.max(0, areas.roll.height - view.rollMinHeightPx)
      : Math.max(0, areas.roll.width - view.rollMinWidthPx);
  const upperLimit =
    key === 'keyboardWidthPx'
      ? view.keyboardMaxWidthPx
      : Number.POSITIVE_INFINITY;

  return Object.freeze({
    min: minimum,
    max: Math.max(minimum, Math.min(displaySize + rollRemainder, upperLimit)),
  });
}
