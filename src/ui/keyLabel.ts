import type {
  KeyChord,
  Keymap,
  ModifierKey,
  ShortcutCommand,
} from '../application/config';

export const MODIFIER_LABELS: Readonly<Record<ModifierKey, string>> = {
  ctrl: 'Ctrl',
  shift: 'Shift',
  alt: 'Alt',
  meta: 'Meta',
};

const MODIFIER_DISPLAY_ORDER: readonly ModifierKey[] = [
  'ctrl',
  'alt',
  'shift',
  'meta',
];

export function displayBindingKey(key: string): string {
  if (key === ' ') return 'Space';
  return /^[a-z]$/i.test(key) ? key.toUpperCase() : key;
}

export function keyComboLabel(
  modifiers: Readonly<Record<ModifierKey, boolean>> | readonly ModifierKey[],
  key?: string | readonly string[],
): string {
  const selected = (modifier: ModifierKey) =>
    'ctrl' in modifiers ? modifiers[modifier] : modifiers.includes(modifier);
  const labels = MODIFIER_DISPLAY_ORDER.flatMap((modifier) =>
    selected(modifier) ? [MODIFIER_LABELS[modifier]] : [],
  );
  const keys = typeof key === 'string' ? [key] : (key ?? []);
  labels.push(...[...keys].sort().map(displayBindingKey));
  return labels.join('+');
}

export function keyLabel(chord: KeyChord): string {
  return keyComboLabel(chord, chord.key);
}

export function shortcutLabel(
  keymap: Keymap,
  command: ShortcutCommand,
): string | undefined {
  const chord = keymap[command][0];
  return chord === undefined ? undefined : keyLabel(chord);
}

export function shortcutTitle(
  label: string,
  keymap: Keymap,
  command: ShortcutCommand,
): string {
  const shortcut = shortcutLabel(keymap, command);
  return shortcut === undefined ? label : `${label} (${shortcut})`;
}
