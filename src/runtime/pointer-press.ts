import { resolvePointerBinding } from '../application/config';
import type {
  MousePreferences,
  PointerButton,
  PointerModifiers,
} from '../application/config';
import type { Point } from '../core/geometry';

const POINTER_BUTTON_MASKS: Readonly<Record<PointerButton, number>> =
  Object.freeze({
    left: 1,
    right: 2,
    middle: 4,
  });

export function pointerButtonMask(button: PointerButton): number {
  return POINTER_BUTTON_MASKS[button];
}

export function exceedsDragThreshold(
  start: Point,
  current: Point,
  thresholdPx: number,
): boolean {
  return Math.hypot(current.x - start.x, current.y - start.y) > thresholdPx;
}

export function findAddedCancelButton(
  mouse: MousePreferences,
  previousButtons: number,
  currentButtons: number,
  modifiers: PointerModifiers,
): PointerButton | null {
  const addedButtons = currentButtons & ~previousButtons;
  for (const button of Object.keys(POINTER_BUTTON_MASKS) as PointerButton[]) {
    if ((addedButtons & pointerButtonMask(button)) === 0) continue;
    const binding = resolvePointerBinding(mouse, {
      context: 'active-gesture',
      trigger: { kind: 'press', button },
      modifiers,
    });
    if (binding.ok && binding.value?.action.kind === 'cancel') return button;
  }
  return null;
}
