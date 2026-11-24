import { useEffect, useRef } from 'react';
import { sameConfigValue } from '../application/config';
import type {
  TonnetzShape,
  TonnetzShapePresetId,
  TonnetzShapePresets,
} from '../application/config';
import type { EditorIntent } from '../application/interaction';

const PRESET_OPTIONS: readonly Readonly<{
  id: TonnetzShapePresetId;
  name: string;
}>[] = [
  { id: 'orthogonal', name: '直交トネッツ(綴りどおり)' },
  { id: 'orthogonal-compact', name: '直交トネッツ(12平均律で詰める)' },
  { id: 'triangular', name: '正三角形のトネッツ(綴りどおり)' },
  {
    id: 'triangular-compact',
    name: '正三角形のトネッツ(12平均律で詰める)',
  },
  { id: 'wicki-hayden', name: 'Wicki–Hayden' },
  { id: 'janko', name: 'Jankó' },
];

type Props = Readonly<{
  shape: TonnetzShape;
  defaultShape: TonnetzShape;
  presets: TonnetzShapePresets;
  left: number;
  top: number;
  maxWidth: number;
  onIntent: (intent: EditorIntent) => void;
  onClose: () => void;
}>;

function flippedLength(length: number): number {
  return length === 0 ? 0 : -length;
}

export function TonnetzShapeDialog({
  shape,
  defaultShape,
  presets,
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

  const selectedPreset =
    PRESET_OPTIONS.find(({ id }) => sameConfigValue(shape, presets[id]))?.id ??
    'custom';

  function update(patch: Partial<TonnetzShape>) {
    onIntent({ type: 'update-tonnetz-shape', patch });
  }

  function flipHorizontally() {
    const [first, second] = shape.axes;
    update({
      axes: [
        { ...first, horizontalLength: flippedLength(first.horizontalLength) },
        { ...second, horizontalLength: flippedLength(second.horizontalLength) },
      ],
    });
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
        <span>形</span>
        <select
          ref={presetInput}
          aria-label="トネッツ図のプリセット"
          value={selectedPreset}
          onChange={(event) => {
            const selected = PRESET_OPTIONS.find(
              ({ id }) => id === event.currentTarget.value,
            );
            if (selected !== undefined) update(presets[selected.id]);
          }}
        >
          <option value="custom" disabled>
            カスタム
          </option>
          {PRESET_OPTIONS.map(({ id, name }) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        className="tonnetz-shape-mirror"
        onClick={flipHorizontally}
      >
        左右反転
      </button>
      <button type="button" onClick={() => update(defaultShape)}>
        既定に戻す
      </button>
    </div>
  );
}
