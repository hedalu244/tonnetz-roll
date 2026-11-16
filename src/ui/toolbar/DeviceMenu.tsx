import { memo } from 'react';
import type { JSX } from 'react';
import type {
  EditorIntent,
  MidiInputSnapshot,
} from '../../application/interaction';
import { Menu, MenuCheckItem, MenuItem, MenuSeparator } from '../Menu';

type DeviceMenuProps = Readonly<{
  status: MidiInputSnapshot['status'];
  devices: MidiInputSnapshot['devices'];
  deviceId: string | null;
  onIntent: (intent: EditorIntent) => void;
}>;

export const DeviceMenu = memo(function DeviceMenu({
  status,
  devices,
  deviceId,
  onIntent,
}: DeviceMenuProps): JSX.Element {
  const connected = status === 'connected';
  const deviceName = connected
    ? (devices.find(({ id }) => id === deviceId)?.name ?? deviceId)
    : null;
  const label = connected ? `接続中: ${deviceName}` : '機器を接続';

  return (
    <Menu
      label={
        <span
          className="device-menu-label"
          title={deviceName ?? 'MIDI入力機器を接続'}
        >
          {label}
        </span>
      }
      pressed={connected}
      onOpen={() => onIntent({ type: 'refresh-midi-devices' })}
    >
      {devices.length === 0 ? (
        <span className="menu-empty">機器が見つかりません</span>
      ) : (
        devices.map((device) => (
          <MenuCheckItem
            key={device.id}
            label={device.name}
            checked={connected && deviceId === device.id}
            onToggle={() => {
              if (connected && deviceId === device.id) return;
              onIntent({
                type: 'connect-midi-device',
                deviceId: device.id,
              });
            }}
          />
        ))
      )}
      {connected && (
        <>
          <MenuSeparator />
          <MenuItem
            label="切断"
            onSelect={() => onIntent({ type: 'disconnect-midi-device' })}
          />
        </>
      )}
    </Menu>
  );
});
