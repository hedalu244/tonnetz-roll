import type { KeyChord, Keymap, ShortcutCommand } from '../config';
import { normalizeKeyChord, sameKeyChord } from '../config';

export type ShortcutContext = Readonly<{
  textInputFocused: boolean;
  imeComposing: boolean;
  gestureActive: boolean;
}>;

const SHORTCUT_COMMANDS: readonly ShortcutCommand[] = Object.freeze([
  'save-project',
  'save-project-as',
  'open-project',
  'delete-selection',
  'select-all',
  'undo',
  'redo',
  'toggle-playback',
  'toggle-loop',
  'toggle-metronome',
  'toggle-snap',
  'seek-previous-grid',
  'seek-next-grid',
  'head-start',
  'head-end',
  'head-previous-bar',
  'head-next-bar',
  'fit-song',
  'toggle-edit-track-mute',
  'toggle-edit-track-solo',
  'previous-edit-track',
  'next-edit-track',
  'transpose-up',
  'transpose-down',
  'transpose-octave-up',
  'transpose-octave-down',
  'move-selection-left',
  'move-selection-right',
  'shorten-selection',
  'lengthen-selection',
  'velocity-up',
  'velocity-down',
  'velocity-up-fine',
  'velocity-down-fine',
  'quantize-selection',
  'split-at-head',
  'join-selection',
  'move-selection-to-edit-track',
  'copy',
  'cut',
  'paste',
  'duplicate',
  'cancel',
]);

export function resolveShortcut(
  chord: KeyChord,
  context: ShortcutContext,
  keymap: Keymap,
): ShortcutCommand | null {
  if (context.textInputFocused || context.imeComposing) return null;
  const normalizedChord = normalizeKeyChord(chord);
  if (!normalizedChord.ok) return null;

  for (const command of SHORTCUT_COMMANDS) {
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
