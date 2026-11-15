import type { EditCommand } from '../../core/edit';
import type { Project, Tick } from '../../core/model';
import type { EditorSession, TimelinePointRef } from './session';
import { TIMELINE_LANES } from './timeline-lanes';

export type TimelineMaps = Pick<Project, 'tempoMap' | 'meterMap' | 'scaleMap'>;

type UpdateTimelineLane = <Point extends Readonly<{ at: Tick }>>(
  points: readonly Point[],
  selectedTicks: ReadonlySet<Tick>,
) => readonly Point[];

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

  let tempoMap = maps.tempoMap;
  let meterMap = maps.meterMap;
  let scaleMap = maps.scaleMap;
  for (const lane of TIMELINE_LANES) {
    const selectedTicks = selectedTicksByLane.get(lane);
    if (selectedTicks === undefined) continue;
    switch (lane) {
      case 'tempo':
        tempoMap = update(maps.tempoMap, selectedTicks);
        break;
      case 'meter':
        meterMap = update(maps.meterMap, selectedTicks);
        break;
      case 'scale':
        scaleMap = update(maps.scaleMap, selectedTicks);
        break;
    }
  }
  return tempoMap === maps.tempoMap &&
    meterMap === maps.meterMap &&
    scaleMap === maps.scaleMap
    ? maps
    : Object.freeze({ tempoMap, meterMap, scaleMap });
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
  lane: TimelinePointRef['lane'],
): readonly Readonly<{ at: Tick }>[] {
  switch (lane) {
    case 'tempo':
      return project.tempoMap;
    case 'meter':
      return project.meterMap;
    case 'scale':
      return project.scaleMap;
  }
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
  const unique = new Map<string, TimelinePointRef>();
  for (const reference of points) {
    if (hasTimelinePoint(project, reference.lane, reference.at))
      unique.set(`${reference.lane}:${reference.at}`, reference);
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

type TimelinePointDeletionCommand = Extract<
  EditCommand,
  { type: 'compound' }
>['commands'][number];

export function timelineMapCommands(
  before: TimelineMaps,
  after: TimelineMaps,
): readonly TimelinePointDeletionCommand[] {
  const commands: TimelinePointDeletionCommand[] = [];
  if (before.tempoMap !== after.tempoMap)
    commands.push(
      Object.freeze({ type: 'set-tempo-map', tempoMap: after.tempoMap }),
    );
  if (before.meterMap !== after.meterMap)
    commands.push(
      Object.freeze({ type: 'set-meter-map', meterMap: after.meterMap }),
    );
  if (before.scaleMap !== after.scaleMap)
    commands.push(
      Object.freeze({ type: 'set-scale-map', scaleMap: after.scaleMap }),
    );
  return Object.freeze(commands);
}

export function timelinePointDeletionCommands(
  project: Project,
  points: readonly TimelinePointRef[],
): readonly TimelinePointDeletionCommand[] {
  return timelineMapCommands(project, removeTimelinePoints(project, points));
}
