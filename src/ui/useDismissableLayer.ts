import { useLayoutEffect, useRef } from 'react';
import type { RefObject } from 'react';

export type DismissReason = 'escape' | 'outside';

export function useDismissableLayer(
  options: Readonly<{
    layer: RefObject<HTMLElement | null>;
    active: boolean;
    ignore?: RefObject<HTMLElement | null>;
    onDismiss: (reason: DismissReason) => void;
  }>,
): void {
  const { layer, active, ignore, onDismiss } = options;
  const onDismissRef = useRef(onDismiss);
  const previousFocusRef = useRef<Readonly<{
    element: HTMLElement | SVGElement | null;
  }> | null>(null);
  onDismissRef.current = onDismiss;

  useLayoutEffect(() => {
    if (!active) {
      previousFocusRef.current = null;
      return;
    }
    if (previousFocusRef.current === null) {
      const focused = document.activeElement;
      previousFocusRef.current = {
        element:
          focused instanceof HTMLElement || focused instanceof SVGElement
            ? focused
            : null,
      };
    }
    const previousFocus = previousFocusRef.current.element;
    const onPointerDown = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return;
      if (layer.current?.contains(event.target)) return;
      if (ignore?.current?.contains(event.target)) return;
      onDismissRef.current('outside');
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onDismissRef.current('escape');
      if (
        previousFocus === null ||
        !previousFocus.isConnected ||
        previousFocus.getClientRects().length === 0 ||
        layer.current?.contains(previousFocus)
      )
        return;
      previousFocus.focus();
    };

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [active, ignore, layer]);
}
