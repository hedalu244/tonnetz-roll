import { describe, expect, test } from 'vitest';
import {
  resolveShortcut,
  type ShortcutContext,
} from '../../src/application/interaction';
import type { KeyChord } from '../../src/application/config';
import { createDefaultKeymap } from '../../src/composition/defaults';
import { deepFreeze } from '../fixtures/project';

const keymap = createDefaultKeymap();
const idle: ShortcutContext = {
  textInputFocused: false,
  imeComposing: false,
  gestureActive: false,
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
    expect(resolveShortcut(chord('r'), idle, keymap)).toBe('toggle-recording');
    expect(resolveShortcut(chord('f'), idle, keymap)).toBe('fit-song');
    expect(resolveShortcut(chord('q'), idle, keymap)).toBe(
      'quantize-selection',
    );
    expect(resolveShortcut(chord('e', { ctrl: true }), idle, keymap)).toBe(
      'split-at-head',
    );
    expect(resolveShortcut(chord('e', { meta: true }), idle, keymap)).toBe(
      'split-at-head',
    );
    expect(resolveShortcut(chord('j', { ctrl: true }), idle, keymap)).toBe(
      'join-selection',
    );
    expect(resolveShortcut(chord('j', { meta: true }), idle, keymap)).toBe(
      'join-selection',
    );
    expect(keymap['move-selection-to-edit-track']).toEqual([]);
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
    expect(resolveShortcut(chord('ArrowUp'), idle, keymap)).toBe(
      'transpose-up',
    );
    expect(resolveShortcut(chord('ArrowDown'), idle, keymap)).toBe(
      'transpose-down',
    );
    expect(
      resolveShortcut(chord('ArrowUp', { ctrl: true }), idle, keymap),
    ).toBe('velocity-up');
    expect(
      resolveShortcut(chord('ArrowUp', { meta: true }), idle, keymap),
    ).toBe('velocity-up');
    expect(
      resolveShortcut(chord('ArrowDown', { ctrl: true }), idle, keymap),
    ).toBe('velocity-down');
    expect(
      resolveShortcut(chord('ArrowDown', { meta: true }), idle, keymap),
    ).toBe('velocity-down');
    expect(
      resolveShortcut(
        chord('ArrowUp', { ctrl: true, shift: true }),
        idle,
        keymap,
      ),
    ).toBe('velocity-up-fine');
    expect(
      resolveShortcut(
        chord('ArrowUp', { meta: true, shift: true }),
        idle,
        keymap,
      ),
    ).toBe('velocity-up-fine');
    expect(
      resolveShortcut(
        chord('ArrowDown', { ctrl: true, shift: true }),
        idle,
        keymap,
      ),
    ).toBe('velocity-down-fine');
    expect(
      resolveShortcut(
        chord('ArrowDown', { meta: true, shift: true }),
        idle,
        keymap,
      ),
    ).toBe('velocity-down-fine');
    expect(
      resolveShortcut(chord('ArrowUp', { shift: true }), idle, keymap),
    ).toBe('transpose-octave-up');
    expect(
      resolveShortcut(
        chord('ArrowUp', { meta: true, shift: true }),
        idle,
        keymap,
      ),
    ).toBe('velocity-up-fine');
    expect(
      resolveShortcut(chord('ArrowDown', { shift: true }), idle, keymap),
    ).toBe('transpose-octave-down');
    expect(
      resolveShortcut(chord('ArrowLeft', { shift: true }), idle, keymap),
    ).toBe('move-selection-left');
    expect(
      resolveShortcut(
        chord('ArrowRight', { meta: true, shift: true }),
        idle,
        keymap,
      ),
    ).toBe('move-selection-right');
    expect(
      resolveShortcut(
        chord('ArrowLeft', { ctrl: true, shift: true }),
        idle,
        keymap,
      ),
    ).toBe('shorten-selection');
    expect(
      resolveShortcut(
        chord('ArrowRight', { ctrl: true, shift: true }),
        idle,
        keymap,
      ),
    ).toBe('lengthen-selection');
    for (const [key, command] of [
      ['c', 'copy'],
      ['x', 'cut'],
      ['v', 'paste'],
      ['d', 'duplicate'],
    ] as const) {
      expect(resolveShortcut(chord(key, { ctrl: true }), idle, keymap)).toBe(
        command,
      );
      expect(resolveShortcut(chord(key, { meta: true }), idle, keymap)).toBe(
        command,
      );
    }
    expect(resolveShortcut(chord('Escape'), idle, keymap)).toBe('cancel');
  });

  test('resolves logical Space and letters case insensitively with exact modifiers', () => {
    const custom = deepFreeze({
      ...keymap,
      undo: [chord(' ', { ctrl: true })],
      'toggle-playback': [],
    });
    const context = deepFreeze({ ...idle });
    const logicalSpace = deepFreeze(chord('Space', { ctrl: true }));
    expect(resolveShortcut(logicalSpace, context, custom)).toBe('undo');
    expect(
      resolveShortcut(deepFreeze(chord(' ', { ctrl: true })), context, custom),
    ).toBe('undo');
    expect(
      resolveShortcut(deepFreeze(chord('Space')), context, custom),
    ).toBeNull();
    expect(
      resolveShortcut(deepFreeze(chord('Control')), context, custom),
    ).toBeNull();
    expect(
      resolveShortcut(deepFreeze(chord('Dead')), context, custom),
    ).toBeNull();
  });

  test('selects all with Ctrl+A and Meta+A', () => {
    expect(resolveShortcut(chord('a', { ctrl: true }), idle, keymap)).toBe(
      'select-all',
    );
    expect(resolveShortcut(chord('a', { meta: true }), idle, keymap)).toBe(
      'select-all',
    );
    expect(
      resolveShortcut(
        chord('a', { ctrl: true }),
        { ...idle, gestureActive: true },
        keymap,
      ),
    ).toBeNull();
  });

  test('resolves project file shortcuts while gestures block them', () => {
    const fileShortcuts = [
      [chord('s', { ctrl: true }), 'save-project'],
      [chord('s', { meta: true }), 'save-project'],
      [chord('s', { ctrl: true, shift: true }), 'save-project-as'],
      [chord('s', { meta: true, shift: true }), 'save-project-as'],
      [chord('o', { ctrl: true }), 'open-file'],
      [chord('o', { meta: true }), 'open-file'],
    ] as const;

    for (const [keyChord, command] of fileShortcuts) {
      expect(resolveShortcut(keyChord, idle, keymap)).toBe(command);
      expect(
        resolveShortcut(keyChord, { ...idle, gestureActive: true }, keymap),
      ).toBeNull();
    }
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
});
