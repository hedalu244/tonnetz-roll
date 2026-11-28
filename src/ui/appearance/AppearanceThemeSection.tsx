import { useEffect, useState } from 'react';
import type {
  AppearanceTarget,
  OklchValue,
  ResolvedAppearance,
  ThemeColorToken,
  ThemePresets,
  ThemePreset,
  TrackPalette,
} from '../../application/config';
import {
  partColorAt,
  partColorPatch,
  PART_COLOR_POSITIONS,
} from '../../application/config';
import type { PartColorPosition } from '../../application/config';
import { sameConfigValue } from '../../application/config';
import type { EditorIntent } from '../../application/interaction';
import { ColorField } from '../ColorField';
import type { ColorFieldProps } from '../ColorField';
import type { AppearanceUiRanges } from './types';
import { replaceColor } from './color';
import { partColorPositionLabel } from './part-color-position-label';

const TOKENS: readonly Readonly<{ token: ThemeColorToken; label: string }>[] =
  Object.freeze([
    { token: 'background', label: '背景' },
    { token: 'surface', label: '面' },
    { token: 'text', label: '文字' },
    { token: 'mutedText', label: '補助の文字' },
    { token: 'gridLine', label: 'グリッド線' },
    { token: 'keyboardBorder', label: '鍵の境界' },
    { token: 'nodeBorder', label: 'ノードの境界' },
    { token: 'labelOnLight', label: '明るい塗りの文字' },
    { token: 'labelOnDark', label: '暗い塗りの文字' },
    { token: 'selectionOutline', label: '選択の輪郭' },
    { token: 'head', label: '編集ヘッド' },
    { token: 'playHead', label: '再生ヘッド' },
    { token: 'recording', label: '録音' },
    { token: 'warning', label: '警告' },
    { token: 'dialogBackdrop', label: 'ダイアログ背景' },
  ]);
type ThemePartColorLeaf = Readonly<{
  position: PartColorPosition;
  color: OklchValue;
  label: string;
}>;

function partColorTargetLabel(target: AppearanceTarget): string {
  switch (target) {
    case 'keyboard':
      return '鍵盤';
    case 'tonnetz':
      return 'トネッツ';
    case 'background':
      return '背景';
    case 'notes':
      return 'ノート';
    case 'glow':
      return '共通発光';
  }
}

function themePartColorLeaves(
  partColors: ResolvedAppearance['theme']['partColors'],
): readonly ThemePartColorLeaf[] {
  return PART_COLOR_POSITIONS.map((position) => {
    const positionLabel = partColorPositionLabel(position);
    const targetLabel = partColorTargetLabel(position.target);
    let label = `${targetLabel}のテーマ色`;
    if (positionLabel) label += ` ${positionLabel}`;
    return { position, color: partColorAt(partColors, position), label };
  });
}

type Props = Readonly<{
  open: boolean;
  appearance: ResolvedAppearance;
  themePresets: ThemePresets;
  ranges: AppearanceUiRanges;
  onIntent: (intent: EditorIntent) => void;
  onPickerStateChange: NonNullable<ColorFieldProps['onPickerStateChange']>;
}>;

export function AppearanceThemeSection({
  open,
  appearance,
  themePresets,
  ranges,
  onIntent,
  onPickerStateChange,
}: Props) {
  const [customThemeMode, setCustomThemeMode] = useState(false);

  useEffect(() => {
    if (open) setCustomThemeMode(false);
  }, [open]);

  const themeMode =
    customThemeMode ||
    !sameConfigValue(appearance.theme, themePresets[appearance.themePreset])
      ? 'custom'
      : appearance.themePreset;

  function updateThemeColor(token: ThemeColorToken, color: OklchValue) {
    setCustomThemeMode(true);
    onIntent({
      type: 'update-appearance',
      patch: { themeOverrides: { colors: { [token]: color } } },
    });
  }

  function updateTrackColor(index: number, color: OklchValue) {
    setCustomThemeMode(true);
    onIntent({
      type: 'update-appearance',
      patch: {
        themeOverrides: {
          trackPalette: replaceColor<TrackPalette>(
            appearance.theme.trackPalette,
            index,
            color,
          ),
        },
      },
    });
  }

  function updatePartColor(position: PartColorPosition, color: OklchValue) {
    setCustomThemeMode(true);
    const partColors = partColorPatch(position, color);
    onIntent({
      type: 'update-appearance',
      patch: { themeOverrides: { partColors } },
    });
  }

  return (
    <section className="appearance-section">
      <h3>テーマ</h3>
      <label className="appearance-select-field">
        テーマ
        <select
          aria-label="テーマ"
          value={themeMode}
          onChange={(event) => {
            const value = event.currentTarget.value;
            if (value === 'custom') {
              setCustomThemeMode(true);
              return;
            }
            if (value !== 'dark' && value !== 'light') return;
            const preset: ThemePreset = value;
            setCustomThemeMode(false);
            onIntent({
              type: 'update-appearance',
              patch: { themePreset: preset },
            });
          }}
        >
          <option value="custom">カスタム</option>
          <option value="dark">ダーク</option>
          <option value="light">ライト</option>
        </select>
      </label>
      {themeMode === 'custom' && (
        <div className="appearance-theme-colors">
          <h4>テーマの設定</h4>
          <div className="appearance-theme-color-group">
            <h5>対象ごとのテーマ固有色</h5>
            <div className="appearance-theme-color-grid">
              {themePartColorLeaves(appearance.theme.partColors).map((leaf) => (
                <ColorField
                  key={`${leaf.position.target}-${partColorPositionLabel(leaf.position)}`}
                  label={leaf.label}
                  color={leaf.color}
                  alpha
                  ranges={ranges}
                  onPickerStateChange={onPickerStateChange}
                  onChange={(color) => updatePartColor(leaf.position, color)}
                />
              ))}
            </div>
          </div>
          <div className="appearance-theme-color-group">
            <h5>テーマの色</h5>
            <div className="appearance-theme-color-grid">
              {TOKENS.map(({ token, label }) => (
                <ColorField
                  key={token}
                  label={label}
                  color={appearance.theme.colors[token]}
                  alpha
                  ranges={ranges}
                  onPickerStateChange={onPickerStateChange}
                  onChange={(color) => updateThemeColor(token, color)}
                />
              ))}
            </div>
          </div>
          <div className="appearance-theme-color-group">
            <h5>既定トラック色</h5>
            <div className="appearance-theme-color-grid">
              {appearance.theme.trackPalette.map((color, index) => (
                <ColorField
                  key={`track-${index}`}
                  label={`トラック色 ${index + 1}`}
                  color={color}
                  alpha
                  ranges={ranges}
                  onPickerStateChange={onPickerStateChange}
                  onChange={(next) => updateTrackColor(index, next)}
                />
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
