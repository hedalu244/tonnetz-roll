import type { EditCommand } from '../../core/edit';
import type { Project, ScaleDefinition, Tick } from '../../core/model';
import {
  meterAt,
  scaleAt,
  tempoAt,
  withMeterPoint,
  withScalePoint,
  withTempoPoint,
} from '../../core/timeline';
import type { TimelineDefaults } from '../../core/timeline';
import {
  bpmFromMicrosecondsPerQuarter,
  microsecondsPerQuarterFromBpm,
} from '../../core/timeline';
import type { EditorSession, TimelinePointRef } from './session';
import { TIMELINE_LANES } from './timeline-lanes';
import type { TimelineLane, TimelinePointValue } from './timeline-lanes';

export type TimelineMaps = Pick<Project, 'tempoMap' | 'meterMap' | 'scaleMap'>;
export type TimelineMapEditCommand = Extract<
  EditCommand,
  { type: 'compound' }
>['commands'][number];

const TIMELINE_LANE_MAPS = {
  tempo: 'tempoMap',
  meter: 'meterMap',
  scale: 'scaleMap',
} as const satisfies Readonly<Record<TimelineLane, keyof TimelineMaps>>;

type UpdateTimelineLane = <Point extends Readonly<{ at: Tick }>>(
  points: readonly Point[],
  selectedTicks: ReadonlySet<Tick>,
) => readonly Point[];

function updateLaneMap(
  maps: TimelineMaps,
  lane: TimelineLane,
  selectedTicks: ReadonlySet<Tick>,
  update: UpdateTimelineLane,
): TimelineMaps {
  switch (lane) {
    case 'tempo': {
      const tempoMap = update(maps.tempoMap, selectedTicks);
      return tempoMap === maps.tempoMap
        ? maps
        : Object.freeze({ ...maps, tempoMap });
    }
    case 'meter': {
      const meterMap = update(maps.meterMap, selectedTicks);
      return meterMap === maps.meterMap
        ? maps
        : Object.freeze({ ...maps, meterMap });
    }
    case 'scale': {
      const scaleMap = update(maps.scaleMap, selectedTicks);
      return scaleMap === maps.scaleMap
        ? maps
        : Object.freeze({ ...maps, scaleMap });
    }
  }
}

function updateSelectedLanes(
  maps: TimelineMaps,
  points: readonly TimelinePointRef[],
  update: UpdateTimelineLane,
): TimelineMaps {
  const selectedTicksByLane = new Map<TimelinePointRef['lane'], Set<Tick>>();
  for (const point of points) {
    let selectedTicks = selectedTicksByLane.get(point.lane);
    if (selectedTicks === undefined) {
      selectedTicks = new Set();
      selectedTicksByLane.set(point.lane, selectedTicks);
    }
    selectedTicks.add(point.at);
  }

  let updatedMaps = maps;
  for (const lane of TIMELINE_LANES) {
    const selectedTicks = selectedTicksByLane.get(lane);
    if (selectedTicks === undefined) continue;
    updatedMaps = updateLaneMap(updatedMaps, lane, selectedTicks, update);
  }
  return updatedMaps;
}

function moveLanePoints<Point extends Readonly<{ at: Tick }>>(
  original: readonly Point[],
  selectedTicks: ReadonlySet<Tick>,
  delta: number,
  copy: boolean,
): readonly Point[] {
  const moved = original
    .filter(({ at }) => selectedTicks.has(at))
    .map((point) =>
      Object.freeze({ ...point, at: (point.at + delta) as Tick }),
    );
  if (moved.length === 0) return original;
  const destinations = new Set(moved.map(({ at }) => at));
  const remaining = original.filter(
    ({ at }) => !destinations.has(at) && (copy || !selectedTicks.has(at)),
  );
  return Object.freeze(
    [...remaining, ...moved].sort((left, right) => left.at - right.at),
  );
}

export function moveTimelinePoints(
  maps: TimelineMaps,
  points: readonly TimelinePointRef[],
  delta: number,
  copy: boolean,
): TimelineMaps {
  if (points.length === 0 || (delta === 0 && !copy)) return maps;
  return updateSelectedLanes(maps, points, (original, selectedTicks) =>
    moveLanePoints(original, selectedTicks, delta, copy),
  );
}

function removeLanePoints<Point extends Readonly<{ at: Tick }>>(
  original: readonly Point[],
  selectedTicks: ReadonlySet<Tick>,
): readonly Point[] {
  const remaining = original.filter(({ at }) => !selectedTicks.has(at));
  return remaining.length === original.length
    ? original
    : Object.freeze(remaining);
}

export function removeTimelinePoints(
  maps: TimelineMaps,
  points: readonly TimelinePointRef[],
): TimelineMaps {
  if (points.length === 0) return maps;
  return updateSelectedLanes(maps, points, removeLanePoints);
}

export function shiftTimelinePoints(
  points: readonly TimelinePointRef[],
  delta: number,
): readonly TimelinePointRef[] {
  if (delta === 0 || points.length === 0) return points;
  return Object.freeze(
    points.map(({ lane, at }) =>
      Object.freeze({ lane, at: (at + delta) as Tick }),
    ),
  );
}

function lanePoints(
  project: Project,
  lane: TimelineLane,
): readonly Readonly<{ at: Tick }>[] {
  return project[TIMELINE_LANE_MAPS[lane]];
}

export function hasTimelinePoint(
  project: Project,
  lane: TimelinePointRef['lane'],
  at: Tick,
): boolean {
  return lanePoints(project, lane).some((point) => point.at === at);
}

export function sameTimelinePoint(
  left: TimelinePointRef,
  right: TimelinePointRef,
): boolean {
  return left.lane === right.lane && left.at === right.at;
}

export function timelinePointKey(point: TimelinePointRef): string {
  return `${point.lane}:${point.at}`;
}

export function sameTimelinePoints(
  left: readonly TimelinePointRef[],
  right: readonly TimelinePointRef[],
): boolean {
  return (
    left.length === right.length &&
    left.every((point, index) => {
      const candidate = right[index];
      return candidate !== undefined && sameTimelinePoint(point, candidate);
    })
  );
}

export function existingTimelinePoints(
  points: readonly TimelinePointRef[],
  project: Project,
): readonly TimelinePointRef[] {
  const ticksByLane = new Map<TimelineLane, ReadonlySet<Tick>>();
  for (const lane of TIMELINE_LANES)
    ticksByLane.set(
      lane,
      new Set(lanePoints(project, lane).map(({ at }) => at)),
    );
  const unique = new Map<string, TimelinePointRef>();
  for (const reference of points) {
    if (ticksByLane.get(reference.lane)?.has(reference.at))
      unique.set(timelinePointKey(reference), reference);
  }
  return Object.freeze(
    [...unique.values()].sort(
      (left, right) =>
        TIMELINE_LANES.indexOf(left.lane) -
          TIMELINE_LANES.indexOf(right.lane) || left.at - right.at,
    ),
  );
}

export function reconcileTimelineSelection(
  session: EditorSession,
  project: Project,
  lanes: readonly TimelinePointRef['lane'][],
): EditorSession {
  const visibleLanes = new Set(lanes);
  const timelineSelection = Object.freeze(
    existingTimelinePoints(session.timelineSelection, project).filter(
      ({ lane }) => visibleLanes.has(lane),
    ),
  );
  return sameTimelinePoints(session.timelineSelection, timelineSelection)
    ? session
    : Object.freeze({ ...session, timelineSelection });
}

export function allTimelinePoints(
  project: Project,
  lanes: readonly TimelinePointRef['lane'][],
): readonly TimelinePointRef[] {
  const visibleLanes = new Set(lanes);
  return Object.freeze(
    TIMELINE_LANES.filter((lane) => visibleLanes.has(lane)).flatMap((lane) => {
      return lanePoints(project, lane).map(({ at }) =>
        Object.freeze({ lane, at }),
      );
    }),
  );
}

export function timelineLaneCommand(
  lane: TimelineLane,
  maps: TimelineMaps,
): TimelineMapEditCommand {
  switch (lane) {
    case 'tempo':
      return Object.freeze({ type: 'set-tempo-map', tempoMap: maps.tempoMap });
    case 'meter':
      return Object.freeze({ type: 'set-meter-map', meterMap: maps.meterMap });
    case 'scale':
      return Object.freeze({ type: 'set-scale-map', scaleMap: maps.scaleMap });
  }
}

export function timelineMapCommands(
  before: TimelineMaps,
  after: TimelineMaps,
): readonly TimelineMapEditCommand[] {
  const commands: TimelineMapEditCommand[] = [];
  for (const lane of TIMELINE_LANES) {
    const mapKey = TIMELINE_LANE_MAPS[lane];
    if (before[mapKey] !== after[mapKey])
      commands.push(timelineLaneCommand(lane, after));
  }
  return Object.freeze(commands);
}

export function timelineValueAt(
  project: Project,
  lane: TimelineLane,
  at: Tick,
  defaults: TimelineDefaults,
): TimelinePointValue {
  switch (lane) {
    case 'tempo':
      return Object.freeze({
        lane,
        bpm: bpmFromMicrosecondsPerQuarter(
          tempoAt(project, at, defaults).microsecondsPerQuarter,
        ),
      });
    case 'meter': {
      const meter = meterAt(project, at, defaults);
      return Object.freeze({
        lane,
        numerator: meter.numerator,
        denominator: meter.denominator,
      });
    }
    case 'scale':
      return Object.freeze({
        lane,
        scale: scaleAtOrDefault(project, at, defaults),
      });
  }
}

export function scaleAtOrDefault(
  project: Pick<Project, 'scaleMap'>,
  tick: number,
  defaults: TimelineDefaults,
): ScaleDefinition {
  const result = scaleAt(project, tick, defaults);
  return result.ok ? result.value : defaults.scale;
}

export function sameTimelinePointValue(
  left: TimelinePointValue,
  right: TimelinePointValue,
): boolean {
  switch (left.lane) {
    case 'tempo':
      return right.lane === 'tempo' && left.bpm === right.bpm;
    case 'meter':
      return (
        right.lane === 'meter' &&
        left.numerator === right.numerator &&
        left.denominator === right.denominator
      );
    case 'scale':
      return (
        right.lane === 'scale' &&
        left.scale.fifths === right.scale.fifths &&
        left.scale.mode === right.scale.mode
      );
  }
}

export function withTimelinePointValue(
  maps: TimelineMaps,
  at: Tick,
  value: TimelinePointValue,
): TimelineMaps {
  switch (value.lane) {
    case 'tempo':
      return Object.freeze({
        ...maps,
        tempoMap: withTempoPoint(maps.tempoMap, {
          at,
          microsecondsPerQuarter: microsecondsPerQuarterFromBpm(value.bpm),
        }),
      });
    case 'meter':
      return Object.freeze({
        ...maps,
        meterMap: withMeterPoint(maps.meterMap, {
          at,
          numerator: value.numerator,
          denominator: value.denominator,
        }),
      });
    case 'scale':
      return Object.freeze({
        ...maps,
        scaleMap: withScalePoint(maps.scaleMap, {
          at,
          scale: Object.freeze({
            fifths: value.scale.fifths,
            mode: value.scale.mode,
          }),
        }),
      });
  }
}

export function timelinePointDeletionCommands(
  project: Project,
  points: readonly TimelinePointRef[],
): readonly TimelineMapEditCommand[] {
  return timelineMapCommands(project, removeTimelinePoints(project, points));
}
