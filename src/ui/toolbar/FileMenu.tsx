import type { JSX } from 'react';
import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import { Menu, MenuItem, MenuSeparator } from '../Menu';
import { shortcutLabel } from '../keyLabel';

type FileMenuProps = Readonly<{
  snapshot: AppSnapshot;
  onIntent: (intent: EditorIntent) => void;
}>;

export function FileMenu({ snapshot, onIntent }: FileMenuProps): JSX.Element {
  const openShortcut = shortcutLabel(snapshot.keymap, 'open-project');
  const saveShortcut = shortcutLabel(snapshot.keymap, 'save-project');
  const saveAsShortcut = shortcutLabel(snapshot.keymap, 'save-project-as');

  return (
    <Menu label="ファイル">
      <MenuItem
        label="新規"
        onSelect={() => onIntent({ type: 'new-project' })}
      />
      <MenuItem
        label="開く"
        shortcut={openShortcut}
        onSelect={() => onIntent({ type: 'open-project' })}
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
        label="MIDI読み込み"
        disabled={snapshot.loading}
        onSelect={() => onIntent({ type: 'open-midi' })}
      />
      <MenuItem
        label="MIDI書き出し"
        onSelect={() => onIntent({ type: 'export-midi' })}
      />
    </Menu>
  );
}
