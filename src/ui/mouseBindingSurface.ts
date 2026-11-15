import { useEffect } from 'react';
import { pointerButtonFromDom } from './pointerButtons';

export const MOUSE_BINDING_SURFACE = Object.freeze({
  'data-mouse-binding-surface': '',
} as const);

const SURFACE_SELECTOR = '[data-mouse-binding-surface]';

function isOnSurface(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(SURFACE_SELECTOR) !== null;
}

export function useMouseBindingContextMenuGuard(): void {
  useEffect(() => {
    // Windows では右ボタンを離した後に contextmenu が来る。離したときに開いた
    // ダイアログや、ドラッグで移った先の要素にも届くので、押した要素で判定する。
    let rightPressOnSurface = false;
    const onPointerDown = (event: PointerEvent) => {
      rightPressOnSurface =
        pointerButtonFromDom(event.button) === 'right' &&
        isOnSurface(event.target);
    };
    const onContextMenu = (event: MouseEvent) => {
      if (rightPressOnSurface || isOnSurface(event.target))
        event.preventDefault();
      rightPressOnSurface = false;
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('contextmenu', onContextMenu, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('contextmenu', onContextMenu, true);
    };
  }, []);
}
