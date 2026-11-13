import type { ModifierKey } from '../application/config';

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
