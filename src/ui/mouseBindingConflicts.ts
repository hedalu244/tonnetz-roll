import type {
  GestureModifierBinding,
  GestureModifierScope,
  PointerAction,
  PointerBinding,
  PointerButton,
  PointerContext,
} from '../application/config';
import {
  inspectMouseBindings,
  normalizePointerBindings,
} from '../application/config';
import type {
  MouseBindingConflict,
  PointerModifiers,
} from '../application/config';

export type PointerEntry = Readonly<{
  binding: PointerBinding;
  sourceIndex: number | null;
}>;

export type GestureEntry = Readonly<{
  binding: GestureModifierBinding;
  sourceIndex: number | null;
}>;

export type PointerConflict = Extract<
  MouseBindingConflict,
  { kind: 'start' | 'click-double-click' }
>;

export type GestureConflict = Extract<
  MouseBindingConflict,
  { kind: 'gesture' }
>;

export type ConflictReason =
  | Readonly<{ kind: 'same-input' }>
  | Readonly<{ kind: 'diagonal-wheel' }>
  | Readonly<{
      kind: 'click-double-click';
      button: PointerButton;
      modifiers: PointerModifiers;
      clickAction: PointerAction;
    }>;

export type PointerOpponent = Readonly<{
  sourceIndex: number;
  binding: PointerBinding;
  contexts: readonly PointerContext[];
  reason: ConflictReason;
}>;

export type PointerConflictPlan = Readonly<{
  opponents: readonly PointerOpponent[];
  candidateContexts: readonly PointerContext[];
  entries: readonly PointerEntry[];
  exposedConflicts: readonly PointerConflict[];
}>;

export type PointerConflictGroup = Readonly<{
  sourceIndices: readonly number[];
  contexts: readonly PointerContext[];
  reason: ConflictReason;
}>;

export type GestureOpponent = Readonly<{
  sourceIndex: number;
  binding: GestureModifierBinding;
  scopes: readonly GestureModifierScope[];
}>;

export type GestureConflictPlan = Readonly<{
  opponents: readonly GestureOpponent[];
  candidateScopes: readonly GestureModifierScope[];
  entries: readonly GestureEntry[];
  pointerConflicts: readonly PointerConflict[];
}>;

export type GestureConflictGroup = Readonly<{
  sourceIndices: readonly number[];
  scopes: readonly GestureModifierScope[];
}>;

const modifierCount = (modifiers: PointerModifiers): number =>
  Number(modifiers.ctrl) +
  Number(modifiers.shift) +
  Number(modifiers.alt) +
  Number(modifiers.meta) +
  (modifiers.keys?.length ?? 0);

const normalizedAction = (binding: PointerBinding): PointerAction =>
  normalizePointerBindings([binding])[0]?.action ?? binding.action;

const sameAction = (left: PointerBinding, right: PointerBinding): boolean =>
  JSON.stringify(normalizedAction(left)) ===
  JSON.stringify(normalizedAction(right));

const sameEffect = (
  left: GestureModifierBinding,
  right: GestureModifierBinding,
): boolean => JSON.stringify(left.effect) === JSON.stringify(right.effect);

export const withoutPointerContexts = (
  binding: PointerBinding,
  removed: ReadonlySet<PointerContext>,
): PointerBinding | null => {
  const contexts = binding.contexts.filter((context) => !removed.has(context));
  return contexts.length ? { ...binding, contexts } : null;
};

export const withoutGestureScopes = (
  binding: GestureModifierBinding,
  removed: ReadonlySet<GestureModifierScope>,
): GestureModifierBinding | null => {
  const scopes = binding.scopes.filter((scope) => !removed.has(scope));
  return scopes.length ? { ...binding, scopes } : null;
};

const pointerConflicts = (
  conflicts: readonly MouseBindingConflict[],
): readonly PointerConflict[] =>
  conflicts.filter(
    (conflict): conflict is PointerConflict => conflict.kind !== 'gesture',
  );

const union = <T>(
  current: ReadonlySet<T>,
  additions: Iterable<T>,
): ReadonlySet<T> => new Set([...current, ...additions]);

const remainingPointerEntries = (
  entries: readonly PointerEntry[],
  removed: ReadonlyMap<number, ReadonlySet<PointerContext>>,
): PointerEntry[] =>
  entries.flatMap<PointerEntry>(({ binding, sourceIndex }) => {
    if (sourceIndex === null) return [{ binding, sourceIndex }];
    const adjusted = withoutPointerContexts(
      binding,
      removed.get(sourceIndex) ?? new Set(),
    );
    return adjusted ? [{ binding: adjusted, sourceIndex }] : [];
  });

const remainingGestureEntries = (
  entries: readonly GestureEntry[],
  removed: ReadonlyMap<number, ReadonlySet<GestureModifierScope>>,
): GestureEntry[] =>
  entries.flatMap<GestureEntry>(({ binding, sourceIndex }) => {
    if (sourceIndex === null) return [{ binding, sourceIndex }];
    const adjusted = withoutGestureScopes(
      binding,
      removed.get(sourceIndex) ?? new Set(),
    );
    return adjusted ? [{ binding: adjusted, sourceIndex }] : [];
  });

const clickReason = (
  conflict: Extract<PointerConflict, { kind: 'click-double-click' }>,
  entries: readonly PointerEntry[],
  candidateIndex?: number,
): ConflictReason => {
  const candidate =
    candidateIndex === undefined ? undefined : entries[candidateIndex];
  const candidateIsClick = candidate?.binding.trigger.kind === 'click';
  const clickEntry = conflict.bindings
    .flatMap((index) => {
      const entry = entries[index];
      return entry?.binding.trigger.kind === 'click' ? [entry] : [];
    })
    .sort(
      (left, right) => (left.sourceIndex ?? -1) - (right.sourceIndex ?? -1),
    )[0];
  const clickAction = candidateIsClick
    ? candidate?.binding.action
    : clickEntry?.binding.action;
  if (!clickAction) return { kind: 'same-input' };
  return {
    kind: 'click-double-click',
    button: conflict.button,
    modifiers: conflict.modifiers,
    clickAction,
  };
};

const reasonForOpponent = (
  conflict: PointerConflict,
  entries: readonly PointerEntry[],
  candidateIndex: number,
  opponentIndex: number,
): ConflictReason => {
  if (conflict.kind === 'click-double-click')
    return clickReason(conflict, entries, candidateIndex);
  const candidate = entries[candidateIndex]?.binding;
  const opponent = entries[opponentIndex]?.binding;
  return conflict.trigger.kind === 'wheel' &&
    candidate?.trigger.kind === 'wheel' &&
    opponent?.trigger.kind === 'wheel' &&
    candidate.trigger.source !== opponent.trigger.source
    ? { kind: 'diagonal-wheel' }
    : { kind: 'same-input' };
};

const mergeReason = (
  current: ConflictReason,
  next: ConflictReason,
): ConflictReason => {
  if (next.kind === 'click-double-click') {
    if (current.kind !== 'click-double-click') return next;
    return modifierCount(next.modifiers) < modifierCount(current.modifiers)
      ? next
      : current;
  }
  return current;
};

export function planPointerConflicts(
  entries: readonly PointerEntry[],
  gestureModifiers: readonly GestureModifierBinding[],
): PointerConflictPlan {
  const candidateIndex = entries.findIndex(
    ({ sourceIndex }) => sourceIndex === null,
  );
  const candidate = entries[candidateIndex]?.binding;
  if (!candidate || candidateIndex < 0)
    return {
      opponents: [],
      candidateContexts: [],
      entries,
      exposedConflicts: [],
    };

  const removed = new Map<number, Set<PointerContext>>();
  const opponentsBySource = new Map<number, PointerOpponent>();
  const candidateContextSet = new Set<PointerContext>();
  const iterationLimit =
    entries.reduce((count, entry) => count + entry.binding.contexts.length, 0) +
    1;

  for (let iteration = 0; iteration < iterationLimit; iteration += 1) {
    const currentEntries = remainingPointerEntries(entries, removed);
    const currentCandidateIndex = currentEntries.findIndex(
      ({ sourceIndex }) => sourceIndex === null,
    );
    const inspection = inspectMouseBindings(
      currentEntries.map(({ binding }) => binding),
      gestureModifiers,
    );
    const conflicts = pointerConflicts(inspection.conflicts).filter(
      (conflict) => conflict.bindings.includes(currentCandidateIndex),
    );
    if (conflicts.length === 0) break;

    const roundOpponents = new Map<
      number,
      {
        contexts: Set<PointerContext>;
        reason: ConflictReason;
        binding: PointerBinding;
      }
    >();
    for (const conflict of conflicts) {
      const opponentIndices = conflict.bindings
        .filter((index) => index !== currentCandidateIndex)
        .filter((index) => {
          const entry = currentEntries[index];
          if (!entry || entry.sourceIndex === null) return false;
          if (conflict.kind === 'start')
            return !sameAction(entry.binding, candidate);
          return entry.binding.trigger.kind !== candidate.trigger.kind;
        });
      if (opponentIndices.length === 0) continue;
      candidateContextSet.add(conflict.context);
      for (const currentIndex of opponentIndices) {
        const entry = currentEntries[currentIndex];
        if (!entry || entry.sourceIndex === null) continue;
        const existing = roundOpponents.get(entry.sourceIndex);
        const reason = reasonForOpponent(
          conflict,
          currentEntries,
          currentCandidateIndex,
          currentIndex,
        );
        if (existing) {
          existing.contexts.add(conflict.context);
          existing.reason = mergeReason(existing.reason, reason);
        } else {
          roundOpponents.set(entry.sourceIndex, {
            contexts: new Set([conflict.context]),
            reason,
            binding: entries.find(
              (original) => original.sourceIndex === entry.sourceIndex,
            )!.binding,
          });
        }
      }
    }

    let changed = false;
    for (const [sourceIndex, roundOpponent] of [...roundOpponents].sort(
      ([left], [right]) => left - right,
    )) {
      const previous = removed.get(sourceIndex) ?? new Set<PointerContext>();
      const next = union(previous, roundOpponent.contexts);
      if (next.size > previous.size) changed = true;
      removed.set(sourceIndex, new Set(next));
      const existing = opponentsBySource.get(sourceIndex);
      opponentsBySource.set(sourceIndex, {
        sourceIndex,
        binding: existing?.binding ?? roundOpponent.binding,
        contexts: [
          ...union(new Set(existing?.contexts ?? []), roundOpponent.contexts),
        ],
        reason: existing
          ? mergeReason(existing.reason, roundOpponent.reason)
          : roundOpponent.reason,
      });
    }
    if (!changed) break;
  }

  const finalEntries = remainingPointerEntries(entries, removed);
  const finalInspection = inspectMouseBindings(
    finalEntries.map(({ binding }) => binding),
    gestureModifiers,
  );
  const finalCandidateIndex = finalEntries.findIndex(
    ({ sourceIndex }) => sourceIndex === null,
  );

  return {
    opponents: [...opponentsBySource.values()],
    candidateContexts: [...candidateContextSet],
    entries: finalEntries,
    exposedConflicts: pointerConflicts(finalInspection.conflicts).filter(
      (conflict) => !conflict.bindings.includes(finalCandidateIndex),
    ),
  };
}

export function groupPointerConflicts(
  entries: readonly PointerEntry[],
  conflicts: readonly PointerConflict[],
): readonly PointerConflictGroup[] {
  const groups = new Map<
    string,
    {
      sourceIndices: readonly number[];
      contexts: Set<PointerContext>;
      reason: ConflictReason;
    }
  >();
  for (const conflict of conflicts) {
    const sourceIndices = [
      ...new Set(
        conflict.bindings.flatMap((index) => {
          const sourceIndex = entries[index]?.sourceIndex;
          return sourceIndex === null || sourceIndex === undefined
            ? []
            : [sourceIndex];
        }),
      ),
    ].sort((left, right) => left - right);
    const key = `${conflict.kind}:${sourceIndices.join(',')}`;
    const nextReason =
      conflict.kind === 'click-double-click'
        ? clickReason(conflict, entries)
        : (() => {
            const bindings = sourceIndices.flatMap((sourceIndex) => {
              const entry = entries.find(
                (candidate) => candidate.sourceIndex === sourceIndex,
              );
              return entry ? [entry.binding] : [];
            });
            const firstWheelBinding = bindings.find(
              ({ trigger }) => trigger.kind === 'wheel',
            );
            const firstWheelSource =
              firstWheelBinding?.trigger.kind === 'wheel'
                ? firstWheelBinding.trigger.source
                : null;
            const isDiagonal =
              conflict.trigger.kind === 'wheel' &&
              firstWheelSource !== null &&
              bindings.some(
                ({ trigger }) =>
                  trigger.kind === 'wheel' &&
                  trigger.source !== firstWheelSource,
              );
            return isDiagonal
              ? { kind: 'diagonal-wheel' as const }
              : { kind: 'same-input' as const };
          })();
    const existing = groups.get(key);
    if (existing) {
      existing.contexts.add(conflict.context);
      existing.reason = mergeReason(existing.reason, nextReason);
    } else {
      groups.set(key, {
        sourceIndices,
        contexts: new Set([conflict.context]),
        reason: nextReason,
      });
    }
  }
  return [...groups.values()].map(({ sourceIndices, contexts, reason }) => ({
    sourceIndices,
    contexts: [...contexts],
    reason,
  }));
}

export function planGestureConflicts(
  bindings: readonly PointerBinding[],
  entries: readonly GestureEntry[],
): GestureConflictPlan {
  const candidateIndex = entries.findIndex(
    ({ sourceIndex }) => sourceIndex === null,
  );
  if (candidateIndex < 0 || !entries[candidateIndex])
    return {
      opponents: [],
      candidateScopes: [],
      entries,
      pointerConflicts: [],
    };

  const removed = new Map<number, Set<GestureModifierScope>>();
  const opponentsBySource = new Map<number, GestureOpponent>();
  const candidateScopeSet = new Set<GestureModifierScope>();
  const iterationLimit =
    entries.reduce((count, entry) => count + entry.binding.scopes.length, 0) +
    1;

  for (let iteration = 0; iteration < iterationLimit; iteration += 1) {
    const currentEntries = remainingGestureEntries(entries, removed);
    const currentCandidateIndex = currentEntries.findIndex(
      ({ sourceIndex }) => sourceIndex === null,
    );
    const inspection = inspectMouseBindings(
      bindings,
      currentEntries.map(({ binding }) => binding),
    );
    const conflicts = inspection.conflicts.filter(
      (conflict): conflict is GestureConflict =>
        conflict.kind === 'gesture' &&
        conflict.gestureModifiers.includes(currentCandidateIndex),
    );
    if (conflicts.length === 0) break;

    const roundOpponents = new Map<number, Set<GestureModifierScope>>();
    for (const conflict of conflicts) {
      const opponentIndices = conflict.gestureModifiers.filter(
        (index) => index !== currentCandidateIndex,
      );
      const differing = opponentIndices.flatMap((index) => {
        const entry = currentEntries[index];
        return entry &&
          entry.sourceIndex !== null &&
          !sameEffect(
            entry.binding,
            currentEntries[currentCandidateIndex]!.binding,
          )
          ? [entry]
          : [];
      });
      if (differing.length === 0) continue;
      candidateScopeSet.add(conflict.scope);
      for (const entry of differing) {
        const scopes = roundOpponents.get(entry.sourceIndex!) ?? new Set();
        scopes.add(conflict.scope);
        roundOpponents.set(entry.sourceIndex!, scopes);
      }
    }

    let changed = false;
    for (const [sourceIndex, scopes] of [...roundOpponents].sort(
      ([left], [right]) => left - right,
    )) {
      const previous =
        removed.get(sourceIndex) ?? new Set<GestureModifierScope>();
      const next = union(previous, scopes);
      if (next.size > previous.size) changed = true;
      removed.set(sourceIndex, new Set(next));
      const original = entries.find(
        (entry) => entry.sourceIndex === sourceIndex,
      );
      if (!original) continue;
      const existing = opponentsBySource.get(sourceIndex);
      opponentsBySource.set(sourceIndex, {
        sourceIndex,
        binding: existing?.binding ?? original.binding,
        scopes: [...union(new Set(existing?.scopes ?? []), scopes)],
      });
    }
    if (!changed) break;
  }

  const finalEntries = remainingGestureEntries(entries, removed);
  const finalInspection = inspectMouseBindings(
    bindings,
    finalEntries.map(({ binding }) => binding),
  );

  return {
    opponents: [...opponentsBySource.values()],
    candidateScopes: [...candidateScopeSet],
    entries: finalEntries,
    pointerConflicts: pointerConflicts(finalInspection.conflicts),
  };
}

export function groupGestureConflicts(
  entries: readonly GestureEntry[],
  conflicts: readonly GestureConflict[],
): readonly GestureConflictGroup[] {
  const groups = new Map<
    string,
    { sourceIndices: readonly number[]; scopes: Set<GestureModifierScope> }
  >();
  for (const conflict of conflicts) {
    const sourceIndices = [
      ...new Set(
        conflict.gestureModifiers.flatMap((index) => {
          const sourceIndex = entries[index]?.sourceIndex;
          return sourceIndex === null || sourceIndex === undefined
            ? []
            : [sourceIndex];
        }),
      ),
    ].sort((left, right) => left - right);
    const key = sourceIndices.join(',');
    const existing = groups.get(key);
    if (existing) existing.scopes.add(conflict.scope);
    else groups.set(key, { sourceIndices, scopes: new Set([conflict.scope]) });
  }
  return [...groups.values()].map(({ sourceIndices, scopes }) => ({
    sourceIndices,
    scopes: [...scopes],
  }));
}
