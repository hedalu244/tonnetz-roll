import { useEffect } from 'react';
import { resolveShortcut } from '../application/interaction';
import type { EditorIntent, Keymap } from '../application/interaction';

type ShortcutOptions = Readonly<{
  keymap: Keymap;
  onIntent: (intent: EditorIntent) => void;
  gestureActive: boolean;
  playing: boolean;
}>;

function textInputFocused(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.matches('input, textarea, select')) return true;
  const editable = target.closest('[contenteditable]');
  return (
    editable !== null && editable.getAttribute('contenteditable') !== 'false'
  );
}

export function useShortcuts({
  keymap,
  onIntent,
  gestureActive,
  playing,
}: ShortcutOptions): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (gestureActive && event.key === 'Alt') {
        event.preventDefault();
        return;
      }
      if (
        event.key === 'Escape' &&
        event.target instanceof Element &&
        event.target.closest('dialog[open]') !== null
      ) {
        return;
      }
      const chord = Object.freeze({
        key: event.key === ' ' ? 'Space' : event.key,
        ctrl: event.ctrlKey,
        shift: event.shiftKey,
        alt: event.altKey,
        meta: event.metaKey,
      });
      const command = resolveShortcut(
        chord,
        {
          textInputFocused: textInputFocused(event.target),
          imeComposing: event.isComposing,
          gestureActive,
          playing,
        },
        keymap,
      );
      if (command === null) return;
      if (event.repeat && command === 'toggle-playback') return;
      event.preventDefault();
      onIntent({ type: 'shortcut', command });
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (gestureActive && event.key === 'Alt') event.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [gestureActive, keymap, onIntent, playing]);
}
