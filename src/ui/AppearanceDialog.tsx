import { useEffect, useRef, useState } from 'react';
import {
  expandPitchClassPreset,
  resolveAppearanceProfile,
} from '../application/config';
import type {
  AppearancePatch,
  AppearanceProfileId,
  AppearanceProfiles,
  AppearanceTarget,
  OklchValue,
  PitchClassPalette,
  PitchClassPreset,
  PitchClassPresetParams,
  ResolvedAppearance,
  ThemePresets,
  ThemeColorToken,
  ThemePreset,
  TrackPalette,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { ColorField } from './ColorField';
import { AppearanceTargetCard } from './appearance/AppearanceTargetCard';
import type { AppearanceUiRanges } from './appearance/types';

const PCS = Object.freeze([
  'C',
  'C♯',
  'D',
  'D♯',
  'E',
  'F',
  'F♯',
  'G',
  'G♯',
  'A',
  'A♯',
  'B',
]);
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
    { token: 'warning', label: '警告' },
    { token: 'dialogBackdrop', label: 'ダイアログ背景' },
  ]);
const PART_COLORS: readonly Readonly<{
  target: AppearanceTarget;
  label: string;
}>[] = Object.freeze([
  { target: 'keyboard', label: '鍵盤のテーマ色' },
  { target: 'tonnetz', label: 'トネッツのテーマ色' },
  { target: 'background', label: '背景のテーマ色' },
  { target: 'notes', label: 'ノートのテーマ色' },
  { target: 'glow', label: '共通発光のテーマ色' },
]);
const TARGETS: readonly Readonly<{ id: AppearanceTarget; label: string }>[] =
  Object.freeze([
    { id: 'keyboard', label: '鍵盤' },
    { id: 'tonnetz', label: 'トネッツ' },
    { id: 'background', label: '背景' },
    { id: 'notes', label: 'ノート' },
    { id: 'glow', label: '共通発光' },
  ]);
const PROFILES: readonly Readonly<{
  id: AppearanceProfileId;
  label: string;
}>[] = Object.freeze([
  { id: 'scale', label: 'スケールを表示' },
  { id: 'pitch-class', label: 'ピッチクラスを表示' },
]);
const PITCH_PRESETS: readonly Readonly<{
  id: PitchClassPreset;
  label: string;
}>[] = Object.freeze([
  { id: 'chromatic-hues', label: '半音階順の12色相' },
  { id: 'fifths-hues', label: '五度圏順の12色相' },
  { id: 'dim7-triad', label: 'dim7の3色' },
  { id: 'aug-tetrad', label: 'augの4色' },
]);

export type { AppearanceUiRanges } from './appearance/types';
type Props = Readonly<{
  open: boolean;
  appearance: ResolvedAppearance;
  defaultPitchClassPreset: PitchClassPreset;
  pitchClassPresetParams: PitchClassPresetParams;
  appearancePresets: AppearanceProfiles;
  themePresets: ThemePresets;
  appearanceUiRanges: AppearanceUiRanges;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;

function replaceColor<T extends readonly OklchValue[]>(
  palette: T,
  index: number,
  color: OklchValue,
): T {
  return Object.freeze(
    palette.map((value, i) => (i === index ? color : value)),
  ) as T;
}

function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (Array.isArray(left) || Array.isArray(right)) {
    return (
      Array.isArray(left) &&
      Array.isArray(right) &&
      left.length === right.length &&
      left.every((value, index) => sameValue(value, right[index]))
    );
  }
  if (
    left === null ||
    right === null ||
    typeof left !== 'object' ||
    typeof right !== 'object'
  )
    return false;
  const leftEntries = Object.entries(left).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  const rightEntries = Object.entries(right).sort(([a], [b]) =>
    a.localeCompare(b),
  );
  return (
    leftEntries.length === rightEntries.length &&
    leftEntries.every(
      ([key, value], index) =>
        key === rightEntries[index]?.[0] &&
        sameValue(value, rightEntries[index]?.[1]),
    )
  );
}

export function AppearanceDialog({
  open,
  appearance,
  defaultPitchClassPreset,
  pitchClassPresetParams,
  appearancePresets,
  themePresets,
  appearanceUiRanges,
  onIntent,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pitchPresetDialog = useRef<HTMLDialogElement>(null);
  const pitchPresetOpener = useRef<HTMLButtonElement>(null);
  const pitchPresetSelect = useRef<HTMLSelectElement>(null);
  const pickerClose = useRef<(() => void) | null>(null);
  const [customMode, setCustomMode] = useState(false);
  const [pitchPresetOpen, setPitchPresetOpen] = useState(false);
  const [pitchPreset, setPitchPreset] = useState(defaultPitchClassPreset);
  const [customThemeMode, setCustomThemeMode] = useState(false);
  const [params, setParams] = useState(pitchClassPresetParams);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open) {
      if (pickerClose.current) pickerClose.current();
      if (pitchPresetDialog.current?.open) pitchPresetDialog.current.close();
      if (element.open) element.close();
      setPitchPresetOpen(false);
    }
  }, [open]);
  useEffect(() => {
    const element = pitchPresetDialog.current;
    if (!element) return;
    if (open && pitchPresetOpen && !element.open) {
      element.showModal();
      pitchPresetSelect.current?.focus();
    } else if ((!open || !pitchPresetOpen) && element.open) element.close();
  }, [open, pitchPresetOpen]);
  useEffect(() => {
    if (open) {
      setCustomMode(false);
      setCustomThemeMode(false);
    }
  }, [open]);
  const update = (patch: AppearancePatch) => {
    setCustomMode(true);
    onIntent({ type: 'update-appearance', patch });
  };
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
    return sameValue(currentProfileValues, resolved.value);
  })?.id;
  const currentProfile = customMode ? 'custom' : (matchedProfile ?? 'custom');
  const themeMode =
    customThemeMode ||
    !sameValue(appearance.theme, themePresets[appearance.themePreset])
      ? 'custom'
      : appearance.themePreset;
  function selectProfile(value: AppearanceProfileId | 'custom') {
    setCustomMode(value === 'custom');
    if (value === 'custom') return;
    const resolved = resolveAppearanceProfile(
      value,
      appearancePresets,
      appearance,
    );
    if (!resolved.ok) {
      setNotice('配色プリセットを適用できませんでした。');
      return;
    }
    onIntent({ type: 'update-appearance', patch: resolved.value });
    setNotice('');
  }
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
  function updatePartColor(target: AppearanceTarget, color: OklchValue) {
    setCustomThemeMode(true);
    onIntent({
      type: 'update-appearance',
      patch: { themeOverrides: { partColors: { [target]: color } } },
    });
  }
  function updatePc(index: number, color: OklchValue) {
    onIntent({
      type: 'update-appearance',
      patch: {
        pitchClassColors: replaceColor<PitchClassPalette>(
          appearance.pitchClassColors,
          index,
          color,
        ),
      },
    });
  }
  function openPitchPreset(): void {
    setPitchPreset(defaultPitchClassPreset);
    setParams(pitchClassPresetParams);
    setPitchPresetOpen(true);
  }
  function closePitchPreset(): void {
    const element = pitchPresetDialog.current;
    if (element?.open) element.close();
    else setPitchPresetOpen(false);
  }
  function applyPitchPreset() {
    const result = expandPitchClassPreset(pitchPreset, params);
    if (!result.ok) {
      setNotice('色プリセットの値を確認してください。');
      return;
    }
    onIntent({
      type: 'update-appearance',
      patch: { pitchClassColors: result.value },
    });
    setNotice('');
    closePitchPreset();
  }
  const pickerState = (close: (() => void) | null) => {
    pickerClose.current = close;
  };

  return (
    <dialog
      ref={dialog}
      className="appearance-dialog"
      aria-labelledby="appearance-dialog-title"
      onCancel={(event) => {
        if (pickerClose.current) {
          event.preventDefault();
          pickerClose.current();
        } else if (pitchPresetDialog.current?.open) {
          event.preventDefault();
          pitchPresetDialog.current.close();
        } else onClose();
      }}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && pickerClose.current) {
          event.preventDefault();
          event.stopPropagation();
          pickerClose.current();
        }
      }}
    >
      <header className="appearance-dialog-header">
        <h2 id="appearance-dialog-title">配色</h2>
        <button type="button" onClick={() => dialog.current?.close()}>
          閉じる
        </button>
      </header>
      <p className="appearance-overview">
        テーマは画面・パーツの固有色と既定トラック色、音の配色は基調色と音の色の混ぜ方、分析用12色は共通パレットです。
      </p>
      <section className="appearance-section">
        <h3>テーマ</h3>
        <label className="appearance-select-field">
          テーマ
          <select
            aria-label="テーマ"
            value={themeMode}
            onChange={(event) => {
              const value = event.currentTarget.value as ThemePreset | 'custom';
              setCustomThemeMode(value === 'custom');
              if (value !== 'custom') {
                const preset = themePresets[value];
                onIntent({
                  type: 'update-appearance',
                  patch: {
                    themePreset: value,
                    themeOverrides: {
                      colors: preset.colors,
                      partColors: preset.partColors,
                      trackPalette: preset.trackPalette,
                    },
                  },
                });
              }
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
                {PART_COLORS.map(({ target, label }) => (
                  <ColorField
                    key={target}
                    label={label}
                    color={appearance.theme.partColors[target]}
                    alpha
                    ranges={appearanceUiRanges}
                    onPickerStateChange={pickerState}
                    onChange={(color) => updatePartColor(target, color)}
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
                    ranges={appearanceUiRanges}
                    onPickerStateChange={pickerState}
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
                    ranges={appearanceUiRanges}
                    onPickerStateChange={pickerState}
                    onChange={(next) => updateTrackColor(index, next)}
                  />
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
      <section className="appearance-section appearance-profile-section">
        <h3>音の配色</h3>
        <div className="appearance-profile-controls">
          <label className="appearance-select-field">
            配色
            <select
              aria-label="音の配色"
              value={currentProfile}
              onChange={(event) =>
                selectProfile(
                  event.currentTarget.value as AppearanceProfileId | 'custom',
                )
              }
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
                  appearanceUiRanges={appearanceUiRanges}
                  onPatch={update}
                  onPickerStateChange={pickerState}
                />
              ))}
            </div>
          </div>
        )}
      </section>
      <section className="appearance-section appearance-pitch-section">
        <h3>分析用ピッチクラス</h3>
        <div className="appearance-pitch-classes">
          {PCS.map((name, index) => (
            <ColorField
              key={name}
              label={name}
              color={appearance.pitchClassColors[index]!}
              alpha={false}
              ranges={appearanceUiRanges}
              onPickerStateChange={pickerState}
              onChange={(next) => updatePc(index, next)}
            />
          ))}
        </div>
        <button
          ref={pitchPresetOpener}
          type="button"
          className="appearance-pitch-preset-opener"
          onClick={openPitchPreset}
        >
          プリセットから配色
        </button>
      </section>
      <dialog
        ref={pitchPresetDialog}
        className="appearance-pitch-preset-dialog"
        aria-labelledby="appearance-pitch-preset-title"
        onCancel={(event) => {
          event.stopPropagation();
          if (pickerClose.current) {
            event.preventDefault();
            pickerClose.current();
          }
        }}
        onClose={(event) => {
          event.stopPropagation();
          setPitchPresetOpen(false);
          if (dialog.current?.open)
            requestAnimationFrame(() => pitchPresetOpener.current?.focus());
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !pickerClose.current) return;
          event.preventDefault();
          event.stopPropagation();
          pickerClose.current();
        }}
      >
        <header className="appearance-pitch-preset-header">
          <h2 id="appearance-pitch-preset-title">プリセットから配色</h2>
          <button type="button" onClick={closePitchPreset}>
            閉じる
          </button>
        </header>
        <p className="appearance-pitch-preset-help">
          方式と基準色から12色を生成します。適用すると分析用ピッチクラスの色だけを置き換えます。
        </p>
        <div className="appearance-pitch-preset-fields">
          <label className="appearance-select-field">
            生成方式
            <select
              ref={pitchPresetSelect}
              aria-label="色の生成方式"
              value={pitchPreset}
              onChange={(event) =>
                setPitchPreset(event.currentTarget.value as PitchClassPreset)
              }
            >
              {PITCH_PRESETS.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <ColorField
            label="基準色"
            color={Object.freeze({
              l: params.lightness,
              c: params.chroma,
              h: params.startHue,
              alpha: 1,
            })}
            alpha={false}
            pickerPlacement="above"
            ranges={appearanceUiRanges}
            onPickerStateChange={pickerState}
            onChange={(color) =>
              setParams(
                Object.freeze({
                  lightness: color.l,
                  chroma: color.c,
                  startHue: color.h,
                }),
              )
            }
          />
        </div>
        <footer className="appearance-pitch-preset-actions">
          <button type="button" onClick={closePitchPreset}>
            キャンセル
          </button>
          <button type="button" onClick={applyPitchPreset}>
            適用
          </button>
        </footer>
      </dialog>
      {notice && (
        <p className="appearance-warning" role="status">
          {notice}
        </p>
      )}
    </dialog>
  );
}
