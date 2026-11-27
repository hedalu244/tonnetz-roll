import type {
  GestureModifierBinding,
  GestureModifierEffect,
  GestureModifierScope,
  ButtonPointerAction,
  CancelPointerAction,
  PointerAction,
  PointerBinding,
  PointerContext,
  PointerPanAxis,
  PointerTriggerAction,
  PointerTrigger,
  PointerZoomAxis,
  WheelPointerAction,
  WheelSource,
} from './config';
import {
  GESTURE_MODIFIER_AXES,
  GESTURE_MODIFIER_SCOPES,
  GESTURE_MODIFIER_SNAP_VALUES,
  MODIFIER_KEYS,
  GESTURE_EFFECT_SCOPES,
  POINTER_PAN_AXES,
  POINTER_CONTEXTS,
  POINTER_SELECTION_OPERATIONS,
  POINTER_SIMPLE_ACTION_KINDS,
  POINTER_ZOOM_AXES,
  SHORTCUT_COMMAND_IDS,
} from './config';
import { deepFreeze } from './deep-freeze';
import { normalizeBindingKey } from './key-chord';

const TIME_AXIS_ACTIONS: readonly PointerAction['kind'][] = [
  'head-scrub',
  'time-range',
  'loop-range',
  'loop-clear',
  'pan',
  'zoom',
  'menu',
  'command',
];
const TIME_AXIS_TRIGGERS: readonly PointerTrigger['kind'][] = [
  'click',
  'double-click',
  'drag',
  'wheel',
];
const TIME_AXIS_PAN_AXES: readonly PointerPanAxis[] = ['time'];
const TIME_AXIS_ZOOM_AXES: readonly PointerZoomAxis[] = ['time'];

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
  'timeline-lane': [...TIME_AXIS_ACTIONS, 'edit-timeline-point'],
  'time-marker': [
    ...TIME_AXIS_ACTIONS,
    'edit-timeline-point',
    'select',
    'move-note',
  ],
  'bar-row': TIME_AXIS_ACTIONS,
  'loop-edge': TIME_AXIS_ACTIONS,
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
  'timeline-lane': TIME_AXIS_TRIGGERS,
  'time-marker': TIME_AXIS_TRIGGERS,
  'bar-row': TIME_AXIS_TRIGGERS,
  'loop-edge': TIME_AXIS_TRIGGERS,
  keyboard: ['click', 'double-click', 'drag', 'wheel'],
  'tonnetz-node': ['click', 'double-click', 'drag', 'wheel'],
  'track-row': ['click', 'double-click', 'drag'],
  'track-visibility': ['click', 'double-click'],
  'track-solo': ['click', 'double-click'],
  'active-gesture': ['press'],
};

const ACTION_INPUT_KINDS: Readonly<
  Record<PointerAction['kind'], readonly PointerTrigger['kind'][]>
> = {
  'input-note': ['click', 'double-click', 'drag'],
  'clear-selection': ['click', 'double-click'],
  marquee: ['drag'],
  'move-note': ['drag'],
  'resize-left': ['drag'],
  'resize-right': ['drag'],
  'delete-note': ['click', 'double-click'],
  'velocity-drag': ['drag'],
  'velocity-curve': ['drag'],
  'head-scrub': ['click', 'double-click', 'drag'],
  'edit-timeline-point': ['click', 'double-click'],
  'time-range': ['drag'],
  'loop-range': ['drag'],
  'loop-clear': ['click', 'double-click'],
  menu: ['click'],
  cancel: ['press'],
  'select-track': ['click', 'double-click'],
  'rename-track': ['click', 'double-click'],
  'reorder-track': ['drag'],
  'toggle-track-visibility': ['click', 'double-click'],
  'toggle-track-solo': ['click', 'double-click'],
  'solo-track': ['click', 'double-click'],
  'show-only-track': ['click', 'double-click'],
  select: ['click', 'double-click'],
  pan: ['drag', 'wheel'],
  zoom: ['drag', 'wheel'],
  'velocity-wheel': ['wheel'],
  command: ['click', 'double-click'],
};

const PAN_AXES_AT: Readonly<Record<PointerContext, readonly PointerPanAxis[]>> =
  {
    'roll-empty': ['time', 'pitch', 'both'],
    'note-body': ['time', 'pitch', 'both'],
    'note-left-edge': ['time', 'pitch', 'both'],
    'note-right-edge': ['time', 'pitch', 'both'],
    'velocity-tip': ['time', 'pitch'],
    'velocity-background': ['time', 'pitch'],
    'timeline-lane': TIME_AXIS_PAN_AXES,
    'time-marker': TIME_AXIS_PAN_AXES,
    'bar-row': TIME_AXIS_PAN_AXES,
    'loop-edge': TIME_AXIS_PAN_AXES,
    keyboard: ['pitch'],
    'tonnetz-node': ['pitch', 'tonnetz-x', 'tonnetz-both'],
    'track-row': [],
    'track-visibility': [],
    'track-solo': [],
    'active-gesture': [],
  };

const ZOOM_AXES_AT: Readonly<
  Record<PointerContext, readonly PointerZoomAxis[]>
> = {
  'roll-empty': ['time', 'pitch'],
  'note-body': ['time', 'pitch'],
  'note-left-edge': ['time', 'pitch'],
  'note-right-edge': ['time', 'pitch'],
  'velocity-tip': ['time', 'pitch'],
  'velocity-background': ['time', 'pitch'],
  'timeline-lane': TIME_AXIS_ZOOM_AXES,
  'time-marker': TIME_AXIS_ZOOM_AXES,
  'bar-row': TIME_AXIS_ZOOM_AXES,
  'loop-edge': TIME_AXIS_ZOOM_AXES,
  keyboard: ['pitch'],
  'tonnetz-node': ['pitch'],
  'track-row': [],
  'track-visibility': [],
  'track-solo': [],
  'active-gesture': [],
};

export const POINTER_OPERATIONS: readonly (
  ButtonPointerAction | WheelPointerAction | CancelPointerAction
)[] = [
  ...POINTER_SIMPLE_ACTION_KINDS.map((kind) => ({ kind })),
  ...POINTER_SELECTION_OPERATIONS.map((operation) => ({
    kind: 'select' as const,
    operation,
  })),
  ...POINTER_PAN_AXES.map((axis) => ({ kind: 'pan' as const, axis })),
  ...POINTER_ZOOM_AXES.map((axis) => ({ kind: 'zoom' as const, axis })),
  ...[false, true].map((fine) => ({ kind: 'velocity-wheel' as const, fine })),
  ...SHORTCUT_COMMAND_IDS.map((command) => ({
    kind: 'command' as const,
    command,
  })),
];

export const GESTURE_EFFECTS: readonly GestureModifierEffect[] = [
  { kind: 'duplicate' },
  ...GESTURE_MODIFIER_AXES.map((value) => ({ kind: 'axis' as const, value })),
  ...GESTURE_MODIFIER_SNAP_VALUES.map((value) => ({
    kind: 'snap' as const,
    value,
  })),
  ...POINTER_SELECTION_OPERATIONS.map((operation) => ({
    kind: 'selection' as const,
    operation,
  })),
];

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
      const { exact, ...copy } = structuredClone(binding);
      const normalizedKey =
        copy.key === undefined ? undefined : normalizeBindingKey(copy.key);
      return {
        ...copy,
        contexts: normalizeByOrder(copy.contexts, POINTER_CONTEXTS),
        modifiers: normalizeByOrder(copy.modifiers, MODIFIER_KEYS),
        ...(copy.key === undefined
          ? {}
          : {
              key: normalizedKey?.ok ? normalizedKey.value : copy.key,
            }),
        ...(exact === true ? { exact: true } : {}),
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
        scopes: normalizeByOrder(scopes, GESTURE_MODIFIER_SCOPES),
        modifiers: normalizeByOrder(modifiers, MODIFIER_KEYS),
        ...(key === undefined
          ? {}
          : { key: normalizedKey?.ok ? normalizedKey.value : key }),
        effect: { ...effect },
      };
    }),
  );
}

function isWheelSourceAllowedForPanAxis(
  source: WheelSource,
  axis: PointerPanAxis,
): boolean {
  return (source === 'xy') === (axis === 'both' || axis === 'tonnetz-both');
}

export function allowedPointerContexts(
  input: PointerTriggerAction,
): readonly PointerContext[] {
  return POINTER_CONTEXTS.filter((context) => {
    const { action, trigger } = input;
    if (
      !allowedActions[context].includes(action.kind) ||
      !allowedTriggers[context].includes(trigger.kind) ||
      !ACTION_INPUT_KINDS[action.kind].includes(trigger.kind)
    )
      return false;
    if (action.kind === 'pan' && !PAN_AXES_AT[context].includes(action.axis))
      return false;
    if (action.kind === 'zoom' && !ZOOM_AXES_AT[context].includes(action.axis))
      return false;
    if (trigger.kind !== 'wheel') return true;
    if (action.kind === 'pan')
      return isWheelSourceAllowedForPanAxis(trigger.source, action.axis);
    return trigger.source !== 'xy';
  });
}

export function allowedGestureScopes(
  effect: GestureModifierEffect,
): readonly GestureModifierScope[] {
  return GESTURE_EFFECT_SCOPES[effect.kind];
}

function isAllowedBindingKey(key: string | undefined): boolean {
  return key === undefined || normalizeBindingKey(key).ok;
}

export function isAllowedPointerBinding(binding: PointerBinding): boolean {
  const allowedContexts = allowedPointerContexts(binding);
  return (
    binding.contexts.length > 0 &&
    binding.contexts.every((context) => allowedContexts.includes(context)) &&
    isAllowedBindingKey(binding.key)
  );
}

export function isAllowedGestureModifierBinding(
  binding: GestureModifierBinding,
): boolean {
  const scopes = allowedGestureScopes(binding.effect);
  return (
    binding.scopes.length > 0 &&
    binding.scopes.every((scope) => scopes.includes(scope)) &&
    (binding.key !== undefined || binding.modifiers.length > 0) &&
    isAllowedBindingKey(binding.key)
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
