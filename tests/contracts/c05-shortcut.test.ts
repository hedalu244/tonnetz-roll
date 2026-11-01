import { describe, expect, test } from 'vitest';
import {
  resolveShortcut,
  type KeyChord,
  type ShortcutContext,
} from '../../src/application/interaction';
import { createDefaultKeymap } from '../../src/composition/defaults';

const keymap = createDefaultKeymap();
const idle: ShortcutContext = {
  textInputFocused: false,
  imeComposing: false,
  gestureActive: false,
  playing: false,
};

function chord(
  key: string,
  modifiers: Partial<Omit<KeyChord, 'key'>> = {},
): KeyChord {
  return {
    key,
    ctrl: modifiers.ctrl ?? false,
    shift: modifiers.shift ?? false,
    alt: modifiers.alt ?? false,
    meta: modifiers.meta ?? false,
  };
}

describe('C05 shortcuts', () => {
  test('resolves every command from the default keymap', () => {
    expect(resolveShortcut(chord('Delete'), idle, keymap)).toBe(
      'delete-selection',
    );
    expect(resolveShortcut(chord('Backspace'), idle, keymap)).toBe(
      'delete-selection',
    );
    expect(resolveShortcut(chord('z', { ctrl: true }), idle, keymap)).toBe(
      'undo',
    );
    expect(resolveShortcut(chord('z', { meta: true }), idle, keymap)).toBe(
      'undo',
    );
    expect(
      resolveShortcut(chord('z', { ctrl: true, shift: true }), idle, keymap),
    ).toBe('redo');
    expect(resolveShortcut(chord('y', { ctrl: true }), idle, keymap)).toBe(
      'redo',
    );
    expect(
      resolveShortcut(chord('z', { meta: true, shift: true }), idle, keymap),
    ).toBe('redo');
    expect(resolveShortcut(chord('Space'), idle, keymap)).toBe(
      'toggle-playback',
    );
    expect(resolveShortcut(chord('n'), idle, keymap)).toBe('toggle-snap');
    expect(resolveShortcut(chord('ArrowLeft'), idle, keymap)).toBe(
      'seek-previous-grid',
    );
    expect(resolveShortcut(chord('ArrowRight'), idle, keymap)).toBe(
      'seek-next-grid',
    );
    expect(resolveShortcut(chord('Home'), idle, keymap)).toBe('head-start');
    expect(resolveShortcut(chord('End'), idle, keymap)).toBe('head-end');
    expect(
      resolveShortcut(chord('ArrowLeft', { ctrl: true }), idle, keymap),
    ).toBe('head-previous-bar');
    expect(
      resolveShortcut(chord('ArrowRight', { ctrl: true }), idle, keymap),
    ).toBe('head-next-bar');
    expect(resolveShortcut(chord('m'), idle, keymap)).toBe(
      'toggle-edit-track-mute',
    );
    expect(resolveShortcut(chord('s'), idle, keymap)).toBe(
      'toggle-edit-track-solo',
    );
    expect(resolveShortcut(chord('PageUp', { alt: true }), idle, keymap)).toBe(
      'previous-edit-track',
    );
    expect(
      resolveShortcut(chord('PageDown', { alt: true }), idle, keymap),
    ).toBe('next-edit-track');
    expect(resolveShortcut(chord('Escape'), idle, keymap)).toBe('cancel');
  });

  test('selects all with Ctrl+A and Meta+A, including during playback', () => {
    expect(resolveShortcut(chord('a', { ctrl: true }), idle, keymap)).toBe(
      'select-all',
    );
    expect(resolveShortcut(chord('a', { meta: true }), idle, keymap)).toBe(
      'select-all',
    );
    expect(
      resolveShortcut(
        chord('a', { ctrl: true }),
        { ...idle, playing: true },
        keymap,
      ),
    ).toBe('select-all');
    expect(
      resolveShortcut(
        chord('a', { ctrl: true }),
        { ...idle, gestureActive: true },
        keymap,
      ),
    ).toBeNull();
  });

  test('requires all modifier keys to match exactly', () => {
    expect(
      resolveShortcut(chord('Delete', { shift: true }), idle, keymap),
    ).toBe(null);
    expect(resolveShortcut(chord('z'), idle, keymap)).toBeNull();
    expect(
      resolveShortcut(chord('z', { ctrl: true, alt: true }), idle, keymap),
    ).toBeNull();
    expect(
      resolveShortcut(chord('y', { meta: true }), idle, keymap),
    ).toBeNull();
  });

  test('compares letter keys without case sensitivity', () => {
    expect(resolveShortcut(chord('Z', { ctrl: true }), idle, keymap)).toBe(
      'undo',
    );
    expect(
      resolveShortcut(chord('Z', { ctrl: true, shift: true }), idle, keymap),
    ).toBe('redo');
  });

  test('suppresses shortcuts while text input is focused or IME is composing', () => {
    expect(
      resolveShortcut(
        chord('Delete'),
        { ...idle, textInputFocused: true },
        keymap,
      ),
    ).toBeNull();
    expect(
      resolveShortcut(chord('Escape'), { ...idle, imeComposing: true }, keymap),
    ).toBeNull();
  });

  test('allows cancel and playback toggle during a gesture', () => {
    const context = { ...idle, gestureActive: true };
    expect(resolveShortcut(chord('Escape'), context, keymap)).toBe('cancel');
    expect(
      resolveShortcut(chord('z', { ctrl: true }), context, keymap),
    ).toBeNull();
    expect(resolveShortcut(chord('Space'), context, keymap)).toBe(
      'toggle-playback',
    );
    expect(resolveShortcut(chord('Home'), context, keymap)).toBeNull();
    expect(
      resolveShortcut(chord('ArrowLeft', { ctrl: true }), context, keymap),
    ).toBeNull();
  });

  test('blocks editing commands during playback while preserving transport commands', () => {
    const context = { ...idle, playing: true };
    expect(resolveShortcut(chord('Delete'), context, keymap)).toBeNull();
    expect(
      resolveShortcut(chord('z', { ctrl: true }), context, keymap),
    ).toBeNull();
    expect(
      resolveShortcut(chord('z', { ctrl: true, shift: true }), context, keymap),
    ).toBeNull();
    expect(resolveShortcut(chord('Space'), context, keymap)).toBe(
      'toggle-playback',
    );
    expect(resolveShortcut(chord('ArrowRight'), context, keymap)).toBe(
      'seek-next-grid',
    );
    expect(resolveShortcut(chord('n'), context, keymap)).toBe('toggle-snap');
    expect(resolveShortcut(chord('Home'), context, keymap)).toBe('head-start');
    expect(resolveShortcut(chord('End'), context, keymap)).toBe('head-end');
    expect(
      resolveShortcut(chord('ArrowLeft', { ctrl: true }), context, keymap),
    ).toBe('head-previous-bar');
    expect(
      resolveShortcut(chord('ArrowRight', { ctrl: true }), context, keymap),
    ).toBe('head-next-bar');
    expect(resolveShortcut(chord('m'), context, keymap)).toBe(
      'toggle-edit-track-mute',
    );
    expect(resolveShortcut(chord('s'), context, keymap)).toBe(
      'toggle-edit-track-solo',
    );
    expect(
      resolveShortcut(chord('PageUp', { alt: true }), context, keymap),
    ).toBe('previous-edit-track');
    expect(
      resolveShortcut(chord('PageDown', { alt: true }), context, keymap),
    ).toBe('next-edit-track');
  });
});
