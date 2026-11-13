import type { SnapPolicy } from '../core/geometry';
import { gridMap } from '../core/timeline';
import type { EditorRuntimeContext } from './context';

type SnapPolicyContext = Pick<EditorRuntimeContext, 'state' | 'initial'>;

export function currentSnapPolicy(
  context: SnapPolicyContext,
  rounding: SnapPolicy['rounding'],
): SnapPolicy {
  return {
    enabled: context.state.editor.session.snapEnabled,
    grid: gridMap(
      context.state.editor.project,
      context.state.editor.session.grid,
      context.initial.timelineDefaults,
    ),
    rounding,
  };
}
