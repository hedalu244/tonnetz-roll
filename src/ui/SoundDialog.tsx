import { useEffect, useRef } from 'react';
import type { SoundPreferences } from '../application/config';
import { LATENCY_COMPENSATION_MS_MAX } from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { NumericField } from './NumericField';
import { ResetButton } from './SettingControls';

type Props = Readonly<{
  open: boolean;
  sound: SoundPreferences;
  defaultSound: SoundPreferences;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;

export function SoundDialog({
  open,
  sound,
  defaultSound,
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
        <div className="sound-dialog-controls">
          <NumericField
            label="録音の遅延の補正"
            value={sound.recordingLatencyMs}
            min={0}
            max={LATENCY_COMPENSATION_MS_MAX}
            integer
            onCommit={(recordingLatencyMs) =>
              onIntent({
                type: 'update-sound',
                patch: { recordingLatencyMs },
              })
            }
          />
          <span className="sound-dialog-unit">ms</span>
          <ResetButton
            label="録音の遅延の補正"
            disabled={
              sound.recordingLatencyMs === defaultSound.recordingLatencyMs
            }
            onClick={() =>
              onIntent({
                type: 'update-sound',
                patch: {
                  recordingLatencyMs: defaultSound.recordingLatencyMs,
                },
              })
            }
          />
        </div>
        <p className="sound-dialog-description">
          弾いた時刻より遅れて録音されるとき、その分だけ録音するノートを早めます。
        </p>
      </section>
    </dialog>
  );
}
