import { useEffect, useState } from 'react';
import {
  formatMonzoRatio,
  intervalFromName,
  isPerfectIntervalNumber,
  nameInterval,
} from '../application/config';
import type { IntervalName } from '../application/config';
import type { PythagoreanMonzo } from '../core/model';

type Props = Readonly<{
  label: string;
  value: PythagoreanMonzo;
  onCommit: (value: PythagoreanMonzo) => void;
}>;

type QualityOption = Readonly<{ alteration: number; label: string }>;

const PERFECT_ALTERATIONS = [-2, -1, 0, 1, 2] as const;
const MAJOR_MINOR_ALTERATIONS = [-3, -2, -1, 0, 1, 2] as const;

function qualityLabel(alteration: number, perfect: boolean): string {
  if (perfect) {
    if (alteration === 0) return '完全';
    if (alteration > 0)
      return alteration === 1
        ? '増'
        : alteration === 2
          ? '重増'
          : `${alteration}重増`;
    return alteration === -1
      ? '減'
      : alteration === -2
        ? '重減'
        : `${Math.abs(alteration)}重減`;
  }
  if (alteration === -1) return '短';
  if (alteration === 0) return '長';
  if (alteration > 0)
    return alteration === 1
      ? '増'
      : alteration === 2
        ? '重増'
        : `${alteration}重増`;
  const diminished = Math.abs(alteration) - 1;
  return diminished === 1
    ? '減'
    : diminished === 2
      ? '重減'
      : `${diminished}重減`;
}

function parseSafeInteger(text: string): number | null {
  if (text.trim().length === 0) return null;
  const value = Number(text);
  return Number.isSafeInteger(value) ? value : null;
}

function updateName(
  name: IntervalName | null,
  patch: Partial<IntervalName>,
  onCommit: Props['onCommit'],
): void {
  if (name === null) return;
  const result = intervalFromName({ ...name, ...patch });
  if (result.ok) onCommit(result.value);
}

export function IntervalField({ label, value, onCommit }: Props) {
  const named = nameInterval(value);
  const name = named.ok ? named.value : null;
  const perfect = name === null || isPerfectIntervalNumber(name.number);
  const qualityOptions: readonly QualityOption[] = (
    perfect ? PERFECT_ALTERATIONS : MAJOR_MINOR_ALTERATIONS
  ).map((alteration) => ({
    alteration,
    label: qualityLabel(alteration, perfect),
  }));
  const selectedQuality =
    name === null
      ? null
      : qualityOptions.find(({ alteration }) => alteration === name.alteration);
  const allQualityOptions = [
    ...qualityOptions,
    ...(name !== null && selectedQuality === undefined
      ? [
          {
            alteration: name.alteration,
            label: qualityLabel(name.alteration, perfect),
          },
        ]
      : []),
  ].sort((first, second) => first.alteration - second.alteration);
  const numberOptions = Array.from({ length: 15 }, (_, index) => index + 1);
  if (name !== null && name.number > 15) numberOptions.push(name.number);

  const [twoDraft, setTwoDraft] = useState(String(value.two));
  const [threeDraft, setThreeDraft] = useState(String(value.three));

  useEffect(() => {
    setTwoDraft(String(value.two));
    setThreeDraft(String(value.three));
  }, [value.two, value.three]);

  function updateExponent(which: 'two' | 'three', text: string): void {
    if (which === 'two') setTwoDraft(text);
    else setThreeDraft(text);
    const parsed = parseSafeInteger(text);
    if (parsed === null || parsed === value[which]) return;
    onCommit(Object.freeze({ ...value, [which]: parsed }));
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
          <span className="visually-hidden">{label}の方向</span>
          <select
            aria-label={`${label}の方向`}
            value={name?.direction ?? ''}
            disabled={name === null}
            onChange={(event) =>
              updateName(
                name,
                { direction: event.currentTarget.value as 'up' | 'down' },
                onCommit,
              )
            }
          >
            <option value="up">上行</option>
            <option value="down">下行</option>
          </select>
        </label>
        <label>
          <span className="visually-hidden">{label}の性質</span>
          <select
            aria-label={`${label}の性質`}
            value={name === null ? '' : String(name.alteration)}
            disabled={name === null}
            onChange={(event) =>
              updateName(
                name,
                { alteration: Number(event.currentTarget.value) },
                onCommit,
              )
            }
          >
            {name === null && <option value="">—</option>}
            {allQualityOptions.map(({ alteration, label: quality }) => (
              <option key={alteration} value={alteration}>
                {quality}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="visually-hidden">{label}の度数</span>
          <select
            aria-label={`${label}の度数`}
            value={name?.number ?? ''}
            disabled={name === null}
            onChange={(event) => {
              const number = Number(event.currentTarget.value);
              const changedFamily =
                name !== null &&
                isPerfectIntervalNumber(name.number) !==
                  isPerfectIntervalNumber(number);
              updateName(
                name,
                {
                  number,
                  alteration: changedFamily ? 0 : (name?.alteration ?? 0),
                },
                onCommit,
              );
            }}
          >
            {name === null && <option value="">—</option>}
            {numberOptions.map((number) => (
              <option key={number} value={number}>
                {number}度
              </option>
            ))}
          </select>
        </label>
        <output className="tonnetz-interval-ratio">比 {ratio ?? '—'}</output>
      </div>
      <div className="tonnetz-interval-exponents">
        <label>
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
        <label>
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
    </div>
  );
}
