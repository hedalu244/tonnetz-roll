import { useEffect, useRef, useState } from 'react';
import {
  expandPitchClassPreset,
  resolveNoteAppearancePreset,
} from '../application/config';
import type {
  AppearancePatch,
  NoteColorSource,
  NoteAppearancePresets,
  NoteAppearancePreset,
  OklchValue,
  PitchClassPalette,
  PitchClassPreset,
  PitchClassPresetParams,
  ResolvedAppearance,
  ThemeColorToken,
  ThemePreset,
  TrackPalette,
  VelocityShading,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import type { ColorPickerRanges } from './ColorField.types';
import { ColorField } from './ColorField';
import { NumericField } from './NumericField';

const PITCH_CLASS_NAMES = Object.freeze([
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

const THEME_COLOR_TOKENS: readonly Readonly<{
  token: ThemeColorToken;
  label: string;
}>[] = Object.freeze([
  { token: 'background', label: '背景' },
  { token: 'surface', label: '面' },
  { token: 'text', label: '文字' },
  { token: 'mutedText', label: '補助の文字' },
  { token: 'gridLine', label: 'グリッド線' },
  { token: 'rowLight', label: '明るい行' },
  { token: 'rowDark', label: '暗い行' },
  { token: 'keyboardBorder', label: '鍵の境界' },
  { token: 'nodeBorder', label: 'ノードの境界' },
  { token: 'labelOnLight', label: '明るい塗りのラベル' },
  { token: 'labelOnDark', label: '暗い塗りのラベル' },
  { token: 'selectionOutline', label: '選択の輪郭' },
  { token: 'head', label: '編集ヘッド' },
  { token: 'playHead', label: '再生ヘッド' },
  { token: 'warning', label: '警告' },
  { token: 'dialogBackdrop', label: 'ダイアログの背景' },
]);

const PRESET_OPTIONS: readonly Readonly<{
  value: PitchClassPreset;
  label: string;
}>[] = Object.freeze([
  { value: 'mono', label: '単色' },
  { value: 'chromatic-hues', label: '半音階順の12色相' },
  { value: 'fifths-hues', label: '五度圏順の12色相' },
  { value: 'dim7-triad', label: 'dim7の3色' },
  { value: 'aug-tetrad', label: 'augの4色' },
]);

type AppearanceRange = Readonly<{
  min: number;
  max: number;
  step: number;
}>;

export type AppearanceUiRanges = ColorPickerRanges &
  Readonly<{
    modulationScale: AppearanceRange;
    modulationOffset: AppearanceRange;
    ratio: AppearanceRange;
    strictRatio: AppearanceRange;
  }>;

type AppearanceDialogProps = Readonly<{
  open: boolean;
  appearance: ResolvedAppearance;
  pitchClassPresetParams: PitchClassPresetParams;
  appearancePresets: NoteAppearancePresets;
  appearanceUiRanges: AppearanceUiRanges;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;

function NumericRangeField({
  label,
  value,
  range,
  min,
  max,
  maxExclusive,
  onChange,
}: Readonly<{
  label: string;
  value: number;
  range: Readonly<{ min: number; max: number; step: number }>;
  min?: number;
  max?: number;
  maxExclusive?: boolean;
  onChange: (value: number) => void;
}>) {
  return (
    <div className="appearance-adjustment-field">
      <NumericField
        label={label}
        value={value}
        {...(min === undefined ? {} : { min })}
        {...(max === undefined ? {} : { max })}
        {...(maxExclusive === undefined ? {} : { maxExclusive })}
        onCommit={onChange}
      />
      <input
        aria-label={`${label} スライダー`}
        type="range"
        min={Math.min(range.min, value)}
        max={Math.max(range.max, value)}
        step={range.step}
        value={value}
        onChange={(event) => onChange(Number(event.currentTarget.value))}
      />
    </div>
  );
}

function replaceColor<T extends readonly OklchValue[]>(
  palette: T,
  index: number,
  color: OklchValue,
): T {
  return Object.freeze(
    palette.map((current, currentIndex) =>
      currentIndex === index ? color : current,
    ),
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
}: AppearanceDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [preset, setPreset] = useState<PitchClassPreset>('mono');
  const [presetParams, setPresetParams] = useState<PitchClassPresetParams>(() =>
    Object.freeze({ ...pitchClassPresetParams }),
  );
  const [presetWarning, setPresetWarning] = useState('');
  const [notePreset, setNotePreset] = useState<NoteAppearancePreset>('classic');
  const pickerClose = useRef<(() => void) | null>(null);

  useEffect(() => {
    const element = dialog.current;
    if (element === null) return;
    if (open && !element.open) element.showModal();
    if (!open && element.open) element.close();
  }, [open]);

  useEffect(() => {
    if (!open) pickerClose.current?.();
  }, [open]);

  function update(patch: AppearancePatch): void {
    onIntent({ type: 'update-appearance', patch });
  }

  function applyPreset(): void {
    const expanded = expandPitchClassPreset(preset, presetParams);
    if (!expanded.ok) {
      setPresetWarning('色プリセットの値を確認してください。');
      return;
    }
    setPresetWarning('');
    update({ pitchClassColors: expanded.value });
  }

  function applyNotePreset(): void {
    const resolved = resolveNoteAppearancePreset(notePreset, appearancePresets);
    if (!resolved.ok) return;
    update(resolved.value);
  }

  function updateThemeColor(token: ThemeColorToken, color: OklchValue): void {
    update({ themeOverrides: { colors: { [token]: color } } });
  }

  function updateTrackColor(index: number, color: OklchValue): void {
    const notePalette = replaceColor<TrackPalette>(
      appearance.theme.notePalette,
      index,
      color,
    );
    update({ themeOverrides: { notePalette } });
  }

  function updatePitchClassColor(index: number, color: OklchValue): void {
    const pitchClassColors = replaceColor<PitchClassPalette>(
      appearance.pitchClassColors,
      index,
      color,
    );
    update({ pitchClassColors });
  }

  const changeSource = (value: NoteColorSource): void =>
    update({ noteColorSource: value });
  const changeVelocityShading = (value: VelocityShading): void =>
    update({ velocityShading: value });

  return (
    <dialog
      ref={dialog}
      className="appearance-dialog"
      aria-labelledby="appearance-dialog-title"
      onCancel={(event) => {
        if (pickerClose.current !== null) {
          event.preventDefault();
          pickerClose.current();
          return;
        }
        onClose();
      }}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || pickerClose.current === null) return;
        event.preventDefault();
        event.stopPropagation();
        pickerClose.current();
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
              update({
                themePreset: event.currentTarget.value as ThemePreset,
              })
            }
          >
            <option value="dark">ダーク</option>
            <option value="light">ライト</option>
          </select>
        </label>
        <p className="appearance-help">
          テーマを選び直すとテーマ色の上書きが解除されます。
        </p>
      </section>

      <details className="appearance-theme-colors">
        <summary>テーマの色</summary>
        <div className="appearance-section">
          <h3>テーマの色</h3>
          {THEME_COLOR_TOKENS.map(({ token, label }) => (
            <ColorField
              key={token}
              label={label}
              color={appearance.theme.colors[token]}
              alpha
              ranges={appearanceUiRanges}
              onPickerStateChange={(close) => {
                pickerClose.current = close;
              }}
              onChange={(color) => updateThemeColor(token, color)}
            />
          ))}
          {appearance.theme.notePalette.map((color, index) => (
            <ColorField
              key={`track-${index}`}
              label={`トラック色 ${index + 1}`}
              color={color}
              alpha
              ranges={appearanceUiRanges}
              onPickerStateChange={(close) => {
                pickerClose.current = close;
              }}
              onChange={(next) => updateTrackColor(index, next)}
            />
          ))}
        </div>
      </details>

      <section className="appearance-section">
        <h3>音の配色全体</h3>
        <div className="appearance-preset-controls">
          <label className="appearance-select-field">
            音の配色全体
            <select
              aria-label="音の配色全体"
              value={notePreset}
              onChange={(event) =>
                setNotePreset(event.currentTarget.value as NoteAppearancePreset)
              }
            >
              <option value="classic">白黒とトラック色</option>
              <option value="pitch-lightness">ピッチクラスと明度差</option>
              <option value="track-lightness">カラフルとトラック発光</option>
            </select>
          </label>
          <button type="button" onClick={applyNotePreset}>
            音の配色全体を適用
          </button>
        </div>
        <p className="appearance-help">
          音の色と明暗設定をまとめて適用します。テーマ設定は保持されます。
        </p>
      </section>

      <section className="appearance-section">
        <h3>ピッチクラスの色</h3>
        <div className="appearance-preset-controls">
          <label className="appearance-select-field">
            プリセット
            <select
              aria-label="ピッチクラス色のプリセット"
              value={preset}
              onChange={(event) => {
                setPreset(event.currentTarget.value as PitchClassPreset);
                setPresetWarning('');
              }}
            >
              {PRESET_OPTIONS.map(({ value, label }) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <ColorField
            label="プリセットの基準色"
            color={Object.freeze({
              l: presetParams.lightness,
              c: presetParams.chroma,
              h: presetParams.startHue,
              alpha: 1,
            })}
            alpha={false}
            ranges={appearanceUiRanges}
            onPickerStateChange={(close) => {
              pickerClose.current = close;
            }}
            onChange={(color) => {
              setPresetParams(
                Object.freeze({
                  lightness: color.l,
                  chroma: color.c,
                  startHue: color.h,
                }),
              );
            }}
          />
          <button type="button" onClick={applyPreset}>
            適用
          </button>
        </div>
        {presetWarning.length > 0 && (
          <p className="appearance-warning" role="status">
            {presetWarning}
          </p>
        )}
        <div className="appearance-pitch-classes">
          {PITCH_CLASS_NAMES.map((name, index) => {
            const color = appearance.pitchClassColors[index];
            if (color === undefined) return null;
            return (
              <ColorField
                key={name}
                label={name}
                color={color}
                alpha={false}
                ranges={appearanceUiRanges}
                onPickerStateChange={(close) => {
                  pickerClose.current = close;
                }}
                onChange={(next) => updatePitchClassColor(index, next)}
              />
            );
          })}
        </div>
      </section>

      <section className="appearance-section">
        <h3>ノートと発光</h3>
        <p className="appearance-help">
          スケール外の明るさ比と彩度比は、鍵盤・ノードとノート・発光の減光で共通して使います。
        </p>
        <label className="appearance-select-field">
          色
          <select
            aria-label="ノートと発光の色"
            value={appearance.noteColorSource}
            onChange={(event) =>
              changeSource(event.currentTarget.value as NoteColorSource)
            }
          >
            <option value="track">トラックの色</option>
            <option value="pitch-class">ピッチクラスの色</option>
          </select>
        </label>
        <label className="appearance-checkbox-field">
          <input
            type="checkbox"
            checked={appearance.dimOutOfScaleNotes}
            onChange={(event) =>
              update({ dimOutOfScaleNotes: event.currentTarget.checked })
            }
          />
          ノート・発光のスケール外を暗くする
        </label>
        <label className="appearance-select-field">
          ベロシティ
          <select
            aria-label="ベロシティによる明暗"
            value={appearance.velocityShading}
            onChange={(event) =>
              changeVelocityShading(
                event.currentTarget.value as VelocityShading,
              )
            }
          >
            <option value="none">反映しない</option>
            <option value="lightness">明るさ</option>
          </select>
        </label>
        <NumericRangeField
          label="スケール外の明るさ比（共通）"
          value={appearance.outsideScaleLightnessRatio}
          range={appearanceUiRanges.strictRatio}
          min={0}
          max={1}
          maxExclusive
          onChange={(value) => update({ outsideScaleLightnessRatio: value })}
        />
        <NumericRangeField
          label="スケール外の彩度比（共通）"
          value={appearance.outsideScaleChromaRatio}
          range={appearanceUiRanges.ratio}
          min={0}
          max={1}
          onChange={(value) => update({ outsideScaleChromaRatio: value })}
        />
        <NumericField
          label="ベロシティ最小の明るさの比"
          value={appearance.velocityMinLightnessRatio}
          min={0}
          max={1}
          onCommit={(value) => update({ velocityMinLightnessRatio: value })}
        />
      </section>
      <section className="appearance-section">
        <h3>鍵盤・トネッツの色</h3>
        <p className="appearance-help">
          通常時の変調は鍵盤とノードだけに反映します。発光時の設定はノートの発光だけに適用し、ノート本体の色は変えません。
        </p>
        <label className="appearance-checkbox-field">
          <input
            type="checkbox"
            checked={appearance.dimOutOfScaleKeys}
            onChange={(event) =>
              update({ dimOutOfScaleKeys: event.currentTarget.checked })
            }
          />
          鍵盤・トネッツのスケール外を暗くする
        </label>
        <NumericRangeField
          label="通常時の明るさ係数"
          value={appearance.idleModulation.lightnessScale}
          range={appearanceUiRanges.modulationScale}
          min={appearanceUiRanges.modulationScale.min}
          max={appearanceUiRanges.modulationScale.max}
          onChange={(value) =>
            update({
              idleModulation: {
                ...appearance.idleModulation,
                lightnessScale: value,
              },
            })
          }
        />
        <NumericRangeField
          label="通常時の明るさ加算"
          value={appearance.idleModulation.lightnessOffset}
          range={appearanceUiRanges.modulationOffset}
          min={appearanceUiRanges.modulationOffset.min}
          max={appearanceUiRanges.modulationOffset.max}
          onChange={(value) =>
            update({
              idleModulation: {
                ...appearance.idleModulation,
                lightnessOffset: value,
              },
            })
          }
        />
        <NumericRangeField
          label="通常時の彩度係数"
          value={appearance.idleModulation.chromaScale}
          range={appearanceUiRanges.modulationScale}
          min={appearanceUiRanges.modulationScale.min}
          max={appearanceUiRanges.modulationScale.max}
          onChange={(value) =>
            update({
              idleModulation: {
                ...appearance.idleModulation,
                chromaScale: value,
              },
            })
          }
        />
      </section>
      <section className="appearance-section">
        <h3>ノートの発光と背景</h3>
        <NumericRangeField
          label="発光時の明るさ係数"
          value={appearance.glowModulation.lightnessScale}
          range={appearanceUiRanges.modulationScale}
          min={appearanceUiRanges.modulationScale.min}
          max={appearanceUiRanges.modulationScale.max}
          onChange={(value) =>
            update({
              glowModulation: {
                ...appearance.glowModulation,
                lightnessScale: value,
              },
            })
          }
        />
        <NumericRangeField
          label="発光時の明るさ加算"
          value={appearance.glowModulation.lightnessOffset}
          range={appearanceUiRanges.modulationOffset}
          min={appearanceUiRanges.modulationOffset.min}
          max={appearanceUiRanges.modulationOffset.max}
          onChange={(value) =>
            update({
              glowModulation: {
                ...appearance.glowModulation,
                lightnessOffset: value,
              },
            })
          }
        />
        <NumericRangeField
          label="発光時の彩度係数"
          value={appearance.glowModulation.chromaScale}
          range={appearanceUiRanges.modulationScale}
          min={appearanceUiRanges.modulationScale.min}
          max={appearanceUiRanges.modulationScale.max}
          onChange={(value) =>
            update({
              glowModulation: {
                ...appearance.glowModulation,
                chromaScale: value,
              },
            })
          }
        />
        <NumericRangeField
          label="背景の着色強度"
          value={appearance.backgroundTintOpacity}
          range={appearanceUiRanges.ratio}
          min={appearanceUiRanges.ratio.min}
          max={appearanceUiRanges.ratio.max}
          onChange={(value) => update({ backgroundTintOpacity: value })}
        />
        <p className="appearance-help">
          背景の着色は0で無効、値を上げると色が強くなります。
        </p>
      </section>
    </dialog>
  );
}
