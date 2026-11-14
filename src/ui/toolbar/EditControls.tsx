import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type { JSX } from 'react';
import { Icon } from '../Icon';
import { shortcutTitle } from '../keyLabel';

type EditControlsProps = Readonly<{
  snapshot: AppSnapshot;
  onIntent: (intent: EditorIntent) => void;
}>;

export function EditControls({
  snapshot,
  onIntent,
}: EditControlsProps): JSX.Element {
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label="元に戻す"
        title={shortcutTitle('元に戻す', snapshot.keymap, 'undo')}
        disabled={!snapshot.canUndo}
        onClick={() => onIntent({ type: 'shortcut', command: 'undo' })}
      >
        <Icon name="undo" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="やり直す"
        title={shortcutTitle('やり直す', snapshot.keymap, 'redo')}
        disabled={!snapshot.canRedo}
        onClick={() => onIntent({ type: 'shortcut', command: 'redo' })}
      >
        <Icon name="redo" />
      </button>
    </>
  );
}
