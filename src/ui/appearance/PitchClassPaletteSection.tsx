import { useEffect, useRef, useState } from 'react';
import { expandPitchClassPreset } from '../../application/config';
import type {
  OklchValue,
  PitchClassPalette,
  PitchClassPreset,
  PitchClassPresetParams,
  ResolvedAppearance,
} from '../../application/config';
import type { EditorIntent } from '../../application/interaction';
import { ColorField } from '../ColorField';
import type { ColorFieldProps } from '../ColorField';
import type { AppearanceUiRanges } from './types';
import { replaceColor } from './color';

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
const PITCH_PRESETS: readonly Readonly<{
  id: PitchClassPreset;
  label: string;
}>[] = Object.freeze([
  { id: 'chromatic-hues', label: '半音階順の12色相' },
  { id: 'fifths-hues', label: '五度圏順の12色相' },
  { id: 'dim7-triad', label: 'dim7の3色' },
  { id: 'aug-tetrad', label: 'augの4色' },
]);

type Props = Readonly<{
  open: boolean;
  appearance: ResolvedAppearance;
  defaultPreset: PitchClassPreset;
  presetParams: PitchClassPresetParams;
  ranges: AppearanceUiRanges;
  onIntent: (intent: EditorIntent) => void;
  onPickerStateChange: NonNullable<ColorFieldProps['onPickerStateChange']>;
  closePicker: () => boolean;
  onNotice: (notice: string) => void;
}>;

export function PitchClassPaletteSection({
  open,
  appearance,
  defaultPreset,
  presetParams,
  ranges,
  onIntent,
  onPickerStateChange,
  closePicker,
  onNotice,
}: Props) {
  const pitchPresetDialog = useRef<HTMLDialogElement>(null);
  const pitchPresetOpener = useRef<HTMLButtonElement>(null);
  const pitchPresetSelect = useRef<HTMLSelectElement>(null);
  const [pitchPresetOpen, setPitchPresetOpen] = useState(false);
  const [pitchPreset, setPitchPreset] = useState(defaultPreset);
  const [params, setParams] = useState(presetParams);

  useEffect(() => {
    if (open) return;
    if (pitchPresetDialog.current?.open) pitchPresetDialog.current.close();
    setPitchPresetOpen(false);
  }, [open]);

  useEffect(() => {
    const element = pitchPresetDialog.current;
    if (!element) return;
    if (open && pitchPresetOpen && !element.open) {
      element.showModal();
      pitchPresetSelect.current?.focus();
    } else if ((!open || !pitchPresetOpen) && element.open) element.close();
  }, [open, pitchPresetOpen]);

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
    setPitchPreset(defaultPreset);
    setParams(presetParams);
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
      onNotice('色プリセットの値を確認してください。');
      return;
    }
    onIntent({
      type: 'update-appearance',
      patch: { pitchClassColors: result.value },
    });
    onNotice('');
    closePitchPreset();
  }

  return (
    <>
      <section className="appearance-section appearance-pitch-section">
        <h3>分析用ピッチクラス</h3>
        <div className="appearance-pitch-classes">
          {PCS.map((name, index) => (
            <ColorField
              key={name}
              label={name}
              color={appearance.pitchClassColors[index]!}
              alpha={false}
              ranges={ranges}
              onPickerStateChange={onPickerStateChange}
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
          if (closePicker()) {
            event.preventDefault();
          }
        }}
        onClose={(event) => {
          event.stopPropagation();
          setPitchPresetOpen(false);
          if (open)
            requestAnimationFrame(() => pitchPresetOpener.current?.focus());
        }}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !closePicker()) return;
          event.preventDefault();
          event.stopPropagation();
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
              onChange={(event) => {
                const value = event.currentTarget.value;
                const preset = PITCH_PRESETS.find(
                  (candidate) => candidate.id === value,
                )?.id;
                if (preset) setPitchPreset(preset);
              }}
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
            ranges={ranges}
            onPickerStateChange={onPickerStateChange}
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
    </>
  );
}
