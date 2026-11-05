import { useEffect } from 'react';
import { resolveShortcut } from '../application/interaction';
import type { EditorIntent, Keymap } from '../application/interaction';
import { SHORTCUT_COMMANDS } from './shortcutCommands';

type ShortcutOptions = Readonly<{
  keymap: Keymap;
  onIntent: (intent: EditorIntent) => void;
  gestureActive: boolean;
}>;

function textInputFocused(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.matches('input, textarea, select')) return true;
  const editable = target.closest('[contenteditable]');
  return (
    editable !== null && editable.getAttribute('contenteditable') !== 'false'
  );
}

function nativeKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return (
    target.closest(
      'button, a[href], summary, [role="button"], [role="link"], .context-menu',
    ) !== null
  );
}

function locallyOwnedKeyboardEvent(event: KeyboardEvent): boolean {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.getModifierState('AltGraph') ||
    document.querySelector('dialog[open]') !== null
  )
    return true;
  return (
    event.target instanceof Element &&
    (event.target.closest('dialog[open]') !== null ||
      event.target.closest('.appearance-color-editor, .context-menu') !== null)
  );
}

function isModifierKey(key: string): boolean {
  return (
    key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta'
  );
}

function modifierIntent(event: KeyboardEvent): EditorIntent {
  return {
    type: 'pointer-modifiers',
    modifiers: {
      ctrl: event.ctrlKey,
      shift: event.shiftKey,
      alt: event.altKey,
      meta: event.metaKey,
    },
  };
}

export function useShortcuts({
  keymap,
  onIntent,
  gestureActive,
}: ShortcutOptions): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (locallyOwnedKeyboardEvent(event)) return;
      if (
        gestureActive &&
        isModifierKey(event.key) &&
        !textInputFocused(event.target)
      )
        onIntent(modifierIntent(event));
      if (
        gestureActive &&
        event.key === 'Alt' &&
        !textInputFocused(event.target)
      ) {
        event.preventDefault();
        return;
      }
      const chord = Object.freeze({
        key: event.key,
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
        },
        keymap,
      );
      if (command === null) return;
      const editorFocused =
        event.target instanceof Element &&
        event.target.closest('.editor-svg') !== null;
      if (
        !editorFocused &&
        (event.key === 'Tab' ||
          ((event.key === 'Enter' || event.key === ' ') &&
            nativeKeyboardTarget(event.target)))
      )
        return;
      if (event.repeat && !SHORTCUT_COMMANDS[command].repeat) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      onIntent({ type: 'shortcut', command });
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (locallyOwnedKeyboardEvent(event) || textInputFocused(event.target))
        return;
      if (gestureActive && isModifierKey(event.key))
        onIntent(modifierIntent(event));
      if (gestureActive && event.key === 'Alt') event.preventDefault();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [gestureActive, keymap, onIntent]);
}
