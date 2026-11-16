import type { PointerHeadAfterEdit } from '../config';
import { makeTick } from '../../core/model';
import type { Note, Tick } from '../../core/model';
import type { GridMap } from '../../core/timeline';
import { gridLineAt } from '../../core/timeline';
import type { HeadAfterInsert, TimelinePointRef } from '../editor';

export function selectionRangeHead(
  notes: readonly Note[],
  headAfterInsert: HeadAfterInsert,
  timelinePoints: readonly TimelinePointRef[] = [],
): Tick | null {
  const notePositions = notes.flatMap((note) => {
    if (headAfterInsert === 'drag-start') return [note.start];
    const end = makeTick(note.start + note.duration);
    return end.ok ? [end.value] : [];
  });
  const positions = [...notePositions, ...timelinePoints.map(({ at }) => at)];
  const first = positions[0];
  if (first === undefined) return null;
  if (headAfterInsert === 'drag-start')
    return positions.reduce(
      (earliest, position) => Math.min(earliest, position) as Tick,
      first,
    );
  return positions.reduce(
    (latest, position) => Math.max(latest, position) as Tick,
    first,
  );
}

export function headAfterEditTick(
  position: Tick | null,
  policy: PointerHeadAfterEdit,
  grid: GridMap,
  snap: boolean,
): Tick | null {
  if (position === null) return null;
  switch (policy) {
    case 'position':
      return position;
    case 'nearest-grid':
      return snap ? gridLineAt(grid, position, 'nearest') : position;
    case 'preserve':
      return null;
  }
}
