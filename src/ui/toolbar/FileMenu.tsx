import { memo } from 'react';
import type { JSX } from 'react';
import type { Keymap } from '../../application/config';
import type { EditorIntent } from '../../application/interaction';
import { Menu, MenuItem, MenuSeparator } from '../Menu';
import { shortcutLabel } from '../keyLabel';

type FileMenuProps = Readonly<{
  keymap: Keymap;
  loading: boolean;
  onIntent: (intent: EditorIntent) => void;
}>;

export const FileMenu = memo(function FileMenu({
  keymap,
  loading,
  onIntent,
}: FileMenuProps): JSX.Element {
  const openShortcut = shortcutLabel(keymap, 'open-file');
  const saveShortcut = shortcutLabel(keymap, 'save-project');
  const saveAsShortcut = shortcutLabel(keymap, 'save-project-as');

  return (
    <Menu label="ファイル">
      <MenuItem
        label="新規"
        onSelect={() => onIntent({ type: 'new-project' })}
      />
      <MenuItem
        label="開く"
        shortcut={openShortcut}
        disabled={loading}
        onSelect={() => onIntent({ type: 'open-file' })}
      />
      <MenuItem
        label="保存"
        shortcut={saveShortcut}
        onSelect={() => onIntent({ type: 'save-project' })}
      />
      <MenuItem
        label="別名で保存"
        shortcut={saveAsShortcut}
        onSelect={() => onIntent({ type: 'save-project-as' })}
      />
      <MenuSeparator />
      <MenuItem
        label="MIDI書き出し"
        onSelect={() => onIntent({ type: 'export-midi' })}
      />
    </Menu>
  );
});
