import { useEffect, useRef, useState } from 'react';
import {
  formatMonzoRatio,
  intervalFromName,
  isPerfectIntervalNumber,
  nameInterval,
} from '../application/config';
import type { PythagoreanMonzo } from '../core/model';

type Props = Readonly<{
  label: string;
  value: PythagoreanMonzo;
  onCommit: (value: PythagoreanMonzo) => void;
}>;

type IntervalOption = Readonly<{
  id: string;
  number: number;
  alteration: number;
  interval: PythagoreanMonzo;
  label: string;
}>;

const QUALITY_LABELS: Readonly<Record<string, string>> = Object.freeze({
  '-1:perfect': '減',
  '0:perfect': '完全',
  '1:perfect': '増',
  '-2:majorMinor': '減',
  '-1:majorMinor': '短',
  '0:majorMinor': '長',
  '1:majorMinor': '増',
});

function qualityLabel(alteration: number, perfect: boolean): string {
  return QUALITY_LABELS[`${alteration}:${perfect ? 'perfect' : 'majorMinor'}`]!;
}

function createIntervalOptions(): readonly IntervalOption[] {
  const options: IntervalOption[] = [];
  for (let number = 1; number <= 8; number += 1) {
    const perfect = isPerfectIntervalNumber(number);
    const alterations = perfect ? [-1, 0, 1] : [-2, -1, 0, 1];
    for (const alteration of alterations) {
      if (number === 1 && alteration === 0) continue;
      const interval = intervalFromName({
        direction: 'up',
        number,
        alteration,
      });
      if (!interval.ok) continue;
      const quality = qualityLabel(alteration, perfect);
      options.push(
        Object.freeze({
          id: `${number}:${alteration}`,
          number,
          alteration,
          interval: interval.value,
          label: `${quality}${number}度`,
        }),
      );
    }
  }
  return Object.freeze(options);
}

const INTERVAL_OPTIONS = createIntervalOptions();

function parseSafeInteger(text: string): number | null {
  if (text.trim().length === 0) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function selectionForValue(value: PythagoreanMonzo): string {
  const named = nameInterval(value);
  if (!named.ok || named.value.direction !== 'up') return 'other';
  return (
    INTERVAL_OPTIONS.find(
      (option) =>
        option.number === named.value.number &&
        option.alteration === named.value.alteration,
    )?.id ?? 'other'
  );
}

function intervalKey(value: PythagoreanMonzo): string {
  return `${value.two},${value.three}`;
}

export function IntervalField({ label, value, onCommit }: Props) {
  const { two, three } = value;
  const [selection, setSelection] = useState(() => selectionForValue(value));
  const [twoDraft, setTwoDraft] = useState(() => String(two));
  const [threeDraft, setThreeDraft] = useState(() => String(three));
  const lastCommit = useRef<string | null>(null);

  useEffect(() => {
    const currentKey = intervalKey({ two, three });
    setTwoDraft(String(two));
    setThreeDraft(String(three));
    if (lastCommit.current === currentKey) {
      lastCommit.current = null;
      return;
    }
    lastCommit.current = null;
    setSelection(selectionForValue({ two, three }));
  }, [two, three]);

  function commit(interval: PythagoreanMonzo): void {
    lastCommit.current = intervalKey(interval);
    onCommit(Object.freeze({ ...interval }));
  }

  function updateExponent(which: 'two' | 'three', text: string): void {
    if (which === 'two') setTwoDraft(text);
    else setThreeDraft(text);
    const parsed = parseSafeInteger(text);
    if (parsed === null || parsed === value[which]) return;
    commit({ ...value, [which]: parsed });
  }

  function resetExponent(which: 'two' | 'three'): void {
    if (which === 'two') setTwoDraft(String(value.two));
    else setThreeDraft(String(value.three));
  }

  const ratio = formatMonzoRatio(value);

  return (
    <div className="tonnetz-interval-field">
      <div className="tonnetz-interval-name-row">
        <label>
          <span className="visually-hidden">{label}の音程</span>
          <select
            aria-label={`${label}の音程`}
            value={selection}
            onChange={(event) => {
              const nextSelection = event.currentTarget.value;
              setSelection(nextSelection);
              if (nextSelection === 'other') return;
              const option = INTERVAL_OPTIONS.find(
                ({ id }) => id === nextSelection,
              );
              if (option !== undefined) commit(option.interval);
            }}
          >
            {INTERVAL_OPTIONS.map(({ id, label: optionLabel }) => (
              <option key={id} value={id}>
                {optionLabel}
              </option>
            ))}
            <option value="other">その他</option>
          </select>
        </label>
        <output className="tonnetz-interval-ratio">比 {ratio ?? '—'}</output>
      </div>
      {selection === 'other' && (
        <div className="tonnetz-interval-exponents">
          <label className="appearance-number-field">
            <span>2の指数</span>
            <input
              aria-label={`${label}の2の指数`}
              type="number"
              step={1}
              value={twoDraft}
              onChange={(event) =>
                updateExponent('two', event.currentTarget.value)
              }
              onBlur={() => resetExponent('two')}
            />
          </label>
          <label className="appearance-number-field">
            <span>3の指数</span>
            <input
              aria-label={`${label}の3の指数`}
              type="number"
              step={1}
              value={threeDraft}
              onChange={(event) =>
                updateExponent('three', event.currentTarget.value)
              }
              onBlur={() => resetExponent('three')}
            />
          </label>
        </div>
      )}
    </div>
  );
}
