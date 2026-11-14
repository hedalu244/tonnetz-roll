import type { Rect } from '../../core/geometry';
import type { LayoutPreferences, ViewConfig } from '../config';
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

function positive(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function nonNegative(value: number): number {
  return Number.isFinite(value) && value >= 0 ? value : 0;
}

export function editorAreaLayout(
  view: ViewConfig,
  layout: LayoutPreferences,
  size: SceneSize,
  velocityLaneVisible: boolean,
): EditorAreaLayout {
  const width = nonNegative(size.width);
  const height = nonNegative(size.height);
  const scrollbarSize = Math.min(
    nonNegative(view.scrollbarSizePx),
    width,
    height,
  );
  const contentWidth = Math.max(0, width - scrollbarSize);
  const contentHeight = Math.max(0, height - scrollbarSize);
  const rulerHeight = Math.min(positive(view.rulerHeightPx), contentHeight);
  const tonnetzMin = layout.tonnetzVisible
    ? positive(view.tonnetzMinWidthPx)
    : 0;
  const keyboardMin = layout.keyboardVisible
    ? positive(view.keyboardMinWidthPx)
    : 0;
  const keyboardMax = Math.max(keyboardMin, positive(view.keyboardMaxWidthPx));
  const tonnetzPreferred = layout.tonnetzVisible
    ? Math.max(positive(layout.tonnetzWidthPx), tonnetzMin)
    : 0;
  const keyboardPreferred = layout.keyboardVisible
    ? Math.min(
        Math.max(positive(layout.keyboardWidthPx), keyboardMin),
        keyboardMax,
      )
    : 0;
  const rollMinimum = positive(view.rollMinWidthPx);
  let tonnetzWidth = Math.min(
    tonnetzPreferred,
    Math.max(tonnetzMin, contentWidth - rollMinimum - keyboardMin),
  );
  let keyboardWidth = Math.min(
    keyboardPreferred,
    Math.max(keyboardMin, contentWidth - rollMinimum - tonnetzWidth),
  );
  tonnetzWidth = Math.min(tonnetzWidth, contentWidth);
  keyboardWidth = Math.min(keyboardWidth, contentWidth - tonnetzWidth);
  const keyboardX = tonnetzWidth;
  const rollX = keyboardX + keyboardWidth;
  const rollWidth = Math.max(0, contentWidth - rollX);
  const availablePitchHeight = Math.max(0, contentHeight - rulerHeight);
  const velocityMin = velocityLaneVisible
    ? positive(view.velocityLaneMinHeightPx)
    : 0;
  const velocityPreferred = velocityLaneVisible
    ? Math.max(positive(layout.velocityLaneHeightPx), velocityMin)
    : 0;
  const velocityHeight = Math.min(
    velocityPreferred,
    Math.max(
      velocityMin,
      availablePitchHeight - positive(view.rollMinHeightPx),
    ),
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
  layout: LayoutPreferences,
): number {
  const tonnetzMin = layout.tonnetzVisible
    ? positive(view.tonnetzMinWidthPx)
    : 0;
  const keyboardMin = layout.keyboardVisible
    ? positive(view.keyboardMinWidthPx)
    : 0;
  return (
    tonnetzMin +
    keyboardMin +
    positive(view.rollMinWidthPx) +
    nonNegative(view.scrollbarSizePx)
  );
}
