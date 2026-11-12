import { useCallback, useEffect, useRef } from 'react';
import { resolveShortcut } from '../application/interaction';
import type { EditorIntent } from '../application/interaction';
import { normalizeBindingKey } from '../application/config';
import type { Keymap } from '../application/config';
import type { KeyChord, ShortcutCommand } from '../application/config';
import { SHORTCUT_COMMANDS } from './shortcutCommands';

type ShortcutOptions = Readonly<{
  keymap: Keymap;
  pointerBindingKeys: readonly string[];
  onIntent: (intent: EditorIntent) => void;
  gestureActive: boolean;
}>;

type DeferredShortcut = Readonly<{
  command: ShortcutCommand;
  chord: KeyChord;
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

function modifierIntent(
  event: KeyboardEvent,
  keys: readonly string[],
): EditorIntent {
  return {
    type: 'pointer-modifiers',
    modifiers: {
      ctrl: event.ctrlKey,
      shift: event.shiftKey,
      alt: event.altKey,
      meta: event.metaKey,
      ...(keys.length > 0 ? { keys } : {}),
    },
  };
}

function keyboardCode(event: KeyboardEvent, key?: string): string | null {
  if (event.code.length > 0) return `code:${event.code}`;
  return key === undefined ? null : `key:${key}`;
}

function normalizedKeys(
  pressed: ReadonlyMap<string, string>,
): readonly string[] {
  return Object.freeze([...new Set(pressed.values())].sort());
}

function sameKeys(left: readonly string[], right: readonly string[]): boolean {
  return (
    left.length === right.length &&
    left.every((key, index) => key === right[index])
  );
}

export function useShortcuts({
  keymap,
  pointerBindingKeys,
  onIntent,
  gestureActive,
}: ShortcutOptions): Readonly<{
  getPointerKeys: () => readonly string[];
  discardDeferredShortcuts: () => void;
}> {
  const pressedKeysRef = useRef(new Map<string, string>());
  const deferredShortcutsRef = useRef(new Map<string, DeferredShortcut>());
  const getPointerKeys = useCallback(
    () => normalizedKeys(pressedKeysRef.current),
    [],
  );
  const discardDeferredShortcuts = useCallback(() => {
    deferredShortcutsRef.current.clear();
  }, []);

  useEffect(() => {
    const clearKeyboardState = () => {
      pressedKeysRef.current.clear();
      deferredShortcutsRef.current.clear();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      const normalized = normalizeBindingKey(event.key);
      const code = keyboardCode(
        event,
        normalized.ok ? normalized.value : undefined,
      );
      if (code !== null && deferredShortcutsRef.current.has(code)) {
        event.preventDefault();
        return;
      }
      if (locallyOwnedKeyboardEvent(event)) {
        if (document.querySelector('dialog[open]') !== null)
          clearKeyboardState();
        return;
      }
      const inputFocused = textInputFocused(event.target);
      const previousKeys = normalizedKeys(pressedKeysRef.current);
      if (
        !inputFocused &&
        normalized.ok &&
        code !== null &&
        !isModifierKey(event.key)
      ) {
        pressedKeysRef.current.set(code, normalized.value);
        const nextKeys = normalizedKeys(pressedKeysRef.current);
        if (!sameKeys(previousKeys, nextKeys)) {
          if (gestureActive) onIntent(modifierIntent(event, nextKeys));
        }
      }
      if (gestureActive && isModifierKey(event.key) && !inputFocused)
        onIntent(modifierIntent(event, previousKeys));
      if (gestureActive && event.key === 'Alt' && !inputFocused) {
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
          textInputFocused: inputFocused,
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
      if (normalized.ok && pointerBindingKeys.includes(normalized.value)) {
        event.preventDefault();
        if (!event.repeat && !gestureActive && code !== null)
          deferredShortcutsRef.current.set(
            code,
            Object.freeze({ command, chord }),
          );
        return;
      }
      if (event.repeat && !SHORTCUT_COMMANDS[command].repeat) {
        event.preventDefault();
        return;
      }
      event.preventDefault();
      onIntent({ type: 'shortcut', command });
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const normalized = normalizeBindingKey(event.key);
      const code = keyboardCode(
        event,
        normalized.ok ? normalized.value : undefined,
      );
      const previousKeys = normalizedKeys(pressedKeysRef.current);
      if (code !== null) pressedKeysRef.current.delete(code);
      const nextKeys = normalizedKeys(pressedKeysRef.current);
      if (!sameKeys(previousKeys, nextKeys)) {
        if (!locallyOwnedKeyboardEvent(event) && gestureActive)
          onIntent(modifierIntent(event, nextKeys));
      }
      const deferred =
        code === null ? undefined : deferredShortcutsRef.current.get(code);
      if (code !== null) deferredShortcutsRef.current.delete(code);
      const locallyOwned = locallyOwnedKeyboardEvent(event);
      if (locallyOwned) {
        if (document.querySelector('dialog[open]') !== null)
          clearKeyboardState();
        return;
      }
      const inputFocused = textInputFocused(event.target);
      if (gestureActive && isModifierKey(event.key) && !inputFocused)
        onIntent(modifierIntent(event, nextKeys));
      if (gestureActive && event.key === 'Alt' && !inputFocused)
        event.preventDefault();
      if (deferred === undefined || inputFocused) return;
      const stillAllowed = resolveShortcut(
        deferred.chord,
        {
          textInputFocused: false,
          imeComposing: event.isComposing,
          gestureActive,
        },
        keymap,
      );
      if (stillAllowed !== deferred.command) return;
      event.preventDefault();
      onIntent({ type: 'shortcut', command: deferred.command });
    };

    const onBlur = () => clearKeyboardState();
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') clearKeyboardState();
    };
    const onFocusIn = (event: FocusEvent) => {
      if (
        event.target instanceof Element &&
        event.target.closest('dialog[open]') !== null
      )
        clearKeyboardState();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibilityChange);
    document.addEventListener('focusin', onFocusIn, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('focusin', onFocusIn, true);
    };
  }, [gestureActive, keymap, onIntent, pointerBindingKeys]);

  return { getPointerKeys, discardDeferredShortcuts };
}
