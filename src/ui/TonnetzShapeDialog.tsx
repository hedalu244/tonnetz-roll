import { useEffect, useRef } from 'react';
import type {
  TonnetzPreset,
  TonnetzShapePreferences,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';
import { NumericField } from './NumericField';

export type TonnetzShapeUiRange = Readonly<{
  min: number;
  max: number;
  step: number;
}>;

type Props = Readonly<{
  shape: TonnetzShapePreferences;
  defaultShape: TonnetzShapePreferences;
  shearRange: TonnetzShapeUiRange;
  left: number;
  top: number;
  maxWidth: number;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;

export function TonnetzShapeDialog({
  shape,
  defaultShape,
  shearRange,
  left,
  top,
  maxWidth,
  onIntent,
  onClose,
}: Props) {
  const dialog = useRef<HTMLDivElement>(null);
  const presetInput = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    const previousFocus = document.activeElement;
    presetInput.current?.focus();
    function closeOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !dialog.current?.contains(event.target)
      )
        onClose();
    }
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onClose();
    }
    const element = dialog.current;
    document.addEventListener('pointerdown', closeOutside, true);
    document.addEventListener('keydown', closeOnEscape, true);
    return () => {
      document.removeEventListener('pointerdown', closeOutside, true);
      document.removeEventListener('keydown', closeOnEscape, true);
      if (
        previousFocus instanceof HTMLElement &&
        element?.contains(document.activeElement)
      )
        previousFocus.focus();
    };
  }, [onClose]);

  function update(patch: Partial<TonnetzShapePreferences>) {
    onIntent({ type: 'update-tonnetz-shape', patch });
  }

  return (
    <div
      ref={dialog}
      role="dialog"
      aria-labelledby="tonnetz-shape-title"
      className="tonnetz-shape-dialog"
      style={{ left, top, maxWidth }}
    >
      <header className="tonnetz-shape-header">
        <h2 id="tonnetz-shape-title">トネッツ図の形</h2>
        <button type="button" onClick={onClose}>
          閉じる
        </button>
      </header>
      <label className="tonnetz-shape-preset">
        <span>プリセット</span>
        <select
          ref={presetInput}
          aria-label="トネッツ図のプリセット"
          value={shape.preset}
          onChange={(event) =>
            update({
              preset: event.currentTarget.value as TonnetzPreset,
              shear: defaultShape.shear,
            })
          }
        >
          <option value="orthogonal">直交トネッツ</option>
          <option value="triangular">正三角形のトネッツ</option>
          <option value="wicki-hayden">Wicki–Hayden</option>
          <option value="janko">Jankó</option>
        </select>
      </label>
      <div className="tonnetz-shape-shear">
        <label>
          <span>シアー</span>
          <input
            type="range"
            aria-label="トネッツ図のシアー（スライダー）"
            min={Math.min(shearRange.min, shape.shear)}
            max={Math.max(shearRange.max, shape.shear)}
            step={shearRange.step}
            value={shape.shear}
            onChange={(event) =>
              update({ shear: Number(event.currentTarget.value) })
            }
          />
        </label>
        <NumericField
          label="トネッツ図のシアー"
          displayLabel="数値"
          value={shape.shear}
          onCommit={(shear) => update({ shear })}
        />
      </div>
      <label className="tonnetz-shape-mirror">
        <input
          type="checkbox"
          checked={shape.mirrored}
          onChange={(event) =>
            update({ mirrored: event.currentTarget.checked })
          }
        />
        左右反転
      </label>
      <button type="button" onClick={() => update(defaultShape)}>
        既定に戻す
      </button>
    </div>
  );
}
