import { memo } from 'react';
import type { JSX } from 'react';
import { Menu, MenuItem } from '../Menu';

type SettingsMenuProps = Readonly<{
  gestureActive: boolean;
  onAppearanceOpen: () => void;
  onOperationSettingsOpen: () => void;
  onSoundOpen: () => void;
}>;

export const SettingsMenu = memo(function SettingsMenu({
  gestureActive,
  onAppearanceOpen,
  onOperationSettingsOpen,
  onSoundOpen,
}: SettingsMenuProps): JSX.Element {
  return (
    <Menu label="設定">
      <MenuItem label="配色" onSelect={onAppearanceOpen} />
      <MenuItem
        label="操作設定"
        testId="operation-settings-open"
        onSelect={() => {
          if (!gestureActive) onOperationSettingsOpen();
        }}
      />
      <MenuItem
        label="音とMIDI機器"
        onSelect={() => {
          if (!gestureActive) onSoundOpen();
        }}
      />
    </Menu>
  );
});
