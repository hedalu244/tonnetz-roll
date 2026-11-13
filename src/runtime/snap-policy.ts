import type { SnapPolicy } from '../core/geometry';
import { gridMap } from '../core/timeline';
import type { EditorRuntimeContext } from './context';

type SnapPolicyContext = Pick<EditorRuntimeContext, 'editor' | 'initial'>;

export function currentSnapPolicy(
  context: SnapPolicyContext,
  rounding: SnapPolicy['rounding'],
): SnapPolicy {
  return {
    enabled: context.editor.session.snapEnabled,
    grid: gridMap(
      context.editor.project,
      context.editor.session.grid,
      context.initial.timelineDefaults,
    ),
    rounding,
  };
}
