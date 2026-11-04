import type { ColorPickerRanges } from '../ColorField.types';

export type AppearanceUiRanges = ColorPickerRanges &
  Readonly<{
    modulationScale: Readonly<{ min: number; max: number; step: number }>;
    opacity: Readonly<{ min: number; max: number; step: number }>;
  }>;

export type AppearanceRange = Readonly<{
  min: number;
  max: number;
  step: number;
}>;
