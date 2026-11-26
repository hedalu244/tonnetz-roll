import { useEffect, useRef } from 'react';
import type { ReactNode, Ref } from 'react';
import type { SoundPreferences } from '../application/config';
import type { SoundOutput } from '../application/config';
import { LATENCY_COMPENSATION_MS_MAX } from '../application/config';
import type { EditorIntent } from '../application/interaction';
import type { MidiDeviceSnapshot } from '../application/interaction';
import type { SoundFontSnapshot } from '../application/interaction';
import { NumericField } from './NumericField';
import { ResetButton, SettingRow } from './SettingControls';

type Props = Readonly<{
  open: boolean;
  sound: SoundPreferences;
  defaultSound: SoundPreferences;
  soundFont: SoundFontSnapshot;
  soundDestination: SoundOutput;
  midiInput: MidiDeviceSnapshot;
  midiOutput: MidiDeviceSnapshot;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;

type SoundLatencyKey = 'outputLatencyMs' | 'recordingLatencyMs';

function MidiDeviceSelect({
  label,
  snapshot,
  onConnect,
  onDisconnect,
}: Readonly<{
  label: string;
  snapshot: MidiDeviceSnapshot;
  onConnect: (deviceId: string) => void;
  onDisconnect: () => void;
}>) {
  const value = snapshot.status === 'connected' ? snapshot.deviceId : '';
  const hasConnectedDevice =
    snapshot.status === 'connected' &&
    snapshot.devices.some(({ id }) => id === snapshot.deviceId);

  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => {
        const deviceId = event.currentTarget.value;
        if (deviceId === '') onDisconnect();
        else onConnect(deviceId);
      }}
    >
      <option value="">接続しない</option>
      {snapshot.devices.map((device) => (
        <option key={device.id} value={device.id}>
          {device.name}
        </option>
      ))}
      {snapshot.status === 'connected' && !hasConnectedDevice && (
        <option value={snapshot.deviceId}>{snapshot.deviceId}</option>
      )}
    </select>
  );
}

function SoundOutputChoice({
  value,
  label,
  selected,
  inputRef,
  onSelect,
  children,
}: Readonly<{
  value: SoundOutput;
  label: string;
  selected: SoundOutput;
  inputRef?: Ref<HTMLInputElement>;
  onSelect: (value: SoundOutput) => void;
  children?: ReactNode;
}>) {
  return (
    <div className="sound-dialog-choice">
      <label className="sound-dialog-choice-label">
        <input
          ref={inputRef}
          type="radio"
          name="sound-output"
          value={value}
          checked={selected === value}
          onChange={() => onSelect(value)}
        />
        <span>{label}</span>
      </label>
      {selected === value && children !== undefined && (
        <div className="sound-dialog-choice-children">{children}</div>
      )}
    </div>
  );
}

function SoundLatencyControl({
  itemLabel,
  accessibleLabel,
  description,
  patchKey,
  value,
  defaultValue,
  child = false,
  onIntent,
}: Readonly<{
  itemLabel: string;
  accessibleLabel: string;
  description: string;
  patchKey: SoundLatencyKey;
  value: number;
  defaultValue: number;
  child?: boolean;
  onIntent: (intent: EditorIntent) => void;
}>) {
  function update(nextValue: number): void {
    const patch: Partial<SoundPreferences> =
      patchKey === 'outputLatencyMs'
        ? { outputLatencyMs: nextValue }
        : { recordingLatencyMs: nextValue };
    onIntent({ type: 'update-sound', patch });
  }

  return (
    <SettingRow label={itemLabel} description={description} child={child}>
      <div className="operation-settings-row-number">
        <NumericField
          label={accessibleLabel}
          value={value}
          min={0}
          max={LATENCY_COMPENSATION_MS_MAX}
          integer
          onCommit={update}
        />
        <span>ms</span>
        <ResetButton
          label={accessibleLabel}
          disabled={value === defaultValue}
          onClick={() => update(defaultValue)}
        />
      </div>
    </SettingRow>
  );
}

export function SoundDialog({
  open,
  sound,
  defaultSound,
  soundFont,
  soundDestination,
  midiInput,
  midiOutput,
  onIntent,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const builtInRadio = useRef<HTMLInputElement>(null);

  function updateOutput(output: SoundOutput): void {
    onIntent({ type: 'update-sound', patch: { output } });
  }

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      onIntent({ type: 'refresh-midi-devices' });
    }
    if (!open && element.open) element.close();
  }, [onIntent, open]);

  return (
    <dialog
      ref={dialog}
      className="appearance-dialog sound-dialog"
      aria-labelledby="sound-dialog-title"
      onCancel={onClose}
      onClose={onClose}
    >
      <header className="appearance-dialog-header">
        <h2 id="sound-dialog-title">音とMIDI機器</h2>
        <button type="button" onClick={() => dialog.current?.close()}>
          閉じる
        </button>
      </header>
      {open && (
        <div className="sound-dialog-content">
          <section className="sound-dialog-section">
            <h3 id="sound-dialog-output-heading">発音先</h3>
            <p className="operation-settings-row-description">
              メトロノームはどの発音先でも内蔵音源で鳴らします。
            </p>
            <fieldset
              className="sound-dialog-output"
              aria-labelledby="sound-dialog-output-heading"
            >
              <SoundOutputChoice
                value="built-in"
                label="内蔵音源"
                selected={sound.output}
                inputRef={builtInRadio}
                onSelect={updateOutput}
              />
              <SoundOutputChoice
                value="soundfont"
                label="SoundFont"
                selected={sound.output}
                onSelect={updateOutput}
              >
                <SettingRow label="SF2ファイル" child>
                  <div className="sound-dialog-font-file">
                    <button
                      type="button"
                      disabled={soundFont.status === 'loading'}
                      onClick={() => onIntent({ type: 'load-soundfont' })}
                    >
                      {soundFont.status === 'loading'
                        ? '読み込み中…'
                        : 'SF2を選ぶ'}
                    </button>
                    <span className="sound-dialog-font-name">
                      {soundFont.name !== null
                        ? soundFont.name
                        : sound.soundFontName !== null
                          ? `未選択（前回: ${sound.soundFontName}）`
                          : '未選択'}
                    </span>
                    {soundFont.status !== 'empty' && (
                      <button
                        type="button"
                        onClick={() => {
                          onIntent({ type: 'unload-soundfont' });
                          builtInRadio.current?.focus();
                        }}
                      >
                        解除
                      </button>
                    )}
                  </div>
                  {soundFont.error !== null && (
                    <p role="alert" className="sound-dialog-warning">
                      {soundFont.error}
                    </p>
                  )}
                  {soundDestination === 'built-in' && (
                    <p role="status" className="sound-dialog-warning">
                      読み込むまで内蔵音源で鳴らします。
                    </p>
                  )}
                  <p className="operation-settings-row-description">
                    ファイルの中身は保存しないので、起動するたびに選び直します。
                  </p>
                </SettingRow>
              </SoundOutputChoice>
              <SoundOutputChoice
                value="midi-device"
                label="MIDI機器"
                selected={sound.output}
                onSelect={updateOutput}
              >
                <SettingRow label="出力機器" child>
                  <MidiDeviceSelect
                    label="出力機器"
                    snapshot={midiOutput}
                    onConnect={(deviceId) =>
                      onIntent({
                        type: 'connect-midi-output',
                        deviceId,
                      })
                    }
                    onDisconnect={() =>
                      onIntent({ type: 'disconnect-midi-output' })
                    }
                  />
                  {midiOutput.devices.length === 0 && (
                    <p className="operation-settings-row-description">
                      出力機器が見つかりません。
                    </p>
                  )}
                  {midiOutput.status !== 'connected' && (
                    <p role="status" className="sound-dialog-warning">
                      出力機器に接続するまで内蔵音源で鳴らします。
                    </p>
                  )}
                </SettingRow>
                {midiOutput.status === 'connected' && (
                  <SoundLatencyControl
                    itemLabel="送る時刻の補正"
                    accessibleLabel="MIDI機器へ送る時刻の補正"
                    value={sound.outputLatencyMs}
                    defaultValue={defaultSound.outputLatencyMs}
                    description="MIDI機器の音が遅れて聞こえるとき、その分だけ早く送ります。"
                    patchKey="outputLatencyMs"
                    child
                    onIntent={onIntent}
                  />
                )}
              </SoundOutputChoice>
            </fieldset>
          </section>
          <section className="sound-dialog-section">
            <h3 id="sound-dialog-midi-input-heading">MIDI入力</h3>
            <div className="sound-dialog-rows">
              <SettingRow label="入力機器">
                <MidiDeviceSelect
                  label="入力機器"
                  snapshot={midiInput}
                  onConnect={(deviceId) =>
                    onIntent({ type: 'connect-midi-device', deviceId })
                  }
                  onDisconnect={() =>
                    onIntent({ type: 'disconnect-midi-device' })
                  }
                />
                {midiInput.devices.length === 0 && (
                  <p className="operation-settings-row-description">
                    入力機器が見つかりません。
                  </p>
                )}
              </SettingRow>
              {midiInput.status === 'connected' && (
                <SoundLatencyControl
                  itemLabel="録音の遅延の補正"
                  accessibleLabel="録音の遅延の補正"
                  value={sound.recordingLatencyMs}
                  defaultValue={defaultSound.recordingLatencyMs}
                  description="弾いた時刻より遅れて録音されるとき、その分だけ録音するノートを早めます。"
                  patchKey="recordingLatencyMs"
                  onIntent={onIntent}
                />
              )}
            </div>
          </section>
        </div>
      )}
    </dialog>
  );
}
