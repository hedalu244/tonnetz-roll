import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type { JSX } from 'react';
import { Menu, MenuCheckItem, MenuItem, MenuSeparator } from '../Menu';

type DeviceMenuProps = Readonly<{
  snapshot: AppSnapshot;
  onIntent: (intent: EditorIntent) => void;
}>;

export function DeviceMenu({
  snapshot,
  onIntent,
}: DeviceMenuProps): JSX.Element {
  const connected = snapshot.midiInput.status === 'connected';
  const deviceName = connected
    ? (snapshot.midiInput.devices.find(
        ({ id }) => id === snapshot.midiInput.deviceId,
      )?.name ?? snapshot.midiInput.deviceId)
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
      {snapshot.midiInput.devices.length === 0 ? (
        <span className="menu-empty">機器が見つかりません</span>
      ) : (
        snapshot.midiInput.devices.map((device) => (
          <MenuCheckItem
            key={device.id}
            label={device.name}
            checked={connected && snapshot.midiInput.deviceId === device.id}
            onToggle={() => {
              if (connected && snapshot.midiInput.deviceId === device.id)
                return;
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
}
