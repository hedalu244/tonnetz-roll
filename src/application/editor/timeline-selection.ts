import type { EditCommand } from '../../core/edit';
import type { Project, Tick } from '../../core/model';
import type { EditorSession, TimelinePointRef } from './session';
import { TIMELINE_LANES } from './timeline-lanes';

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
): EditorSession {
  const timelineSelection = existingTimelinePoints(
    session.timelineSelection,
    project,
  );
  return sameTimelinePoints(session.timelineSelection, timelineSelection)
    ? session
    : Object.freeze({ ...session, timelineSelection });
}

export function allTimelinePoints(
  project: Project,
): readonly TimelinePointRef[] {
  return Object.freeze(
    TIMELINE_LANES.flatMap((lane) => {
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

export function timelinePointDeletionCommands(
  project: Project,
  points: readonly TimelinePointRef[],
): readonly TimelinePointDeletionCommand[] {
  const commands: TimelinePointDeletionCommand[] = [];
  for (const lane of TIMELINE_LANES) {
    const selectedTicks = new Set(
      points.filter((point) => point.lane === lane).map(({ at }) => at),
    );
    if (selectedTicks.size === 0) continue;
    if (lane === 'tempo') {
      const tempoMap = Object.freeze(
        project.tempoMap.filter(({ at }) => !selectedTicks.has(at)),
      );
      if (tempoMap.length !== project.tempoMap.length)
        commands.push({ type: 'set-tempo-map', tempoMap });
    } else if (lane === 'meter') {
      const meterMap = Object.freeze(
        project.meterMap.filter(({ at }) => !selectedTicks.has(at)),
      );
      if (meterMap.length !== project.meterMap.length)
        commands.push({ type: 'set-meter-map', meterMap });
    } else {
      const scaleMap = Object.freeze(
        project.scaleMap.filter(({ at }) => !selectedTicks.has(at)),
      );
      if (scaleMap.length !== project.scaleMap.length)
        commands.push({ type: 'set-scale-map', scaleMap });
    }
  }
  return Object.freeze(commands);
}
