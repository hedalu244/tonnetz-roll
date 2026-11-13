import type { Project, Tick } from '../../core/model';
import type { TimelineDefaults } from '../../core/timeline';
import { longestBarTicks, timeGridLines } from '../../core/timeline';
import { tickToX } from '../../core/geometry';
import type { Rect } from '../../core/geometry';
import type { EditorSession } from '../editor';
import type { ViewConfig } from '../config';
import type { RulerBar, RulerMark, ViewGeometry } from './types';
import { finiteNonNegative } from './geometry';
import { formatBpm, scaleShortName } from './labels';

export function buildRulerBars(
  project: Project,
  view: ViewConfig,
  geometry: ViewGeometry,
  defaults: TimelineDefaults,
  meterMap: Project['meterMap'],
): readonly RulerBar[] {
  const area = geometry.layout.ruler;
  if (area.width <= 0) return [];
  const fromTick = Math.max(0, geometry.timeAxis.originTick);
  const toTick = fromTick + area.width / geometry.timeAxis.pixelsPerTick;
  const largestBar = longestBarTicks(project.ppq, meterMap);
  const lines = timeGridLines(
    project,
    Math.max(0, fromTick - largestBar),
    toTick,
    defaults,
  ).filter(({ kind, tick }) => {
    const x = tickToX(geometry.timeAxis, tick as Tick);
    return kind === 'bar' && x >= area.x && x < area.x + area.width;
  });
  const minimumSpacing = finiteNonNegative(view.minBarLabelSpacingPx);
  let lastLabelX = Number.NEGATIVE_INFINITY;
  return Object.freeze(
    lines.map(({ tick, bar }) => {
      const x = tickToX(geometry.timeAxis, tick as Tick);
      const label = x - lastLabelX >= minimumSpacing ? String(bar) : null;
      if (label !== null) lastLabelX = x;
      return Object.freeze({ tick, x, bar, label });
    }),
  );
}

export function buildRulerMarks(
  project: Project,
  geometry: ViewGeometry,
): readonly RulerMark[] {
  const area = geometry.layout.ruler;
  if (area.width <= 0) return Object.freeze([]);
  const fromTick = Math.max(0, geometry.timeAxis.originTick);
  const toTick = fromTick + area.width / geometry.timeAxis.pixelsPerTick;
  const marks: Omit<RulerMark, 'labelRect'>[] = [];
  for (const point of project.tempoMap) {
    const x = tickToX(geometry.timeAxis, point.at);
    if (
      point.at < fromTick ||
      point.at >= toTick ||
      x < area.x ||
      x >= area.x + area.width
    )
      continue;
    const bpm = formatBpm(60_000_000 / point.microsecondsPerQuarter);
    marks.push(
      Object.freeze({ tick: point.at, x, kind: 'tempo', label: `♩${bpm}` }),
    );
  }
  for (const point of project.meterMap) {
    const x = tickToX(geometry.timeAxis, point.at);
    if (
      point.at < fromTick ||
      point.at >= toTick ||
      x < area.x ||
      x >= area.x + area.width
    )
      continue;
    marks.push(
      Object.freeze({
        tick: point.at,
        x,
        kind: 'meter',
        label: `${point.numerator}/${point.denominator}`,
      }),
    );
  }
  for (const point of project.scaleMap) {
    const x = tickToX(geometry.timeAxis, point.at);
    if (
      point.at < fromTick ||
      point.at >= toTick ||
      x < area.x ||
      x >= area.x + area.width
    )
      continue;
    marks.push(
      Object.freeze({
        tick: point.at,
        x,
        kind: 'scale',
        label: scaleShortName(point.scale),
      }),
    );
  }
  const markOrder = Object.freeze({ tempo: 0, meter: 1, scale: 2 });
  marks.sort(
    (left, right) =>
      left.tick - right.tick || markOrder[left.kind] - markOrder[right.kind],
  );
  return Object.freeze(
    marks.map((mark) =>
      Object.freeze({
        ...mark,
        labelRect: rulerMarkLabelRect(marks, area, mark),
      }),
    ),
  );
}

export function buildLoop(
  loop: EditorSession['loop'],
  enabled: boolean,
  geometry: ViewGeometry,
): Readonly<{ x: number; width: number; enabled: boolean }> | null {
  return loop === null
    ? null
    : Object.freeze({
        x: tickToX(geometry.timeAxis, loop.start),
        width:
          tickToX(geometry.timeAxis, loop.end) -
          tickToX(geometry.timeAxis, loop.start),
        enabled,
      });
}

function rulerMarkLabelRect(
  marks: readonly Pick<RulerMark, 'tick' | 'x' | 'label'>[],
  area: Rect,
  mark: Pick<RulerMark, 'tick' | 'x' | 'label'>,
): Rect {
  const sameTick = marks.filter((candidate) => candidate.tick === mark.tick);
  const widths = sameTick.map((candidate) => candidate.label.length * 7 + 8);
  const gap = 4;
  const totalWidth =
    widths.reduce((sum, width) => sum + width, 0) +
    gap * Math.max(0, widths.length - 1);
  const fitsRight = mark.x + gap + totalWidth <= area.x + area.width;
  const groupStart = fitsRight ? mark.x + gap : mark.x - gap - totalWidth;
  const index = sameTick.indexOf(mark);
  const previousWidth = widths
    .slice(0, index)
    .reduce((sum, width) => sum + width + gap, 0);
  const width = widths[index] ?? mark.label.length * 7 + 8;
  return Object.freeze({
    x: groupStart + previousWidth,
    y: area.y + 1,
    width,
    height: 11,
  });
}
