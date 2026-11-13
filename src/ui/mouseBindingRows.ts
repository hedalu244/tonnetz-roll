import type {
  GestureModifierBinding,
  GestureModifierEffect,
  ModifierKey,
  PointerAction,
  PointerBinding,
} from '../application/config';
import {
  GESTURE_EFFECTS,
  MODIFIER_KEYS,
  POINTER_BUTTONS,
  POINTER_OPERATIONS,
  isButtonPointerInput,
  normalizeGestureModifierBindings,
  normalizePointerBindings,
} from '../application/config';
import { MODIFIERS, WHEEL_SOURCE_CHOICES } from './mouseBindingLabels';

export const actionKey = (action: PointerAction): string =>
  JSON.stringify(action);
export const actionGroupKey = (action: PointerAction): string =>
  action.kind === 'zoom'
    ? JSON.stringify({ kind: action.kind, axis: action.axis })
    : actionKey(action);
export const effectKey = (effect: GestureModifierEffect): string =>
  JSON.stringify(effect);
export const pointerInputActionKey = (binding: PointerBinding): string => {
  const normalized = normalizePointerBindings([binding])[0]!;
  return JSON.stringify({
    trigger: normalized.trigger,
    modifiers: normalized.modifiers,
    ...(normalized.key === undefined ? {} : { key: normalized.key }),
    ...(normalized.exact === true ? { exact: true } : {}),
    action: normalized.action,
  });
};
export const samePointerBinding = (
  left: PointerBinding,
  right: PointerBinding,
): boolean =>
  JSON.stringify(normalizePointerBindings([left])) ===
  JSON.stringify(normalizePointerBindings([right]));
export const sameGestureBinding = (
  left: GestureModifierBinding,
  right: GestureModifierBinding,
): boolean =>
  JSON.stringify(normalizeGestureModifierBindings([left])) ===
  JSON.stringify(normalizeGestureModifierBindings([right]));
export const sameGestureEffectModifiers = (
  left: GestureModifierBinding,
  right: GestureModifierBinding,
): boolean => {
  const normalizedLeft = normalizeGestureModifierBindings([left])[0];
  const normalizedRight = normalizeGestureModifierBindings([right])[0];
  return (
    normalizedLeft !== undefined &&
    normalizedRight !== undefined &&
    normalizedLeft.effect.kind === normalizedRight.effect.kind &&
    JSON.stringify(normalizedLeft.effect) ===
      JSON.stringify(normalizedRight.effect) &&
    JSON.stringify(normalizedLeft.modifiers) ===
      JSON.stringify(normalizedRight.modifiers) &&
    normalizedLeft.key === normalizedRight.key
  );
};
export const canIntegratePointerRows = (
  previous: PointerBinding,
  current: PointerBinding,
): boolean =>
  pointerInputActionKey(previous) === pointerInputActionKey(current);

export const toggleSetValue = <T>(
  current: ReadonlySet<T>,
  value: T,
): ReadonlySet<T> => {
  const next = new Set(current);
  if (next.has(value)) next.delete(value);
  else next.add(value);
  return next;
};

export const sortedPointerRows = (bindings: readonly PointerBinding[]) => {
  const actionOrder = new Map(
    POINTER_OPERATIONS.map((action, index) => [actionGroupKey(action), index]),
  );
  return bindings
    .map((binding, sourceIndex) => ({ binding, sourceIndex }))
    .sort((left, right) => {
      const a = left.binding;
      const b = right.binding;
      const actionDifference =
        (actionOrder.get(actionGroupKey(a.action)) ?? Number.MAX_SAFE_INTEGER) -
        (actionOrder.get(actionGroupKey(b.action)) ?? Number.MAX_SAFE_INTEGER);
      if (actionDifference) return actionDifference;
      const triggerOrder =
        TRIGGER_ORDER[a.trigger.kind] - TRIGGER_ORDER[b.trigger.kind];
      if (triggerOrder) return triggerOrder;
      const triggerA = a.trigger;
      const triggerB = b.trigger;
      let inputOrder = 0;
      if (triggerA.kind === 'wheel' && triggerB.kind === 'wheel')
        inputOrder =
          WHEEL_SOURCE_CHOICES.findIndex(
            ({ value }) => value === triggerA.source,
          ) -
          WHEEL_SOURCE_CHOICES.findIndex(
            ({ value }) => value === triggerB.source,
          );
      else if (triggerA.kind !== 'wheel' && triggerB.kind !== 'wheel')
        inputOrder =
          POINTER_BUTTONS.indexOf(triggerA.button) -
          POINTER_BUTTONS.indexOf(triggerB.button);
      if (inputOrder) return inputOrder;
      const axisOrder =
        (isButtonPointerInput(a) &&
        a.action.kind === 'zoom' &&
        a.action.inputAxis === 'y'
          ? 1
          : 0) -
        (isButtonPointerInput(b) &&
        b.action.kind === 'zoom' &&
        b.action.inputAxis === 'y'
          ? 1
          : 0);
      if (axisOrder) return axisOrder;
      const modifierCount =
        a.modifiers.length +
        (a.key === undefined ? 0 : 1) -
        (b.modifiers.length + (b.key === undefined ? 0 : 1));
      if (modifierCount) return modifierCount;
      const modifiersA = [...a.modifiers].sort(
        (first, second) =>
          MODIFIER_KEYS.indexOf(first) - MODIFIER_KEYS.indexOf(second),
      );
      const modifiersB = [...b.modifiers].sort(
        (first, second) =>
          MODIFIER_KEYS.indexOf(first) - MODIFIER_KEYS.indexOf(second),
      );
      for (let index = 0; index < modifiersA.length; index += 1) {
        const modifierDifference =
          MODIFIER_KEYS.indexOf(modifiersA[index]!) -
          MODIFIER_KEYS.indexOf(modifiersB[index]!);
        if (modifierDifference) return modifierDifference;
      }
      const keyOrder = (a.key ?? '').localeCompare(b.key ?? '');
      if (keyOrder) return keyOrder;
      return left.sourceIndex - right.sourceIndex;
    });
};

export const sortedGestureRows = (
  bindings: readonly GestureModifierBinding[],
) => {
  const effectOrder = new Map(
    GESTURE_EFFECTS.map((effect, index) => [effectKey(effect), index]),
  );
  return bindings
    .map((binding, sourceIndex) => ({ binding, sourceIndex }))
    .sort(
      (left, right) =>
        (effectOrder.get(effectKey(left.binding.effect)) ??
          Number.MAX_SAFE_INTEGER) -
          (effectOrder.get(effectKey(right.binding.effect)) ??
            Number.MAX_SAFE_INTEGER) ||
        left.binding.modifiers.length +
          (left.binding.key === undefined ? 0 : 1) -
          (right.binding.modifiers.length +
            (right.binding.key === undefined ? 0 : 1)) ||
        compareModifiers(left.binding.modifiers, right.binding.modifiers) ||
        (left.binding.key ?? '').localeCompare(right.binding.key ?? '') ||
        left.sourceIndex - right.sourceIndex,
    );
};

export function compareModifiers(
  left: readonly ModifierKey[],
  right: readonly ModifierKey[],
): number {
  const orderedLeft = MODIFIERS.filter(({ value }) => left.includes(value)).map(
    ({ value }) => MODIFIER_KEYS.indexOf(value),
  );
  const orderedRight = MODIFIERS.filter(({ value }) =>
    right.includes(value),
  ).map(({ value }) => MODIFIER_KEYS.indexOf(value));
  for (
    let index = 0;
    index < Math.max(orderedLeft.length, orderedRight.length);
    index += 1
  ) {
    const difference =
      (orderedLeft[index] ?? Number.MAX_SAFE_INTEGER) -
      (orderedRight[index] ?? Number.MAX_SAFE_INTEGER);
    if (difference) return difference;
  }
  return 0;
}

export function mergeAssignmentRows<T, Value>(
  rows: readonly T[],
  sourceIndex: number,
  previousSourceIndex: number,
  getValues: (row: T) => readonly Value[],
  order: readonly Value[],
  updatePrevious: (previous: T, values: readonly Value[]) => T,
): Readonly<{ rows: readonly T[]; merged: T; targetIndex: number }> | null {
  const current = rows[sourceIndex];
  const previous = rows[previousSourceIndex];
  if (current === undefined || previous === undefined) return null;
  const values = new Set([...getValues(current), ...getValues(previous)]);
  const mergedValues = order.filter((value) => values.has(value));
  const merged = updatePrevious(previous, mergedValues);
  const mergedRows = rows.flatMap((row, index) =>
    index === sourceIndex ? [] : [index === previousSourceIndex ? merged : row],
  );
  return { rows: mergedRows, merged, targetIndex: mergedRows.indexOf(merged) };
}

const TRIGGER_ORDER = {
  click: 0,
  'double-click': 1,
  drag: 2,
  wheel: 3,
  press: 4,
} as const;
