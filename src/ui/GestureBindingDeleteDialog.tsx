import { useState } from 'react';
import type { MousePreferences } from '../application/config';
import { inspectMouseBindings } from '../application/config';
import {
  groupGestureConflicts,
  withoutGestureScopes,
  type GestureConflict,
  type GestureEntry,
} from './mouseBindingConflicts';
import { toggleSetValue } from './mouseBindingRows';
import { gestureRemovalChoices } from './mouseBindingEdits';
import { ConflictPanel } from './MouseBindingConflictPanel';
import { gestureConflictRows } from './MouseBindingConflictRows';
import type { MouseBindingPatch } from './mouseBindingEditorState';

type Props = Readonly<{
  mouse: MousePreferences;
  remaining: readonly GestureEntry[];
  onSave: (patch: MouseBindingPatch) => void;
  onClose: () => void;
}>;

export function GestureBindingDeleteDialog({
  mouse,
  remaining,
  onSave,
  onClose,
}: Props) {
  const [selectedRemovals, setSelectedRemovals] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const initialInspection = inspectMouseBindings(
    mouse.bindings,
    remaining.map(({ binding }) => binding),
  );
  const conflicts = initialInspection.conflicts.filter(
    (conflict): conflict is GestureConflict => conflict.kind === 'gesture',
  );
  const conflictGroups = groupGestureConflicts(remaining, conflicts);
  const removalChoices = gestureRemovalChoices(remaining, conflictGroups);
  const entries = remaining.flatMap(({ binding, sourceIndex }) => {
    if (sourceIndex === null || !selectedRemovals.has(sourceIndex))
      return [{ binding, sourceIndex }];
    const removal = removalChoices.find(
      (choice) => choice.sourceIndex === sourceIndex,
    );
    const nextBinding = removal
      ? withoutGestureScopes(binding, new Set(removal.scopes))
      : binding;
    return nextBinding ? [{ binding: nextBinding, sourceIndex }] : [];
  });
  const inspection = inspectMouseBindings(
    mouse.bindings,
    entries.map(({ binding }) => binding),
  );
  const disabled = inspection.conflicts.length > 0;
  const apply = () => {
    if (disabled) return;
    onSave({ gestureModifiers: entries.map(({ binding }) => binding) });
  };

  return (
    <>
      <h2>削除による競合</h2>
      <ConflictPanel
        ariaLabel="補助割当の競合"
        existingIntro="この割当を削除すると、次の割当どうしが競合します。外す割当を選んでください。"
        existingRows={gestureConflictRows({
          groups: conflictGroups,
          entries: remaining,
          keyPrefix: 'gesture-delete',
        })}
        choices={removalChoices}
        checked={selectedRemovals}
        onToggle={(sourceIndex) =>
          setSelectedRemovals((current) => toggleSetValue(current, sourceIndex))
        }
      />
      <footer className="operation-settings-child-actions">
        <button type="button" disabled={disabled} onClick={apply}>
          削除
        </button>
        <button type="button" onClick={onClose}>
          キャンセル
        </button>
      </footer>
    </>
  );
}
