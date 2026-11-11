import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import type {
  GestureModifierBinding,
  GestureModifierEffect,
  GestureModifierScope,
  ModifierKey,
  PointerAction,
  PointerBinding,
  PointerButton,
  PointerContext,
  PointerTrigger,
  ShortcutCommand,
} from './config';
import { normalizeBindingKey } from './key-chord';

type InspectionPointerTrigger = PointerTrigger | Readonly<{ kind: 'wheel' }>;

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
export type PointerBindingError = Readonly<{
  code: 'InvalidPointerInput' | 'ConflictingPointerBinding';
  message: string;
}>;
export type ResolvedPointerBinding = Readonly<{
  action: PointerAction;
  trigger: PointerTrigger;
  consumedModifiers: readonly ModifierKey[];
  consumedKeys: readonly string[];
}>;
export type GestureOptionInput = Readonly<{
  scope: GestureModifierScope;
  modifiers: PointerModifiers;
  consumedModifiers: readonly ModifierKey[];
  consumedKeys?: readonly string[];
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

export type MouseBindingConflict =
  | Readonly<{
      kind: 'start';
      context: PointerContext;
      trigger: InspectionPointerTrigger;
      wheel: 'x' | 'y' | 'xy' | null;
      modifiers: PointerModifiers;
      bindings: readonly number[];
    }>
  | Readonly<{
      kind: 'click-double-click';
      context: PointerContext;
      button: PointerButton;
      modifiers: PointerModifiers;
      bindings: readonly number[];
    }>
  | Readonly<{
      kind: 'gesture';
      scope: GestureModifierScope;
      modifiers: PointerModifiers;
      gestureModifiers: readonly number[];
    }>;

export type MouseBindingInspection = Readonly<{
  unsupportedBindings: readonly number[];
  unsupportedGestureModifiers: readonly number[];
  conflicts: readonly MouseBindingConflict[];
}>;

const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
};

const keyOrder: readonly ModifierKey[] = ['ctrl', 'shift', 'alt', 'meta'];
const scopeOrder: readonly GestureModifierScope[] = [
  'input',
  'move',
  'resize',
  'marquee',
  'time-range',
];
const validContexts: readonly PointerContext[] = [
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
const allowedActions: Readonly<
  Record<PointerContext, readonly PointerAction['kind'][]>
> = {
  'roll-empty': [
    'input-note',
    'clear-selection',
    'marquee',
    'pan',
    'zoom',
    'menu',
    'command',
  ],
  'note-body': [
    'select',
    'move-note',
    'resize-left',
    'resize-right',
    'marquee',
    'velocity-drag',
    'delete-note',
    'velocity-wheel',
    'pan',
    'zoom',
    'menu',
    'command',
  ],
  'note-left-edge': [
    'select',
    'move-note',
    'resize-left',
    'resize-right',
    'marquee',
    'velocity-drag',
    'velocity-wheel',
    'delete-note',
    'pan',
    'zoom',
    'menu',
    'command',
  ],
  'note-right-edge': [
    'select',
    'move-note',
    'resize-right',
    'resize-left',
    'marquee',
    'velocity-drag',
    'velocity-wheel',
    'delete-note',
    'pan',
    'zoom',
    'menu',
    'command',
  ],
  'velocity-tip': [
    'velocity-drag',
    'velocity-wheel',
    'pan',
    'zoom',
    'menu',
    'command',
  ],
  'velocity-background': [
    'velocity-curve',
    'clear-selection',
    'pan',
    'zoom',
    'menu',
    'command',
  ],
  'time-axis': [
    'head-scrub',
    'time-range',
    'loop-range',
    'loop-clear',
    'pan',
    'zoom',
    'menu',
    'command',
  ],
  'time-marker': [
    'head-scrub',
    'time-range',
    'loop-range',
    'loop-clear',
    'pan',
    'zoom',
    'menu',
    'command',
  ],
  keyboard: ['input-note', 'select', 'pan', 'zoom', 'menu', 'command'],
  'tonnetz-node': ['input-note', 'select', 'pan', 'zoom', 'menu', 'command'],
  'track-row': [
    'select-track',
    'rename-track',
    'reorder-track',
    'toggle-track-visibility',
    'toggle-track-solo',
    'solo-track',
    'show-only-track',
    'command',
  ],
  'track-visibility': ['toggle-track-visibility', 'show-only-track', 'command'],
  'track-solo': ['toggle-track-solo', 'solo-track', 'command'],
  'active-gesture': ['cancel'],
};
const allowedTriggers: Readonly<
  Record<PointerContext, readonly PointerTrigger['kind'][]>
> = {
  'roll-empty': ['click', 'double-click', 'drag', 'wheel'],
  'note-body': ['click', 'double-click', 'drag', 'wheel'],
  'note-left-edge': ['click', 'double-click', 'drag', 'wheel'],
  'note-right-edge': ['click', 'double-click', 'drag', 'wheel'],
  'velocity-tip': ['click', 'double-click', 'drag', 'wheel'],
  'velocity-background': ['click', 'double-click', 'drag', 'wheel'],
  'time-axis': ['click', 'double-click', 'drag', 'wheel'],
  'time-marker': ['click', 'double-click', 'drag', 'wheel'],
  keyboard: ['click', 'double-click', 'drag', 'wheel'],
  'tonnetz-node': ['click', 'double-click', 'drag', 'wheel'],
  'track-row': ['click', 'double-click', 'drag'],
  'track-visibility': ['click', 'double-click'],
  'track-solo': ['click', 'double-click'],
  'active-gesture': ['press'],
};

function normalizeByOrder<T extends string>(
  values: readonly T[],
  order: readonly T[],
): readonly T[] {
  const unique = [...new Set(values)];
  const originalOrder = new Map(unique.map((value, index) => [value, index]));
  return Object.freeze(
    unique.sort((left, right) => {
      const leftRank = order.indexOf(left);
      const rightRank = order.indexOf(right);
      const normalizedLeftRank = leftRank < 0 ? order.length : leftRank;
      const normalizedRightRank = rightRank < 0 ? order.length : rightRank;
      return (
        normalizedLeftRank - normalizedRightRank ||
        (originalOrder.get(left) ?? 0) - (originalOrder.get(right) ?? 0)
      );
    }),
  );
}

export function normalizePointerBindings(
  bindings: readonly PointerBinding[],
): readonly PointerBinding[] {
  return deepFreeze(
    bindings.map((binding): PointerBinding => {
      const { contexts, trigger, modifiers, key, exact, action, ...other } =
        binding;
      const normalizedKey =
        key === undefined ? undefined : normalizeBindingKey(key);
      return {
        ...other,
        contexts: normalizeByOrder(contexts, validContexts),
        trigger: { ...trigger },
        modifiers: normalizeByOrder(modifiers, keyOrder),
        ...(key === undefined
          ? {}
          : { key: normalizedKey?.ok ? normalizedKey.value : key }),
        ...(exact === true ? { exact: true } : {}),
        action: { ...action },
      };
    }),
  );
}

export function normalizeGestureModifierBindings(
  bindings: readonly GestureModifierBinding[],
): readonly GestureModifierBinding[] {
  return deepFreeze(
    bindings.map((binding): GestureModifierBinding => {
      const { scopes, modifiers, key, effect, ...other } = binding;
      const normalizedKey =
        key === undefined ? undefined : normalizeBindingKey(key);
      return {
        ...other,
        scopes: normalizeByOrder(scopes, scopeOrder),
        modifiers: normalizeByOrder(modifiers, keyOrder),
        ...(key === undefined
          ? {}
          : { key: normalizedKey?.ok ? normalizedKey.value : key }),
        effect: { ...effect },
      };
    }),
  );
}

function isAllowedBindingKey(key: unknown): boolean {
  return (
    key === undefined ||
    (typeof key === 'string' && normalizeBindingKey(key).ok)
  );
}

function isAllowedPointerBindingAtContext(
  binding: PointerBinding,
  context: PointerContext,
): boolean {
  if (!binding || typeof binding !== 'object') return false;
  const { trigger, action } = binding;
  if (
    !validContexts.includes(context) ||
    !trigger ||
    !action ||
    !allowedActions[context].includes(action.kind) ||
    !allowedTriggers[context].includes(trigger.kind)
  )
    return false;

  if (action.kind === 'pan') {
    if (context === 'keyboard' && action.axis !== 'pitch') return false;
    if (
      context === 'tonnetz-node' &&
      !['pitch', 'tonnetz-x'].includes(action.axis)
    )
      return false;
    if (
      ['time-axis', 'time-marker'].includes(context) &&
      action.axis !== 'time'
    )
      return false;
    if (action.axis === 'tonnetz-x' && context !== 'tonnetz-node') return false;
    if (
      action.axis === 'both' &&
      ![
        'roll-empty',
        'note-body',
        'note-left-edge',
        'note-right-edge',
      ].includes(context)
    )
      return false;
  }
  if (action.kind === 'zoom') {
    if (
      ['keyboard', 'tonnetz-node'].includes(context) &&
      action.axis !== 'pitch'
    )
      return false;
    if (
      ['time-axis', 'time-marker'].includes(context) &&
      action.axis !== 'time'
    )
      return false;
  }
  if (trigger.kind === 'wheel') {
    if (trigger.source === 'xy')
      return action.kind === 'pan' && action.axis === 'both';
    return (
      (action.kind === 'pan' ||
        action.kind === 'zoom' ||
        action.kind === 'velocity-wheel') &&
      !(action.kind === 'pan' && action.axis === 'both') &&
      !(action.kind === 'zoom' && 'inputAxis' in action)
    );
  }
  if (trigger.kind === 'press')
    return context === 'active-gesture' && action.kind === 'cancel';
  if (action.kind === 'pan') return trigger.kind === 'drag';
  if (action.kind === 'zoom')
    return trigger.kind === 'drag' && 'inputAxis' in action;
  if (action.kind === 'velocity-wheel') return false;
  if (action.kind === 'menu') return trigger.kind === 'click';
  if (action.kind === 'command')
    return trigger.kind === 'click' || trigger.kind === 'double-click';
  if (action.kind === 'input-note')
    return ['click', 'double-click', 'drag'].includes(trigger.kind);
  if (
    [
      'move-note',
      'resize-left',
      'resize-right',
      'marquee',
      'velocity-drag',
      'velocity-curve',
      'reorder-track',
      'time-range',
      'loop-range',
    ].includes(action.kind)
  )
    return trigger.kind === 'drag';
  if (
    [
      'delete-note',
      'clear-selection',
      'select-track',
      'rename-track',
      'toggle-track-visibility',
      'toggle-track-solo',
      'solo-track',
      'show-only-track',
      'loop-clear',
      'select',
    ].includes(action.kind)
  )
    return trigger.kind === 'click' || trigger.kind === 'double-click';
  if (action.kind === 'head-scrub')
    return ['click', 'double-click', 'drag'].includes(trigger.kind);
  return (
    trigger.kind === 'click' ||
    trigger.kind === 'double-click' ||
    trigger.kind === 'drag'
  );
}

export function isAllowedPointerBinding(binding: PointerBinding): boolean {
  if (
    !binding ||
    typeof binding !== 'object' ||
    !Array.isArray(binding.contexts) ||
    binding.contexts.length === 0 ||
    !Array.isArray(binding.modifiers) ||
    binding.modifiers.some((key) => !keyOrder.includes(key)) ||
    (Object.hasOwn(binding, 'exact') && typeof binding.exact !== 'boolean') ||
    !isAllowedBindingKey(binding.key)
  )
    return false;
  return binding.contexts.every((context) =>
    isAllowedPointerBindingAtContext(binding, context),
  );
}

function isAllowedGestureModifierBindingAtScope(
  binding: GestureModifierBinding,
  scope: GestureModifierScope,
): boolean {
  if (!binding || typeof binding !== 'object') return false;
  const { modifiers, effect } = binding;
  if (
    !['input', 'move', 'resize', 'marquee', 'time-range'].includes(scope) ||
    !Array.isArray(modifiers) ||
    modifiers.some((key) => !keyOrder.includes(key)) ||
    !isAllowedBindingKey(binding.key) ||
    !effect ||
    typeof effect !== 'object'
  )
    return false;
  if (effect.kind === 'duplicate') return scope === 'move';
  if (effect.kind === 'axis')
    return (
      scope === 'move' &&
      ['free', 'time', 'pitch', 'dominant', 'initial'].includes(effect.value)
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
}

export function isAllowedGestureModifierBinding(
  binding: GestureModifierBinding,
): boolean {
  if (
    !binding ||
    typeof binding !== 'object' ||
    !Array.isArray(binding.scopes) ||
    binding.scopes.length === 0 ||
    !Array.isArray(binding.modifiers) ||
    !isAllowedBindingKey(binding.key) ||
    (binding.key === undefined &&
      (!Array.isArray(binding.modifiers) || binding.modifiers.length === 0))
  )
    return false;
  return binding.scopes.every((scope) =>
    isAllowedGestureModifierBindingAtScope(binding, scope),
  );
}

type IndexedPointerBinding = Readonly<{
  binding: PointerBinding;
  index: number;
}>;
type IndexedGestureBinding = Readonly<{
  binding: GestureModifierBinding;
  index: number;
}>;
type PointerCandidateInput = Readonly<{
  context: PointerContext;
  trigger: PointerInputTrigger;
  modifiers: PointerModifiers;
  deltaX?: number;
  deltaY?: number;
}>;
type GestureCandidateGroup = Readonly<{
  kind: GestureModifierEffect['kind'];
  candidates: readonly IndexedGestureBinding[];
}>;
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
const compareKeyNames = (left: string, right: string): number =>
  left < right ? -1 : left > right ? 1 : 0;

function normalizedBindingKey(key: string | undefined): string | null {
  if (key === undefined) return null;
  const normalized = normalizeBindingKey(key);
  return normalized.ok ? normalized.value : null;
}

function normalizePressedKeys(keys: unknown): readonly string[] | null {
  if (keys === undefined) return Object.freeze([]);
  if (!Array.isArray(keys)) return null;
  const normalized: string[] = [];
  for (const key of keys) {
    if (typeof key !== 'string') return null;
    const result = normalizeBindingKey(key);
    if (!result.ok) return null;
    if (!normalized.includes(result.value)) normalized.push(result.value);
  }
  return Object.freeze(normalized.sort(compareKeyNames));
}

function normalizedPointerModifiers(
  modifiers: PointerModifiers | null | undefined,
): PointerModifiers | null {
  if (
    !modifiers ||
    !keyOrder.every((key) => typeof modifiers[key] === 'boolean') ||
    Object.keys(modifiers).some(
      (key) => key !== 'keys' && !keyOrder.includes(key as ModifierKey),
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
  key?: string;
}): number {
  return new Set(binding.modifiers).size + (binding.key === undefined ? 0 : 1);
}

function compareBindingStrength(
  left: { modifiers: readonly ModifierKey[]; key?: string },
  right: { modifiers: readonly ModifierKey[]; key?: string },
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
    key?: string;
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

function selectPointerCandidates(
  bindings: readonly IndexedPointerBinding[],
  input: PointerCandidateInput,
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
            ? { x: 0, y: 1, 'y-or-x': 2, xy: 3 }[binding.trigger.source]
            : 4;
        return order(a.binding) - order(b.binding);
      });
  }
  if (hasDifferentValues(top, ({ binding }) => binding.action))
    top = [...strongestBindings(top, ({ binding }) => binding)];
  return top;
}

function selectGestureCandidates(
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

const hasPointerConflict = (
  candidates: readonly IndexedPointerBinding[],
): boolean =>
  candidates.some(
    ({ binding }) => !same(binding.action, candidates[0]?.binding.action),
  );

const hasGestureConflict = (group: GestureCandidateGroup): boolean =>
  group.candidates.some(
    ({ binding }) => !same(binding.effect, group.candidates[0]?.binding.effect),
  );

type PointerCandidateResolution =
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

function resolvePointerCandidates(
  bindings: readonly IndexedPointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
  input: PointerCandidateInput,
): PointerCandidateResolution {
  const candidates = selectPointerCandidates(bindings, input);
  if (!candidates.length) return { kind: 'none' };
  if (hasPointerConflict(candidates)) return { kind: 'conflict' };

  const first = candidates[0]!.binding;
  const consumedModifiers = keyOrder.filter((key) =>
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
      keyOrder.some((key) => input.modifiers[key] && !allowed.has(key)) ||
      (input.modifiers.keys ?? []).some((key) => !allowedKeys.has(key))
    )
      return { kind: 'none' };
  }

  return {
    kind: 'resolved',
    candidates,
    value: Object.freeze({
      action: deepFreeze({ ...first.action }),
      trigger: deepFreeze({ ...first.trigger }),
      consumedModifiers: Object.freeze(consumedModifiers),
      consumedKeys: Object.freeze(consumedKeys),
    }),
  };
}

const modifierState = (
  mask: number,
  keys: readonly string[] = [],
): PointerModifiers => ({
  ctrl: Boolean(mask & 1),
  shift: Boolean(mask & 2),
  alt: Boolean(mask & 4),
  meta: Boolean(mask & 8),
  ...(keys.length ? { keys } : {}),
});

function keyStates(keys: readonly string[]): readonly (readonly string[])[] {
  const states: string[][] = [[]];
  for (let index = 0; index < keys.length; index += 1) {
    states.push([keys[index]!]);
    for (let next = index + 1; next < keys.length; next += 1)
      states.push([keys[index]!, keys[next]!]);
  }
  return states;
}

const pointerRows = (
  candidates: readonly IndexedPointerBinding[],
): readonly number[] =>
  [...new Set(candidates.map(({ index }) => index))].sort((a, b) => a - b);

function inspectPointerConflicts(
  bindings: readonly IndexedPointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
): MouseBindingConflict[] {
  const conflicts: MouseBindingConflict[] = [];
  const inputs: {
    context: PointerContext;
    trigger: InspectionPointerTrigger;
  }[] = [];
  for (const { binding } of bindings) {
    for (const context of binding.contexts) {
      const trigger: InspectionPointerTrigger =
        'button' in binding.trigger
          ? { kind: binding.trigger.kind, button: binding.trigger.button }
          : { kind: 'wheel' };
      if (
        !inputs.some(
          (input) => input.context === context && same(input.trigger, trigger),
        )
      )
        inputs.push({ context, trigger });
    }
  }

  for (const { context, trigger } of inputs) {
    const keys = [
      ...new Set(
        bindings.flatMap(({ binding }) => {
          if (
            !binding.contexts.includes(context) ||
            binding.trigger.kind !== trigger.kind ||
            (trigger.kind !== 'wheel' &&
              binding.trigger.kind !== 'wheel' &&
              !same(binding.trigger, trigger))
          )
            return [];
          const key = normalizedBindingKey(binding.key);
          return key === null ? [] : [key];
        }),
      ),
    ].sort(compareKeyNames);
    const wheelInputs =
      trigger.kind === 'wheel'
        ? [
            { wheel: 'y' as const, deltaX: 0, deltaY: 1 },
            { wheel: 'x' as const, deltaX: 1, deltaY: 0 },
            { wheel: 'xy' as const, deltaX: 1, deltaY: 1 },
          ]
        : [{ wheel: null, deltaX: 1, deltaY: 1 }];
    for (const wheelInput of wheelInputs)
      for (const keysForState of keyStates(keys))
        for (let mask = 0; mask < 16; mask += 1) {
          const modifiers = modifierState(mask, keysForState);
          const candidates = selectPointerCandidates(bindings, {
            context,
            trigger,
            modifiers,
            deltaX: wheelInput.deltaX,
            deltaY: wheelInput.deltaY,
          });
          if (!hasPointerConflict(candidates)) continue;
          conflicts.push({
            kind: 'start',
            context,
            trigger,
            wheel: wheelInput.wheel,
            modifiers,
            bindings: pointerRows(candidates),
          });
        }
  }

  const clickInputs: { context: PointerContext; button: PointerButton }[] = [];
  for (const { binding } of bindings) {
    for (const context of binding.contexts) {
      const trigger = binding.trigger;
      if (
        !('button' in trigger) ||
        (trigger.kind !== 'click' && trigger.kind !== 'double-click')
      )
        continue;
      const clickButton = trigger.button;
      if (
        !clickInputs.some(
          (input) => input.context === context && input.button === clickButton,
        )
      )
        clickInputs.push({ context, button: clickButton });
    }
  }
  const mutatingClickKinds = new Set([
    'input-note',
    'delete-note',
    'rename-track',
    'reorder-track',
    'toggle-track-visibility',
    'toggle-track-solo',
    'solo-track',
    'show-only-track',
  ]);
  const mutatingCommands = new Set<ShortcutCommand>([
    'open-project',
    'delete-selection',
    'undo',
    'redo',
    'toggle-edit-track-mute',
    'toggle-edit-track-solo',
    'transpose-up',
    'transpose-down',
    'transpose-octave-up',
    'transpose-octave-down',
    'move-selection-left',
    'move-selection-right',
    'shorten-selection',
    'lengthen-selection',
    'velocity-up',
    'velocity-down',
    'velocity-up-fine',
    'velocity-down-fine',
    'quantize-selection',
    'split-at-head',
    'join-selection',
    'move-selection-to-edit-track',
    'cut',
    'paste',
    'duplicate',
  ]);
  for (const { context, button } of clickInputs) {
    const keys = [
      ...new Set(
        bindings.flatMap(({ binding }) => {
          if (
            !binding.contexts.includes(context) ||
            !('button' in binding.trigger) ||
            binding.trigger.button !== button ||
            !['click', 'double-click'].includes(binding.trigger.kind)
          )
            return [];
          const key = normalizedBindingKey(binding.key);
          return key === null ? [] : [key];
        }),
      ),
    ].sort(compareKeyNames);
    for (const keysForState of keyStates(keys))
      for (let mask = 0; mask < 16; mask += 1) {
        const modifiers = modifierState(mask, keysForState);
        const clickResolution = resolvePointerCandidates(
          bindings,
          gestureModifiers,
          {
            context,
            trigger: { kind: 'click', button },
            modifiers,
          },
        );
        const doubleResolution = resolvePointerCandidates(
          bindings,
          gestureModifiers,
          {
            context,
            trigger: { kind: 'double-click', button },
            modifiers,
          },
        );
        if (
          clickResolution.kind !== 'resolved' ||
          doubleResolution.kind !== 'resolved'
        )
          continue;
        const clickAction = clickResolution.value.action;
        const mutatesProjectOrTrack =
          mutatingClickKinds.has(clickAction.kind) ||
          (clickAction.kind === 'command' &&
            mutatingCommands.has(clickAction.command));
        const requiresImmediateRelease =
          clickAction.kind === 'menu' ||
          (clickAction.kind === 'command' &&
            ['save-project', 'save-project-as', 'open-project'].includes(
              clickAction.command,
            ));
        if (!mutatesProjectOrTrack && !requiresImmediateRelease) continue;
        conflicts.push({
          kind: 'click-double-click',
          context,
          button,
          modifiers,
          bindings: pointerRows([
            ...clickResolution.candidates,
            ...doubleResolution.candidates,
          ]),
        });
      }
  }
  return conflicts;
}

function inspectGestureConflicts(
  bindings: readonly IndexedGestureBinding[],
): MouseBindingConflict[] {
  const conflicts: MouseBindingConflict[] = [];
  for (const scope of [
    'input',
    'move',
    'resize',
    'marquee',
    'time-range',
  ] as const) {
    const keys = [
      ...new Set(
        bindings.flatMap(({ binding }) => {
          if (!binding.scopes.includes(scope)) return [];
          const key = normalizedBindingKey(binding.key);
          return key === null ? [] : [key];
        }),
      ),
    ].sort(compareKeyNames);
    for (const keysForState of keyStates(keys))
      for (let mask = 0; mask < 16; mask += 1) {
        const modifiers = modifierState(mask, keysForState);
        const groups = selectGestureCandidates(
          bindings,
          scope,
          modifiers,
          [],
          [],
        );
        const conflictingRows = groups
          .filter(hasGestureConflict)
          .flatMap(({ candidates }) => candidates.map(({ index }) => index));
        if (!conflictingRows.length) continue;
        conflicts.push({
          kind: 'gesture',
          scope,
          modifiers,
          gestureModifiers: [...new Set(conflictingRows)].sort((a, b) => a - b),
        });
      }
  }
  return conflicts;
}

export function inspectMouseBindings(
  bindings: readonly PointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
): MouseBindingInspection {
  const unsupportedBindings = bindings.flatMap((binding, index) =>
    isAllowedPointerBinding(binding) ? [] : [index],
  );
  const unsupportedGestureModifiers = gestureModifiers.flatMap(
    (binding, index) =>
      isAllowedGestureModifierBinding(binding) ? [] : [index],
  );
  const supportedBindings = bindings.flatMap((binding, index) =>
    isAllowedPointerBinding(binding)
      ? binding.contexts.map((context) => ({
          binding: { ...binding, contexts: [context] },
          index,
        }))
      : [],
  );
  const supportedGestureModifiers = gestureModifiers.flatMap(
    (binding, index) =>
      isAllowedGestureModifierBinding(binding)
        ? binding.scopes.map((scope) => ({
            binding: { ...binding, scopes: [scope] },
            index,
          }))
        : [],
  );
  return deepFreeze({
    unsupportedBindings,
    unsupportedGestureModifiers,
    conflicts: [
      ...inspectPointerConflicts(
        supportedBindings,
        supportedGestureModifiers.map(({ binding }) => binding),
      ),
      ...inspectGestureConflicts(supportedGestureModifiers),
    ],
  });
}

export function pointerBindingKeys(
  bindings: readonly PointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
): readonly string[] {
  return Object.freeze(
    [
      ...new Set(
        [...bindings, ...gestureModifiers].flatMap((binding) => {
          const key = normalizedBindingKey(binding.key);
          return key === null ? [] : [key];
        }),
      ),
    ].sort(compareKeyNames),
  );
}

export function resolvePointerBinding(
  bindings: readonly PointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
  input: PointerBindingInput,
): Result<ResolvedPointerBinding | null, PointerBindingError> {
  const modifiers = normalizedPointerModifiers(input?.modifiers);
  const trigger = input?.trigger;
  const validGestureModifiers =
    Array.isArray(gestureModifiers) &&
    gestureModifiers.every(isAllowedGestureModifierBinding);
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
    modifiers === null ||
    !validTrigger ||
    !validGestureModifiers ||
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
  const resolution = resolvePointerCandidates(
    bindings.map((binding, index) => ({ binding, index })),
    gestureModifiers,
    { ...input, modifiers },
  );
  if (resolution.kind === 'none') return ok(null);
  if (resolution.kind === 'conflict')
    return err(
      Object.freeze({
        code: 'ConflictingPointerBinding',
        message: '割当が競合しています。',
      }),
    );
  return ok(resolution.value);
}

export function resolveGestureOptions(
  bindings: readonly GestureModifierBinding[],
  input: GestureOptionInput,
): Result<GestureOptions, PointerBindingError> {
  const scopes = ['input', 'move', 'resize', 'marquee', 'time-range'] as const;
  const modifiers = normalizedPointerModifiers(input?.modifiers);
  const consumedKeys = normalizePressedKeys(input?.consumedKeys);
  const validBindings =
    Array.isArray(bindings) && bindings.every(isAllowedGestureModifierBinding);
  if (
    !input ||
    !scopes.includes(input.scope) ||
    modifiers === null ||
    consumedKeys === null ||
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
  const groups = selectGestureCandidates(
    bindings.map((binding, index) => ({ binding, index })),
    input.scope,
    modifiers,
    input.consumedModifiers,
    consumedKeys,
  );
  const result: {
    duplicate: boolean;
    axis: GestureOptions['axis'];
    snap: boolean;
    selectionOperation: GestureOptions['selectionOperation'];
  } = { ...empty };
  for (const group of groups) {
    const chosen = group.candidates[0]?.binding.effect;
    if (!chosen) continue;
    if (hasGestureConflict(group))
      return err(
        Object.freeze({
          code: 'ConflictingPointerBinding',
          message: '補助操作が競合しています。',
        }),
      );
    if (chosen.kind === 'duplicate') result.duplicate = true;
    if (chosen.kind === 'axis') result.axis = chosen.value;
    if (chosen.kind === 'snap')
      result.snap =
        chosen.value === 'toggle' ? !input.snapEnabled : chosen.value === 'on';
    if (chosen.kind === 'selection')
      result.selectionOperation = chosen.operation;
  }
  return ok(Object.freeze(result));
}
