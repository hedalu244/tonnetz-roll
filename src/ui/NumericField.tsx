import { useEffect, useRef, useState } from 'react';

type NumericFieldProps = Readonly<{
  label: string;
  displayLabel?: string;
  value: number;
  min?: number;
  max?: number;
  maxExclusive?: boolean;
  integer?: boolean;
  disabled?: boolean;
  onCommit: (value: number) => void;
}>;

export function NumericField({
  label,
  displayLabel = label,
  value,
  min,
  max,
  maxExclusive = false,
  integer = false,
  disabled = false,
  onCommit,
}: NumericFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(() => String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  function commit(): void {
    const parsed = draft.trim().length === 0 ? Number.NaN : Number(draft);
    if (
      !Number.isFinite(parsed) ||
      (integer && !Number.isSafeInteger(parsed)) ||
      (min !== undefined && parsed < min) ||
      (max !== undefined && (maxExclusive ? parsed >= max : parsed > max))
    ) {
      setDraft(String(value));
      return;
    }
    if (parsed !== value) onCommit(parsed);
    setDraft(String(value));
  }

  return (
    <label className="appearance-number-field">
      <span>{displayLabel}</span>
      <input
        ref={input}
        aria-label={label}
        type="number"
        disabled={disabled}
        step={integer ? 1 : 'any'}
        min={min}
        max={max}
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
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
