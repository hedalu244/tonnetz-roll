import type { ColorModulation } from '../../application/config';
import { RangeControl } from './RangeControl';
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
      <RangeControl
        label={`${label} 明度倍率`}
        displayLabel="L倍率"
        value={modulation.lightnessScale}
        range={ranges.modulationScale}
        disabled={disabled}
        onChange={(value) => onChange({ ...modulation, lightnessScale: value })}
      />
      <RangeControl
        label={`${label} 明度加算`}
        displayLabel="L加算"
        value={modulation.lightnessOffset}
        range={ranges.modulationOffset}
        disabled={disabled}
        onChange={(value) =>
          onChange({ ...modulation, lightnessOffset: value })
        }
      />
      <RangeControl
        label={`${label} 彩度倍率`}
        displayLabel="C倍率"
        value={modulation.chromaScale}
        range={ranges.modulationScale}
        disabled={disabled}
        onChange={(value) => onChange({ ...modulation, chromaScale: value })}
      />
    </div>
  );
}
