import { err, makeTick, ok } from '../../core/model';
import type { Project, Result, Tick } from '../../core/model';
import { lastNoteEnd, meterAt, meterLengths } from '../../core/timeline';
import type { TimelineDefaults } from '../../core/timeline';
import type { PitchSystem } from '../../core/pitch';
import type { LayoutPreferences, ViewConfig } from '../config';
import type { AreaDisplay } from './layout';
import type { EditorViewport, SceneSize } from './editor';
import { editorAreaLayout } from './layout';

export type ScrollExtent = Readonly<{
  position: number;
  visible: number;
  total: number;
}>;

export type ViewportContext = Readonly<{
  project: Project;
  timelineDefaults: TimelineDefaults;
  editHead: Tick;
  view: ViewConfig;
  layoutPreferences: LayoutPreferences;
  size: SceneSize;
  velocityLane: AreaDisplay;
  pitchSystem: PitchSystem;
}>;

export type ViewportError = Readonly<{
  code: 'InvalidViewportInput';
  message: string;
}>;

type ViewportMetrics = Readonly<{
  minPixelsPerTick: number;
  maxPixelsPerTick: number;
  rollX: number;
  rollWidth: number;
  pitchHeight: number;
  rulerY: number;
  minPitchRowHeight: number;
  maxPitchRowHeight: number;
  maxScrollTick: number;
  editableStepRange: Readonly<{ min: number; max: number }>;
  stepsPerPeriod: number;
}>;

function viewportError(message: string): ViewportError {
  return Object.freeze({ code: 'InvalidViewportInput', message });
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function isAreaDisplay(value: unknown): value is AreaDisplay {
  return value === 'shown' || value === 'minimized' || value === 'hidden';
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function maxPitchScroll(
  rowHeight: number,
  pitchHeight: number,
  editableStepRange: Readonly<{ min: number; max: number }>,
): number {
  return Math.max(
    0,
    (editableStepRange.max - editableStepRange.min + 1) * rowHeight -
      pitchHeight,
  );
}

function makeMetrics(
  viewport: EditorViewport,
  context: ViewportContext,
): Result<ViewportMetrics, ViewportError> {
  const { project, view, size } = context;
  const editableStepRange = context.pitchSystem.editableStepRange;
  const stepsPerPeriod = context.pitchSystem.stepsPerPeriod;
  if (
    editableStepRange === null ||
    stepsPerPeriod === null ||
    context.pitchSystem.log2HzPerStep === null ||
    !Number.isSafeInteger(editableStepRange.min) ||
    !Number.isSafeInteger(editableStepRange.max) ||
    editableStepRange.min > editableStepRange.max ||
    !Number.isSafeInteger(stepsPerPeriod) ||
    stepsPerPeriod <= 0 ||
    !finite(context.pitchSystem.log2HzPerStep) ||
    context.pitchSystem.log2HzPerStep <= 0
  ) {
    return err(viewportError('この音律では音高の表示範囲を計算できません。'));
  }
  const values = [
    project.ppq,
    size.width,
    size.height,
    view.rulerBarRowHeightPx,
    view.rulerLaneHeightPx,
    view.scrollbarSizePx,
    view.minPitchRowHeightPx,
    view.maxPitchRowHeightPx,
    view.minPixelsPerQuarter,
    view.maxPixelsPerQuarter,
    viewport.pixelsPerTick,
    viewport.pitchRowHeight,
  ];
  if (
    !values.every(finite) ||
    !isAreaDisplay(context.velocityLane) ||
    project.ppq <= 0 ||
    size.width < 0 ||
    size.height < 0 ||
    view.minPixelsPerQuarter <= 0 ||
    view.maxPixelsPerQuarter < view.minPixelsPerQuarter ||
    view.scrollbarSizePx < 0 ||
    view.rulerBarRowHeightPx < 0 ||
    view.rulerLaneHeightPx < 0 ||
    view.minPitchRowHeightPx <= 0 ||
    view.maxPitchRowHeightPx < view.minPitchRowHeightPx ||
    viewport.pitchRowHeight <= 0 ||
    viewport.pixelsPerTick <= 0
  ) {
    return err(viewportError('表示倍率または表示領域の設定が無効です。'));
  }

  const layout = editorAreaLayout(
    view,
    context.layoutPreferences,
    size,
    context.velocityLane,
  );
  const rollX = layout.roll.x;
  const rollWidth = layout.roll.width;
  const pitchHeight = layout.roll.height;
  const rulerY = layout.roll.y;
  const minPixelsPerTick = view.minPixelsPerQuarter / project.ppq;
  const maxPixelsPerTick = view.maxPixelsPerQuarter / project.ppq;
  const pixelsPerTick = clamp(
    viewport.pixelsPerTick,
    minPixelsPerTick,
    maxPixelsPerTick,
  );
  const songEnd = lastNoteEnd(project);
  const firstMeter = meterAt(project, 0, context.timelineDefaults);
  const { barTicks } = meterLengths(project.ppq, firstMeter);
  const minimumScroll = barTicks * 8;
  const visibleTicks = rollWidth / pixelsPerTick;
  const contentEnd = Math.max(songEnd, context.editHead) + visibleTicks;
  const maxScrollTick = Math.min(
    Number.MAX_SAFE_INTEGER,
    Math.max(minimumScroll, Math.ceil(contentEnd)),
  );
  if (![barTicks, minimumScroll, visibleTicks, maxScrollTick].every(finite)) {
    return err(viewportError('表示範囲を計算できません。'));
  }

  return ok(
    Object.freeze({
      minPixelsPerTick,
      maxPixelsPerTick,
      rollX,
      rollWidth,
      pitchHeight,
      rulerY,
      minPitchRowHeight: view.minPitchRowHeightPx,
      maxPitchRowHeight: view.maxPitchRowHeightPx,
      maxScrollTick,
      editableStepRange,
      stepsPerPeriod,
    }),
  );
}

function makeViewport(
  viewport: EditorViewport,
  scrollTick: number,
  pixelsPerTick: number,
  pitchRowHeight: number,
  scrollY: number,
  tonnetzPanX = viewport.tonnetzPanX,
): Result<EditorViewport, ViewportError> {
  const tick = makeTick(Math.round(scrollTick));
  if (
    !tick.ok ||
    ![pixelsPerTick, pitchRowHeight, scrollY, tonnetzPanX].every(finite) ||
    pixelsPerTick <= 0 ||
    pitchRowHeight <= 0
  ) {
    return err(viewportError('表示位置が有効な範囲外です。'));
  }
  if (
    tick.value === viewport.scrollTick &&
    pixelsPerTick === viewport.pixelsPerTick &&
    pitchRowHeight === viewport.pitchRowHeight &&
    scrollY === viewport.scrollY &&
    tonnetzPanX === viewport.tonnetzPanX
  ) {
    return ok(viewport);
  }
  return ok(
    Object.freeze({
      ...viewport,
      scrollTick: tick.value,
      pixelsPerTick,
      pitchRowHeight,
      scrollY,
      tonnetzPanX,
    }),
  );
}

export function clampViewport(
  viewport: EditorViewport,
  context: ViewportContext,
): Result<EditorViewport, ViewportError> {
  if (
    ![
      viewport.scrollTick,
      viewport.pixelsPerTick,
      viewport.pitchRowHeight,
      viewport.scrollY,
      viewport.tonnetzPanX,
    ].every(finite)
  ) {
    return err(viewportError('表示位置が有限値ではありません。'));
  }
  const metrics = makeMetrics(viewport, context);
  if (!metrics.ok) return metrics;
  const pitchRowHeight = clamp(
    viewport.pitchRowHeight,
    metrics.value.minPitchRowHeight,
    metrics.value.maxPitchRowHeight,
  );
  const maxScrollY = maxPitchScroll(
    pitchRowHeight,
    metrics.value.pitchHeight,
    metrics.value.editableStepRange,
  );
  return makeViewport(
    viewport,
    clamp(viewport.scrollTick, 0, metrics.value.maxScrollTick),
    clamp(
      viewport.pixelsPerTick,
      metrics.value.minPixelsPerTick,
      metrics.value.maxPixelsPerTick,
    ),
    pitchRowHeight,
    clamp(viewport.scrollY, 0, maxScrollY),
  );
}

export function pitchScrollForCenter(
  centerStep: number,
  editableStepRange: Readonly<{ min: number; max: number }>,
  rowHeight: number,
  pitchHeight: number,
): number {
  return clamp(
    (editableStepRange.max - centerStep) * rowHeight - pitchHeight / 2,
    0,
    maxPitchScroll(rowHeight, pitchHeight, editableStepRange),
  );
}

export function fitViewportToSong(
  viewport: EditorViewport,
  context: ViewportContext,
  pitchRange: Readonly<{ min: number; max: number }> | null,
): Result<EditorViewport, ViewportError> {
  const metrics = makeMetrics(viewport, context);
  if (!metrics.ok) return metrics;
  const { editableStepRange, stepsPerPeriod } = metrics.value;
  if (
    pitchRange !== null &&
    (!finite(pitchRange.min) ||
      !finite(pitchRange.max) ||
      !Number.isSafeInteger(pitchRange.min) ||
      !Number.isSafeInteger(pitchRange.max) ||
      pitchRange.min < editableStepRange.min ||
      pitchRange.max > editableStepRange.max ||
      pitchRange.min > pitchRange.max)
  ) {
    return err(viewportError('音高の表示範囲が無効です。'));
  }
  const { project, view } = context;
  const firstMeter = meterAt(project, 0, context.timelineDefaults);
  const { barTicks } = meterLengths(project.ppq, firstMeter);
  const duration = lastNoteEnd(project) || barTicks * 8;
  const pixelsPerTick = Math.max(
    view.minPixelsPerQuarter / project.ppq,
    metrics.value.rollWidth / duration,
  );
  let pitchRowHeight = clamp(
    viewport.pitchRowHeight,
    metrics.value.minPitchRowHeight,
    metrics.value.maxPitchRowHeight,
  );
  let scrollY = viewport.scrollY;
  if (pitchRange !== null) {
    const minimumPitch = Math.max(
      editableStepRange.min,
      pitchRange.min - stepsPerPeriod,
    );
    const maximumPitch = Math.min(
      editableStepRange.max,
      pitchRange.max + stepsPerPeriod,
    );
    const rows = maximumPitch - minimumPitch + 1;
    pitchRowHeight = clamp(
      metrics.value.pitchHeight / rows,
      metrics.value.minPitchRowHeight,
      metrics.value.maxPitchRowHeight,
    );
    scrollY = pitchScrollForCenter(
      (pitchRange.min + pitchRange.max) / 2,
      editableStepRange,
      pitchRowHeight,
      metrics.value.pitchHeight,
    );
  }
  return clampViewport(
    {
      ...viewport,
      scrollTick: 0 as Tick,
      pixelsPerTick,
      pitchRowHeight,
      scrollY,
    },
    context,
  );
}

export function zoomTime(
  viewport: EditorViewport,
  context: ViewportContext,
  factor: number,
  anchorX: number,
): Result<EditorViewport, ViewportError> {
  if (!finite(factor) || factor <= 0 || !finite(anchorX)) {
    return err(viewportError('時間ズームの倍率または基準位置が無効です。'));
  }
  const clamped = clampViewport(viewport, context);
  if (!clamped.ok) return clamped;
  const metrics = makeMetrics(clamped.value, context);
  if (!metrics.ok) return metrics;

  const current = clamped.value;
  const offsetX = anchorX - metrics.value.rollX;
  const anchorTick = current.scrollTick + offsetX / current.pixelsPerTick;
  const pixelsPerTick = clamp(
    current.pixelsPerTick * factor,
    metrics.value.minPixelsPerTick,
    metrics.value.maxPixelsPerTick,
  );
  const scrollTick = anchorTick - offsetX / pixelsPerTick;
  return clampViewport(
    {
      ...current,
      pixelsPerTick,
      scrollTick: Math.round(scrollTick) as Tick,
    },
    context,
  );
}

export function zoomPitch(
  viewport: EditorViewport,
  context: ViewportContext,
  factor: number,
  anchorY: number,
): Result<EditorViewport, ViewportError> {
  if (!finite(factor) || factor <= 0 || !finite(anchorY)) {
    return err(viewportError('音高ズームの倍率または基準位置が無効です。'));
  }
  const clamped = clampViewport(viewport, context);
  if (!clamped.ok) return clamped;
  const metrics = makeMetrics(clamped.value, context);
  if (!metrics.ok) return metrics;

  const current = clamped.value;
  const anchorRow =
    (anchorY - metrics.value.rulerY + current.scrollY) / current.pitchRowHeight;
  const pitchRowHeight = clamp(
    current.pitchRowHeight * factor,
    metrics.value.minPitchRowHeight,
    metrics.value.maxPitchRowHeight,
  );
  const scrollY = anchorRow * pitchRowHeight - (anchorY - metrics.value.rulerY);
  return clampViewport({ ...current, pitchRowHeight, scrollY }, context);
}

export function scrollPitch(
  viewport: EditorViewport,
  context: ViewportContext,
  deltaY: number,
): Result<EditorViewport, ViewportError> {
  if (!finite(deltaY)) return err(viewportError('縦スクロール量が無効です。'));
  const clamped = clampViewport(viewport, context);
  if (!clamped.ok) return clamped;
  const metrics = makeMetrics(clamped.value, context);
  if (!metrics.ok) return metrics;
  const maxScrollY = maxPitchScroll(
    clamped.value.pitchRowHeight,
    metrics.value.pitchHeight,
    metrics.value.editableStepRange,
  );
  return makeViewport(
    clamped.value,
    clamped.value.scrollTick,
    clamped.value.pixelsPerTick,
    clamped.value.pitchRowHeight,
    clamp(clamped.value.scrollY + deltaY, 0, maxScrollY),
  );
}

export function scrollTime(
  viewport: EditorViewport,
  context: ViewportContext,
  deltaX: number,
): Result<EditorViewport, ViewportError> {
  if (!finite(deltaX))
    return err(viewportError('時間スクロール量が無効です。'));
  const clamped = clampViewport(viewport, context);
  if (!clamped.ok) return clamped;
  const scrollTick = Math.round(
    clamped.value.scrollTick + deltaX / clamped.value.pixelsPerTick,
  );
  return clampViewport(
    { ...clamped.value, scrollTick: scrollTick as Tick },
    context,
  );
}

export function scrollExtents(
  viewport: EditorViewport,
  context: ViewportContext,
): Result<
  Readonly<{ time: ScrollExtent; pitch: ScrollExtent }>,
  ViewportError
> {
  const clamped = clampViewport(viewport, context);
  if (!clamped.ok) return clamped;
  const metrics = makeMetrics(clamped.value, context);
  if (!metrics.ok) return metrics;
  return scrollExtentsFor(clamped.value, metrics.value);
}

function scrollExtentsFor(
  viewport: EditorViewport,
  metrics: ViewportMetrics,
): Result<
  Readonly<{ time: ScrollExtent; pitch: ScrollExtent }>,
  ViewportError
> {
  const visibleTicks = metrics.rollWidth / viewport.pixelsPerTick;
  const timeTotal = metrics.maxScrollTick + visibleTicks;
  const pitchTotal =
    (metrics.editableStepRange.max - metrics.editableStepRange.min + 1) *
    viewport.pitchRowHeight;
  if (![visibleTicks, timeTotal, pitchTotal].every(finite)) {
    return err(viewportError('スクロール範囲を計算できません。'));
  }
  return ok(
    Object.freeze({
      time: Object.freeze({
        position: viewport.scrollTick,
        visible: visibleTicks,
        total: timeTotal,
      }),
      pitch: Object.freeze({
        position: viewport.scrollY,
        visible: metrics.pitchHeight,
        total: pitchTotal,
      }),
    }),
  );
}

export function scrollToRatio(
  viewport: EditorViewport,
  context: ViewportContext,
  axis: 'time' | 'pitch',
  ratio: number,
): Result<EditorViewport, ViewportError> {
  if (!finite(ratio)) return err(viewportError('スクロール位置が無効です。'));
  const clamped = clampViewport(viewport, context);
  if (!clamped.ok) return clamped;
  const metrics = makeMetrics(clamped.value, context);
  if (!metrics.ok) return metrics;
  const extents = scrollExtentsFor(clamped.value, metrics.value);
  if (!extents.ok) return extents;
  const extent = extents.value[axis];
  const maximum = Math.max(0, extent.total - extent.visible);
  const position =
    clamp(ratio, 0, extent.total <= 0 ? 0 : maximum / extent.total) *
    extent.total;
  if (axis === 'time') {
    return clampViewport(
      { ...clamped.value, scrollTick: Math.round(position) as Tick },
      context,
    );
  }
  return clampViewport({ ...clamped.value, scrollY: position }, context);
}

export function panTonnetz(
  viewport: EditorViewport,
  deltaX: number,
): Result<EditorViewport, ViewportError> {
  if (!finite(deltaX) || !finite(viewport.tonnetzPanX + deltaX)) {
    return err(viewportError('トネッツの横パン量が無効です。'));
  }
  return makeViewport(
    viewport,
    viewport.scrollTick,
    viewport.pixelsPerTick,
    viewport.pitchRowHeight,
    viewport.scrollY,
    viewport.tonnetzPanX + deltaX,
  );
}

export function pageViewportToHead(
  viewport: EditorViewport,
  context: ViewportContext,
  playHead: Tick,
): Result<EditorViewport, ViewportError> {
  const clamped = clampViewport(viewport, context);
  if (!clamped.ok) return clamped;
  const metrics = makeMetrics(clamped.value, context);
  if (!metrics.ok) return metrics;
  const current = clamped.value;
  const visibleTicks = metrics.value.rollWidth / current.pixelsPerTick;
  if (
    metrics.value.rollWidth <= 0 ||
    (playHead >= current.scrollTick &&
      playHead <= current.scrollTick + visibleTicks)
  ) {
    return ok(current);
  }
  const ratio = context.view.playHeadPageRatio;
  if (!finite(ratio) || ratio < 0 || ratio > 1) {
    return err(viewportError('再生ヘッドのページ位置が無効です。'));
  }
  return clampViewport(
    {
      ...current,
      scrollTick: Math.round(playHead - visibleTicks * ratio) as Tick,
    },
    context,
  );
}
