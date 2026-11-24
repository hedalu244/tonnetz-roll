import { useEffect, useRef, useState } from 'react';
import { isPerfectIntervalNumber, nameInterval } from '../application/config';
import type {
  TonnetzIntervalChoice,
  TonnetzIntervalView,
} from '../application/config';
import type { PythagoreanMonzo } from '../core/model';

type Props = Readonly<{
  label: string;
  value: PythagoreanMonzo;
  view: TonnetzIntervalView;
  choices: readonly TonnetzIntervalChoice[];
  onCommit: (value: PythagoreanMonzo) => void;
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

function choiceId(choice: TonnetzIntervalChoice): string {
  return `${choice.name.number}:${choice.name.alteration}`;
}

function selectionForValue(
  value: PythagoreanMonzo,
  choices: readonly TonnetzIntervalChoice[],
): string {
  const named = nameInterval(value);
  if (!named.ok || named.value.direction !== 'up') return 'other';
  const choice = choices.find(
    ({ name }) =>
      name.direction === named.value.direction &&
      name.number === named.value.number &&
      name.alteration === named.value.alteration,
  );
  return choice === undefined ? 'other' : choiceId(choice);
}

function intervalViewText(view: TonnetzIntervalView): string {
  const ratio = view.ratio ?? '—';
  return view.steps === null ? ratio : `${ratio}、${view.steps}ステップ`;
}

function choiceLabel(choice: TonnetzIntervalChoice): string {
  const { alteration, number } = choice.name;
  const perfect = isPerfectIntervalNumber(number);
  const quality =
    QUALITY_LABELS[`${alteration}:${perfect ? 'perfect' : 'majorMinor'}`]!;
  return `${quality}${number}度（${intervalViewText(choice.view)}）`;
}

function parseSafeInteger(text: string): number | null {
  if (text.trim().length === 0) return null;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

function intervalKey(value: PythagoreanMonzo): string {
  return `${value.two},${value.three}`;
}

export function IntervalField({
  label,
  value,
  view,
  choices,
  onCommit,
}: Props) {
  const { two, three } = value;
  const [selection, setSelection] = useState(() =>
    selectionForValue(value, choices),
  );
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
    setSelection(selectionForValue({ two, three }, choices));
  }, [choices, two, three]);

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

  return (
    <div className="tonnetz-interval-field">
      <label>
        <span className="visually-hidden">{label}の音程</span>
        <select
          aria-label={`${label}の音程`}
          value={selection}
          onChange={(event) => {
            const nextSelection = event.currentTarget.value;
            setSelection(nextSelection);
            if (nextSelection === 'other') return;
            const choice = choices.find(
              (item) => choiceId(item) === nextSelection,
            );
            if (choice !== undefined) commit(choice.interval);
          }}
        >
          {choices.map((choice) => (
            <option key={choiceId(choice)} value={choiceId(choice)}>
              {choiceLabel(choice)}
            </option>
          ))}
          <option value="other">その他</option>
        </select>
      </label>
      {selection === 'other' && (
        <>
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
          <small className="tonnetz-interval-view">
            {intervalViewText(view)}
          </small>
        </>
      )}
    </div>
  );
}
