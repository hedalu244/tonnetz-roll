import type {
  GestureModifierBinding,
  GestureModifierScope,
  PointerBinding,
  PointerContext,
} from '../../src/application/config';

export function mapPointerContext(
  bindings: readonly PointerBinding[],
  context: PointerContext,
  update: (binding: PointerBinding) => PointerBinding | null,
): PointerBinding[] {
  return bindings.flatMap((binding) => {
    if (!binding.contexts.includes(context)) return [binding];
    const remainingContexts = binding.contexts.filter(
      (value) => value !== context,
    );
    const updated = update({ ...binding, contexts: [context] });
    return [
      ...(remainingContexts.length
        ? [{ ...binding, contexts: remainingContexts }]
        : []),
      ...(updated ? [updated] : []),
    ];
  });
}

export function withoutPointerContext(
  bindings: readonly PointerBinding[],
  context: PointerContext,
): PointerBinding[] {
  return mapPointerContext(bindings, context, () => null);
}

export function pointerBindingsAtContext(
  bindings: readonly PointerBinding[],
  context: PointerContext,
): PointerBinding[] {
  return bindings
    .filter((binding) => binding.contexts.includes(context))
    .map((binding) => ({ ...binding, contexts: [context] }));
}

export function mapGestureScope(
  bindings: readonly GestureModifierBinding[],
  scope: GestureModifierScope,
  update: (binding: GestureModifierBinding) => GestureModifierBinding | null,
): GestureModifierBinding[] {
  return bindings.flatMap((binding) => {
    if (!binding.scopes.includes(scope)) return [binding];
    const remainingScopes = binding.scopes.filter((value) => value !== scope);
    const updated = update({ ...binding, scopes: [scope] });
    return [
      ...(remainingScopes.length
        ? [{ ...binding, scopes: remainingScopes }]
        : []),
      ...(updated ? [updated] : []),
    ];
  });
}

export function withoutGestureScope(
  bindings: readonly GestureModifierBinding[],
  scope: GestureModifierScope,
): GestureModifierBinding[] {
  return mapGestureScope(bindings, scope, () => null);
}

export function gestureBindingsAtScope(
  bindings: readonly GestureModifierBinding[],
  scope: GestureModifierScope,
): GestureModifierBinding[] {
  return bindings
    .filter((binding) => binding.scopes.includes(scope))
    .map((binding) => ({ ...binding, scopes: [scope] }));
}
