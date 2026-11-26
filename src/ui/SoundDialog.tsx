import { useEffect, useRef } from 'react';
import type { SoundPreferences } from '../application/config';
import type { SoundOutput } from '../application/config';
import { LATENCY_COMPENSATION_MS_MAX } from '../application/config';
import type { EditorIntent } from '../application/interaction';
import type { SoundFontSnapshot } from '../application/interaction';
import { NumericField } from './NumericField';
import { ResetButton } from './SettingControls';

type Props = Readonly<{
  open: boolean;
  sound: SoundPreferences;
  defaultSound: SoundPreferences;
  soundFont: SoundFontSnapshot;
  soundDestination: SoundOutput;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;

type SoundLatencyKey = 'outputLatencyMs' | 'recordingLatencyMs';

function SoundLatencyControl({
  label,
  description,
  patchKey,
  value,
  defaultValue,
  onIntent,
}: Readonly<{
  label: string;
  description: string;
  patchKey: SoundLatencyKey;
  value: number;
  defaultValue: number;
  onIntent: (intent: EditorIntent) => void;
}>) {
  function update(value: number): void {
    const patch: Partial<SoundPreferences> =
      patchKey === 'outputLatencyMs'
        ? { outputLatencyMs: value }
        : { recordingLatencyMs: value };
    onIntent({ type: 'update-sound', patch });
  }

  return (
    <section className="sound-dialog-section">
      <div className="sound-dialog-section-title">{label}</div>
      <div className="sound-dialog-controls">
        <NumericField
          label={label}
          value={value}
          min={0}
          max={LATENCY_COMPENSATION_MS_MAX}
          integer
          onCommit={update}
        />
        <span className="sound-dialog-unit">ms</span>
        <ResetButton
          label={label}
          disabled={value === defaultValue}
          onClick={() => update(defaultValue)}
        />
      </div>
      <p className="sound-dialog-description">{description}</p>
    </section>
  );
}

export function SoundDialog({
  open,
  sound,
  defaultSound,
  soundFont,
  soundDestination,
  onIntent,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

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
      <section className="sound-dialog-section">
        <fieldset className="sound-dialog-output">
          <legend className="sound-dialog-section-title">発音先</legend>
          <label>
            <input
              type="radio"
              name="sound-output"
              value="built-in"
              checked={sound.output === 'built-in'}
              onChange={() =>
                onIntent({
                  type: 'update-sound',
                  patch: { output: 'built-in' },
                })
              }
            />
            内蔵音源
          </label>
          <label>
            <input
              type="radio"
              name="sound-output"
              value="soundfont"
              checked={sound.output === 'soundfont'}
              onChange={() =>
                onIntent({
                  type: 'update-sound',
                  patch: { output: 'soundfont' },
                })
              }
            />
            SoundFont
          </label>
          <label>
            <input
              type="radio"
              name="sound-output"
              value="midi-device"
              checked={sound.output === 'midi-device'}
              onChange={() =>
                onIntent({
                  type: 'update-sound',
                  patch: { output: 'midi-device' },
                })
              }
            />
            MIDI機器
          </label>
          <p className="sound-dialog-description">
            MIDI機器を選ぶと、再生と試聴の音を「機器を接続」で選んだ出力機器へ送ります。メトロノームは内蔵音源で鳴らします。
          </p>
        </fieldset>
        <section className="sound-dialog-section" aria-label="SoundFont音源">
          <div className="sound-dialog-section-title">SoundFont音源</div>
          <p className="sound-dialog-description">
            {soundFont.name === null
              ? sound.soundFontName === null
                ? 'SF2ファイルを選んでください。ファイルの内容は保存されません。'
                : `前回の音源: ${sound.soundFontName}。起動するたびにSF2ファイルを選び直してください。`
              : `選択中: ${soundFont.name}`}
          </p>
          {sound.output === 'soundfont' && soundDestination === 'built-in' && (
            <p role="status" className="sound-dialog-description">
              内蔵音源で鳴らします。SoundFontを読み込むと切り替わります。
            </p>
          )}
          {soundFont.error !== null && <p role="alert">{soundFont.error}</p>}
          <div className="sound-dialog-controls">
            <button
              type="button"
              disabled={soundFont.status === 'loading'}
              onClick={() => onIntent({ type: 'load-soundfont' })}
            >
              {soundFont.status === 'loading' ? '読み込み中…' : 'SF2を選ぶ'}
            </button>
            <button
              type="button"
              disabled={soundFont.status === 'empty'}
              onClick={() => onIntent({ type: 'unload-soundfont' })}
            >
              解除
            </button>
          </div>
        </section>
        <SoundLatencyControl
          label="MIDI機器へ送る時刻の補正"
          value={sound.outputLatencyMs}
          defaultValue={defaultSound.outputLatencyMs}
          description="MIDI機器の音が遅れて聞こえるとき、その分だけ早く送ります。"
          patchKey="outputLatencyMs"
          onIntent={onIntent}
        />
        <SoundLatencyControl
          label="録音の遅延の補正"
          value={sound.recordingLatencyMs}
          defaultValue={defaultSound.recordingLatencyMs}
          description="弾いた時刻より遅れて録音されるとき、その分だけ録音するノートを早めます。"
          patchKey="recordingLatencyMs"
          onIntent={onIntent}
        />
      </section>
    </dialog>
  );
}
