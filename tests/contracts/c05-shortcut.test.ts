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
    for (const keyChord of [
      chord('q'),
      chord('e', { ctrl: true }),
      chord('j', { meta: true }),
    ]) {
      expect(
        resolveShortcut(keyChord, { ...idle, playing: true }, keymap),
      ).toBeNull();
    }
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
    for (const command of [
      'velocity-up',
      'velocity-down',
      'velocity-up-fine',
      'velocity-down-fine',
    ] as const) {
      expect(
        resolveShortcut(
          keymap[command][0]!,
          { ...idle, playing: true },
          keymap,
        ),
      ).toBeNull();
    }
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

  test('resolves project file shortcuts during playback but not during gestures', () => {
    const fileShortcuts = [
      [chord('s', { ctrl: true }), 'save-project'],
      [chord('s', { meta: true }), 'save-project'],
      [chord('s', { ctrl: true, shift: true }), 'save-project-as'],
      [chord('s', { meta: true, shift: true }), 'save-project-as'],
      [chord('o', { ctrl: true }), 'open-project'],
      [chord('o', { meta: true }), 'open-project'],
    ] as const;

    for (const [keyChord, command] of fileShortcuts) {
      expect(
        resolveShortcut(keyChord, { ...idle, playing: true }, keymap),
      ).toBe(command);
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
    expect(resolveShortcut(chord('c', { ctrl: true }), context, keymap)).toBe(
      'copy',
    );
    for (const command of [
      'transpose-up',
      'transpose-down',
      'transpose-octave-up',
      'transpose-octave-down',
      'move-selection-left',
      'move-selection-right',
      'shorten-selection',
      'lengthen-selection',
      'cut',
      'paste',
      'duplicate',
    ] as const) {
      expect(resolveShortcut(keymap[command][0]!, context, keymap)).toBeNull();
    }
    const gesture = { ...idle, gestureActive: true };
    expect(
      resolveShortcut(chord('c', { ctrl: true }), gesture, keymap),
    ).toBeNull();
    expect(resolveShortcut(chord('ArrowUp'), gesture, keymap)).toBeNull();
  });
});
