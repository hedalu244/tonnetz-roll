import { useState } from 'react';
import type { MousePreferences } from '../application/config';
import { inspectMouseBindings } from '../application/config';
import {
  groupPointerConflicts,
  withoutPointerContexts,
  type PointerConflict,
  type PointerEntry,
} from './mouseBindingConflicts';
import { toggleSetValue } from './mouseBindingRows';
import { pointerRemovalChoices } from './mouseBindingEdits';
import { ConflictPanel } from './MouseBindingConflictPanel';
import { pointerConflictRows } from './MouseBindingConflictRows';
import type { MouseBindingPatch } from './mouseBindingEditorState';

type Props = Readonly<{
  mouse: MousePreferences;
  remaining: readonly PointerEntry[];
  onSave: (patch: MouseBindingPatch) => void;
  onClose: () => void;
}>;

export function PointerBindingDeleteDialog({
  mouse,
  remaining,
  onSave,
  onClose,
}: Props) {
  const [selectedRemovals, setSelectedRemovals] = useState<ReadonlySet<number>>(
    new Set(),
  );
  const initialInspection = inspectMouseBindings(
    remaining.map(({ binding }) => binding),
    mouse.gestureModifiers,
  );
  const conflicts = initialInspection.conflicts.filter(
    (conflict): conflict is PointerConflict => conflict.kind !== 'gesture',
  );
  const conflictGroups = groupPointerConflicts(remaining, conflicts);
  const removalChoices = pointerRemovalChoices(remaining, conflicts);
  const entries = remaining.flatMap(({ binding, sourceIndex }) => {
    if (sourceIndex === null || !selectedRemovals.has(sourceIndex))
      return [{ binding, sourceIndex }];
    const removal = removalChoices.find(
      (choice) => choice.sourceIndex === sourceIndex,
    );
    const nextBinding = removal
      ? withoutPointerContexts(binding, new Set(removal.contexts))
      : binding;
    return nextBinding ? [{ binding: nextBinding, sourceIndex }] : [];
  });
  const inspection = inspectMouseBindings(
    entries.map(({ binding }) => binding),
    mouse.gestureModifiers,
  );
  const disabled = inspection.conflicts.length > 0;
  const apply = () => {
    if (disabled) return;
    onSave({ bindings: entries.map(({ binding }) => binding) });
  };

  return (
    <>
      <h2>削除による競合</h2>
      <ConflictPanel
        ariaLabel="割当の競合"
        existingIntro="この割当を削除すると、次の割当どうしが競合します。外す割当を選んでください。"
        existingRows={pointerConflictRows({
          groups: conflictGroups,
          entries: remaining,
          keyPrefix: 'pointer-delete',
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
