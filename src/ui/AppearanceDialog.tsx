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
  VelocityMode,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import type { ColorPickerRanges } from './ColorField.types';
import { ColorField } from './ColorField';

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
    { token: 'intensityBase', label: '強度0の基本色' },
    { token: 'surface', label: '面' },
    { token: 'text', label: '文字' },
    { token: 'mutedText', label: '補助の文字' },
    { token: 'gridLine', label: 'グリッド線' },
    { token: 'rowBackground', label: '行の背景' },
    { token: 'idleSurface', label: '鍵とノードの既定色' },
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

type Range = ColorPickerRanges &
  Readonly<{
    modulationScale: Readonly<{ min: number; max: number; step: number }>;
    modulationOffset: Readonly<{ min: number; max: number; step: number }>;
    ratio: Readonly<{ min: number; max: number; step: number }>;
    opacity: Readonly<{ min: number; max: number; step: number }>;
  }>;
export type AppearanceUiRanges = Range;
type Props = Readonly<{
  open: boolean;
  appearance: ResolvedAppearance;
  defaultPitchClassPreset: PitchClassPreset;
  pitchClassPresetParams: PitchClassPresetParams;
  appearancePresets: AppearanceProfiles;
  themePresets: ThemePresets;
  appearanceUiRanges: Range;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;

type RangeControlProps = Readonly<{
  label: string;
  displayLabel: string;
  value: number;
  range: Readonly<{ min: number; max: number; step: number }>;
  disabled?: boolean;
  onChange: (value: number) => void;
}>;

function RangeControl({
  label,
  displayLabel,
  value,
  range,
  disabled = false,
  onChange,
}: RangeControlProps) {
  return (
    <label className="appearance-range-control">
      <span>{displayLabel}</span>
      <input
        type="range"
        aria-label={label}
        min={range.min}
        max={range.max}
        step={range.step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
      <output>{value.toFixed(2)}</output>
    </label>
  );
}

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
  const updateTarget = (
    target: AppearanceTarget,
    value: Record<string, unknown>,
  ) => update({ [target]: value } as AppearancePatch);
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
        テーマは画面の色と既定トラック色、音の配色は5対象の色源と強度、分析用ピッチクラスは独立した12色です。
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
            <h4>テーマの色とトラックパレット</h4>
            <div className="appearance-theme-color-group">
              <h5>テーマの色</h5>
              <div className="appearance-theme-color-grid">
                {TOKENS.map(({ token, label }) => (
                  <ColorField
                    key={token}
                    label={label}
                    color={appearance.theme.colors[token]}
                    alpha={token !== 'intensityBase'}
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
              {TARGETS.map(({ id, label }) => {
                const prefs = appearance[id];
                const blackKeyPrefs =
                  id === 'keyboard'
                    ? appearance.keyboard.blackKey
                    : id === 'tonnetz'
                      ? appearance.tonnetz.blackKey
                      : null;
                const notePrefs = id === 'notes' ? appearance.notes : null;
                const glowPrefs = id === 'glow' ? appearance.glow : null;
                const sources: readonly string[] =
                  id === 'keyboard' || id === 'tonnetz' || id === 'background'
                    ? ['solid', 'pitch-class']
                    : ['solid', 'pitch-class', 'track'];
                return (
                  <fieldset key={id} className="appearance-target-card">
                    <legend>{label}</legend>
                    <div className="appearance-target-main-row">
                      <label className="appearance-select-field">
                        色源
                        <select
                          aria-label={`${label}の色源`}
                          value={prefs.source}
                          onChange={(event) =>
                            updateTarget(id, {
                              source: event.currentTarget.value,
                            })
                          }
                        >
                          {sources.map((source) => (
                            <option key={source} value={source}>
                              {source === 'solid'
                                ? '単色'
                                : source === 'pitch-class'
                                  ? 'ピッチクラス'
                                  : 'トラック色'}
                            </option>
                          ))}
                        </select>
                      </label>
                      {prefs.source === 'solid' && (
                        <>
                          <div className="appearance-target-color">
                            <ColorField
                              label={`${label}の単色`}
                              compact
                              color={appearance.solidColors[id]}
                              alpha
                              ranges={appearanceUiRanges}
                              onPickerStateChange={pickerState}
                              onChange={(color) =>
                                updateTarget(id, { solidColor: color })
                              }
                            />
                            <button
                              type="button"
                              className="appearance-target-reset"
                              title="テーマの既定色に戻す"
                              aria-label="テーマの既定色に戻す"
                              onClick={() =>
                                updateTarget(id, { solidColor: null })
                              }
                            >
                              <svg viewBox="0 0 16 16" aria-hidden="true">
                                <path d="M3 7a5 5 0 1 1 1.2 4.2M3 3v4h4" />
                              </svg>
                            </button>
                          </div>
                        </>
                      )}
                    </div>
                    <div className="appearance-target-adjustments">
                      <RangeControl
                        label={`${label}の強度`}
                        displayLabel="強度"
                        value={prefs.intensity}
                        range={appearanceUiRanges.opacity}
                        onChange={(value) =>
                          updateTarget(id, { intensity: value })
                        }
                      />
                      <div className="appearance-adjustment-toggle appearance-adjustment-pair">
                        <label className="appearance-checkbox-field">
                          <input
                            type="checkbox"
                            aria-label={`${label}のスケール外の色を調整`}
                            checked={prefs.outsideScale.enabled}
                            onChange={(event) =>
                              updateTarget(id, {
                                outsideScale: {
                                  enabled: event.currentTarget.checked,
                                },
                              })
                            }
                          />
                        </label>
                        <details className="appearance-adjustments">
                          <summary>スケール外の色を調整</summary>
                          <div className="appearance-adjustment-content">
                            <div
                              className="appearance-modulation-group appearance-modulation-group--outside"
                              role="group"
                              aria-label={`${label} スケール外の調整`}
                            >
                              <RangeControl
                                label={`${label} スケール外の調整 明度倍率`}
                                displayLabel="L倍率"
                                value={
                                  prefs.outsideScale.modulation.lightnessScale
                                }
                                range={appearanceUiRanges.modulationScale}
                                disabled={!prefs.outsideScale.enabled}
                                onChange={(value) =>
                                  updateTarget(id, {
                                    outsideScale: {
                                      modulation: {
                                        ...prefs.outsideScale.modulation,
                                        lightnessScale: value,
                                      },
                                    },
                                  })
                                }
                              />
                              <RangeControl
                                label={`${label} スケール外の調整 明度加算`}
                                displayLabel="L加算"
                                value={
                                  prefs.outsideScale.modulation.lightnessOffset
                                }
                                range={appearanceUiRanges.modulationOffset}
                                disabled={!prefs.outsideScale.enabled}
                                onChange={(value) =>
                                  updateTarget(id, {
                                    outsideScale: {
                                      modulation: {
                                        ...prefs.outsideScale.modulation,
                                        lightnessOffset: value,
                                      },
                                    },
                                  })
                                }
                              />
                              <RangeControl
                                label={`${label} スケール外の調整 彩度倍率`}
                                displayLabel="C倍率"
                                value={
                                  prefs.outsideScale.modulation.chromaScale
                                }
                                range={appearanceUiRanges.modulationScale}
                                disabled={!prefs.outsideScale.enabled}
                                onChange={(value) =>
                                  updateTarget(id, {
                                    outsideScale: {
                                      modulation: {
                                        ...prefs.outsideScale.modulation,
                                        chromaScale: value,
                                      },
                                    },
                                  })
                                }
                              />
                            </div>
                          </div>
                        </details>
                      </div>
                      {blackKeyPrefs && (
                        <div className="appearance-adjustment-toggle appearance-adjustment-pair">
                          <label className="appearance-checkbox-field">
                            <input
                              type="checkbox"
                              aria-label={`${label}の黒鍵を調整`}
                              checked={blackKeyPrefs.enabled}
                              onChange={(event) =>
                                updateTarget(id, {
                                  blackKey: {
                                    enabled: event.currentTarget.checked,
                                  },
                                })
                              }
                            />
                          </label>
                          <details className="appearance-adjustments">
                            <summary>黒鍵を調整</summary>
                            <div className="appearance-adjustment-content">
                              <div
                                className="appearance-modulation-group appearance-modulation-group--outside"
                                role="group"
                                aria-label={`${label} 黒鍵の調整`}
                              >
                                <RangeControl
                                  label={`${label} 黒鍵の調整 明度倍率`}
                                  displayLabel="L倍率"
                                  value={
                                    blackKeyPrefs.modulation.lightnessScale
                                  }
                                  range={appearanceUiRanges.modulationScale}
                                  disabled={!blackKeyPrefs.enabled}
                                  onChange={(value) =>
                                    updateTarget(id, {
                                      blackKey: {
                                        modulation: {
                                          ...blackKeyPrefs.modulation,
                                          lightnessScale: value,
                                        },
                                      },
                                    })
                                  }
                                />
                                <RangeControl
                                  label={`${label} 黒鍵の調整 明度加算`}
                                  displayLabel="L加算"
                                  value={
                                    blackKeyPrefs.modulation.lightnessOffset
                                  }
                                  range={appearanceUiRanges.modulationOffset}
                                  disabled={!blackKeyPrefs.enabled}
                                  onChange={(value) =>
                                    updateTarget(id, {
                                      blackKey: {
                                        modulation: {
                                          ...blackKeyPrefs.modulation,
                                          lightnessOffset: value,
                                        },
                                      },
                                    })
                                  }
                                />
                                <RangeControl
                                  label={`${label} 黒鍵の調整 彩度倍率`}
                                  displayLabel="C倍率"
                                  value={blackKeyPrefs.modulation.chromaScale}
                                  range={appearanceUiRanges.modulationScale}
                                  disabled={!blackKeyPrefs.enabled}
                                  onChange={(value) =>
                                    updateTarget(id, {
                                      blackKey: {
                                        modulation: {
                                          ...blackKeyPrefs.modulation,
                                          chromaScale: value,
                                        },
                                      },
                                    })
                                  }
                                />
                              </div>
                            </div>
                          </details>
                        </div>
                      )}
                      <details className="appearance-adjustments appearance-detail-settings">
                        <summary>{label}の詳細設定</summary>
                        <div className="appearance-adjustment-content appearance-detail-content">
                          <RangeControl
                            label={`${label}の不透明度`}
                            displayLabel="不透明度"
                            value={prefs.opacity}
                            range={appearanceUiRanges.opacity}
                            onChange={(value) =>
                              updateTarget(id, { opacity: value })
                            }
                          />
                          {notePrefs && (
                            <RangeControl
                              label="プレビューの不透明度"
                              displayLabel="プレビューの不透明度"
                              value={notePrefs.previewOpacity}
                              range={appearanceUiRanges.opacity}
                              onChange={(value) =>
                                updateTarget(id, { previewOpacity: value })
                              }
                            />
                          )}
                          {notePrefs && (
                            <RangeControl
                              label="ノート 選択色の混色率"
                              displayLabel="選択色の混色率"
                              value={notePrefs.selectionMixRatio}
                              range={appearanceUiRanges.opacity}
                              onChange={(value) =>
                                updateTarget('notes', {
                                  selectionMixRatio: value,
                                })
                              }
                            />
                          )}
                          {notePrefs && (
                            <div className="appearance-special-controls">
                              <label>
                                ベロシティ
                                <select
                                  aria-label="ノートのベロシティ"
                                  value={notePrefs.velocity.mode}
                                  onChange={(event) =>
                                    updateTarget(id, {
                                      velocity: {
                                        mode: event.currentTarget
                                          .value as VelocityMode,
                                      },
                                    })
                                  }
                                >
                                  <option value="none">反映しない</option>
                                  <option value="lightness">明るさ</option>
                                </select>
                              </label>
                              <RangeControl
                                label="ノートの最低明度比"
                                displayLabel="最低明度比"
                                value={notePrefs.velocity.minLightnessRatio}
                                range={appearanceUiRanges.ratio}
                                onChange={(value) =>
                                  updateTarget(id, {
                                    velocity: {
                                      ...notePrefs.velocity,
                                      minLightnessRatio: value,
                                    },
                                  })
                                }
                              />
                            </div>
                          )}
                          {glowPrefs && (
                            <div className="appearance-special-controls appearance-glow-controls">
                              <div className="appearance-glow-opacity-settings">
                                {(
                                  [
                                    'surfaceOpacity',
                                    'backgroundOpacity',
                                  ] as const
                                ).map((kind) => (
                                  <div
                                    className="appearance-opacity-group"
                                    key={kind}
                                  >
                                    <h4>
                                      {kind === 'surfaceOpacity'
                                        ? '面'
                                        : '背景'}
                                      の発光
                                    </h4>
                                    <div className="appearance-opacity-levels">
                                      {(
                                        [
                                          'preview',
                                          'active',
                                          'selected',
                                        ] as const
                                      ).map((level) => (
                                        <RangeControl
                                          key={level}
                                          label={`${label} ${kind === 'surfaceOpacity' ? '面' : '背景'} ${level === 'preview' ? 'プレビュー' : level === 'active' ? '発光中' : '選択中'}の不透明度`}
                                          displayLabel={
                                            level === 'preview'
                                              ? 'プレビュー'
                                              : level === 'active'
                                                ? '発光中'
                                                : '選択中'
                                          }
                                          value={glowPrefs[kind][level]}
                                          range={appearanceUiRanges.opacity}
                                          onChange={(value) =>
                                            updateTarget(id, {
                                              [kind]: { [level]: value },
                                            })
                                          }
                                        />
                                      ))}
                                    </div>
                                  </div>
                                ))}
                              </div>
                              <div className="appearance-glow-velocity-settings">
                                <label>
                                  発光のベロシティ
                                  <select
                                    aria-label="発光のベロシティ"
                                    value={glowPrefs.velocity.mode}
                                    onChange={(event) =>
                                      updateTarget(id, {
                                        velocity: {
                                          mode: event.currentTarget
                                            .value as VelocityMode,
                                        },
                                      })
                                    }
                                  >
                                    <option value="none">反映しない</option>
                                    <option value="lightness">明るさ</option>
                                  </select>
                                </label>
                                <RangeControl
                                  label="発光の最低明度比"
                                  displayLabel="最低明度比"
                                  value={glowPrefs.velocity.minLightnessRatio}
                                  range={appearanceUiRanges.ratio}
                                  onChange={(value) =>
                                    updateTarget(id, {
                                      velocity: {
                                        ...glowPrefs.velocity,
                                        minLightnessRatio: value,
                                      },
                                    })
                                  }
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </details>
                    </div>
                  </fieldset>
                );
              })}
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
