import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { JSX, KeyboardEvent } from 'react';
import type { AppSnapshot, EditorIntent } from '../application/interaction';
import type { TimelineLane } from '../application/editor';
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
  lane: TimelineLane;
  snapshot: AppSnapshot;
  meterDenominators: readonly number[];
  onIntent: (intent: EditorIntent) => void;
}>;

export function TimelinePointDialog({
  lane,
  snapshot,
  meterDenominators,
  onIntent,
}: TimelinePointDialogProps): JSX.Element {
  const tempoInput = useRef<HTMLInputElement>(null);
  const meterNumeratorInput = useRef<HTMLInputElement>(null);
  const scaleSelect = useRef<HTMLSelectElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const openedHead = useRef(snapshot.editor.session.editHead);
  const [tempoDraft, setTempoDraft] = useState(() =>
    formatBpm(snapshot.headTempo.bpm),
  );
  const [meterNumeratorDraft, setMeterNumeratorDraft] = useState(() =>
    String(snapshot.headMeter.numerator),
  );
  const [meterDenominatorDraft, setMeterDenominatorDraft] = useState(
    snapshot.headMeter.denominator,
  );
  const [scaleDraftIndex, setScaleDraftIndex] = useState(() =>
    SCALE_OPTIONS.findIndex(
      ({ fifths, mode }) =>
        fifths === snapshot.headScale.scale.fifths &&
        mode === snapshot.headScale.scale.mode,
    ),
  );
  const [left, setLeft] = useState(snapshot.scene.editHead.x);
  const { layout } = snapshot.scene.geometry;
  const hasPoint =
    lane === 'tempo'
      ? snapshot.headTempo.hasPoint
      : lane === 'meter'
        ? snapshot.headMeter.hasPoint
        : snapshot.headScale.hasPoint;
  const title = `${LANE_LABELS[lane]}の変化点${hasPoint ? '' : 'を追加'}（${snapshot.scene.editHead.label}）`;

  useEffect(() => {
    if (lane === 'tempo') tempoInput.current?.focus();
    if (lane === 'meter') meterNumeratorInput.current?.focus();
    if (lane === 'scale') scaleSelect.current?.focus();
  }, [lane]);

  useLayoutEffect(() => {
    const element = dialog.current;
    const frame = element?.parentElement;
    if (element === null || frame === null || frame === undefined) return;
    setLeft(
      Math.max(
        0,
        Math.min(
          snapshot.scene.editHead.x,
          frame.clientWidth - element.offsetWidth,
        ),
      ),
    );
  }, [snapshot.scene.editHead.x, layout.ruler.width]);

  useEffect(() => {
    if (snapshot.editor.session.editHead !== openedHead.current)
      onIntent({ type: 'close-timeline-editor' });
  }, [onIntent, snapshot.editor.session.editHead]);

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
    if (document.activeElement !== tempoInput.current)
      setTempoDraft(formatBpm(snapshot.headTempo.bpm));
  }, [snapshot.headTempo.bpm]);

  useEffect(() => {
    if (document.activeElement !== meterNumeratorInput.current)
      setMeterNumeratorDraft(String(snapshot.headMeter.numerator));
    setMeterDenominatorDraft(snapshot.headMeter.denominator);
  }, [snapshot.headMeter.numerator, snapshot.headMeter.denominator]);

  useEffect(() => {
    setScaleDraftIndex(
      SCALE_OPTIONS.findIndex(
        ({ fifths, mode }) =>
          fifths === snapshot.headScale.scale.fifths &&
          mode === snapshot.headScale.scale.mode,
      ),
    );
  }, [snapshot.headScale.scale]);

  function close(): void {
    onIntent({ type: 'close-timeline-editor' });
  }

  function addPoint(): void {
    if (lane === 'tempo')
      onIntent({
        type: 'add-tempo-point-at-head',
        bpm: Number(tempoDraft),
      });
    if (lane === 'meter')
      onIntent({
        type: 'add-meter-point-at-head',
        numerator: Number(meterNumeratorDraft),
        denominator: meterDenominatorDraft,
      });
    if (lane === 'scale') {
      const scale = SCALE_OPTIONS[scaleDraftIndex];
      if (scale !== undefined)
        onIntent({ type: 'add-scale-point-at-head', scale });
    }
    close();
  }

  function deletePoint(): void {
    if (lane === 'tempo') onIntent({ type: 'delete-tempo-at-head' });
    if (lane === 'meter') onIntent({ type: 'delete-meter-at-head' });
    if (lane === 'scale') onIntent({ type: 'delete-scale-at-head' });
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

  function commitTempo(): void {
    if (Number(tempoDraft) !== snapshot.headTempo.bpm)
      onIntent({ type: 'set-tempo-at-head', bpm: Number(tempoDraft) });
  }

  function commitMeter(): void {
    if (
      Number(meterNumeratorDraft) !== snapshot.headMeter.numerator ||
      meterDenominatorDraft !== snapshot.headMeter.denominator
    )
      onIntent({
        type: 'set-meter-at-head',
        numerator: Number(meterNumeratorDraft),
        denominator: meterDenominatorDraft,
      });
  }

  return (
    <div
      ref={dialog}
      className="timeline-point-dialog"
      role="dialog"
      aria-label={title}
      aria-labelledby="timeline-point-dialog-title"
      style={{
        left,
        top: layout.ruler.y + layout.ruler.height + 2,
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
                commitTempo();
                setTempoDraft(formatBpm(snapshot.headTempo.bpm));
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
                  commitMeter();
                  setMeterNumeratorDraft(String(snapshot.headMeter.numerator));
                }
              }}
              onKeyDown={handleEnter}
            />
            <select
              aria-label="拍子の分母"
              value={
                hasPoint
                  ? snapshot.headMeter.denominator
                  : meterDenominatorDraft
              }
              onChange={(event) => {
                const denominator = Number(event.currentTarget.value);
                if (hasPoint) {
                  onIntent({
                    type: 'set-meter-at-head',
                    numerator: Number(meterNumeratorDraft),
                    denominator,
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
                      fifths === snapshot.headScale.scale.fifths &&
                      mode === snapshot.headScale.scale.mode,
                  )
                : scaleDraftIndex
            }
            onChange={(event) => {
              const scaleIndex = Number(event.currentTarget.value);
              if (!Number.isInteger(scaleIndex)) return;
              const scale = SCALE_OPTIONS[scaleIndex];
              if (scale === undefined) return;
              if (hasPoint) onIntent({ type: 'set-scale-at-head', scale });
              else setScaleDraftIndex(scaleIndex);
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
