import { useEffect, useRef, useState } from 'react';
import type {
  FormEvent,
  JSX,
  KeyboardEvent as ReactKeyboardEvent,
  ReactNode,
} from 'react';
import type {
  EditorIntent,
  TimelineEditorSnapshot,
  TimelinePointValue,
} from '../application/interaction';
import type { ScaleDefinition } from '../core/model';
import type { TimelineLane } from '../application/editor';
import { formatBpm, SCALE_OPTIONS, scaleName } from '../application/scene';

const majorScales = SCALE_OPTIONS.map((scale, index) => ({
  scale,
  index,
})).filter(({ scale }) => scale.mode === 'major');
const minorScales = SCALE_OPTIONS.map((scale, index) => ({
  scale,
  index,
})).filter(({ scale }) => scale.mode === 'minor');

type TimelinePointDraft =
  | Readonly<{ lane: 'tempo'; bpm: string }>
  | Readonly<{ lane: 'meter'; numerator: string; denominator: number }>
  | Readonly<{ lane: 'scale'; scale: ScaleDefinition }>;

type TimelinePointFieldsProps = Readonly<{
  mode: TimelineEditorSnapshot['mode'];
  at: TimelineEditorSnapshot['at'];
  value: TimelinePointValue;
  meterDenominators: readonly number[];
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
  children: ReactNode;
}>;

function draftForValue(value: TimelinePointValue): TimelinePointDraft {
  switch (value.lane) {
    case 'tempo':
      return Object.freeze({ lane: 'tempo', bpm: formatBpm(value.bpm) });
    case 'meter':
      return Object.freeze({
        lane: 'meter',
        numerator: String(value.numerator),
        denominator: value.denominator,
      });
    case 'scale':
      return Object.freeze({ lane: 'scale', scale: value.scale });
  }
}

function valueForDraft(draft: TimelinePointDraft): TimelinePointValue {
  switch (draft.lane) {
    case 'tempo':
      return Object.freeze({ lane: 'tempo', bpm: Number(draft.bpm) });
    case 'meter':
      return Object.freeze({
        lane: 'meter',
        numerator: Number(draft.numerator),
        denominator: draft.denominator,
      });
    case 'scale':
      return Object.freeze({ lane: 'scale', scale: draft.scale });
  }
}

function scaleIndex(scale: ScaleDefinition): number {
  return SCALE_OPTIONS.findIndex(
    ({ fifths, mode }) => fifths === scale.fifths && mode === scale.mode,
  );
}

function sameValue(
  left: TimelinePointValue,
  right: TimelinePointValue,
): boolean {
  if (left.lane !== right.lane) return false;
  if (left.lane === 'tempo' && right.lane === 'tempo')
    return left.bpm === right.bpm;
  if (left.lane === 'meter' && right.lane === 'meter')
    return (
      left.numerator === right.numerator &&
      left.denominator === right.denominator
    );
  if (left.lane === 'scale' && right.lane === 'scale')
    return (
      left.scale.fifths === right.scale.fifths &&
      left.scale.mode === right.scale.mode
    );
  return false;
}

export function TimelinePointFields({
  mode,
  at,
  value,
  meterDenominators,
  onIntent,
  onClose,
  children,
}: TimelinePointFieldsProps): JSX.Element {
  const form = useRef<HTMLFormElement>(null);
  const tempoInput = useRef<HTMLInputElement>(null);
  const meterNumeratorInput = useRef<HTMLInputElement>(null);
  const meterDenominatorSelect = useRef<HTMLSelectElement>(null);
  const scaleSelect = useRef<HTMLSelectElement>(null);
  const [draft, setDraft] = useState(() => draftForValue(value));
  const lane: TimelineLane = value.lane;

  useEffect(() => {
    if (lane === 'tempo') tempoInput.current?.focus();
    if (lane === 'meter') meterNumeratorInput.current?.focus();
    if (lane === 'scale') scaleSelect.current?.focus();
  }, [lane]);

  useEffect(() => {
    if (
      mode !== 'edit' ||
      form.current?.contains(document.activeElement) === true
    )
      return;
    setDraft(draftForValue(value));
  }, [mode, value]);

  function setPoint(nextValue: TimelinePointValue): void {
    if (sameValue(value, nextValue)) return;
    onIntent({ type: 'set-timeline-point', at, value: nextValue });
  }

  function commitDraft(): void {
    if (mode !== 'edit') return;
    setPoint(valueForDraft(draft));
    setDraft(draftForValue(value));
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (mode === 'add')
      onIntent({
        type: 'add-timeline-point',
        at,
        value: valueForDraft(draft),
      });
    else {
      setPoint(valueForDraft(draft));
      onClose();
    }
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLFormElement>): void {
    if (
      event.key !== 'Enter' ||
      (!(event.target instanceof HTMLInputElement) &&
        !(event.target instanceof HTMLSelectElement))
    )
      return;
    event.preventDefault();
    form.current?.requestSubmit();
  }

  return (
    <form ref={form} onKeyDown={handleKeyDown} onSubmit={submit}>
      <div className="timeline-point-fields">
        {lane === 'tempo' && draft.lane === 'tempo' && (
          <input
            ref={tempoInput}
            aria-label="テンポ"
            type="number"
            step="any"
            value={draft.bpm}
            onChange={(event) =>
              setDraft(
                Object.freeze({
                  lane: 'tempo',
                  bpm: event.currentTarget.value,
                }),
              )
            }
            onBlur={commitDraft}
          />
        )}
        {lane === 'meter' && draft.lane === 'meter' && (
          <>
            <input
              ref={meterNumeratorInput}
              aria-label="拍子の分子"
              type="number"
              step={1}
              value={draft.numerator}
              onChange={(event) =>
                setDraft(
                  Object.freeze({
                    ...draft,
                    numerator: event.currentTarget.value,
                  }),
                )
              }
              onBlur={commitDraft}
            />
            <select
              ref={meterDenominatorSelect}
              aria-label="拍子の分母"
              value={
                mode === 'edit' && value.lane === 'meter'
                  ? value.denominator
                  : draft.denominator
              }
              onChange={(event) => {
                const denominator = Number(event.currentTarget.value);
                setDraft(Object.freeze({ ...draft, denominator }));
                if (mode === 'edit')
                  setPoint(
                    Object.freeze({
                      lane,
                      numerator: Number(draft.numerator),
                      denominator,
                    }),
                  );
              }}
            >
              {meterDenominators.map((denominator) => (
                <option key={denominator} value={denominator}>
                  {denominator}
                </option>
              ))}
            </select>
          </>
        )}
        {lane === 'scale' && draft.lane === 'scale' && (
          <select
            ref={scaleSelect}
            aria-label="調"
            value={
              mode === 'edit' && value.lane === 'scale'
                ? scaleIndex(value.scale)
                : scaleIndex(draft.scale)
            }
            onChange={(event) => {
              const index = Number(event.currentTarget.value);
              if (!Number.isInteger(index)) return;
              const scale = SCALE_OPTIONS[index];
              if (scale === undefined) return;
              const nextDraft = Object.freeze({ lane: 'scale', scale });
              setDraft(nextDraft);
              if (mode === 'edit') setPoint(nextDraft);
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
        )}
      </div>
      {children}
    </form>
  );
}
