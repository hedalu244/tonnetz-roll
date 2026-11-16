import { memo, useEffect, useRef, useState } from 'react';
import type { ResolvedAppearance, ThemePresets } from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { AppearanceProfileSection } from './appearance/AppearanceProfileSection';
import { AppearanceThemeSection } from './appearance/AppearanceThemeSection';
import { PitchClassPaletteSection } from './appearance/PitchClassPaletteSection';
import type { AppearanceUiRanges } from './appearance/types';
import type {
  AppearanceProfiles,
  PitchClassPreset,
  PitchClassPresetParams,
} from '../application/config';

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

export const AppearanceDialog = memo(function AppearanceDialog({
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
  const pickerClose = useRef<(() => void) | null>(null);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) element.showModal();
    if (!open) {
      closePicker();
      if (element.open) element.close();
    }
  }, [open]);

  const pickerState = (close: (() => void) | null) => {
    pickerClose.current = close;
  };
  function closePicker(): boolean {
    const close = pickerClose.current;
    if (!close) return false;
    close();
    return true;
  }

  return (
    <dialog
      ref={dialog}
      className="appearance-dialog"
      aria-labelledby="appearance-dialog-title"
      onCancel={(event) => {
        if (closePicker()) {
          event.preventDefault();
        } else onClose();
      }}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && closePicker()) {
          event.preventDefault();
          event.stopPropagation();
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
      <AppearanceThemeSection
        open={open}
        appearance={appearance}
        themePresets={themePresets}
        ranges={appearanceUiRanges}
        onIntent={onIntent}
        onPickerStateChange={pickerState}
      />
      <AppearanceProfileSection
        open={open}
        appearance={appearance}
        appearancePresets={appearancePresets}
        ranges={appearanceUiRanges}
        onIntent={onIntent}
        onPickerStateChange={pickerState}
        onNotice={setNotice}
      />
      <PitchClassPaletteSection
        open={open}
        appearance={appearance}
        defaultPreset={defaultPitchClassPreset}
        presetParams={pitchClassPresetParams}
        ranges={appearanceUiRanges}
        onIntent={onIntent}
        onPickerStateChange={pickerState}
        closePicker={closePicker}
        onNotice={setNotice}
      />
      {notice && (
        <p className="appearance-warning" role="status">
          {notice}
        </p>
      )}
    </dialog>
  );
});
