import { resolvePointerBinding } from '../application/config';
import type {
  MousePreferences,
  PointerButton,
  PointerContext,
  PointerModifiers,
} from '../application/config';
import type { Point } from '../core/geometry';
import type { EditorArea, Hit } from '../application/scene';

export function pointerContextFor(
  area: EditorArea,
  hit: Hit | null,
): PointerContext {
  if (hit?.kind === 'note')
    return hit.zone === 'start'
      ? 'note-left-edge'
      : hit.zone === 'end'
        ? 'note-right-edge'
        : 'note-body';
  if (hit?.kind === 'velocity-stem') return 'velocity-tip';
  if (area === 'velocity') return 'velocity-background';
  if (hit?.kind === 'timeline-mark') return 'time-marker';
  if (hit?.kind === 'timeline' || area === 'ruler') return 'time-axis';
  if (hit?.kind === 'key' || area === 'keyboard') return 'keyboard';
  if (hit?.kind === 'tonnetz-node' || area === 'tonnetz') return 'tonnetz-node';
  return 'roll-empty';
}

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
