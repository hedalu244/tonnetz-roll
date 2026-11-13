import type { KeyChord, Keymap, ShortcutCommand } from '../config';
import {
  normalizeKeyChord,
  sameKeyChord,
  SHORTCUT_COMMAND_IDS,
} from '../config';

export type ShortcutContext = Readonly<{
  textInputFocused: boolean;
  imeComposing: boolean;
  gestureActive: boolean;
}>;

export function resolveShortcut(
  chord: KeyChord,
  context: ShortcutContext,
  keymap: Keymap,
): ShortcutCommand | null {
  if (context.textInputFocused || context.imeComposing) return null;
  const normalizedChord = normalizeKeyChord(chord);
  if (!normalizedChord.ok) return null;

  for (const command of SHORTCUT_COMMAND_IDS) {
    if (
      !keymap[command].some((candidate) =>
        sameKeyChord(normalizedChord.value, candidate),
      )
    )
      continue;
    if (context.gestureActive)
      return command === 'cancel' || command === 'toggle-playback'
        ? command
        : null;
    return command;
  }
  return null;
}
