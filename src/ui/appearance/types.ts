import type { ColorPickerRanges } from '../ColorField.types';
import type {
  AppearancePatch,
  AppearanceTarget,
  DeepPartial,
  PartColors,
  ResolvedAppearance,
} from '../../application/config';
import type { ColorFieldProps } from '../ColorField.types';

export type AppearanceTargetPatchMap = Readonly<{
  keyboard: NonNullable<AppearancePatch['keyboard']>;
  tonnetz: NonNullable<AppearancePatch['tonnetz']>;
  background: NonNullable<AppearancePatch['background']>;
  notes: NonNullable<AppearancePatch['notes']>;
  glow: NonNullable<AppearancePatch['glow']>;
}>;

export type AppearanceTargetCardProps = Readonly<{
  id: AppearanceTarget;
  label: string;
  appearance: ResolvedAppearance;
  appearanceUiRanges: AppearanceUiRanges;
  onPatch: (patch: AppearancePatch) => void;
  onPickerStateChange: NonNullable<ColorFieldProps['onPickerStateChange']>;
}>;

const targetPatchBuilders: {
  [Target in AppearanceTarget]: (
    patch: AppearanceTargetPatchMap[Target],
  ) => AppearancePatch;
} = {
  keyboard: (patch) => ({ keyboard: patch }),
  tonnetz: (patch) => ({ tonnetz: patch }),
  background: (patch) => ({ background: patch }),
  notes: (patch) => ({ notes: patch }),
  glow: (patch) => ({ glow: patch }),
};

const customBaseColorPatchBuilders: {
  [Target in AppearanceTarget]: (
    customBaseColor: DeepPartial<PartColors[Target]>,
  ) => AppearancePatch;
} = {
  keyboard: (customBaseColor) => ({ keyboard: { customBaseColor } }),
  tonnetz: (customBaseColor) => ({ tonnetz: { customBaseColor } }),
  background: (customBaseColor) => ({ background: { customBaseColor } }),
  notes: (customBaseColor) => ({ notes: { customBaseColor } }),
  glow: (customBaseColor) => ({ glow: { customBaseColor } }),
};

export function appearancePatchForTarget<Target extends AppearanceTarget>(
  target: Target,
  patch: AppearanceTargetPatchMap[Target],
): AppearancePatch {
  return targetPatchBuilders[target](patch);
}

export function appearancePatchForCustomBaseColor<
  Target extends AppearanceTarget,
>(
  target: Target,
  customBaseColor: DeepPartial<PartColors[Target]> | undefined,
): AppearancePatch {
  if (customBaseColor === undefined) return {};
  return customBaseColorPatchBuilders[target](customBaseColor);
}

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
