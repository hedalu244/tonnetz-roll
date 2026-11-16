import { memo } from 'react';
import type { Keymap } from '../../application/config';
import type { EditorIntent } from '../../application/interaction';
import type { JSX } from 'react';
import { Icon } from '../Icon';
import { shortcutTitle } from '../keyLabel';

type EditControlsProps = Readonly<{
  keymap: Keymap;
  canUndo: boolean;
  canRedo: boolean;
  onIntent: (intent: EditorIntent) => void;
}>;

export const EditControls = memo(function EditControls({
  keymap,
  canUndo,
  canRedo,
  onIntent,
}: EditControlsProps): JSX.Element {
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label="元に戻す"
        title={shortcutTitle('元に戻す', keymap, 'undo')}
        disabled={!canUndo}
        onClick={() => onIntent({ type: 'shortcut', command: 'undo' })}
      >
        <Icon name="undo" />
      </button>
      <button
        type="button"
        className="icon-button"
        aria-label="やり直す"
        title={shortcutTitle('やり直す', keymap, 'redo')}
        disabled={!canRedo}
        onClick={() => onIntent({ type: 'shortcut', command: 'redo' })}
      >
        <Icon name="redo" />
      </button>
    </>
  );
});
