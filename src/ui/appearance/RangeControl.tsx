import type { AppearanceRange } from './types';

export type RangeControlProps = Readonly<{
  label: string;
  displayLabel: string;
  value: number;
  range: AppearanceRange;
  disabled?: boolean;
  onChange: (value: number) => void;
}>;

export function RangeControl({
  label,
  displayLabel,
  value,
  range,
  disabled = false,
  onChange,
}: RangeControlProps) {
  return (
    <label className="appearance-range-control">
      <span>{displayLabel}</span>
      <input
        type="range"
        aria-label={label}
        min={range.min}
        max={range.max}
        step={range.step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
      <output>{value.toFixed(2)}</output>
    </label>
  );
}
