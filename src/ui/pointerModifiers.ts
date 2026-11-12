import type { PointerModifiers } from '../application/config';

type ModifierEvent = Readonly<{
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}>;

export function pointerModifiersFromEvent(
  event: ModifierEvent,
  keys: readonly string[],
): PointerModifiers {
  return Object.freeze({
    ctrl: event.ctrlKey,
    shift: event.shiftKey,
    alt: event.altKey,
    meta: event.metaKey,
    keys,
  });
}
