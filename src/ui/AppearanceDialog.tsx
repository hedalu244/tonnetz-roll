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
  ThemeColorToken,
  ThemePreset,
  TrackPalette,
  VelocityMode,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import type { ColorPickerRanges } from './ColorField.types';
import { ColorField } from './ColorField';
import { NumericField } from './NumericField';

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
  { id: 'scale', label: 'スケールを重視（標準）' },
  { id: 'pitch-class', label: 'ピッチクラスで分析' },
  { id: 'track-glow', label: 'カラフルとトラック発光' },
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
  }>;
export type AppearanceUiRanges = Range;
type Props = Readonly<{
  open: boolean;
  appearance: ResolvedAppearance;
  pitchClassPresetParams: PitchClassPresetParams;
  appearancePresets: AppearanceProfiles;
  appearanceUiRanges: Range;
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

export function AppearanceDialog({
  open,
  appearance,
  pitchClassPresetParams,
  appearancePresets,
  appearanceUiRanges,
  onIntent,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const pickerClose = useRef<(() => void) | null>(null);
  const [profileId, setProfileId] = useState<AppearanceProfileId>('scale');
  const [pitchPreset, setPitchPreset] =
    useState<PitchClassPreset>('fifths-hues');
  const [params, setParams] = useState(pitchClassPresetParams);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);
  useEffect(() => {
    if (!open) pickerClose.current?.();
  }, [open]);
  const update = (patch: AppearancePatch) =>
    onIntent({ type: 'update-appearance', patch });
  const updateTarget = (
    target: AppearanceTarget,
    value: Record<string, unknown>,
  ) => update({ [target]: value } as AppearancePatch);
  function applyProfile() {
    const resolved = resolveAppearanceProfile(profileId, appearancePresets);
    if (!resolved.ok) {
      setNotice('配色プリセットを適用できませんでした。');
      return;
    }
    update(resolved.value);
    setNotice('');
  }
  function updateThemeColor(token: ThemeColorToken, color: OklchValue) {
    update({ themeOverrides: { colors: { [token]: color } } });
  }
  function updateTrackColor(index: number, color: OklchValue) {
    update({
      themeOverrides: {
        trackPalette: replaceColor<TrackPalette>(
          appearance.theme.trackPalette,
          index,
          color,
        ),
      },
    });
  }
  function updatePc(index: number, color: OklchValue) {
    update({
      pitchClassColors: replaceColor<PitchClassPalette>(
        appearance.pitchClassColors,
        index,
        color,
      ),
    });
  }
  function applyPitchPreset() {
    const result = expandPitchClassPreset(pitchPreset, params);
    if (!result.ok) {
      setNotice('色プリセットの値を確認してください。');
      return;
    }
    update({ pitchClassColors: result.value });
    setNotice('');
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
      <section className="appearance-section">
        <h3>テーマ</h3>
        <label className="appearance-select-field">
          テーマ
          <select
            aria-label="テーマ"
            value={appearance.themePreset}
            onChange={(event) =>
              update({ themePreset: event.currentTarget.value as ThemePreset })
            }
          >
            <option value="dark">ダーク</option>
            <option value="light">ライト</option>
          </select>
        </label>
      </section>
      <details className="appearance-theme-colors">
        <summary>テーマの色とトラックパレット</summary>
        <div className="appearance-section">
          <h3>テーマの色</h3>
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
      </details>
      <section className="appearance-section appearance-profile-section">
        <h3>音の配色全体</h3>
        <div className="appearance-profile-controls">
          <label className="appearance-select-field">
            配色
            <select
              aria-label="音の配色全体"
              value={profileId}
              onChange={(event) =>
                setProfileId(event.currentTarget.value as AppearanceProfileId)
              }
            >
              {PROFILES.map((profile) => (
                <option key={profile.id} value={profile.id}>
                  {profile.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" onClick={applyProfile}>
            配色全体を適用
          </button>
        </div>
      </section>
      <section className="appearance-section">
        <h3>表示対象</h3>
        <div className="appearance-target-grid">
          {TARGETS.map(({ id, label }) => {
            const prefs = appearance[id];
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
                        updateTarget(id, { source: event.currentTarget.value })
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
                          color={appearance.solidColors[id]}
                          alpha
                          ranges={appearanceUiRanges}
                          onPickerStateChange={pickerState}
                          onChange={(color) =>
                            updateTarget(id, { solidColor: color })
                          }
                        />
                      </div>
                      <button
                        type="button"
                        className="appearance-target-reset"
                        onClick={() => updateTarget(id, { solidColor: null })}
                      >
                        テーマの既定色に戻す
                      </button>
                    </>
                  )}
                </div>
                <div className="appearance-target-secondary-row">
                  <label className="appearance-checkbox-field">
                    <input
                      type="checkbox"
                      checked={prefs.outsideScale.enabled}
                      onChange={(event) =>
                        updateTarget(id, {
                          outsideScale: {
                            enabled: event.currentTarget.checked,
                          },
                        })
                      }
                    />
                    スケール外を調整
                  </label>
                  <details className="appearance-adjustments">
                    <summary>{label}の詳細設定</summary>
                    <label className="appearance-adjustment-field">
                      不透明度
                      <NumericField
                        label={`${label}の不透明度`}
                        value={prefs.opacity}
                        min={0}
                        max={1}
                        onCommit={(value) =>
                          updateTarget(id, { opacity: value })
                        }
                      />
                    </label>
                    {(['modulation', 'outsideScale.modulation'] as const).map(
                      (group) => {
                        const modulation =
                          group === 'modulation'
                            ? prefs.modulation
                            : prefs.outsideScale.modulation;
                        const groupLabel =
                          group === 'modulation' ? '通常' : 'スケール外';
                        const change = (
                          key:
                            | 'lightnessScale'
                            | 'lightnessOffset'
                            | 'chromaScale',
                          value: number,
                        ) =>
                          updateTarget(
                            id,
                            group === 'modulation'
                              ? {
                                  modulation: {
                                    ...prefs.modulation,
                                    [key]: value,
                                  },
                                }
                              : {
                                  outsideScale: {
                                    modulation: {
                                      ...prefs.outsideScale.modulation,
                                      [key]: value,
                                    },
                                  },
                                },
                          );
                        return (
                          <fieldset
                            key={group}
                            className="appearance-modulation-group"
                          >
                            <legend>{groupLabel}</legend>
                            <NumericField
                              label={`${label} ${groupLabel} 明度倍率`}
                              displayLabel="L倍率"
                              value={modulation.lightnessScale}
                              min={appearanceUiRanges.modulationScale.min}
                              max={appearanceUiRanges.modulationScale.max}
                              onCommit={(value) =>
                                change('lightnessScale', value)
                              }
                            />
                            <NumericField
                              label={`${label} ${groupLabel} 明度加算`}
                              displayLabel="L加算"
                              value={modulation.lightnessOffset}
                              min={appearanceUiRanges.modulationOffset.min}
                              max={appearanceUiRanges.modulationOffset.max}
                              onCommit={(value) =>
                                change('lightnessOffset', value)
                              }
                            />
                            <NumericField
                              label={`${label} ${groupLabel} 彩度倍率`}
                              displayLabel="C倍率"
                              value={modulation.chromaScale}
                              min={appearanceUiRanges.modulationScale.min}
                              max={appearanceUiRanges.modulationScale.max}
                              onCommit={(value) => change('chromaScale', value)}
                            />
                          </fieldset>
                        );
                      },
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
                        <NumericField
                          label="ノートの最低明度比"
                          value={notePrefs.velocity.minLightnessRatio}
                          min={appearanceUiRanges.ratio.min}
                          max={appearanceUiRanges.ratio.max}
                          onCommit={(value) =>
                            updateTarget(id, {
                              velocity: {
                                ...notePrefs.velocity,
                                minLightnessRatio: value,
                              },
                            })
                          }
                        />
                        <NumericField
                          label="プレビューの不透明度"
                          value={notePrefs.previewOpacity}
                          min={0}
                          max={1}
                          onCommit={(value) =>
                            updateTarget(id, { previewOpacity: value })
                          }
                        />
                      </div>
                    )}
                    {glowPrefs && (
                      <div className="appearance-special-controls appearance-glow-controls">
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
                        <NumericField
                          label="発光の最低明度比"
                          value={glowPrefs.velocity.minLightnessRatio}
                          min={appearanceUiRanges.ratio.min}
                          max={appearanceUiRanges.ratio.max}
                          onCommit={(value) =>
                            updateTarget(id, {
                              velocity: {
                                ...glowPrefs.velocity,
                                minLightnessRatio: value,
                              },
                            })
                          }
                        />
                        {(['surfaceOpacity', 'backgroundOpacity'] as const).map(
                          (kind) => (
                            <div
                              className="appearance-opacity-group"
                              key={kind}
                            >
                              <h4>
                                {kind === 'surfaceOpacity' ? '面' : '背景'}
                                の発光
                              </h4>
                              <div className="appearance-opacity-levels">
                                {(
                                  ['preview', 'active', 'selected'] as const
                                ).map((level) => (
                                  <NumericField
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
                                    min={0}
                                    max={1}
                                    onCommit={(value) =>
                                      updateTarget(id, {
                                        [kind]: { [level]: value },
                                      })
                                    }
                                  />
                                ))}
                              </div>
                            </div>
                          ),
                        )}
                      </div>
                    )}
                  </details>
                </div>
              </fieldset>
            );
          })}
        </div>
      </section>
      <section className="appearance-section">
        <h3>分析用ピッチクラス</h3>
        <label className="appearance-select-field">
          プリセット
          <select
            aria-label="ピッチクラス色のプリセット"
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
          label="プリセットの基準色"
          color={Object.freeze({
            l: params.lightness,
            c: params.chroma,
            h: params.startHue,
            alpha: 1,
          })}
          alpha={false}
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
        <button type="button" onClick={applyPitchPreset}>
          12色へ適用
        </button>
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
      </section>
      {notice && (
        <p className="appearance-warning" role="status">
          {notice}
        </p>
      )}
    </dialog>
  );
}
