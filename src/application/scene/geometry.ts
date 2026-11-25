import type { Project } from '../../core/model';
import { buildTonnetzTransform } from '../../core/geometry';
import type { Point, Rect, ResolvedTonnetzShape } from '../../core/geometry';
import type { PitchSystem } from '../../core/pitch';
import { editorAreaLayout, velocityLaneDisplay } from '../editor';
import type { EditorSession } from '../editor';
import type { AreaDisplay } from '../editor';
import type { LayoutPreferences, ViewConfig } from '../config';
import type {
  LayoutAnchor,
  SceneInput,
  SceneNoteEditing,
  ViewGeometry,
} from './types';

const ZERO_POINT = Object.freeze({ x: 0, y: 0 });
const ZERO_CONTENT_OFFSETS = Object.freeze({
  tonnetz: ZERO_POINT,
  keyboard: ZERO_POINT,
  roll: ZERO_POINT,
  ruler: ZERO_POINT,
  velocity: ZERO_POINT,
});

export function finitePositive(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export function finiteNonNegative(value: number): number {
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function intersecting(rect: Rect, bounds: Rect): boolean {
  return (
    rect.x < bounds.x + bounds.width &&
    rect.x + rect.width > bounds.x &&
    rect.y < bounds.y + bounds.height &&
    rect.y + rect.height > bounds.y
  );
}

export function intersectRect(rect: Rect, bounds: Rect): Rect | null {
  if (!intersecting(rect, bounds)) return null;
  const x = Math.max(rect.x, bounds.x);
  const y = Math.max(rect.y, bounds.y);
  return Object.freeze({
    x,
    y,
    width: Math.min(rect.x + rect.width, bounds.x + bounds.width) - x,
    height: Math.min(rect.y + rect.height, bounds.y + bounds.height) - y,
  });
}

export function contains(rect: Rect, point: Point): boolean {
  return (
    point.x >= rect.x &&
    point.x < rect.x + rect.width &&
    point.y >= rect.y &&
    point.y < rect.y + rect.height
  );
}

export type MakeViewGeometryInput = Readonly<{
  space: Project['space'];
  viewport: EditorSession['viewport'];
  velocityLane: AreaDisplay;
  view: ViewConfig;
  tonnetzShape: ResolvedTonnetzShape | null;
  noteEditing: SceneNoteEditing;
  size: Readonly<{ width: number; height: number }>;
  layoutPreferences: LayoutPreferences;
  pitchSystem: PitchSystem;
  layoutAnchor: LayoutAnchor | null;
}>;

export function makeViewGeometry(input: MakeViewGeometryInput): ViewGeometry {
  const {
    space,
    viewport,
    velocityLane,
    view,
    tonnetzShape,
    noteEditing,
    size,
    layoutPreferences,
    pitchSystem,
    layoutAnchor,
  } = input;
  const layout = editorAreaLayout(view, layoutPreferences, size, velocityLane);
  const anchorLayout =
    layoutAnchor === null
      ? layout
      : editorAreaLayout(
          view,
          layoutAnchor.layoutPreferences,
          layoutAnchor.size,
          velocityLane,
        );
  const contentOffsets =
    layoutAnchor === null
      ? ZERO_CONTENT_OFFSETS
      : Object.freeze({
          tonnetz: Object.freeze({
            x:
              layout.tonnetz.x +
              layout.tonnetz.width / 2 -
              (anchorLayout.tonnetz.x + anchorLayout.tonnetz.width / 2),
            y: 0,
          }),
          keyboard: Object.freeze({
            x: layout.keyboard.x - anchorLayout.keyboard.x,
            y: 0,
          }),
          roll: Object.freeze({ x: layout.roll.x - anchorLayout.roll.x, y: 0 }),
          ruler: Object.freeze({
            x: layout.roll.x - anchorLayout.roll.x,
            y: 0,
          }),
          velocity: Object.freeze({
            x: layout.roll.x - anchorLayout.roll.x,
            y:
              velocityLane === 'shown'
                ? layout.velocity.y - anchorLayout.velocity.y
                : 0,
          }),
        });
  const contentLayout = makeContentLayout(layout, contentOffsets);
  // ノート本体のベロシティドラッグをレーン表示状態によらず同じ換算にする。
  const valueLayout =
    velocityLane === 'shown'
      ? layout
      : editorAreaLayout(view, layoutPreferences, size, 'shown');
  const velocityValueArea = makeVelocityValueArea(
    valueLayout.velocity,
    view.velocityLaneTopMarginPx,
  );
  const geometry = geometryForLayout({
    space,
    viewport,
    view,
    tonnetzShape,
    noteEditing,
    layout,
    velocityValueArea,
    pitchSystem,
  });
  return Object.freeze({ ...geometry, contentLayout, contentOffsets });
}

export type DrawingGeometryInput = Readonly<{
  space: Project['space'];
  viewport: EditorSession['viewport'];
  view: ViewConfig;
  tonnetzShape: ResolvedTonnetzShape | null;
  noteEditing: SceneNoteEditing;
  pitchSystem: PitchSystem;
  layout: ViewGeometry['contentLayout'];
  contentOffsets: ViewGeometry['contentOffsets'];
  velocityValueArea: Rect;
}>;

export function drawingGeometry(input: DrawingGeometryInput): ViewGeometry {
  const content = geometryForLayout({
    space: input.space,
    viewport: input.viewport,
    view: input.view,
    tonnetzShape: input.tonnetzShape,
    noteEditing: input.noteEditing,
    layout: input.layout,
    velocityValueArea: toDrawingRect(
      input.velocityValueArea,
      input.contentOffsets.velocity,
    ),
    pitchSystem: input.pitchSystem,
  });
  return Object.freeze({
    ...content,
    contentLayout: input.layout,
    contentOffsets: input.contentOffsets,
  });
}

type GeometryForLayoutInput = Readonly<{
  space: Project['space'];
  viewport: EditorSession['viewport'];
  view: ViewConfig;
  tonnetzShape: ResolvedTonnetzShape | null;
  noteEditing: SceneNoteEditing;
  layout: ViewGeometry['layout'];
  velocityValueArea: Rect;
  pitchSystem: PitchSystem;
}>;

function geometryForLayout(input: GeometryForLayoutInput): ViewGeometry {
  const {
    space,
    viewport,
    view,
    tonnetzShape,
    noteEditing,
    layout,
    velocityValueArea,
    pitchSystem,
  } = input;
  const rulerHeight = layout.roll.y;
  const rollX = layout.roll.x;

  const rowHeight = finitePositive(viewport.pitchRowHeight, 1);
  const referenceHz = finitePositive(
    pitchSystem.originHz,
    space.tuning.originHz,
  );
  const scrollY = Number.isFinite(viewport.scrollY) ? viewport.scrollY : 0;
  const pixelsPerOctave =
    pitchSystem.log2HzPerStep === null
      ? 1
      : finitePositive(rowHeight / pitchSystem.log2HzPerStep, 1);
  const pitchAxis = Object.freeze({
    referenceHz,
    referenceY:
      rulerHeight +
      (pitchSystem.editableStepRange?.max ?? 0) * rowHeight -
      scrollY,
    pixelsPerOctave,
  });
  const pixelsPerTick = finitePositive(viewport.pixelsPerTick, 1);
  const timeAxis = Object.freeze({
    originTick: viewport.scrollTick,
    originX: rollX,
    pixelsPerTick,
  });

  const tonnetzScale = rowHeight * view.tonnetzHorizontalRatio;
  const transform =
    tonnetzShape === null
      ? null
      : buildTonnetzTransform(
          space,
          {
            horizontalForm: tonnetzShape.horizontalForm,
            horizontalScale: tonnetzScale,
            originX:
              layout.tonnetz.x +
              layout.tonnetz.width / 2 +
              (Number.isFinite(viewport.tonnetzPanX)
                ? viewport.tonnetzPanX
                : 0),
            deformation: tonnetzShape.deformation,
          },
          pitchAxis,
        );

  return Object.freeze({
    layout,
    contentLayout: layout,
    contentOffsets: ZERO_CONTENT_OFFSETS,
    pitchAxis,
    timeAxis,
    tonnetz: transform?.ok ? transform.value : null,
    noteEdgeHandlePx: finiteNonNegative(noteEditing.noteEdgeHandlePx),
    resizeLeftEnabled: noteEditing.resizeLeftEnabled,
    velocityTipHandlePx: finiteNonNegative(view.velocityTipHandlePx),
    loopEdgeHitPx: finiteNonNegative(view.loopEdgeHitPx),
    velocityValueArea,
  });
}

function makeContentLayout(
  layout: ViewGeometry['layout'],
  offsets: ViewGeometry['contentOffsets'],
): ViewGeometry['layout'] {
  if (
    offsets.tonnetz.x === 0 &&
    offsets.tonnetz.y === 0 &&
    offsets.keyboard.x === 0 &&
    offsets.keyboard.y === 0 &&
    offsets.roll.x === 0 &&
    offsets.roll.y === 0 &&
    offsets.ruler.x === 0 &&
    offsets.ruler.y === 0 &&
    offsets.velocity.x === 0 &&
    offsets.velocity.y === 0
  )
    return layout;
  const rulerRows =
    offsets.ruler.x === 0 && offsets.ruler.y === 0
      ? layout.rulerRows
      : Object.freeze(
          Object.fromEntries(
            Object.entries(layout.rulerRows).map(([row, rect]) => [
              row,
              toDrawingRect(rect, offsets.ruler),
            ]),
          ) as ViewGeometry['layout']['rulerRows'],
        );
  return Object.freeze({
    ...layout,
    tonnetz: toDrawingRect(layout.tonnetz, offsets.tonnetz),
    keyboard: toDrawingRect(layout.keyboard, offsets.keyboard),
    roll: toDrawingRect(layout.roll, offsets.roll),
    ruler: toDrawingRect(layout.ruler, offsets.ruler),
    rulerRows,
    velocity: toDrawingRect(layout.velocity, offsets.velocity),
  });
}

function toDrawingRect(rect: Rect, offset: Point): Rect {
  if (offset.x === 0 && offset.y === 0) return rect;
  return Object.freeze({
    x: rect.x - offset.x,
    y: rect.y - offset.y,
    width: rect.width,
    height: rect.height,
  });
}

function makeVelocityValueArea(area: Rect, topMarginPx: number): Rect {
  const topMargin = Math.min(topMarginPx, area.height);
  return Object.freeze({
    x: area.x,
    y: area.y + topMargin,
    width: area.width,
    height: area.height - topMargin,
  });
}

export function buildViewGeometry(
  input: Pick<
    SceneInput,
    | 'project'
    | 'session'
    | 'view'
    | 'tonnetzShape'
    | 'noteEditing'
    | 'size'
    | 'layoutPreferences'
    | 'pitchSystem'
  >,
): ViewGeometry {
  const { project, session } = input;
  return makeViewGeometry({
    space: project.space,
    viewport: session.viewport,
    velocityLane: velocityLaneDisplay(session),
    view: input.view,
    tonnetzShape: input.tonnetzShape,
    noteEditing: input.noteEditing,
    size: input.size,
    layoutPreferences: input.layoutPreferences,
    pitchSystem: input.pitchSystem,
    layoutAnchor: null,
  });
}
