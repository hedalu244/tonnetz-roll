import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import type {
  AppSnapshot,
  EditorIntent,
  TimelineEditorSnapshot,
  TimelinePointValue,
} from '../application/interaction';
import type { TimelineLane } from '../application/editor';
import type { RulerEditorTarget } from '../application/scene';
import { formatBpm, SCALE_OPTIONS, scaleName } from '../application/scene';

const LANE_LABELS: Readonly<Record<TimelineLane, string>> = Object.freeze({
  tempo: 'テンポ',
  meter: '拍子',
  scale: '調',
});
const majorScales = SCALE_OPTIONS.map((scale, index) => ({
  scale,
  index,
})).filter(({ scale }) => scale.mode === 'major');
const minorScales = SCALE_OPTIONS.map((scale, index) => ({
  scale,
  index,
})).filter(({ scale }) => scale.mode === 'minor');

type TimelinePointDialogProps = Readonly<{
  timelineEditor: TimelineEditorSnapshot;
  editorTarget: RulerEditorTarget;
  snapshot: AppSnapshot;
  meterDenominators: readonly number[];
  onIntent: (intent: EditorIntent) => void;
}>;

export function TimelinePointDialog({
  timelineEditor,
  editorTarget,
  snapshot,
  meterDenominators,
  onIntent,
}: TimelinePointDialogProps): JSX.Element {
  const { at, hasPoint, value } = timelineEditor;
  const lane = value.lane;
  const tempoInput = useRef<HTMLInputElement>(null);
  const meterNumeratorInput = useRef<HTMLInputElement>(null);
  const meterDenominatorSelect = useRef<HTMLSelectElement>(null);
  const scaleSelect = useRef<HTMLSelectElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const [tempoDraft, setTempoDraft] = useState(() =>
    formatBpm(value.lane === 'tempo' ? value.bpm : 120),
  );
  const [meterNumeratorDraft, setMeterNumeratorDraft] = useState(() =>
    String(value.lane === 'meter' ? value.numerator : 4),
  );
  const [meterDenominatorDraft, setMeterDenominatorDraft] = useState(
    value.lane === 'meter' ? value.denominator : 4,
  );
  const [scaleDraftIndex, setScaleDraftIndex] = useState(() =>
    value.lane === 'scale'
      ? SCALE_OPTIONS.findIndex(
          ({ fifths, mode }) =>
            fifths === value.scale.fifths && mode === value.scale.mode,
        )
      : 0,
  );
  const [left, setLeft] = useState(editorTarget.x);
  const { layout } = snapshot.scene.geometry;
  const title = `${LANE_LABELS[lane]}の変化点${hasPoint ? '' : 'を追加'}（${editorTarget.label}）`;

  useEffect(() => {
    if (lane === 'tempo') tempoInput.current?.focus();
    if (lane === 'meter') meterNumeratorInput.current?.focus();
    if (lane === 'scale') scaleSelect.current?.focus();
  }, [lane]);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    const ruler = layout.ruler;
    const maximumLeft = ruler.x + ruler.width - element.offsetWidth;
    setLeft(
      ruler.width < element.offsetWidth
        ? ruler.x
        : Math.max(ruler.x, Math.min(editorTarget.x, maximumLeft)),
    );
  }, [editorTarget.label, editorTarget.x, hasPoint, layout.ruler]);

  useEffect(() => {
    const closeOutside = (event: PointerEvent) => {
      if (!dialog.current?.contains(event.target as Node))
        onIntent({ type: 'close-timeline-editor' });
    };
    document.addEventListener('pointerdown', closeOutside, true);
    return () =>
      document.removeEventListener('pointerdown', closeOutside, true);
  }, [onIntent]);

  useEffect(() => {
    const closeOnEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      onIntent({ type: 'close-timeline-editor' });
    };
    document.addEventListener('keydown', closeOnEscape, true);
    return () => document.removeEventListener('keydown', closeOnEscape, true);
  }, [onIntent]);

  useEffect(() => {
    if (value.lane === 'tempo' && document.activeElement !== tempoInput.current)
      setTempoDraft(formatBpm(value.bpm));
  }, [value]);

  useEffect(() => {
    if (value.lane !== 'meter') return;
    if (document.activeElement !== meterNumeratorInput.current)
      setMeterNumeratorDraft(String(value.numerator));
    if (document.activeElement !== meterDenominatorSelect.current)
      setMeterDenominatorDraft(value.denominator);
  }, [value]);

  useEffect(() => {
    if (
      value.lane !== 'scale' ||
      document.activeElement === scaleSelect.current
    )
      return;
    setScaleDraftIndex(
      SCALE_OPTIONS.findIndex(
        ({ fifths, mode }) =>
          fifths === value.scale.fifths && mode === value.scale.mode,
      ),
    );
  }, [value]);

  function close(): void {
    onIntent({ type: 'close-timeline-editor' });
  }

  function valueFromDraft(): TimelinePointValue | null {
    if (lane === 'tempo')
      return Object.freeze({ lane, bpm: Number(tempoDraft) });
    if (lane === 'meter')
      return Object.freeze({
        lane,
        numerator: Number(meterNumeratorDraft),
        denominator: meterDenominatorDraft,
      });
    const scale = SCALE_OPTIONS[scaleDraftIndex];
    return scale === undefined ? null : Object.freeze({ lane, scale });
  }

  function sameValue(next: TimelinePointValue): boolean {
    if (value.lane !== next.lane) return false;
    if (value.lane === 'tempo' && next.lane === 'tempo')
      return value.bpm === next.bpm;
    if (value.lane === 'meter' && next.lane === 'meter')
      return (
        value.numerator === next.numerator &&
        value.denominator === next.denominator
      );
    if (value.lane === 'scale' && next.lane === 'scale')
      return (
        value.scale.fifths === next.scale.fifths &&
        value.scale.mode === next.scale.mode
      );
    return false;
  }

  function setPoint(): void {
    const nextValue = valueFromDraft();
    if (nextValue === null || (hasPoint && sameValue(nextValue))) return;
    onIntent({ type: 'set-timeline-point', at, value: nextValue });
  }

  function addPoint(): void {
    setPoint();
    close();
  }

  function deletePoint(): void {
    onIntent({ type: 'delete-timeline-point', lane, at });
    close();
  }

  function handleEnter(
    event: KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
  ): void {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (hasPoint) {
      event.currentTarget.blur();
      close();
      return;
    }
    addPoint();
  }

  function commitValue(): void {
    if (hasPoint) setPoint();
  }

  const tempoValue = value.lane === 'tempo' ? value.bpm : 120;
  const meterValue =
    value.lane === 'meter' ? value : { numerator: 4, denominator: 4 };
  const scaleValue = value.lane === 'scale' ? value.scale : SCALE_OPTIONS[0]!;

  return (
    <div
      ref={dialog}
      className="timeline-point-dialog"
      role="dialog"
      aria-label={title}
      aria-labelledby="timeline-point-dialog-title"
      style={{
        left,
        top: layout.rulerRows[lane].y + layout.rulerRows[lane].height + 2,
      }}
    >
      <h2 id="timeline-point-dialog-title">{title}</h2>
      <div className="timeline-point-dialog-fields">
        {lane === 'tempo' && (
          <input
            ref={tempoInput}
            aria-label="テンポ"
            type="number"
            step="any"
            value={tempoDraft}
            onChange={(event) => setTempoDraft(event.currentTarget.value)}
            onBlur={() => {
              if (hasPoint) {
                commitValue();
                setTempoDraft(formatBpm(tempoValue));
              }
            }}
            onKeyDown={handleEnter}
          />
        )}
        {lane === 'meter' && (
          <>
            <input
              ref={meterNumeratorInput}
              aria-label="拍子の分子"
              type="number"
              step={1}
              value={meterNumeratorDraft}
              onChange={(event) =>
                setMeterNumeratorDraft(event.currentTarget.value)
              }
              onBlur={() => {
                if (hasPoint) {
                  commitValue();
                  setMeterNumeratorDraft(String(meterValue.numerator));
                }
              }}
              onKeyDown={handleEnter}
            />
            <select
              ref={meterDenominatorSelect}
              aria-label="拍子の分母"
              value={hasPoint ? meterValue.denominator : meterDenominatorDraft}
              onChange={(event) => {
                const denominator = Number(event.currentTarget.value);
                if (hasPoint) {
                  const nextValue: TimelinePointValue = Object.freeze({
                    lane,
                    numerator: Number(meterNumeratorDraft),
                    denominator,
                  });
                  if (!sameValue(nextValue))
                    onIntent({
                      type: 'set-timeline-point',
                      at,
                      value: nextValue,
                    });
                  event.currentTarget.blur();
                } else {
                  setMeterDenominatorDraft(denominator);
                }
              }}
              onKeyDown={handleEnter}
            >
              {meterDenominators.map((denominator) => (
                <option key={denominator} value={denominator}>
                  {denominator}
                </option>
              ))}
            </select>
          </>
        )}
        {lane === 'scale' && (
          <select
            ref={scaleSelect}
            aria-label="調"
            value={
              hasPoint
                ? SCALE_OPTIONS.findIndex(
                    ({ fifths, mode }) =>
                      fifths === scaleValue.fifths && mode === scaleValue.mode,
                  )
                : scaleDraftIndex
            }
            onChange={(event) => {
              const scaleIndex = Number(event.currentTarget.value);
              if (!Number.isInteger(scaleIndex)) return;
              const scale = SCALE_OPTIONS[scaleIndex];
              if (scale === undefined) return;
              if (hasPoint) {
                const nextValue: TimelinePointValue = Object.freeze({
                  lane,
                  scale,
                });
                if (!sameValue(nextValue))
                  onIntent({
                    type: 'set-timeline-point',
                    at,
                    value: nextValue,
                  });
              } else {
                setScaleDraftIndex(scaleIndex);
              }
            }}
            onKeyDown={handleEnter}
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
        )}
      </div>
      <div className="timeline-point-dialog-actions">
        {hasPoint ? (
          <button type="button" onClick={deletePoint}>
            削除
          </button>
        ) : (
          <button type="button" onClick={addPoint}>
            追加
          </button>
        )}
      </div>
    </div>
  );
}
