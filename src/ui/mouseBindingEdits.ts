import type {
  GestureModifierScope,
  PointerContext,
} from '../application/config';
import {
  BUTTONS,
  CONTEXTS,
  MODIFIERS,
  SCOPES,
  contextLabel,
  gestureRowLabel,
  modifierLabel,
  orderByChoices,
  pointerActionLabel,
  pointerRowLabel,
  scopeLabel,
} from './mouseBindingLabels';
import type {
  ConflictReason,
  GestureConflictGroup,
  GestureEntry,
  PointerConflict,
  PointerEntry,
} from './mouseBindingConflicts';
import type { PointerBinding } from '../application/config';

export type BindingEntry<TBinding> = Readonly<{
  binding: TBinding;
  sourceIndex: number | null;
}>;

export function bindingEntriesWithoutSource<TBinding>(
  bindings: readonly TBinding[],
  excludedSourceIndex: number,
): BindingEntry<TBinding>[] {
  return bindings.flatMap((binding, sourceIndex) =>
    sourceIndex === excludedSourceIndex ? [] : [{ binding, sourceIndex }],
  );
}

export function rebuildBindingRows<TBinding>(
  original: readonly TBinding[],
  remainingEntries: readonly BindingEntry<TBinding>[],
  replacedSourceIndex: number | null,
): TBinding[] {
  if (replacedSourceIndex === null)
    return remainingEntries.map(({ binding }) => binding);

  const candidateEntry = remainingEntries.find(
    ({ sourceIndex }) => sourceIndex === null,
  );
  const remainingBySource = new Map(
    remainingEntries.flatMap(({ binding, sourceIndex }) =>
      sourceIndex === null ? [] : [[sourceIndex, binding] as const],
    ),
  );
  return original.flatMap((_, sourceIndex) => {
    if (sourceIndex === replacedSourceIndex)
      return candidateEntry ? [candidateEntry.binding] : [];
    const binding = remainingBySource.get(sourceIndex);
    return binding ? [binding] : [];
  });
}

export type PointerRemovalChoice = Readonly<{
  sourceIndex: number;
  binding: PointerBinding;
  contexts: readonly PointerContext[];
  label: string;
}>;

export type GestureRemovalChoice = Readonly<{
  sourceIndex: number;
  scopes: readonly GestureModifierScope[];
  label: string;
}>;

export const pointerRemovalChoices = (
  entries: readonly PointerEntry[],
  conflicts: readonly PointerConflict[],
  excludedIndex: number | null = null,
): readonly PointerRemovalChoice[] => {
  const contextsBySource = new Map<number, Set<PointerContext>>();
  for (const conflict of conflicts)
    for (const index of conflict.bindings) {
      if (index === excludedIndex) continue;
      const entry = entries[index];
      if (!entry || entry.sourceIndex === null) continue;
      const contexts = contextsBySource.get(entry.sourceIndex) ?? new Set();
      contexts.add(conflict.context);
      contextsBySource.set(entry.sourceIndex, contexts);
    }
  return [...contextsBySource].flatMap(([sourceIndex, contexts]) => {
    const entry = entries.find(
      (candidate) => candidate.sourceIndex === sourceIndex,
    );
    if (!entry) return [];
    const orderedContexts = orderByChoices(contexts, CONTEXTS);
    const rowLabel = pointerRowLabel(entry.binding);
    const removesAll = entry.binding.contexts.every((context) =>
      contexts.has(context),
    );
    return [
      {
        sourceIndex,
        binding: entry.binding,
        contexts: orderedContexts,
        label: removesAll
          ? `${rowLabel}を削除する`
          : `${rowLabel}から${orderedContexts.map(contextLabel).join('、')}を外す`,
      },
    ];
  });
};

export function gestureRemovalChoices(
  entries: readonly GestureEntry[],
  conflicts: readonly GestureConflictGroup[],
): readonly GestureRemovalChoice[] {
  const scopesBySource = new Map<number, Set<GestureModifierScope>>();
  for (const { sourceIndices, scopes: groupScopes } of conflicts)
    for (const sourceIndex of sourceIndices) {
      const scopes = scopesBySource.get(sourceIndex) ?? new Set();
      for (const scope of groupScopes) scopes.add(scope);
      scopesBySource.set(sourceIndex, scopes);
    }
  return [...scopesBySource].flatMap(([sourceIndex, scopes]) => {
    const entry = entries.find(
      (candidate) => candidate.sourceIndex === sourceIndex,
    );
    if (!entry) return [];
    const orderedScopes = orderByChoices(scopes, SCOPES);
    const removesAll = entry.binding.scopes.every((scope) => scopes.has(scope));
    const assignment = gestureRowLabel(entry.binding);
    return [
      {
        sourceIndex,
        scopes: orderedScopes,
        label: removesAll
          ? `${assignment}を削除する`
          : `${assignment}から${orderedScopes.map(scopeLabel).join('、')}を外す`,
      },
    ];
  });
}

export const conflictReasonLabel = (reason: ConflictReason): string | null => {
  if (reason.kind === 'diagonal-wheel') return '斜めに回すと両方が働きます。';
  if (reason.kind === 'same-input') return null;
  const keys = modifierLabel(
    MODIFIERS.filter(({ value }) => reason.modifiers[value]).map(
      ({ value }) => value,
    ),
    reason.modifiers.keys,
  );
  const buttonLabel =
    BUTTONS.find(({ value }) => value === reason.button)?.label ?? '';
  return `${keys === 'なし' ? '' : `${keys}+`}${buttonLabel}クリックで「${pointerActionLabel(reason.clickAction)}」が働くので、ダブルクリックと併用できません。`;
};
