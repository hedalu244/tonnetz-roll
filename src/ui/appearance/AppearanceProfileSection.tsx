import { useEffect, useState } from 'react';
import {
  resolveAppearanceProfile,
  sameConfigValue,
} from '../../application/config';
import type {
  AppearancePatch,
  AppearanceProfileId,
  AppearanceProfiles,
  AppearanceTarget,
  ResolvedAppearance,
} from '../../application/config';
import type { EditorIntent } from '../../application/interaction';
import { AppearanceTargetCard } from './AppearanceTargetCard';
import type { ColorFieldProps } from '../ColorField';
import type { AppearanceUiRanges } from './types';

const TARGETS = [
  { id: 'keyboard', label: '鍵盤' },
  { id: 'tonnetz', label: 'トネッツ' },
  { id: 'background', label: '背景' },
  { id: 'notes', label: 'ノート' },
  { id: 'glow', label: '共通発光' },
] as const satisfies readonly Readonly<{
  id: AppearanceTarget;
  label: string;
}>[];
const PROFILES: readonly Readonly<{
  id: AppearanceProfileId;
  label: string;
}>[] = Object.freeze([
  { id: 'scale', label: 'スケールを表示' },
  { id: 'pitch-class', label: 'ピッチクラスを表示' },
]);

type Props = Readonly<{
  open: boolean;
  appearance: ResolvedAppearance;
  appearancePresets: AppearanceProfiles;
  ranges: AppearanceUiRanges;
  onIntent: (intent: EditorIntent) => void;
  onPickerStateChange: NonNullable<ColorFieldProps['onPickerStateChange']>;
  onNotice: (notice: string) => void;
}>;

export function AppearanceProfileSection({
  open,
  appearance,
  appearancePresets,
  ranges,
  onIntent,
  onPickerStateChange,
  onNotice,
}: Props) {
  const [customMode, setCustomMode] = useState(false);

  useEffect(() => {
    if (open) setCustomMode(false);
  }, [open]);

  const currentProfileValues = {
    keyboard: appearance.keyboard,
    tonnetz: appearance.tonnetz,
    background: appearance.background,
    notes: appearance.notes,
    glow: appearance.glow,
  };
  const matchedProfile = PROFILES.find(({ id }) => {
    const resolved = resolveAppearanceProfile(
      id,
      appearancePresets,
      appearance,
    );
    if (!resolved.ok) return false;
    return sameConfigValue(currentProfileValues, resolved.value);
  })?.id;
  const currentProfile = customMode ? 'custom' : (matchedProfile ?? 'custom');

  function update(patch: AppearancePatch) {
    setCustomMode(true);
    onIntent({ type: 'update-appearance', patch });
  }

  function selectProfile(value: AppearanceProfileId | 'custom') {
    setCustomMode(value === 'custom');
    if (value === 'custom') return;
    const resolved = resolveAppearanceProfile(
      value,
      appearancePresets,
      appearance,
    );
    if (!resolved.ok) {
      onNotice('配色プリセットを適用できませんでした。');
      return;
    }
    onIntent({ type: 'update-appearance', patch: resolved.value });
    onNotice('');
  }

  return (
    <section className="appearance-section appearance-profile-section">
      <h3>音の配色</h3>
      <div className="appearance-profile-controls">
        <label className="appearance-select-field">
          配色
          <select
            aria-label="音の配色"
            value={currentProfile}
            onChange={(event) => {
              const value = event.currentTarget.value;
              if (
                value === 'custom' ||
                value === 'scale' ||
                value === 'pitch-class'
              )
                selectProfile(value);
            }}
          >
            <option value="custom">カスタム</option>
            {PROFILES.map((profile) => (
              <option key={profile.id} value={profile.id}>
                {profile.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {currentProfile === 'custom' && (
        <div className="appearance-audio-custom-content">
          <div className="appearance-target-grid">
            {TARGETS.map(({ id, label }) => (
              <AppearanceTargetCard
                key={id}
                id={id}
                label={label}
                appearance={appearance}
                appearanceUiRanges={ranges}
                onPatch={update}
                onPickerStateChange={onPickerStateChange}
              />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
