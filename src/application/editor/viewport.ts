import { err, makeTick, ok } from '../../core/model';
import type { Project, Result, Tick } from '../../core/model';
import type { ViewConfig } from '../config';
import type { EditorViewport } from './editor';

export type ViewportContext = Readonly<{
  project: Project;
  editHead: Tick;
  view: ViewConfig;
  size: Readonly<{ width: number; height: number }>;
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
  maxScrollTick: number;
}>;

function viewportError(message: string): ViewportError {
  return Object.freeze({ code: 'InvalidViewportInput', message });
}

function finite(value: number): boolean {
  return Number.isFinite(value);
}

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.max(minimum, Math.min(maximum, value));
}

function makeMetrics(
  viewport: EditorViewport,
  context: ViewportContext,
): Result<ViewportMetrics, ViewportError> {
  const { project, view, size } = context;
  const values = [
    project.ppq,
    size.width,
    size.height,
    view.tonnetzAreaWidthPx,
    view.keyboardAreaWidthPx,
    view.rulerHeightPx,
    view.minPixelsPerQuarter,
    view.maxPixelsPerQuarter,
    viewport.pixelsPerTick,
    viewport.pitchRowHeight,
  ];
  if (
    !values.every(finite) ||
    project.ppq <= 0 ||
    size.width < 0 ||
    size.height < 0 ||
    view.minPixelsPerQuarter <= 0 ||
    view.maxPixelsPerQuarter < view.minPixelsPerQuarter ||
    viewport.pitchRowHeight <= 0 ||
    viewport.pixelsPerTick <= 0
  ) {
    return err(viewportError('表示倍率または表示領域の設定が無効です。'));
  }

  const width = size.width;
  const height = size.height;
  const tonnetzWidth = Math.min(view.tonnetzAreaWidthPx, width);
  const keyboardWidth = Math.min(
    view.keyboardAreaWidthPx,
    Math.max(0, width - tonnetzWidth),
  );
  const rollX = tonnetzWidth + keyboardWidth;
  const rollWidth = Math.max(0, width - rollX);
  const rulerHeight = Math.min(view.rulerHeightPx, height);
  const pitchHeight = Math.max(0, height - rulerHeight);
  const minPixelsPerTick = view.minPixelsPerQuarter / project.ppq;
  const maxPixelsPerTick = view.maxPixelsPerQuarter / project.ppq;
  const pixelsPerTick = clamp(
    viewport.pixelsPerTick,
    minPixelsPerTick,
    maxPixelsPerTick,
  );
  const lastNoteEnd = project.notes.reduce(
    (latest, note) => Math.max(latest, note.start + note.duration),
    0,
  );
  const firstMeter = project.meterMap[0];
  if (firstMeter === undefined) {
    return err(viewportError('拍子設定を読み取れません。'));
  }
  const barTicks =
    (project.ppq * 4 * firstMeter.numerator) / firstMeter.denominator;
  const minimumScroll = barTicks * 8;
  const visibleTicks = rollWidth / pixelsPerTick;
  const contentEnd = Math.max(lastNoteEnd, context.editHead) + visibleTicks;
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
      maxScrollTick,
    }),
  );
}

function makeViewport(
  viewport: EditorViewport,
  scrollTick: number,
  pixelsPerTick: number,
  scrollY: number,
  tonnetzPanX = viewport.tonnetzPanX,
): Result<EditorViewport, ViewportError> {
  const tick = makeTick(Math.round(scrollTick));
  if (
    !tick.ok ||
    ![pixelsPerTick, scrollY, tonnetzPanX, viewport.pitchRowHeight].every(
      finite,
    ) ||
    pixelsPerTick <= 0 ||
    viewport.pitchRowHeight <= 0
  ) {
    return err(viewportError('表示位置が有効な範囲外です。'));
  }
  if (
    tick.value === viewport.scrollTick &&
    pixelsPerTick === viewport.pixelsPerTick &&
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
    ![viewport.scrollTick, viewport.scrollY, viewport.tonnetzPanX].every(finite)
  ) {
    return err(viewportError('表示位置が有限値ではありません。'));
  }
  const metrics = makeMetrics(viewport, context);
  if (!metrics.ok) return metrics;
  const maxScrollY = Math.max(
    0,
    128 * viewport.pitchRowHeight - metrics.value.pitchHeight,
  );
  return makeViewport(
    viewport,
    clamp(viewport.scrollTick, 0, metrics.value.maxScrollTick),
    clamp(
      viewport.pixelsPerTick,
      metrics.value.minPixelsPerTick,
      metrics.value.maxPixelsPerTick,
    ),
    clamp(viewport.scrollY, 0, maxScrollY),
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
  const maxScrollY = Math.max(
    0,
    128 * clamped.value.pitchRowHeight - metrics.value.pitchHeight,
  );
  return makeViewport(
    clamped.value,
    clamped.value.scrollTick,
    clamped.value.pixelsPerTick,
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
