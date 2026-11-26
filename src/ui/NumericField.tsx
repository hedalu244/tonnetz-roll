import { useCallback, useEffect, useRef, useState } from 'react';

type NumericFieldProps = Readonly<{
  label: string;
  displayLabel?: string;
  value: number;
  min?: number;
  max?: number;
  integer?: boolean;
  disabled?: boolean;
  format?: (value: number) => string;
  onCommit: (value: number) => void;
}>;

export function NumericField({
  label,
  displayLabel,
  value,
  min,
  max,
  integer = false,
  disabled = false,
  format = String,
  onCommit,
}: NumericFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(() => format(value));
  const draftRef = useRef(draft);

  const parse = useCallback(
    (valueText: string): number | null => {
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
    },
    [integer, max, min],
  );

  useEffect(() => {
    if (
      input.current === document.activeElement &&
      parse(draftRef.current) === value
    )
      return;
    const nextDraft = format(value);
    draftRef.current = nextDraft;
    setDraft(nextDraft);
  }, [format, parse, value]);

  return (
    <label className="numeric-field">
      {displayLabel !== undefined && <span>{displayLabel}</span>}
      <input
        ref={input}
        aria-label={label}
        type="number"
        step={integer ? 1 : 'any'}
        {...(min !== undefined ? { min } : {})}
        {...(max !== undefined ? { max } : {})}
        disabled={disabled}
        value={draft}
        onChange={(event) => {
          const nextDraft = event.currentTarget.value;
          draftRef.current = nextDraft;
          setDraft(nextDraft);
          const parsed = parse(nextDraft);
          if (parsed !== null && parsed !== value) onCommit(parsed);
        }}
        onBlur={() => {
          const nextDraft = format(value);
          draftRef.current = nextDraft;
          setDraft(nextDraft);
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
      />
    </label>
  );
}
