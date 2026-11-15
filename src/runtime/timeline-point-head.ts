import type { MousePreferences } from '../application/config';
import { gridLineAt } from '../core/timeline';
import type { Tick } from '../core/model';
import type { EditorRuntimeContext } from './context';
import type { createHead } from './head';
import { currentSnapPolicy } from './snap-policy';

type TimelinePointHeadDependencies = Readonly<{
  head: Pick<ReturnType<typeof createHead>, 'moveHead'>;
  mouse(): MousePreferences;
}>;

export function createTimelinePointHead(
  context: EditorRuntimeContext,
  dependencies: TimelinePointHeadDependencies,
): (at: Tick) => void {
  return function moveTimelinePointHead(at: Tick): void {
    switch (dependencies.mouse().editing.timelinePointHead) {
      case 'point':
        dependencies.head.moveHead(at);
        return;
      case 'nearest-grid': {
        const grid = currentSnapPolicy(context, 'nearest').grid;
        dependencies.head.moveHead(gridLineAt(grid, at, 'nearest'));
        return;
      }
      case 'preserve':
        return;
    }
  };
}
