import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import { issue } from './config-diagnostics';
import type { ConfigIssue, KeyChord } from './config';

const MODIFIER_KEYS = new Set([
  'alt',
  'altgraph',
  'capslock',
  'control',
  'fn',
  'fnlock',
  'hyper',
  'meta',
  'numlock',
  'scrolllock',
  'shift',
  'super',
  'symbol',
  'symbollock',
]);
const UNASSIGNABLE_KEYS = new Set(['dead', 'process', 'unidentified']);

export function normalizeKeyChord(
  chord: KeyChord,
): Result<KeyChord, ConfigIssue> {
  const { key, ctrl, shift, alt, meta } = chord;
  if (
    typeof key !== 'string' ||
    typeof ctrl !== 'boolean' ||
    typeof shift !== 'boolean' ||
    typeof alt !== 'boolean' ||
    typeof meta !== 'boolean'
  )
    return err(issue('keymap', 'InvalidValue', 'キーの組み合わせが不正です。'));

  const normalizedKey = key === ' ' ? 'Space' : key;
  if (
    normalizedKey.length === 0 ||
    MODIFIER_KEYS.has(normalizedKey.toLowerCase()) ||
    UNASSIGNABLE_KEYS.has(normalizedKey.toLowerCase())
  )
    return err(issue('keymap', 'InvalidValue', 'キーの組み合わせが不正です。'));

  return ok(Object.freeze({ key: normalizedKey, ctrl, shift, alt, meta }));
}

export function sameKeyChord(left: KeyChord, right: KeyChord): boolean {
  const normalizedLeft = normalizeKeyChord(left);
  const normalizedRight = normalizeKeyChord(right);
  return (
    normalizedLeft.ok &&
    normalizedRight.ok &&
    normalizedLeft.value.key.toLowerCase() ===
      normalizedRight.value.key.toLowerCase() &&
    normalizedLeft.value.ctrl === normalizedRight.value.ctrl &&
    normalizedLeft.value.shift === normalizedRight.value.shift &&
    normalizedLeft.value.alt === normalizedRight.value.alt &&
    normalizedLeft.value.meta === normalizedRight.value.meta
  );
}
