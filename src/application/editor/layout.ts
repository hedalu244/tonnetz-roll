import type { Rect } from '../../core/geometry';
import type { LayoutPreferences, LayoutSizeKey, ViewConfig } from '../config';
import type { SceneSize } from './editor';

export type EditorAreaLayout = Readonly<{
  tonnetz: Rect;
  keyboard: Rect;
  roll: Rect;
  velocity: Rect;
  ruler: Rect;
  timeScrollbar: Rect;
  pitchScrollbar: Rect;
}>;

type VisibleAreaSize = Readonly<{ minimum: number; preferred: number }>;

export type LayoutResizeRange = Readonly<{ min: number; max: number }>;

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

function visibleMinimum(visible: boolean, minimum: number): number {
  return visible ? minimum : 0;
}

function visibleAreaSize(
  visible: boolean,
  minimum: number,
  preferred: number,
  maximum = Number.POSITIVE_INFINITY,
): VisibleAreaSize {
  return {
    minimum: visibleMinimum(visible, minimum),
    preferred: visible ? Math.min(Math.max(preferred, minimum), maximum) : 0,
  };
}

// ほかの領域の最小寸法を保ち、表示範囲からあふれないようにするため。
function fitPreferred(
  area: VisibleAreaSize,
  space: number,
  maximum: number,
): number {
  return Math.min(area.preferred, Math.max(area.minimum, space), maximum);
}

export function editorAreaLayout(
  view: ViewConfig,
  preferences: LayoutPreferences,
  size: SceneSize,
  velocityLaneVisible: boolean,
): EditorAreaLayout {
  const minimums = layoutMinimums(view);
  const width = nonNegativeSize(size.width);
  const height = nonNegativeSize(size.height);
  const scrollbarSize = Math.min(view.scrollbarSizePx, width, height);
  const contentWidth = Math.max(0, width - scrollbarSize);
  const contentHeight = Math.max(0, height - scrollbarSize);
  const rulerHeight = Math.min(view.rulerHeightPx, contentHeight);
  const tonnetz = visibleAreaSize(
    preferences.tonnetzVisible,
    minimums.tonnetzWidthPx,
    preferences.tonnetzWidthPx,
  );
  const keyboardMinimum = minimums.keyboardWidthPx;
  const keyboard = visibleAreaSize(
    preferences.keyboardVisible,
    keyboardMinimum,
    preferences.keyboardWidthPx,
    Math.max(keyboardMinimum, view.keyboardMaxWidthPx),
  );
  const rollMinimum = view.rollMinWidthPx;
  const tonnetzSpace = contentWidth - rollMinimum - keyboard.minimum;
  const tonnetzWidth = fitPreferred(tonnetz, tonnetzSpace, contentWidth);
  const keyboardSpace = contentWidth - rollMinimum - tonnetzWidth;
  const keyboardWidth = fitPreferred(
    keyboard,
    keyboardSpace,
    contentWidth - tonnetzWidth,
  );
  const keyboardX = tonnetzWidth;
  const rollX = keyboardX + keyboardWidth;
  const rollWidth = Math.max(0, contentWidth - rollX);
  const availablePitchHeight = Math.max(0, contentHeight - rulerHeight);
  const velocity = visibleAreaSize(
    velocityLaneVisible,
    minimums.velocityLaneHeightPx,
    preferences.velocityLaneHeightPx,
  );
  const velocitySpace = availablePitchHeight - view.rollMinHeightPx;
  const velocityHeight = fitPreferred(
    velocity,
    velocitySpace,
    availablePitchHeight,
  );
  const pitchHeight = Math.max(0, availablePitchHeight - velocityHeight);
  const rect = (
    x: number,
    y: number,
    rectWidth: number,
    rectHeight: number,
  ): Rect => Object.freeze({ x, y, width: rectWidth, height: rectHeight });

  return Object.freeze({
    tonnetz: rect(0, rulerHeight, tonnetzWidth, pitchHeight),
    keyboard: rect(keyboardX, rulerHeight, keyboardWidth, pitchHeight),
    roll: rect(rollX, rulerHeight, rollWidth, pitchHeight),
    velocity: rect(rollX, rulerHeight + pitchHeight, rollWidth, velocityHeight),
    ruler: rect(rollX, 0, rollWidth, rulerHeight),
    timeScrollbar: rect(
      rollX,
      rulerHeight + pitchHeight + velocityHeight,
      rollWidth,
      scrollbarSize,
    ),
    pitchScrollbar: rect(
      width - scrollbarSize,
      rulerHeight,
      scrollbarSize,
      pitchHeight,
    ),
  });
}

export function editorMinimumWidth(
  view: ViewConfig,
  preferences: LayoutPreferences,
): number {
  const minimums = layoutMinimums(view);
  return (
    visibleMinimum(preferences.tonnetzVisible, minimums.tonnetzWidthPx) +
    visibleMinimum(preferences.keyboardVisible, minimums.keyboardWidthPx) +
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
