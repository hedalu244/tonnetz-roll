import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import type {
  GestureModifierBinding,
  GestureModifierScope,
  ModifierKey,
  PointerBinding,
} from './config';
import {
  isAllowedGestureModifierBinding,
  keyOrder,
  scopeOrder,
  validContexts,
} from './mouse-binding-rules';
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
  axis: 'free' | 'dominant' | 'initial' | 'time' | 'pitch';
  snap: boolean;
  selectionOperation: 'replace' | 'add' | 'remove' | 'toggle';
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
  const scopes = scopeOrder;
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
