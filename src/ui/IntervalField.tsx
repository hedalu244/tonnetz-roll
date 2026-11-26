import { useEffect, useRef, useState } from 'react';
import { findTonnetzIntervalChoice } from '../application/config';
import type {
  TonnetzIntervalChoice,
  TonnetzIntervalQuality,
  TonnetzIntervalView,
} from '../application/config';
import type { PythagoreanMonzo } from '../core/model';
import { NumericField } from './NumericField';

type Props = Readonly<{
  label: string;
  value: PythagoreanMonzo;
  view: TonnetzIntervalView;
  choices: readonly TonnetzIntervalChoice[];
  onCommit: (value: PythagoreanMonzo) => void;
}>;

const QUALITY_LABELS: Readonly<Record<TonnetzIntervalQuality, string>> =
  Object.freeze({
    diminished: '減',
    minor: '短',
    perfect: '完全',
    major: '長',
    augmented: '増',
  });

function intervalViewText(view: TonnetzIntervalView): string {
  const ratio = view.ratio ?? '—';
  return view.steps === null ? ratio : `${ratio}、${view.steps}ステップ`;
}

function choiceLabel(choice: TonnetzIntervalChoice): string {
  return `${QUALITY_LABELS[choice.quality]}${choice.name.number}度（${intervalViewText(choice.view)}）`;
}

export function IntervalField({
  label,
  value,
  view,
  choices,
  onCommit,
}: Props) {
  const { two, three } = value;
  const [selection, setSelection] = useState(
    () => findTonnetzIntervalChoice(choices, value)?.id ?? 'other',
  );
  const lastCommit = useRef<PythagoreanMonzo | null>(null);

  useEffect(() => {
    if (lastCommit.current?.two === two && lastCommit.current.three === three) {
      lastCommit.current = null;
      return;
    }
    lastCommit.current = null;
    setSelection(
      findTonnetzIntervalChoice(choices, { two, three })?.id ?? 'other',
    );
  }, [choices, two, three]);

  function commit(interval: PythagoreanMonzo): void {
    const committed = Object.freeze({ ...interval });
    lastCommit.current = committed;
    onCommit(committed);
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
            const choice = choices.find((item) => item.id === nextSelection);
            if (choice !== undefined) commit(choice.interval);
          }}
        >
          {choices.map((choice) => (
            <option key={choice.id} value={choice.id}>
              {choiceLabel(choice)}
            </option>
          ))}
          <option value="other">その他</option>
        </select>
      </label>
      {selection === 'other' && (
        <>
          <div className="tonnetz-interval-exponents">
            <NumericField
              label={`${label}の2の指数`}
              displayLabel="2の指数"
              value={two}
              integer
              onCommit={(next) => commit({ ...value, two: next })}
            />
            <NumericField
              label={`${label}の3の指数`}
              displayLabel="3の指数"
              value={three}
              integer
              onCommit={(next) => commit({ ...value, three: next })}
            />
          </div>
          <small className="tonnetz-interval-view">
            {intervalViewText(view)}
          </small>
        </>
      )}
    </div>
  );
}
