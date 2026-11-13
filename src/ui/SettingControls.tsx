import type { ReactNode } from 'react';
import { NumericField } from './NumericField';

export type Choice<T extends string> = Readonly<{ value: T; label: string }>;

export function ChoiceSelect<T extends string>({
  label,
  value,
  options,
  onChange,
}: Readonly<{
  label: string;
  value: T;
  options: readonly Choice<T>[];
  onChange: (value: T) => void;
}>) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(event) => {
        const option = options.find(
          ({ value: optionValue }) => optionValue === event.currentTarget.value,
        );
        if (option) onChange(option.value);
      }}
    >
      {options.map(({ value: optionValue, label: optionLabel }) => (
        <option key={optionValue} value={optionValue}>
          {optionLabel}
        </option>
      ))}
    </select>
  );
}

export function SettingRow({
  label,
  description,
  child = false,
  children,
}: Readonly<{
  label: string;
  description?: string | undefined;
  child?: boolean;
  children: ReactNode;
}>) {
  return (
    <div
      className={`operation-settings-row${child ? ' operation-settings-row--child' : ''}`}
    >
      <div className="operation-settings-row-label">{label}</div>
      <div className="operation-settings-row-control">
        {children}
        {description && (
          <p className="operation-settings-row-description">{description}</p>
        )}
      </div>
    </div>
  );
}

export function ResetButton({
  label,
  disabled,
  onClick,
  text = '既定に戻す',
  className = 'operation-settings-row-reset',
}: Readonly<{
  label: string;
  disabled: boolean;
  onClick: () => void;
  text?: string;
  className?: string;
}>) {
  return (
    <button
      type="button"
      className={className}
      aria-label={`${label}を既定に戻す`}
      disabled={disabled}
      onClick={onClick}
    >
      {text}
    </button>
  );
}

export function SelectControl<T extends string>({
  label,
  value,
  options,
  description,
  onChange,
}: Readonly<{
  label: string;
  value: T;
  options: readonly Choice<T>[];
  description?: string;
  onChange: (value: T) => void;
}>) {
  return (
    <SettingRow label={label} description={description}>
      <ChoiceSelect
        label={label}
        value={value}
        options={options}
        onChange={onChange}
      />
    </SettingRow>
  );
}

export function NumberControl({
  label,
  value,
  defaultValue,
  description,
  child = false,
  showReset = true,
  onCommit,
}: Readonly<{
  label: string;
  value: number;
  defaultValue: number;
  description?: string;
  child?: boolean;
  showReset?: boolean;
  onCommit: (value: number) => void;
}>) {
  return (
    <SettingRow label={label} description={description} child={child}>
      <div className="operation-settings-row-number">
        <NumericField
          label={label}
          displayLabel=""
          value={value}
          onCommit={onCommit}
        />
        {showReset && (
          <ResetButton
            label={label}
            disabled={value === defaultValue}
            onClick={() => onCommit(defaultValue)}
          />
        )}
      </div>
    </SettingRow>
  );
}

export function CheckboxControl({
  label,
  value,
  description,
  onChange,
}: Readonly<{
  label: string;
  value: boolean;
  description?: string;
  onChange: (value: boolean) => void;
}>) {
  return (
    <SettingRow label={label} description={description}>
      <label className="operation-settings-checkbox">
        <input
          type="checkbox"
          aria-label={label}
          checked={value}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
      </label>
    </SettingRow>
  );
}
