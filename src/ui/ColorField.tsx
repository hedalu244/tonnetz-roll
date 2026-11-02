import { useCallback, useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import type { OklchValue } from '../application/config';
import { NumericField } from './NumericField';
import type { ColorFieldProps } from './ColorField.types';
import { oklchCss } from './theme';

export type { ColorFieldProps, ColorPickerRanges } from './ColorField.types';

export function ColorField({
  label,
  color,
  alpha,
  onChange,
  ranges,
  onPickerStateChange,
}: ColorFieldProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerPosition, setPickerPosition] = useState<
    Readonly<{ top: number; left: number }>
  >({ top: 0, left: 0 });
  const pickerRoot = useRef<HTMLDivElement>(null);
  const swatch = useRef<HTMLButtonElement>(null);
  const closePicker = useCallback(
    (restoreFocus: boolean): void => {
      setPickerOpen(false);
      onPickerStateChange?.(null);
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
      ) {
        const activeElement = document.activeElement;
        if (
          activeElement instanceof HTMLInputElement &&
          pickerRoot.current?.contains(activeElement)
        )
          activeElement.blur();
        closePicker(false);
      }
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
    <div
      className="appearance-color-editor"
      onKeyDown={(event) => {
        if (!pickerOpen || event.key !== 'Escape') return;
        event.preventDefault();
        event.stopPropagation();
        closePicker(true);
      }}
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
          onPickerStateChange?.(next ? () => closePicker(true) : null);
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
