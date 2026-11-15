import { useEffect } from 'react';
import { pointerButtonMask } from '../application/config';
import { pointerButtonFromDom } from './pointerButtons';

const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  'text',
  'search',
  'url',
  'tel',
  'email',
  'password',
  'number',
]);

function isTextEntry(target: EventTarget | null): boolean {
  if (target instanceof HTMLInputElement)
    return TEXT_INPUT_TYPES.has(target.type);
  return (
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

export function useBrowserContextMenuGuard(): void {
  useEffect(() => {
    // contextmenu は Windows では右ボタンを離した後、macOS と Linux では押した直後に来て、
    // Mac では Ctrl+クリックでも来る。要素や時機ごとに抑止すると環境によって漏れるので、
    // テキスト入力で始めた右クリックのほかはすべて抑止する。離したときに開いたダイアログの
    // 入力欄に届いたものは、押した要素で判定する。
    let rightPressOutsideText = false;
    const onPointerDown = (event: PointerEvent) => {
      rightPressOutsideText =
        pointerButtonFromDom(event.button) === 'right' &&
        !isTextEntry(event.target);
    };
    // ほかのボタンを押したまま右ボタンを押すと、pointerdown ではなく pointermove が来る。
    const onPointerMove = (event: PointerEvent) => {
      if (
        pointerButtonFromDom(event.button) === 'right' &&
        (event.buttons & pointerButtonMask('right')) !== 0
      )
        rightPressOutsideText = !isTextEntry(event.target);
    };
    const onContextMenu = (event: MouseEvent) => {
      if (rightPressOutsideText || !isTextEntry(event.target))
        event.preventDefault();
      rightPressOutsideText = false;
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('pointermove', onPointerMove, true);
    window.addEventListener('contextmenu', onContextMenu, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointermove', onPointerMove, true);
      window.removeEventListener('contextmenu', onContextMenu, true);
    };
  }, []);
}
