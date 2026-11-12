import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import type {
  GestureModifierAxis,
  GestureModifierBinding,
  GestureModifierScope,
  ModifierKey,
  PointerBinding,
  PointerSelectionOperation,
} from './config';
import {
  GESTURE_MODIFIER_AXES,
  GESTURE_MODIFIER_SCOPES,
  MODIFIER_KEYS,
  POINTER_BUTTONS,
  POINTER_CONTEXTS,
  POINTER_SELECTION_OPERATIONS,
  POINTER_TRIGGER_KINDS,
  WHEEL_SOURCES,
} from './config';
import { isAllowedGestureModifierBinding } from './mouse-binding-rules';
import {
  hasGestureConflict,
  normalizePressedKeys,
  normalizedPointerModifiers,
  resolvePointerCandidates,
  selectGestureCandidates,
  type PointerBindingInput,
  type PointerModifiers,
  type ResolvedPointerBinding,
} from './mouse-binding-matcher';

export type {
  PointerBindingInput,
  PointerInputTrigger,
  PointerModifiers,
  ResolvedPointerBinding,
} from './mouse-binding-matcher';

export type PointerBindingError = Readonly<{
  code: 'InvalidPointerInput' | 'ConflictingPointerBinding';
  message: string;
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
  axis: GestureModifierAxis;
  snap: boolean;
  selectionOperation: PointerSelectionOperation;
}>;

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
      ? !('source' in trigger) || WHEEL_SOURCES.includes(trigger.source)
      : POINTER_TRIGGER_KINDS.includes(trigger.kind) &&
        POINTER_BUTTONS.includes(trigger.button));
  if (
    !input ||
    !POINTER_CONTEXTS.includes(input.context) ||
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
  const scopes = GESTURE_MODIFIER_SCOPES;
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
    input.consumedModifiers.some((key) => !MODIFIER_KEYS.includes(key)) ||
    typeof input.snapEnabled !== 'boolean' ||
    !GESTURE_MODIFIER_AXES.includes(input.baseAxis) ||
    !POINTER_SELECTION_OPERATIONS.includes(input.baseSelectionOperation)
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
