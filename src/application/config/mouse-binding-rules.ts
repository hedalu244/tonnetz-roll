import type {
  GestureModifierBinding,
  GestureModifierScope,
  ModifierKey,
  PointerAction,
  PointerBinding,
  PointerContext,
  PointerTrigger,
} from './config';
import { deepFreeze } from './deep-freeze';
import { normalizeBindingKey } from './key-chord';

export const keyOrder: readonly ModifierKey[] = [
  'ctrl',
  'shift',
  'alt',
  'meta',
];
export const scopeOrder: readonly GestureModifierScope[] = [
  'input',
  'move',
  'resize',
  'marquee',
  'time-range',
];
export const validContexts: readonly PointerContext[] = [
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
  const { effect } = binding;
  if (effect.kind === 'duplicate') return scope === 'move';
  if (effect.kind === 'axis') return scope === 'move';
  if (effect.kind === 'snap')
    return ['input', 'move', 'resize'].includes(scope);
  if (effect.kind === 'selection')
    return ['marquee', 'time-range'].includes(scope);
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
    !binding.scopes.every((scope) => scopeOrder.includes(scope)) ||
    !Array.isArray(binding.modifiers) ||
    binding.modifiers.some((key) => !keyOrder.includes(key)) ||
    !isAllowedBindingKey(binding.key) ||
    (binding.key === undefined && binding.modifiers.length === 0) ||
    !binding.effect ||
    typeof binding.effect !== 'object' ||
    !(
      binding.effect.kind === 'duplicate' ||
      (binding.effect.kind === 'axis' &&
        ['free', 'time', 'pitch', 'dominant', 'initial'].includes(
          binding.effect.value,
        )) ||
      (binding.effect.kind === 'snap' &&
        ['on', 'off', 'toggle'].includes(binding.effect.value)) ||
      (binding.effect.kind === 'selection' &&
        ['replace', 'add', 'remove', 'toggle'].includes(
          binding.effect.operation,
        ))
    )
  )
    return false;
  return binding.scopes.every((scope) =>
    isAllowedGestureModifierBindingAtScope(binding, scope),
  );
}

export function pointerBindingKeys(
  bindings: readonly PointerBinding[],
  gestureModifiers: readonly GestureModifierBinding[],
): readonly string[] {
  return Object.freeze(
    [
      ...new Set(
        [...bindings, ...gestureModifiers].flatMap((binding) => {
          const normalized =
            binding.key === undefined ? null : normalizeBindingKey(binding.key);
          return normalized?.ok ? [normalized.value] : [];
        }),
      ),
    ].sort((left, right) => (left < right ? -1 : left > right ? 1 : 0)),
  );
}
