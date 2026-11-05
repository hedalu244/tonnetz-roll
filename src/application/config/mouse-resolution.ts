import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import type {
  GestureModifierBinding,
  GestureModifierEffect,
  ModifierKey,
  PointerAction,
  PointerBinding,
  PointerContext,
  PointerTrigger,
} from './config';

export type PointerModifiers = Readonly<{
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  meta: boolean;
}>;
export type PointerInputTrigger = PointerTrigger | Readonly<{ kind: 'wheel' }>;
export type PointerBindingInput = Readonly<{
  context: PointerContext;
  trigger: PointerInputTrigger;
  modifiers: PointerModifiers;
  deltaX?: number;
  deltaY?: number;
}>;
export type PointerBindingError = Readonly<{
  code: 'InvalidPointerInput' | 'ConflictingPointerBinding';
  message: string;
}>;
export type ResolvedPointerBinding = Readonly<{
  action: PointerAction;
  trigger: PointerTrigger;
  consumedModifiers: readonly ModifierKey[];
}>;
export type GestureOptionInput = Readonly<{
  scope: GestureModifierBinding['scope'];
  modifiers: PointerModifiers;
  consumedModifiers: readonly ModifierKey[];
  snapEnabled: boolean;
  baseAxis: GestureOptions['axis'];
  baseSelectionOperation: GestureOptions['selectionOperation'];
}>;
export type GestureOptions = Readonly<{
  duplicate: boolean;
  axis: 'free' | 'dominant' | 'initial' | 'time' | 'pitch';
  snap: boolean;
  selectionOperation: 'replace' | 'add' | 'remove' | 'toggle';
}>;

const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
};

const keyOrder: readonly ModifierKey[] = ['ctrl', 'shift', 'alt', 'meta'];
const same = (a: unknown, b: unknown): boolean => {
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
const matches = (
  binding: PointerBinding,
  input: PointerBindingInput,
): boolean => {
  if (
    binding.context !== input.context ||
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
  return binding.modifiers.every((key) => input.modifiers[key]);
};

export function resolvePointerBinding(
  bindings: readonly PointerBinding[],
  input: PointerBindingInput,
): Result<ResolvedPointerBinding | null, PointerBindingError> {
  const validContexts: readonly string[] = [
    'roll-empty',
    'note-body',
    'note-left-edge',
    'note-right-edge',
    'velocity-tip',
    'velocity-background',
    'time-axis',
    'time-marker',
    'keyboard',
    'tonnetz-node',
    'track-row',
    'track-visibility',
    'track-solo',
    'active-gesture',
  ];
  const validModifierShape =
    input?.modifiers &&
    keyOrder.every((key) => typeof input.modifiers[key] === 'boolean') &&
    Object.keys(input.modifiers).every((key) =>
      keyOrder.includes(key as ModifierKey),
    );
  const trigger = input?.trigger;
  const validTrigger =
    !!trigger &&
    (trigger.kind === 'wheel'
      ? !('source' in trigger) ||
        ['x', 'y', 'y-or-x', 'xy'].includes(trigger.source)
      : ['click', 'double-click', 'drag', 'press'].includes(trigger.kind) &&
        ['left', 'middle', 'right'].includes(trigger.button));
  if (
    !input ||
    !validContexts.includes(input.context) ||
    !validModifierShape ||
    !validTrigger ||
    (input.deltaX !== undefined && !Number.isFinite(input.deltaX)) ||
    (input.deltaY !== undefined && !Number.isFinite(input.deltaY))
  )
    return err(
      Object.freeze({
        code: 'InvalidPointerInput',
        message: 'ポインタ入力が不正です。',
      }),
    );
  if (
    input.trigger.kind === 'wheel' &&
    (input.deltaX ?? 0) === 0 &&
    (input.deltaY ?? 0) === 0
  )
    return ok(null);
  const candidates = bindings.filter((binding) => matches(binding, input));
  const wheelRank = (binding: PointerBinding): number => {
    if (binding.trigger.kind !== 'wheel') return 0;
    if (binding.trigger.source === 'xy') return 5;
    if (binding.trigger.source === 'y-or-x') return 4;
    if (binding.action.kind === 'zoom') return 3;
    return binding.trigger.source === 'x' ? 2 : 1;
  };
  if (input.trigger.kind === 'wheel') {
    candidates.sort(
      (a, b) =>
        new Set(b.modifiers).size - new Set(a.modifiers).size ||
        wheelRank(b) - wheelRank(a),
    );
  }
  if (!candidates.length) return ok(null);
  const specificity = Math.max(
    ...candidates.map(({ modifiers }) => new Set(modifiers).size),
  );
  let top = candidates.filter(
    ({ modifiers }) => new Set(modifiers).size === specificity,
  );
  if (input.trigger.kind === 'wheel' && top.length > 1) {
    const priority = Math.max(...top.map(wheelRank));
    top = top.filter((candidate) => wheelRank(candidate) === priority);
    if (top.every(({ action }) => same(action, top[0]?.action)))
      top.sort((a, b) => {
        const order = (binding: PointerBinding): number =>
          binding.trigger.kind === 'wheel'
            ? { x: 0, y: 1, 'y-or-x': 2, xy: 3 }[binding.trigger.source]
            : 4;
        return order(a) - order(b);
      });
  }
  const first = top[0];
  if (!first) return ok(null);
  if (top.some(({ action }) => !same(action, first.action)))
    return err(
      Object.freeze({
        code: 'ConflictingPointerBinding',
        message: '割当が競合しています。',
      }),
    );
  const consumed = keyOrder.filter((key) =>
    top.some(({ modifiers }) => modifiers.includes(key)),
  );
  return ok(
    Object.freeze({
      action: deepFreeze({ ...first.action }),
      trigger: deepFreeze({ ...first.trigger }),
      consumedModifiers: Object.freeze(consumed),
    }),
  );
}

export function resolveGestureOptions(
  bindings: readonly GestureModifierBinding[],
  input: GestureOptionInput,
): Result<GestureOptions, PointerBindingError> {
  const scopes = ['input', 'move', 'resize', 'marquee', 'time-range'] as const;
  const validModifiers =
    input?.modifiers &&
    keyOrder.every((key) => typeof input.modifiers[key] === 'boolean') &&
    Object.keys(input.modifiers).every((key) =>
      keyOrder.includes(key as ModifierKey),
    );
  const validBindings =
    Array.isArray(bindings) &&
    bindings.every((binding) => {
      if (!binding || typeof binding !== 'object') return false;
      const { scope, modifiers, effect } = binding;
      if (!effect || typeof effect !== 'object') return false;
      if (
        !scopes.includes(scope) ||
        !Array.isArray(modifiers) ||
        modifiers.length === 0 ||
        modifiers.some((key) => !keyOrder.includes(key))
      )
        return false;
      if (effect.kind === 'duplicate') return scope === 'move';
      if (effect.kind === 'axis')
        return (
          scope === 'move' &&
          ['free', 'time', 'pitch', 'dominant', 'initial'].includes(
            effect.value,
          )
        );
      if (effect.kind === 'snap')
        return (
          ['input', 'move', 'resize'].includes(scope) &&
          ['on', 'off', 'toggle'].includes(effect.value)
        );
      if (effect.kind === 'selection')
        return (
          ['marquee', 'time-range'].includes(scope) &&
          ['replace', 'add', 'remove', 'toggle'].includes(effect.operation)
        );
      return false;
    });
  if (
    !input ||
    !scopes.includes(input.scope) ||
    !validModifiers ||
    !validBindings ||
    !Array.isArray(input.consumedModifiers) ||
    input.consumedModifiers.some((key) => !keyOrder.includes(key)) ||
    typeof input.snapEnabled !== 'boolean' ||
    !['free', 'time', 'pitch', 'dominant', 'initial'].includes(
      input.baseAxis,
    ) ||
    !['replace', 'add', 'remove', 'toggle'].includes(
      input.baseSelectionOperation,
    )
  )
    return err(
      Object.freeze({
        code: 'InvalidPointerInput',
        message: '補助操作の入力が不正です。',
      }),
    );
  const empty: GestureOptions = Object.freeze({
    duplicate: false,
    axis: input.baseAxis,
    snap: input.snapEnabled,
    selectionOperation: input.baseSelectionOperation,
  });
  const available = (key: ModifierKey): boolean =>
    input.modifiers[key] && !input.consumedModifiers.includes(key);
  const effects: GestureModifierBinding[] = [];
  const kinds = new Map<GestureModifierEffect['kind'], GestureModifierEffect>();
  for (const binding of bindings) {
    if (binding.scope !== input.scope || !binding.modifiers.every(available))
      continue;
    effects.push(binding);
  }
  const result: {
    duplicate: boolean;
    axis: GestureOptions['axis'];
    snap: boolean;
    selectionOperation: GestureOptions['selectionOperation'];
  } = { ...empty };
  for (const kind of ['duplicate', 'axis', 'snap', 'selection'] as const) {
    const candidates = effects.filter(({ effect }) => effect.kind === kind);
    if (!candidates.length) continue;
    const specificity = Math.max(
      ...candidates.map(({ modifiers }) => new Set(modifiers).size),
    );
    const top = candidates.filter(
      ({ modifiers }) => new Set(modifiers).size === specificity,
    );
    const chosen = top[0]?.effect;
    if (!chosen) continue;
    if (top.some(({ effect }) => !same(effect, chosen)))
      return err(
        Object.freeze({
          code: 'ConflictingPointerBinding',
          message: '補助操作が競合しています。',
        }),
      );
    kinds.set(kind, chosen);
  }
  for (const effect of kinds.values()) {
    if (!effect || typeof effect !== 'object' || !('kind' in effect)) continue;
    if (effect.kind === 'duplicate') result.duplicate = true;
    if (effect.kind === 'axis') result.axis = effect.value;
    if (effect.kind === 'snap')
      result.snap =
        effect.value === 'toggle' ? !input.snapEnabled : effect.value === 'on';
    if (effect.kind === 'selection')
      result.selectionOperation = effect.operation;
  }
  return ok(Object.freeze(result));
}
