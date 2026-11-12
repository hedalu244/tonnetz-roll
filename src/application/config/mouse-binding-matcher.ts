import type {
  GestureModifierBinding,
  GestureModifierEffect,
  GestureModifierScope,
  ModifierKey,
  PointerAction,
  PointerBinding,
  PointerContext,
  PointerTriggerAction,
  PointerTrigger,
} from './config';
import { MODIFIER_KEYS, WHEEL_SOURCES } from './config';
import { deepFreeze } from './deep-freeze';
import { normalizeBindingKey } from './key-chord';

export type PointerModifiers = Readonly<{
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
  keys?: readonly string[];
}>;
export type PointerInputTrigger = PointerTrigger | Readonly<{ kind: 'wheel' }>;
export type PointerBindingInput = Readonly<{
  context: PointerContext;
  trigger: PointerInputTrigger;
  modifiers: PointerModifiers;
  deltaX?: number;
  deltaY?: number;
}>;
export type ResolvedPointerBinding = PointerTriggerAction extends infer Pair
  ? Pair extends PointerTriggerAction
    ? Readonly<{
        action: Pair['action'];
        trigger: Pair['trigger'];
        consumedModifiers: readonly ModifierKey[];
        consumedKeys: readonly string[];
      }>
    : never
  : never;
export type IndexedPointerBinding = Readonly<{
  binding: PointerBinding;
  index: number;
}>;
export type IndexedGestureBinding = Readonly<{
  binding: GestureModifierBinding;
  index: number;
}>;
export type GestureCandidateGroup = Readonly<{
  kind: GestureModifierEffect['kind'];
  candidates: readonly IndexedGestureBinding[];
}>;
export const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const left = Object.entries(a);
  const right = Object.entries(b);
  return (
    left.length === right.length &&
    left.every(
      ([key, value]) =>
        Object.hasOwn(b, key) &&
        same(value, (b as Record<string, unknown>)[key]),
    )
  );
};
export const compareKeyNames = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

export function uniqueBindingKeys(keys: readonly string[]): readonly string[] {
  return Object.freeze([...new Set(keys)].sort(compareKeyNames));
}

export function normalizedBindingKey(key: string | undefined): string | null {
  if (key === undefined) return null;
  const normalized = normalizeBindingKey(key);
  return normalized.ok ? normalized.value : null;
}

export function normalizePressedKeys(keys: unknown): readonly string[] | null {
  if (keys === undefined) return Object.freeze([]);
  if (!Array.isArray(keys)) return null;
  const normalized: string[] = [];
  for (const key of keys) {
    if (typeof key !== 'string') return null;
    const result = normalizeBindingKey(key);
    if (!result.ok) return null;
    if (!normalized.includes(result.value)) normalized.push(result.value);
  }
  return uniqueBindingKeys(normalized);
}

export function normalizedPointerModifiers(
  modifiers: PointerModifiers | null | undefined,
): PointerModifiers | null {
  if (
    !modifiers ||
    !MODIFIER_KEYS.every((key) => typeof modifiers[key] === 'boolean') ||
    Object.keys(modifiers).some(
      (key) => key !== 'keys' && !MODIFIER_KEYS.includes(key as ModifierKey),
    )
  )
    return null;
  const keys = normalizePressedKeys(modifiers.keys);
  if (keys === null) return null;
  return Object.freeze({
    ctrl: modifiers.ctrl,
    shift: modifiers.shift,
    alt: modifiers.alt,
    meta: modifiers.meta,
    ...(keys.length ? { keys } : {}),
  });
}

function bindingSpecificity(binding: {
  modifiers: readonly ModifierKey[];
  key?: string | undefined;
}): number {
  return new Set(binding.modifiers).size + (binding.key === undefined ? 0 : 1);
}

function compareBindingStrength(
  left: { modifiers: readonly ModifierKey[]; key?: string | undefined },
  right: { modifiers: readonly ModifierKey[]; key?: string | undefined },
): number {
  const leftModifiers = new Set(left.modifiers);
  const rightModifiers = new Set(right.modifiers);
  for (const key of ['shift', 'ctrl', 'meta', 'alt'] as const) {
    if (leftModifiers.has(key) !== rightModifiers.has(key))
      return leftModifiers.has(key) ? -1 : 1;
  }
  const leftKey = normalizedBindingKey(left.key);
  const rightKey = normalizedBindingKey(right.key);
  if (leftKey === rightKey) return 0;
  if (leftKey === null) return 1;
  if (rightKey === null) return -1;
  return compareKeyNames(leftKey, rightKey);
}

function strongestBindings<T>(
  candidates: readonly T[],
  getBinding: (candidate: T) => {
    modifiers: readonly ModifierKey[];
    key?: string | undefined;
  },
): readonly T[] {
  if (candidates.length < 2) return candidates;
  let strongest = getBinding(candidates[0]!);
  for (const candidate of candidates.slice(1)) {
    const binding = getBinding(candidate);
    if (compareBindingStrength(binding, strongest) < 0) strongest = binding;
  }
  return candidates.filter(
    (candidate) =>
      compareBindingStrength(getBinding(candidate), strongest) === 0,
  );
}

const matches = (
  binding: PointerBinding,
  input: PointerBindingInput,
): boolean => {
  if (
    !binding.contexts.includes(input.context) ||
    binding.trigger.kind !== input.trigger.kind
  )
    return false;
  if (binding.trigger.kind === 'wheel' && input.trigger.kind === 'wheel') {
    const dx = input.deltaX ?? 0;
    const dy = input.deltaY ?? 0;
    const source = binding.trigger.source;
    if (
      (source === 'x' && dx === 0) ||
      (source === 'y' && dy === 0) ||
      (source === 'xy' && dx === 0 && dy === 0) ||
      (source === 'y-or-x' && dx === 0 && dy === 0)
    )
      return false;
  } else if (!same(binding.trigger, input.trigger)) return false;
  const key = normalizedBindingKey(binding.key);
  return (
    (binding.key === undefined || key !== null) &&
    binding.modifiers.every((modifier) => input.modifiers[modifier]) &&
    (key === null || (input.modifiers.keys ?? []).includes(key))
  );
};

const wheelRank = (binding: PointerBinding): number => {
  if (binding.trigger.kind !== 'wheel') return 0;
  if (binding.trigger.source === 'xy') return 5;
  if (binding.trigger.source === 'y-or-x') return 4;
  if (binding.action.kind === 'zoom') return 3;
  return binding.trigger.source === 'x' ? 2 : 1;
};

const hasDifferentValues = <T>(
  candidates: readonly T[],
  getValue: (candidate: T) => unknown,
): boolean =>
  candidates.some(
    (candidate) => !same(getValue(candidate), getValue(candidates[0]!)),
  );

export function selectPointerCandidates(
  bindings: readonly IndexedPointerBinding[],
  input: PointerBindingInput,
): readonly IndexedPointerBinding[] {
  const candidates = bindings.filter(({ binding }) => matches(binding, input));
  if (!candidates.length) return [];
  const specificity = Math.max(
    ...candidates.map(({ binding }) => bindingSpecificity(binding)),
  );
  let top = candidates.filter(
    ({ binding }) => bindingSpecificity(binding) === specificity,
  );
  if (input.trigger.kind === 'wheel' && top.length > 1) {
    const priority = Math.max(...top.map(({ binding }) => wheelRank(binding)));
    top = top.filter(({ binding }) => wheelRank(binding) === priority);
    if (
      top.every(({ binding }) => same(binding.action, top[0]?.binding.action))
    )
      top = [...top].sort((a, b) => {
        const order = (binding: PointerBinding): number =>
          binding.trigger.kind === 'wheel'
            ? WHEEL_SOURCES.indexOf(binding.trigger.source)
            : 4;
        return order(a.binding) - order(b.binding);
      });
  }
  if (hasDifferentValues(top, ({ binding }) => binding.action))
    top = [...strongestBindings(top, ({ binding }) => binding)];
  return top;
}

export function selectGestureCandidates(
  bindings: readonly IndexedGestureBinding[],
  scope: GestureModifierScope,
  modifiers: PointerModifiers,
  consumedModifiers: readonly ModifierKey[],
  consumedKeys: readonly string[],
): readonly GestureCandidateGroup[] {
  const available = (key: ModifierKey): boolean =>
    modifiers[key] && !consumedModifiers.includes(key);
  const availableKeys = new Set(
    (modifiers.keys ?? []).filter((key) => !consumedKeys.includes(key)),
  );
  const result: GestureCandidateGroup[] = [];
  for (const kind of ['duplicate', 'axis', 'snap', 'selection'] as const) {
    const candidates = bindings.filter(
      ({ binding }) =>
        binding.scopes.includes(scope) &&
        binding.effect.kind === kind &&
        binding.modifiers.every(available) &&
        (binding.key === undefined ||
          availableKeys.has(normalizedBindingKey(binding.key) ?? '')),
    );
    if (!candidates.length) continue;
    const specificity = Math.max(
      ...candidates.map(({ binding }) => bindingSpecificity(binding)),
    );
    result.push({
      kind,
      candidates: selectStrongestGestureCandidates(
        candidates.filter(
          ({ binding }) => bindingSpecificity(binding) === specificity,
        ),
      ),
    });
  }
  return result;
}

function selectStrongestGestureCandidates(
  candidates: readonly IndexedGestureBinding[],
): readonly IndexedGestureBinding[] {
  if (!hasDifferentValues(candidates, ({ binding }) => binding.effect))
    return candidates;
  return strongestBindings(candidates, ({ binding }) => binding);
}

export const hasPointerConflict = (
  candidates: readonly IndexedPointerBinding[],
): boolean =>
  candidates.some(
    ({ binding }) => !same(binding.action, candidates[0]?.binding.action),
  );

export const hasGestureConflict = (group: GestureCandidateGroup): boolean =>
  group.candidates.some(
    ({ binding }) => !same(binding.effect, group.candidates[0]?.binding.effect),
  );

export type PointerCandidateResolution =
  | Readonly<{ kind: 'none' }>
  | Readonly<{ kind: 'conflict' }>
  | Readonly<{
      kind: 'resolved';
      candidates: readonly IndexedPointerBinding[];
      value: ResolvedPointerBinding;
    }>;

function gestureScopeForAction(
  action: PointerAction,
): GestureModifierScope | null {
  if (action.kind === 'input-note') return 'input';
  if (action.kind === 'move-note') return 'move';
  if (action.kind === 'resize-left' || action.kind === 'resize-right')
    return 'resize';
  if (action.kind === 'marquee') return 'marquee';
  if (action.kind === 'time-range') return 'time-range';
  return null;
}

export function resolvePointerCandidates(
  bindings: readonly IndexedPointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
  input: PointerBindingInput,
): PointerCandidateResolution {
  const candidates = selectPointerCandidates(bindings, input);
  if (!candidates.length) return { kind: 'none' };
  if (hasPointerConflict(candidates)) return { kind: 'conflict' };

  const first = candidates[0]!.binding;
  const consumedModifiers = MODIFIER_KEYS.filter((key) =>
    candidates.some(({ binding }) => binding.modifiers.includes(key)),
  );
  const consumedKeys = [
    ...new Set(
      candidates.flatMap(({ binding }) => {
        const key = normalizedBindingKey(binding.key);
        return key === null ? [] : [key];
      }),
    ),
  ].sort(compareKeyNames);
  if (candidates.some(({ binding }) => binding.exact === true)) {
    const allowed = new Set(consumedModifiers);
    const allowedKeys = new Set(consumedKeys);
    const scope = gestureScopeForAction(first.action);
    if (scope !== null)
      for (const binding of gestureModifiers)
        if (binding.scopes.includes(scope)) {
          for (const key of binding.modifiers) allowed.add(key);
          const key = normalizedBindingKey(binding.key);
          if (key !== null) allowedKeys.add(key);
        }
    if (
      MODIFIER_KEYS.some((key) => input.modifiers[key] && !allowed.has(key)) ||
      (input.modifiers.keys ?? []).some((key) => !allowedKeys.has(key))
    )
      return { kind: 'none' };
  }

  const { contexts, modifiers, key, exact, ...inputBinding } = first;
  const value = deepFreeze({
    ...structuredClone(inputBinding),
    consumedModifiers: Object.freeze(consumedModifiers),
    consumedKeys: Object.freeze(consumedKeys),
  });
  return {
    kind: 'resolved',
    candidates,
    value,
  };
}
