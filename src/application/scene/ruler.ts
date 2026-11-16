import type { Project, ScaleDefinition, Tick } from '../../core/model';
import type { Rect, TimeAxis } from '../../core/geometry';
import type { TimelineDefaults } from '../../core/timeline';
import {
  bpmFromMicrosecondsPerQuarter,
  lastChangePointAtOrBefore,
  longestBarTicks,
  timeGridLines,
} from '../../core/timeline';
import { tickToX } from '../../core/geometry';
import type { EditorSession, TimelineLane, TimelinePointRef } from '../editor';
import type { TimelineMaps } from '../editor';
import { sameTimelinePoint } from '../editor';
import type { ViewConfig } from '../config';
import type {
  RulerBar,
  RulerEditorTarget,
  RulerLaneScene,
  ViewGeometry,
} from './types';
import { finiteNonNegative } from './geometry';
import { formatBpm, scaleName, timeLabel } from './labels';

export type RulerBarsInput = Readonly<{
  ppq: Project['ppq'];
  meterMap: Project['meterMap'];
  rulerArea: Rect;
  timeAxis: TimeAxis;
  minBarLabelSpacingPx: ViewConfig['minBarLabelSpacingPx'];
  defaults: TimelineDefaults;
}>;

export function buildRulerBars(input: RulerBarsInput): readonly RulerBar[] {
  const { ppq, meterMap, rulerArea: area, timeAxis } = input;
  if (area.width <= 0) return [];
  const fromTick = Math.max(0, timeAxis.originTick);
  const toTick = fromTick + area.width / timeAxis.pixelsPerTick;
  const largestBar = longestBarTicks(ppq, meterMap);
  const lines = timeGridLines(
    { ppq, meterMap },
    Math.max(0, fromTick - largestBar),
    toTick,
    input.defaults,
  ).filter(({ kind, tick }) => {
    const x = tickToX(timeAxis, tick as Tick);
    return kind === 'bar' && x >= area.x && x < area.x + area.width;
  });
  const minimumSpacing = finiteNonNegative(input.minBarLabelSpacingPx);
  let lastLabelX = Number.NEGATIVE_INFINITY;
  return Object.freeze(
    lines.map(({ tick, bar }) => {
      const x = tickToX(timeAxis, tick as Tick);
      const label = x - lastLabelX >= minimumSpacing ? String(bar) : null;
      if (label !== null) lastLabelX = x;
      return Object.freeze({ tick, x, bar, label });
    }),
  );
}

export type RulerLanesInput = Readonly<{
  maps: TimelineMaps;
  rulerArea: Rect;
  rulerRows: ViewGeometry['layout']['rulerRows'];
  timeAxis: TimeAxis;
  defaults: TimelineDefaults;
  timelineSelection: EditorSession['timelineSelection'];
  labelFontPx: number;
  labelPaddingPx: number;
}>;

export function buildRulerLanes(
  input: RulerLanesInput,
): Readonly<Record<TimelineLane, RulerLaneScene>> {
  const { maps, rulerArea: area, rulerRows, timeAxis } = input;
  const fromTick = Math.max(0, timeAxis.originTick);
  const toTick = fromTick + area.width / timeAxis.pixelsPerTick;
  const labelFontPx = finiteNonNegative(input.labelFontPx);
  const labelPaddingPx = finiteNonNegative(input.labelPaddingPx);
  const visibleTicks = Object.freeze({ from: fromTick, to: toTick });
  const tempoPoints = maps.tempoMap.map(({ at, microsecondsPerQuarter }) => ({
    at,
    value: { microsecondsPerQuarter },
  }));
  const meterPoints = maps.meterMap.map(({ at, numerator, denominator }) => ({
    at,
    value: { numerator, denominator },
  }));
  const scalePoints = maps.scaleMap.map(({ at, scale }) => ({
    at,
    value: scale,
  }));

  return Object.freeze({
    tempo: buildRulerLane({
      points: tempoPoints,
      format: tempoLabel,
      defaultValue: input.defaults.tempo,
      lane: 'tempo',
      timelineSelection: input.timelineSelection,
      rulerArea: area,
      row: rulerRows.tempo,
      timeAxis,
      visibleTicks,
      labelFontPx,
      labelPaddingPx,
    }),
    meter: buildRulerLane({
      points: meterPoints,
      format: meterLabel,
      defaultValue: input.defaults.meter,
      lane: 'meter',
      timelineSelection: input.timelineSelection,
      rulerArea: area,
      row: rulerRows.meter,
      timeAxis,
      visibleTicks,
      labelFontPx,
      labelPaddingPx,
    }),
    scale: buildRulerLane({
      points: scalePoints,
      format: scaleLabel,
      defaultValue: input.defaults.scale,
      lane: 'scale',
      timelineSelection: input.timelineSelection,
      rulerArea: area,
      row: rulerRows.scale,
      timeAxis,
      visibleTicks,
      labelFontPx,
      labelPaddingPx,
    }),
  });
}

type RulerLanePoint<Value> = Readonly<{ at: Tick; value: Value }>;

type RulerLaneInput<Value> = Readonly<{
  points: readonly RulerLanePoint<Value>[];
  format: (value: Value) => string;
  defaultValue: Value;
  lane: TimelineLane;
  timelineSelection: readonly TimelinePointRef[];
  rulerArea: Rect;
  row: Rect;
  timeAxis: TimeAxis;
  visibleTicks: Readonly<{ from: number; to: number }>;
  labelFontPx: number;
  labelPaddingPx: number;
}>;

function tempoLabel(value: TimelineDefaults['tempo']): string {
  return `♩=${formatBpm(bpmFromMicrosecondsPerQuarter(value.microsecondsPerQuarter))}`;
}

function meterLabel(value: TimelineDefaults['meter']): string {
  return `${value.numerator}/${value.denominator}`;
}

function scaleLabel(value: ScaleDefinition): string {
  return scaleName(value);
}

function buildRulerLane<Value>(input: RulerLaneInput<Value>): RulerLaneScene {
  const area = input.rulerArea;
  const row = input.row;
  if (row.height <= 0)
    return Object.freeze({ marks: Object.freeze([]), carried: null });
  const { from: fromTick, to: toTick } = input.visibleTicks;
  const previousPoint = lastChangePointAtOrBefore(input.points, fromTick);
  const visible =
    area.width <= 0
      ? []
      : input.points
          .filter(({ at }) => {
            const x = tickToX(input.timeAxis, at);
            return (
              at >= fromTick &&
              at < toTick &&
              x >= area.x &&
              x < area.x + area.width
            );
          })
          .map(({ at, value }) =>
            Object.freeze({
              tick: at,
              x: tickToX(input.timeAxis, at),
              label: input.format(value),
            }),
          )
          .sort((left, right) => left.tick - right.tick);
  const marks = visible.map((mark, index) => {
    const next = visible[index + 1];
    const nextX = next?.x ?? area.x + area.width;
    return Object.freeze({
      ...mark,
      selected: input.timelineSelection.some((reference) =>
        sameTimelinePoint(reference, { lane: input.lane, at: mark.tick }),
      ),
      labelRect: Object.freeze({
        x: mark.x,
        y: row.y,
        width: Math.max(
          0,
          Math.min(
            estimatedLabelWidth(
              mark.label,
              input.labelFontPx,
              input.labelPaddingPx,
            ),
            nextX - mark.x,
            area.x + area.width - mark.x,
          ),
        ),
        height: row.height,
      }),
    });
  });
  const carriedValue = previousPoint?.value ?? input.defaultValue;
  const carriedLabel = input.format(carriedValue);
  const carried =
    previousPoint?.at === fromTick
      ? null
      : Object.freeze({
          tick: previousPoint?.at ?? null,
          label: carriedLabel,
          selected:
            previousPoint !== undefined &&
            input.timelineSelection.some((reference) =>
              sameTimelinePoint(reference, {
                lane: input.lane,
                at: previousPoint.at,
              }),
            ),
          labelRect: Object.freeze({
            x: area.x,
            y: row.y,
            width: Math.max(
              0,
              Math.min(
                estimatedLabelWidth(
                  carriedLabel,
                  input.labelFontPx,
                  input.labelPaddingPx,
                ),
                (marks[0]?.x ?? area.x + area.width) - area.x,
                area.width,
              ),
            ),
            height: row.height,
          }),
        });

  return Object.freeze({
    marks: Object.freeze(marks),
    carried,
  });
}

function estimatedLabelWidth(
  label: string,
  fontPx: number,
  paddingPx: number,
): number {
  let characterWidth = 0;
  for (const character of label)
    characterWidth += character.charCodeAt(0) <= 0x7f ? 0.6 : 1;
  return characterWidth * fontPx + paddingPx * 2;
}

export type BuildLoopInput = Readonly<{
  loop: EditorSession['loop'];
  enabled: boolean;
  timeAxis: TimeAxis;
}>;

export function buildLoop(input: BuildLoopInput): Readonly<{
  x: number;
  width: number;
  startTick: NonNullable<EditorSession['loop']>['start'];
  endTick: NonNullable<EditorSession['loop']>['end'];
  enabled: boolean;
}> | null {
  return input.loop === null
    ? null
    : Object.freeze({
        x: tickToX(input.timeAxis, input.loop.start),
        width:
          tickToX(input.timeAxis, input.loop.end) -
          tickToX(input.timeAxis, input.loop.start),
        startTick: input.loop.start,
        endTick: input.loop.end,
        enabled: input.enabled,
      });
}

export type RulerEditorTargetInput = Readonly<{
  target: Readonly<{ lane: TimelineLane; at: Tick }> | null;
  ppq: Project['ppq'];
  meterMap: Project['meterMap'];
  timeAxis: TimeAxis;
  defaultMeter: TimelineDefaults['meter'];
}>;

export function buildRulerEditorTarget(
  input: RulerEditorTargetInput,
): RulerEditorTarget | null {
  if (input.target === null) return null;
  return Object.freeze({
    lane: input.target.lane,
    tick: input.target.at,
    x: tickToX(input.timeAxis, input.target.at),
    label: timeLabel(
      { ppq: input.ppq, meterMap: input.meterMap },
      input.target.at,
      { meter: input.defaultMeter },
    ),
  });
}
