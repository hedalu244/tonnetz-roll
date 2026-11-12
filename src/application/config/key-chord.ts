import { err, ok } from '../../core/model';
import type { Result } from '../../core/model';
import { issue } from './config-diagnostics';
import type { ConfigIssue, KeyChord } from './config';

const MODIFIER_KEY_NAMES = new Set([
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

function normalizeKeyName(key: string): Result<string, ConfigIssue> {
  if (typeof key !== 'string')
    return err(issue('keymap', 'InvalidValue', 'キーの組み合わせが不正です。'));

  const normalizedKey = key === ' ' ? 'Space' : key;
  if (
    normalizedKey.length === 0 ||
    MODIFIER_KEY_NAMES.has(normalizedKey.toLowerCase()) ||
    UNASSIGNABLE_KEYS.has(normalizedKey.toLowerCase())
  )
    return err(issue('keymap', 'InvalidValue', 'キーの組み合わせが不正です。'));

  return ok(normalizedKey);
}

export function normalizeBindingKey(key: string): Result<string, ConfigIssue> {
  const normalizedKey = normalizeKeyName(key);
  if (!normalizedKey.ok) return normalizedKey;
  return ok(
    normalizedKey.value.length === 1
      ? normalizedKey.value.toLowerCase()
      : normalizedKey.value,
  );
}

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

  const normalizedKey = normalizeKeyName(key);
  if (!normalizedKey.ok) return normalizedKey;

  return ok(
    Object.freeze({ key: normalizedKey.value, ctrl, shift, alt, meta }),
  );
}

export function sameKeyChord(left: KeyChord, right: KeyChord): boolean {
  const normalizedLeft = normalizeKeyChord(left);
  const normalizedRight = normalizeKeyChord(right);
  if (!normalizedLeft.ok || !normalizedRight.ok) return false;
  const leftKey = normalizeBindingKey(normalizedLeft.value.key);
  const rightKey = normalizeBindingKey(normalizedRight.value.key);
  return (
    leftKey.ok &&
    rightKey.ok &&
    leftKey.value === rightKey.value &&
    normalizedLeft.value.ctrl === normalizedRight.value.ctrl &&
    normalizedLeft.value.shift === normalizedRight.value.shift &&
    normalizedLeft.value.alt === normalizedRight.value.alt &&
    normalizedLeft.value.meta === normalizedRight.value.meta
  );
}
