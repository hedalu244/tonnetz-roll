import { useEffect, useRef, useState } from 'react';
import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import { formatBpm, SCALE_OPTIONS, scaleName } from '../../application/scene';

const majorScales = SCALE_OPTIONS.map((scale, index) => ({
  scale,
  index,
})).filter(({ scale }) => scale.mode === 'major');
const minorScales = SCALE_OPTIONS.map((scale, index) => ({
  scale,
  index,
})).filter(({ scale }) => scale.mode === 'minor');

type TimeMapControlsProps = Readonly<{
  snapshot: AppSnapshot;
  meterDenominators: readonly number[];
  onIntent: (intent: EditorIntent) => void;
}>;

export function TimeMapControls({
  snapshot,
  meterDenominators,
  onIntent,
}: TimeMapControlsProps) {
  const tempoInput = useRef<HTMLInputElement>(null);
  const meterNumeratorInput = useRef<HTMLInputElement>(null);
  const [tempoDraft, setTempoDraft] = useState(() =>
    formatBpm(snapshot.headTempo.bpm),
  );
  const [meterNumeratorDraft, setMeterNumeratorDraft] = useState(() =>
    String(snapshot.headMeter.numerator),
  );

  useEffect(() => {
    if (document.activeElement !== tempoInput.current)
      setTempoDraft(formatBpm(snapshot.headTempo.bpm));
  }, [snapshot.editor.session.editHead, snapshot.headTempo.bpm]);

  useEffect(() => {
    if (document.activeElement !== meterNumeratorInput.current)
      setMeterNumeratorDraft(String(snapshot.headMeter.numerator));
  }, [
    snapshot.editor.session.editHead,
    snapshot.headMeter.numerator,
    snapshot.headMeter.denominator,
  ]);

  return (
    <>
      <label className="time-map-control">
        テンポ
        <input
          ref={tempoInput}
          aria-label="テンポ"
          type="number"
          step="any"
          value={tempoDraft}
          onChange={(event) => setTempoDraft(event.currentTarget.value)}
          onBlur={(event) => {
            const value = event.currentTarget.value;
            if (value !== formatBpm(snapshot.headTempo.bpm)) {
              onIntent({
                type: 'set-tempo-at-head',
                bpm: Number(value),
              });
            }
            setTempoDraft(formatBpm(snapshot.headTempo.bpm));
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
        <button
          type="button"
          aria-label="テンポの変化点を追加"
          disabled={snapshot.headTempo.hasPoint}
          onClick={() => onIntent({ type: 'add-tempo-point-at-head' })}
        >
          変化点を追加
        </button>
        <button
          type="button"
          aria-label="テンポの変化点を削除"
          disabled={!snapshot.headTempo.isChangePoint}
          onClick={() => onIntent({ type: 'delete-tempo-at-head' })}
        >
          変化点を削除
        </button>
      </label>
      <div className="time-map-control">
        <span>拍子</span>
        <input
          ref={meterNumeratorInput}
          aria-label="拍子の分子"
          type="number"
          step={1}
          value={meterNumeratorDraft}
          onChange={(event) =>
            setMeterNumeratorDraft(event.currentTarget.value)
          }
          onBlur={(event) => {
            const value = Number(event.currentTarget.value);
            if (value !== snapshot.headMeter.numerator) {
              onIntent({
                type: 'set-meter-at-head',
                numerator: value,
                denominator: snapshot.headMeter.denominator,
              });
            }
            setMeterNumeratorDraft(String(snapshot.headMeter.numerator));
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            }
          }}
        />
        <select
          aria-label="拍子の分母"
          value={snapshot.headMeter.denominator}
          onChange={(event) => {
            onIntent({
              type: 'set-meter-at-head',
              numerator: Number(meterNumeratorDraft),
              denominator: Number(event.currentTarget.value),
            });
            event.currentTarget.blur();
          }}
        >
          {meterDenominators.map((denominator) => (
            <option key={denominator} value={denominator}>
              {denominator}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label="拍子の変化点を追加"
          disabled={snapshot.headMeter.hasPoint}
          onClick={() => onIntent({ type: 'add-meter-point-at-head' })}
        >
          変化点を追加
        </button>
        <button
          type="button"
          aria-label="拍子の変化点を削除"
          disabled={!snapshot.headMeter.isChangePoint}
          onClick={() => onIntent({ type: 'delete-meter-at-head' })}
        >
          変化点を削除
        </button>
      </div>
      <div className="time-map-control">
        <label>
          調
          <select
            aria-label="調"
            value={SCALE_OPTIONS.findIndex(
              ({ fifths, mode }) =>
                fifths === snapshot.headScale.scale.fifths &&
                mode === snapshot.headScale.scale.mode,
            )}
            onChange={(event) => {
              const scaleIndex = Number(event.currentTarget.value);
              if (!Number.isInteger(scaleIndex)) return;
              const scale = SCALE_OPTIONS[scaleIndex];
              if (scale === undefined) return;
              const select = event.currentTarget;
              onIntent({ type: 'set-scale-at-head', scale });
              select.blur();
            }}
          >
            <optgroup label="長調">
              {majorScales.map(({ scale, index }) => (
                <option key={index} value={index}>
                  {scaleName(scale)}
                </option>
              ))}
            </optgroup>
            <optgroup label="短調">
              {minorScales.map(({ scale, index }) => (
                <option key={index} value={index}>
                  {scaleName(scale)}
                </option>
              ))}
            </optgroup>
          </select>
        </label>
        <button
          type="button"
          aria-label="調の変化点を追加"
          disabled={snapshot.headScale.hasPoint}
          onClick={() => onIntent({ type: 'add-scale-point-at-head' })}
        >
          変化点を追加
        </button>
        <button
          type="button"
          aria-label="調の変化点を削除"
          disabled={!snapshot.headScale.isChangePoint}
          onClick={() => onIntent({ type: 'delete-scale-at-head' })}
        >
          変化点を削除
        </button>
      </div>
      <button
        type="button"
        aria-pressed={snapshot.editor.session.headAfterInsert === 'drag-end'}
        title="ノートを入力した後の編集ヘッドの位置"
        onClick={() =>
          onIntent({
            type: 'set-head-after-insert',
            value:
              snapshot.editor.session.headAfterInsert === 'drag-start'
                ? 'drag-end'
                : 'drag-start',
          })
        }
      >
        入力後の編集ヘッド:{' '}
        {snapshot.editor.session.headAfterInsert === 'drag-start'
          ? '始点に残す'
          : '終点に移動'}
      </button>
      <button
        type="button"
        aria-pressed={snapshot.editor.session.snapEnabled}
        onClick={() =>
          onIntent({
            type: 'set-snap-enabled',
            value: !snapshot.editor.session.snapEnabled,
          })
        }
      >
        スナップ: {snapshot.editor.session.snapEnabled ? 'ON' : 'OFF'}
      </button>
    </>
  );
}
