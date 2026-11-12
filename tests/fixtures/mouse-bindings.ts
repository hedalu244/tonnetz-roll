import type {
  GestureModifierBinding,
  GestureModifierScope,
  PointerBinding,
  PointerContext,
} from '../../src/application/config';

function mapBindings<TBinding, TScope>(
  bindings: readonly TBinding[],
  scopesFor: (binding: TBinding) => readonly TScope[],
  withScopes: (binding: TBinding, scopes: readonly TScope[]) => TBinding,
  scope: TScope,
  update: (binding: TBinding) => TBinding | null,
): TBinding[] {
  return bindings.flatMap((binding) => {
    const scopes = scopesFor(binding);
    if (!scopes.includes(scope)) return [binding];
    const remainingScopes = scopes.filter((value) => value !== scope);
    const updated = update(withScopes(binding, [scope]));
    return [
      ...(remainingScopes.length ? [withScopes(binding, remainingScopes)] : []),
      ...(updated ? [updated] : []),
    ];
  });
}

export function mapPointerContext(
  bindings: readonly PointerBinding[],
  context: PointerContext,
  update: (binding: PointerBinding) => PointerBinding | null,
): PointerBinding[] {
  return mapBindings(
    bindings,
    (binding) => binding.contexts,
    (binding, contexts) => ({ ...binding, contexts }),
    context,
    update,
  );
}

export function withoutPointerContext(
  bindings: readonly PointerBinding[],
  context: PointerContext,
): PointerBinding[] {
  return mapPointerContext(bindings, context, () => null);
}

export function mapGestureScope(
  bindings: readonly GestureModifierBinding[],
  scope: GestureModifierScope,
  update: (binding: GestureModifierBinding) => GestureModifierBinding | null,
): GestureModifierBinding[] {
  return mapBindings(
    bindings,
    (binding) => binding.scopes,
    (binding, scopes) => ({ ...binding, scopes }),
    scope,
    update,
  );
}
