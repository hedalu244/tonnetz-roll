import type { ColorModulation } from '../../application/config';
import { SliderNumberField } from '../SliderNumberField';
import type { AppearanceUiRanges } from './types';

export type ColorModulationValues = ColorModulation;

type Props = Readonly<{
  label: string;
  modulation: ColorModulationValues;
  ranges: AppearanceUiRanges;
  disabled: boolean;
  onChange: (value: ColorModulationValues) => void;
}>;

export function ModulationControls({
  label,
  modulation,
  ranges,
  disabled,
  onChange,
}: Props) {
  return (
    <div
      className="appearance-modulation-group appearance-modulation-group--outside"
      role="group"
      aria-label={label}
    >
      <SliderNumberField
        label={`${label} 明度倍率`}
        displayLabel="L倍率"
        value={modulation.lightnessScale}
        range={ranges.modulationScale}
        limitToRange
        disabled={disabled}
        onChange={(value) => onChange({ ...modulation, lightnessScale: value })}
      />
      <SliderNumberField
        label={`${label} 彩度倍率`}
        displayLabel="C倍率"
        value={modulation.chromaScale}
        range={ranges.modulationScale}
        limitToRange
        disabled={disabled}
        onChange={(value) => onChange({ ...modulation, chromaScale: value })}
      />
    </div>
  );
}
