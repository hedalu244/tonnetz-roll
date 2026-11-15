import type { Project, Tick } from '../../core/model';
import type { EditorSession, TimelinePointRef } from './session';
import { TIMELINE_LANES } from './timeline-lanes';

export function hasTimelinePoint(
  project: Project,
  lane: TimelinePointRef['lane'],
  at: Tick,
): boolean {
  switch (lane) {
    case 'tempo':
      return project.tempoMap.some((point) => point.at === at);
    case 'meter':
      return project.meterMap.some((point) => point.at === at);
    case 'scale':
      return project.scaleMap.some((point) => point.at === at);
  }
}

function sameNoteSelection(
  left: EditorSession['selection'],
  right: EditorSession['selection'],
): boolean {
  return (
    left.length === right.length &&
    left.every((id, index) => id === right[index])
  );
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

function orderedExistingSelection(
  selection: readonly TimelinePointRef[],
  project: Project,
): readonly TimelinePointRef[] {
  const unique = new Map<string, TimelinePointRef>();
  for (const reference of selection) {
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

export function reconcileSelections(
  previous: EditorSession,
  next: EditorSession,
  project: Project,
): EditorSession {
  let selection = next.selection;
  let timelineSelection = orderedExistingSelection(
    next.timelineSelection,
    project,
  );
  if (
    !sameNoteSelection(previous.selection, next.selection) &&
    next.selection.length > 0 &&
    timelineSelection.length > 0
  )
    timelineSelection = Object.freeze([]);
  else if (
    !sameTimelinePoints(previous.timelineSelection, timelineSelection) &&
    timelineSelection.length > 0 &&
    selection.length > 0
  )
    selection = Object.freeze([]);

  if (
    selection === next.selection &&
    sameTimelinePoints(next.timelineSelection, timelineSelection)
  )
    return next;
  return Object.freeze({ ...next, selection, timelineSelection });
}
