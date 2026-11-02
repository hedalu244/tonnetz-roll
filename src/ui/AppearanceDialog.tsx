import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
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
import { oklchCss } from './theme';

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
export type AppearanceUiRanges = Readonly<{
  lightness: AppearanceRange;
  chroma: AppearanceRange;
  hue: AppearanceRange;
  alpha: AppearanceRange;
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

type NumericFieldProps = Readonly<{
  label: string;
  value: number;
  min?: number;
  max?: number;
  maxExclusive?: boolean;
  onCommit: (value: number) => void;
}>;

function NumericField({
  label,
  value,
  min,
  max,
  maxExclusive = false,
  onCommit,
}: NumericFieldProps) {
  const input = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(() => String(value));

  useEffect(() => {
    if (document.activeElement !== input.current) setDraft(String(value));
  }, [value]);

  function commit(): void {
    const parsed = draft.trim().length === 0 ? Number.NaN : Number(draft);
    if (
      !Number.isFinite(parsed) ||
      (min !== undefined && parsed < min) ||
      (max !== undefined && (maxExclusive ? parsed >= max : parsed > max))
    ) {
      setDraft(String(value));
      return;
    }
    onCommit(parsed);
    setDraft(String(value));
  }

  return (
    <label className="appearance-number-field">
      <span>{label}</span>
      <input
        ref={input}
        aria-label={label}
        type="number"
        step="any"
        min={min}
        max={max}
        value={draft}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          event.currentTarget.blur();
        }}
      />
    </label>
  );
}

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

type ColorEditorProps = Readonly<{
  label: string;
  color: OklchValue;
  alpha: boolean;
  onChange: (color: OklchValue) => void;
  ranges: AppearanceUiRanges;
  onPickerStateChange: (close: (() => void) | null) => void;
}>;

function ColorEditor({
  label,
  color,
  alpha,
  onChange,
  ranges,
  onPickerStateChange,
}: ColorEditorProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerPosition, setPickerPosition] = useState<
    Readonly<{ top: number; left: number }>
  >({ top: 0, left: 0 });
  const pickerRoot = useRef<HTMLDivElement>(null);
  const swatch = useRef<HTMLButtonElement>(null);
  const closePicker = useCallback(
    (restoreFocus: boolean): void => {
      setPickerOpen(false);
      onPickerStateChange(null);
      if (restoreFocus) swatch.current?.focus();
    },
    [onPickerStateChange],
  );
  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !pickerRoot.current?.contains(event.target) &&
        !swatch.current?.contains(event.target)
      )
        closePicker(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [closePicker, pickerOpen]);
  const change = (key: keyof OklchValue, value: number): void => {
    onChange(Object.freeze({ ...color, [key]: value }));
  };
  const previewStyle: CSSProperties = { background: oklchCss(color) };
  const colorRanges = [
    { key: 'l' as const, label: 'L', range: ranges.lightness },
    {
      key: 'c' as const,
      label: 'C',
      range: { ...ranges.chroma, max: Math.max(ranges.chroma.max, color.c) },
    },
    { key: 'h' as const, label: 'H', range: ranges.hue },
    ...(alpha
      ? [{ key: 'alpha' as const, label: 'α', range: ranges.alpha }]
      : []),
  ];

  return (
    <div className="appearance-color-editor">
      <span className="appearance-color-name">{label}</span>
      <button
        ref={swatch}
        type="button"
        className="appearance-color-swatch"
        style={previewStyle}
        aria-label={`${label} の色を選ぶ`}
        aria-haspopup="dialog"
        aria-expanded={pickerOpen}
        onClick={() => {
          const next = !pickerOpen;
          if (next && swatch.current !== null) {
            const bounds = swatch.current.getBoundingClientRect();
            setPickerPosition({
              top: Math.max(
                8,
                Math.min(bounds.bottom + 4, window.innerHeight - 220),
              ),
              left: Math.max(8, Math.min(bounds.left, window.innerWidth - 336)),
            });
          }
          setPickerOpen(next);
          onPickerStateChange(next ? () => closePicker(true) : null);
        }}
      />
      {pickerOpen && (
        <div
          ref={pickerRoot}
          className="appearance-color-picker"
          style={{ top: pickerPosition.top, left: pickerPosition.left }}
          role="dialog"
          aria-label={`${label} の色選択`}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            closePicker(true);
          }}
        >
          <div className="appearance-picker-preview" style={previewStyle} />
          {colorRanges.map(({ key, label: axis, range }) => (
            <label className="appearance-range-field" key={key}>
              <span>{axis}</span>
              <input
                aria-label={`${label} の ${axis} スライダー`}
                type="range"
                min={range.min}
                max={range.max}
                step={range.step}
                value={color[key]}
                onChange={(event) =>
                  change(key, Number(event.currentTarget.value))
                }
              />
              <output>{color[key]}</output>
            </label>
          ))}
        </div>
      )}
      <div className="appearance-color-values">
        <NumericField
          label={`${label} の L`}
          value={color.l}
          min={0}
          max={1}
          onCommit={(value) => change('l', value)}
        />
        <NumericField
          label={`${label} の C`}
          value={color.c}
          min={0}
          onCommit={(value) => change('c', value)}
        />
        <NumericField
          label={`${label} の H`}
          value={color.h}
          onCommit={(value) => change('h', value)}
        />
        {alpha && (
          <NumericField
            label={`${label} の α`}
            value={color.alpha}
            min={0}
            max={1}
            onCommit={(value) => change('alpha', value)}
          />
        )}
      </div>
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

  const changePresetParam = (
    key: keyof PitchClassPresetParams,
    value: number,
  ): void => {
    setPresetParams(Object.freeze({ ...presetParams, [key]: value }));
  };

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
            <ColorEditor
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
            <ColorEditor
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
          <NumericField
            label="プリセットの L"
            value={presetParams.lightness}
            min={0}
            max={1}
            onCommit={(value) => changePresetParam('lightness', value)}
          />
          <NumericField
            label="プリセットの C"
            value={presetParams.chroma}
            min={0}
            onCommit={(value) => changePresetParam('chroma', value)}
          />
          <NumericField
            label="プリセットの開始色相"
            value={presetParams.startHue}
            onCommit={(value) => changePresetParam('startHue', value)}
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
              <ColorEditor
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
