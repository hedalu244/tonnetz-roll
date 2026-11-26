import { useCallback } from 'react';
import { NumericField } from './NumericField';

type SliderNumberFieldProps = Readonly<{
  label: string;
  displayLabel?: string;
  value: number;
  range: Readonly<{ min: number; max: number; step: number }>;
  scale?: 'linear' | 'log2';
  unit?: string;
  disabled?: boolean;
  releaseFocusOnPointerUp?: boolean;
  onChange: (value: number) => void;
}> &
  (
    | Readonly<{ limitToRange: true }>
    | Readonly<{ limitToRange?: false; min?: number; max?: number }>
  );

function fractionalDigits(step: number): number {
  const [coefficient, exponentText] = String(step).toLowerCase().split('e');
  const decimalPlaces = (coefficient?.split('.')[1] ?? '').length;
  return Math.max(0, decimalPlaces - Number(exponentText ?? 0));
}

function formatValue(value: number, digits: number): string {
  return String(Number(value.toFixed(digits)));
}

export function SliderNumberField(props: SliderNumberFieldProps) {
  const {
    label,
    displayLabel,
    value,
    range,
    scale = 'linear',
    unit,
    disabled = false,
    releaseFocusOnPointerUp = false,
    onChange,
  } = props;
  const format = useCallback(
    (number: number) => formatValue(number, fractionalDigits(range.step) + 1),
    [range.step],
  );
  const expandedMin = Math.min(range.min, value);
  const expandedMax = Math.max(range.max, value);
  const sliderMin = scale === 'log2' ? Math.log2(expandedMin) : expandedMin;
  const sliderMax = scale === 'log2' ? Math.log2(expandedMax) : expandedMax;
  const sliderValue = scale === 'log2' ? Math.log2(value) : value;
  const fieldMin = props.limitToRange ? range.min : props.min;
  const fieldMax = props.limitToRange ? range.max : props.max;

  return (
    <div className="slider-number-field">
      {displayLabel !== undefined && <span>{displayLabel}</span>}
      <input
        aria-label={`${label}（スライダー）`}
        type="range"
        min={sliderMin}
        max={sliderMax}
        step={range.step}
        value={sliderValue}
        disabled={disabled}
        onChange={(event) => {
          const next = Number(event.currentTarget.value);
          onChange(scale === 'log2' ? 2 ** next : next);
        }}
        onPointerUp={(event) => {
          if (releaseFocusOnPointerUp) event.currentTarget.blur();
        }}
      />
      <NumericField
        label={label}
        value={value}
        {...(fieldMin !== undefined ? { min: fieldMin } : {})}
        {...(fieldMax !== undefined ? { max: fieldMax } : {})}
        disabled={disabled}
        format={format}
        onCommit={onChange}
      />
      {unit !== undefined && <span>{unit}</span>}
    </div>
  );
}
