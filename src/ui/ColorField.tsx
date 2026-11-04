import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { CSSProperties } from 'react';
import type { OklchValue } from '../application/config';
import { NumericField } from './NumericField';
import type { ColorFieldProps } from './ColorField.types';
import { oklchCss } from './theme';

export type { ColorFieldProps, ColorPickerRanges } from './ColorField.types';

function sameColor(left: OklchValue, right: OklchValue): boolean {
  return (
    left.l === right.l &&
    left.c === right.c &&
    left.h === right.h &&
    left.alpha === right.alpha
  );
}

export function ColorField({
  label,
  color,
  alpha,
  compact = false,
  pickerPlacement = 'below',
  onChange,
  onCommit,
  ranges,
  onPickerStateChange,
}: ColorFieldProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerPosition, setPickerPosition] = useState<
    Readonly<{ top: number; left: number }>
  >({ top: 0, left: 0 });
  const pickerRoot = useRef<HTMLDivElement>(null);
  const swatch = useRef<HTMLButtonElement>(null);
  const sessionStart = useRef<OklchValue | null>(null);
  const latest = useRef(color);
  const sessionActive = useRef(false);
  const callbacks = useRef({ onChange, onCommit, onPickerStateChange });
  callbacks.current = { onChange, onCommit, onPickerStateChange };

  const commitPendingNumber = useCallback((): void => {
    const activeElement = document.activeElement;
    if (
      activeElement instanceof HTMLInputElement &&
      activeElement.type === 'number' &&
      pickerRoot.current?.contains(activeElement)
    )
      activeElement.blur();
  }, []);

  const closePicker = useCallback(
    (restoreFocus: boolean): void => {
      if (!sessionActive.current) return;
      commitPendingNumber();
      sessionActive.current = false;
      const start = sessionStart.current;
      const finalColor = latest.current;
      sessionStart.current = null;
      if (pickerRoot.current?.matches(':popover-open'))
        pickerRoot.current.hidePopover();
      setPickerOpen(false);
      callbacks.current.onPickerStateChange?.(null);
      if (restoreFocus) swatch.current?.focus();
      if (start !== null && !sameColor(start, finalColor))
        callbacks.current.onCommit?.(finalColor);
    },
    [commitPendingNumber],
  );

  const repositionPicker = useCallback((): void => {
    const panel = pickerRoot.current;
    const trigger = swatch.current;
    if (panel === null || trigger === null) return;
    const triggerBounds = trigger.getBoundingClientRect();
    const panelBounds = panel.getBoundingClientRect();
    const preferredTop =
      pickerPlacement === 'above'
        ? triggerBounds.top - panelBounds.height - 4
        : triggerBounds.bottom + 4;
    setPickerPosition({
      top: Math.max(
        8,
        Math.min(preferredTop, window.innerHeight - panelBounds.height - 8),
      ),
      left: Math.max(
        8,
        Math.min(triggerBounds.left, window.innerWidth - panelBounds.width - 8),
      ),
    });
  }, [pickerPlacement]);

  useLayoutEffect(() => {
    if (!pickerOpen) {
      latest.current = color;
      return;
    }
    if (
      sessionActive.current &&
      !sameColor(color, latest.current) &&
      callbacks.current.onCommit !== undefined
    ) {
      // 外部更新で破棄されたdraftを後から確定しない。
      latest.current = color;
      sessionStart.current = null;
      sessionActive.current = false;
      callbacks.current.onPickerStateChange?.(null);
      setPickerOpen(false);
      return;
    }
    if (sessionActive.current && !sameColor(color, latest.current))
      latest.current = color;
    if (pickerRoot.current !== null) {
      if (!pickerRoot.current.matches(':popover-open'))
        pickerRoot.current.showPopover();
      repositionPicker();
    }
  }, [color, pickerOpen, repositionPicker]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      closePicker(true);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        !pickerRoot.current?.contains(event.target) &&
        !swatch.current?.contains(event.target)
      )
        closePicker(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [closePicker, pickerOpen]);

  useEffect(() => {
    if (!pickerOpen) return;
    window.addEventListener('resize', repositionPicker);
    window.addEventListener('scroll', repositionPicker, true);
    return () => {
      window.removeEventListener('resize', repositionPicker);
      window.removeEventListener('scroll', repositionPicker, true);
    };
  }, [pickerOpen, repositionPicker]);

  const change = (key: keyof OklchValue, value: number): void => {
    const next = Object.freeze({ ...latest.current, [key]: value });
    latest.current = next;
    callbacks.current.onChange(next);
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
    <div
      className={`appearance-color-editor${compact ? ' appearance-color-editor--compact' : ''}`}
    >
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
          if (pickerOpen) {
            closePicker(true);
            return;
          }
          sessionStart.current = color;
          latest.current = color;
          sessionActive.current = true;
          setPickerOpen(true);
          callbacks.current.onPickerStateChange?.(() => closePicker(true));
        }}
      />
      {pickerOpen && (
        <div
          ref={pickerRoot}
          className="appearance-color-picker"
          popover="manual"
          style={{ top: pickerPosition.top, left: pickerPosition.left }}
          role="dialog"
          aria-label={`${label} の色選択`}
          onToggle={(event) => {
            if (event.currentTarget.matches(':popover-open')) return;
            closePicker(false);
          }}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            closePicker(true);
          }}
        >
          <div className="appearance-picker-preview" style={previewStyle} />
          {colorRanges.map(({ key, label: axis, range }) => (
            <div className="appearance-range-field" key={key}>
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
              <NumericField
                label={`${label} の ${axis} 数値`}
                value={color[key]}
                {...(key === 'l' || key === 'alpha' ? { min: 0, max: 1 } : {})}
                {...(key === 'c' ? { min: 0 } : {})}
                onCommit={(value) => change(key, value)}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
