import {
  CONTEXTS,
  SCOPES,
  contextLabel,
  gestureRowLabel,
  orderByChoices,
  pointerRowLabel,
  scopeLabel,
} from './mouseBindingLabels';
import { conflictReasonLabel } from './mouseBindingEdits';
import type {
  GestureConflictGroup,
  GestureEntry,
  PointerConflictGroup,
  PointerEntry,
} from './mouseBindingConflicts';

export function pointerConflictRows({
  groups,
  entries,
  keyPrefix,
}: Readonly<{
  groups: readonly PointerConflictGroup[];
  entries: readonly PointerEntry[];
  keyPrefix: string;
}>) {
  return groups.map((group, index) => {
    const assignments = group.sourceIndices.flatMap((sourceIndex) => {
      const entry = entries.find(
        (candidate) => candidate.sourceIndex === sourceIndex,
      );
      return entry ? [pointerRowLabel(entry.binding)] : [];
    });
    const reason = conflictReasonLabel(group.reason);
    return (
      <li
        className="mouse-binding-conflict"
        key={`${keyPrefix}-${index}-${group.sourceIndices.join('-')}`}
      >
        <span className="mouse-binding-conflict-name">
          {assignments.join('と、')}（
          {orderByChoices(group.contexts, CONTEXTS)
            .map(contextLabel)
            .join('、')}
          ）
        </span>
        {reason && (
          <span className="mouse-binding-conflict-note">{reason}</span>
        )}
      </li>
    );
  });
}

export function gestureConflictRows({
  groups,
  entries,
  keyPrefix,
}: Readonly<{
  groups: readonly GestureConflictGroup[];
  entries: readonly GestureEntry[];
  keyPrefix: string;
}>) {
  return groups.map((group, index) => {
    const assignments = group.sourceIndices.flatMap((sourceIndex) => {
      const entry = entries.find(
        (candidate) => candidate.sourceIndex === sourceIndex,
      );
      return entry ? [gestureRowLabel(entry.binding)] : [];
    });
    return (
      <li
        className="mouse-binding-conflict"
        key={`${keyPrefix}-${index}-${group.sourceIndices.join('-')}`}
      >
        <span className="mouse-binding-conflict-name">
          {assignments.join('と、')}（
          {orderByChoices(group.scopes, SCOPES).map(scopeLabel).join('、')}）
        </span>
      </li>
    );
  });
}
