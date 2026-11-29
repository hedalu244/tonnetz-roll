import type { OklchValue } from '../application/config';

export type ColorPickerRanges = Readonly<{
  lightness: Readonly<{ min: number; max: number; step: number }>;
  chroma: Readonly<{ min: number; max: number; step: number }>;
  hue: Readonly<{ min: number; max: number; step: number }>;
  alpha: Readonly<{ min: number; max: number; step: number }>;
}>;

export type ColorFieldProps = Readonly<{
  label: string;
  displayLabel?: string;
  color: OklchValue;
  alpha: boolean;
  compact?: boolean;
  pickerPlacement?: 'above' | 'below';
  onChange: (color: OklchValue) => void;
  /** ピッカーを閉じた時点の変更を一件にまとめるため。 */
  onCommit?: (color: OklchValue) => void;
  ranges: ColorPickerRanges;
  onPickerStateChange?: (close: (() => void) | null) => void;
}>;
