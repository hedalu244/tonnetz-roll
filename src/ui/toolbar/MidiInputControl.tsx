import { useState } from 'react';
import type { AppSnapshot, EditorIntent } from '../../application/interaction';

type MidiInputControlProps = Readonly<{
  snapshot: AppSnapshot;
  onIntent: (intent: EditorIntent) => void;
}>;

export function MidiInputControl({
  snapshot,
  onIntent,
}: MidiInputControlProps) {
  const [showMidiDevices, setShowMidiDevices] = useState(false);

  return snapshot.midiInput.status === 'connected' ? (
    <div className="midi-input-control">
      <span>
        MIDI入力:{' '}
        {snapshot.midiInput.devices.find(
          ({ id }) => id === snapshot.midiInput.deviceId,
        )?.name ?? snapshot.midiInput.deviceId}
      </span>
      <button
        type="button"
        onClick={() => onIntent({ type: 'disconnect-midi-device' })}
      >
        切断
      </button>
    </div>
  ) : (
    <div className="midi-input-control">
      <button
        type="button"
        onClick={() => {
          setShowMidiDevices(true);
          onIntent({ type: 'refresh-midi-devices' });
        }}
      >
        MIDI入力
      </button>
      {showMidiDevices && (
        <>
          {snapshot.midiInput.devices.length === 0 ? (
            <span>機器が見つかりません</span>
          ) : (
            <label>
              MIDI機器
              <select
                aria-label="MIDI機器"
                value=""
                onChange={(event) => {
                  onIntent({
                    type: 'connect-midi-device',
                    deviceId: event.currentTarget.value,
                  });
                }}
              >
                <option value="" disabled>
                  機器を選択
                </option>
                {snapshot.midiInput.devices.map((device) => (
                  <option key={device.id} value={device.id}>
                    {device.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
    </div>
  );
}
