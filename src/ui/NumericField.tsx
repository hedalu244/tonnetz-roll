import { useEffect, useState } from 'react';

type NumericFieldProps = Readonly<{
  label: string;
  displayLabel?: string;
  value: number;
  min?: number;
  max?: number;
  integer?: boolean;
  live?: boolean;
  onCommit: (value: number) => void;
}>;

export function NumericField({
  label,
  displayLabel = label,
  value,
  min,
  max,
  integer = false,
  live = false,
  onCommit,
}: NumericFieldProps) {
  const [draft, setDraft] = useState(() => String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  function parse(valueText: string): number | null {
    const parsed =
      valueText.trim().length === 0 ? Number.NaN : Number(valueText);
    if (
      !Number.isFinite(parsed) ||
      (integer && !Number.isSafeInteger(parsed)) ||
      (min !== undefined && parsed < min) ||
      (max !== undefined && parsed > max)
    ) {
      return null;
    }
    return parsed;
  }

  function commit(): void {
    const parsed = parse(draft);
    if (parsed !== null && parsed !== value) onCommit(parsed);
    setDraft(String(value));
  }

  return (
    <label className="appearance-number-field">
      <span>{displayLabel}</span>
      <input
        aria-label={label}
        type="number"
        step={integer ? 1 : 'any'}
        min={min}
        max={max}
        value={draft}
        onChange={(event) => {
          const nextDraft = event.currentTarget.value;
          setDraft(nextDraft);
          const parsed = parse(nextDraft);
          if (live && parsed !== null && parsed !== value) onCommit(parsed);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
      />
    </label>
  );
}
