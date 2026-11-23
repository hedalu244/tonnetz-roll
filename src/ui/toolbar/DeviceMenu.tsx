import { memo } from 'react';
import type { JSX } from 'react';
import type {
  EditorIntent,
  MidiInputSnapshot,
  MidiDeviceSnapshot,
  MidiOutputSnapshot,
} from '../../application/interaction';
import type { SoundOutput, SoundPreferences } from '../../application/config';
import { Menu, MenuCheckItem, MenuHeading, MenuItem } from '../Menu';

type DeviceMenuProps = Readonly<{
  input: MidiInputSnapshot;
  output: MidiOutputSnapshot;
  sound: SoundPreferences;
  soundDestination: SoundOutput;
  onIntent: (intent: EditorIntent) => void;
}>;

type DeviceSectionProps = Readonly<{
  label: string;
  snapshot: MidiDeviceSnapshot;
  onConnect: (deviceId: string) => void;
  onDisconnect: () => void;
}>;

function connectedDeviceName(snapshot: MidiDeviceSnapshot): string | null {
  if (snapshot.status !== 'connected') return null;
  return (
    snapshot.devices.find(({ id }) => id === snapshot.deviceId)?.name ??
    snapshot.deviceId
  );
}

function DeviceSection({
  label,
  snapshot,
  onConnect,
  onDisconnect,
}: DeviceSectionProps): JSX.Element {
  const connected = snapshot.status === 'connected';

  return (
    <section className="device-menu-section" aria-label={label}>
      <MenuHeading label={label} />
      {snapshot.devices.length === 0 ? (
        <span className="menu-empty">機器が見つかりません</span>
      ) : (
        snapshot.devices.map((device) => (
          <MenuCheckItem
            key={device.id}
            label={device.name}
            checked={connected && snapshot.deviceId === device.id}
            onToggle={() => {
              if (connected && snapshot.deviceId === device.id) return;
              onConnect(device.id);
            }}
          />
        ))
      )}
      {connected && <MenuItem label="切断" onSelect={onDisconnect} />}
    </section>
  );
}

export const DeviceMenu = memo(function DeviceMenu({
  input,
  output,
  sound,
  soundDestination,
  onIntent,
}: DeviceMenuProps): JSX.Element {
  const inputConnected = input.status === 'connected';
  const outputConnected = output.status === 'connected';
  const connectedDevices = [
    { label: '入力', name: connectedDeviceName(input) },
    { label: '出力', name: connectedDeviceName(output) },
  ].filter(
    (device): device is Readonly<{ label: string; name: string }> =>
      device.name !== null,
  );
  const connectionLabel = connectedDevices
    .map(({ label, name }) => `${label}: ${name}`)
    .join('・');
  const hasConnections = connectedDevices.length > 0;
  const outputUnavailable =
    sound.output === 'midi-device' && soundDestination === 'built-in';
  const label = hasConnections ? connectionLabel : '機器を接続';
  const title = `${label}${outputUnavailable ? ' (出力なし: 内蔵音源)' : ''}`;

  return (
    <Menu
      ariaLabel={title}
      label={
        <span className="device-menu-summary" title={title}>
          <span className="device-menu-label">
            {hasConnections ? (
              connectedDevices.map(({ label: deviceLabel, name }, index) => (
                <span className="device-menu-device" key={deviceLabel}>
                  {index > 0 && (
                    <span className="device-menu-separator">・</span>
                  )}
                  <span className="device-menu-prefix">{deviceLabel}:</span>
                  <span className="device-menu-name">{name}</span>
                </span>
              ))
            ) : (
              <span>機器を接続</span>
            )}
          </span>
          {outputUnavailable && (
            <span className="device-menu-warning">(出力なし: 内蔵音源)</span>
          )}
        </span>
      }
      pressed={inputConnected || outputConnected}
      onOpen={() => onIntent({ type: 'refresh-midi-devices' })}
    >
      <DeviceSection
        label="入力"
        snapshot={input}
        onConnect={(deviceId) =>
          onIntent({ type: 'connect-midi-device', deviceId })
        }
        onDisconnect={() => onIntent({ type: 'disconnect-midi-device' })}
      />
      <DeviceSection
        label="出力"
        snapshot={output}
        onConnect={(deviceId) =>
          onIntent({ type: 'connect-midi-output', deviceId })
        }
        onDisconnect={() => onIntent({ type: 'disconnect-midi-output' })}
      />
    </Menu>
  );
});
