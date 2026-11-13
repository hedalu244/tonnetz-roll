import type { PointerButton } from '../application/config';

const POINTER_BUTTONS_BY_DOM_NUMBER = ['left', 'middle', 'right'] as const;

export function pointerButtonFromDom(button: number): PointerButton | null {
  return POINTER_BUTTONS_BY_DOM_NUMBER[button] ?? null;
}
