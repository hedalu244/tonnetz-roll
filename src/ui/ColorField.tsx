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

export function ColorField({
  label,
  color,
  alpha,
  compact = false,
  pickerPlacement = 'below',
  onChange,
  onCommit,
  onCancel,
  ranges,
  onPickerStateChange,
}: ColorFieldProps) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerPosition, setPickerPosition] = useState<
    Readonly<{ top: number; left: number }>
  >({ top: 0, left: 0 });
  const pickerRoot = useRef<HTMLDivElement>(null);
  const swatch = useRef<HTMLButtonElement>(null);
  const rangeStart = useRef<OklchValue | null>(null);
  const rangeLatest = useRef<OklchValue>(color);
  const rangeKeyActive = useRef(false);
  const rangeKey = useRef<string | null>(null);
  const rangePointerActive = useRef(false);
  const rangePointerId = useRef<number | null>(null);
  const cancelRange = useCallback((): void => {
    const wasActive = rangeStart.current !== null;
    rangeStart.current = null;
    rangeKeyActive.current = false;
    rangeKey.current = null;
    rangePointerActive.current = false;
    rangePointerId.current = null;
    if (wasActive) onCancel?.();
  }, [onCancel]);
  const finishRange = (): void => {
    const start = rangeStart.current;
    const latest = rangeLatest.current;
    rangeStart.current = null;
    rangeKeyActive.current = false;
    rangeKey.current = null;
    rangePointerActive.current = false;
    rangePointerId.current = null;
    if (
      onCommit !== undefined &&
      (color.l !== latest.l ||
        color.c !== latest.c ||
        color.h !== latest.h ||
        color.alpha !== latest.alpha)
    ) {
      onCancel?.();
      return;
    }
    if (
      onCommit !== undefined &&
      start !== null &&
      (start.l !== latest.l ||
        start.c !== latest.c ||
        start.h !== latest.h ||
        start.alpha !== latest.alpha)
    )
      onCommit(latest);
  };
  const closePicker = useCallback(
    (restoreFocus: boolean): void => {
      cancelRange();
      if (pickerRoot.current?.matches(':popover-open'))
        pickerRoot.current.hidePopover();
      setPickerOpen(false);
      onPickerStateChange?.(null);
      if (restoreFocus) swatch.current?.focus();
    },
    [cancelRange, onPickerStateChange],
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
    if (pickerOpen && pickerRoot.current !== null) {
      const picker = pickerRoot.current;
      if (!picker.matches(':popover-open')) picker.showPopover();
      repositionPicker();
    }
  }, [pickerOpen, repositionPicker]);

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
      ) {
        const activeElement = document.activeElement;
        const range =
          activeElement instanceof HTMLInputElement &&
          activeElement.type === 'range' &&
          pickerRoot.current?.contains(activeElement);
        if (range) cancelRange();
        if (
          activeElement instanceof HTMLInputElement &&
          activeElement.type === 'number' &&
          pickerRoot.current?.contains(activeElement)
        )
          activeElement.blur();
        closePicker(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [cancelRange, closePicker, pickerOpen]);

  const change = (key: keyof OklchValue, value: number): void => {
    const next = Object.freeze({ ...color, [key]: value });
    rangeLatest.current = next;
    onChange(next);
    if (
      onCommit !== undefined &&
      rangeStart.current === null &&
      color[key] !== value
    )
      onCommit(next);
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

  useEffect(() => {
    if (!pickerOpen) return;
    window.addEventListener('resize', repositionPicker);
    window.addEventListener('scroll', repositionPicker, true);
    return () => {
      window.removeEventListener('resize', repositionPicker);
      window.removeEventListener('scroll', repositionPicker, true);
    };
  }, [pickerOpen, repositionPicker]);

  return (
    <div
      className={`appearance-color-editor${compact ? ' appearance-color-editor--compact' : ''}`}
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
          if (!next) cancelRange();
          setPickerOpen(next);
          onPickerStateChange?.(next ? () => closePicker(true) : null);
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
            setPickerOpen(false);
            onPickerStateChange?.(null);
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
                onPointerDown={(event) => {
                  rangeStart.current = color;
                  rangeLatest.current = color;
                  rangePointerActive.current = true;
                  rangePointerId.current = event.pointerId;
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerUp={(event) => {
                  if (rangePointerId.current === event.pointerId) finishRange();
                }}
                onPointerCancel={(event) => {
                  if (rangePointerId.current === event.pointerId) cancelRange();
                }}
                onLostPointerCapture={(event) => {
                  if (rangePointerId.current === event.pointerId) cancelRange();
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') {
                    event.preventDefault();
                    event.stopPropagation();
                    cancelRange();
                    closePicker(true);
                    return;
                  }
                  if (
                    ![
                      'ArrowLeft',
                      'ArrowRight',
                      'ArrowUp',
                      'ArrowDown',
                      'Home',
                      'End',
                      'PageUp',
                      'PageDown',
                    ].includes(event.key)
                  )
                    return;
                  if (!rangeKeyActive.current) {
                    rangeStart.current = color;
                    rangeLatest.current = color;
                    rangeKeyActive.current = true;
                    rangeKey.current = event.key;
                  }
                }}
                onKeyUp={(event) => {
                  if (rangeKey.current === event.key) finishRange();
                }}
                onBlur={() => {
                  if (rangeKeyActive.current) cancelRange();
                }}
                onChange={(event) =>
                  change(key, Number(event.currentTarget.value))
                }
              />
              <NumericField
                label={`${label} の ${axis} 数値`}
                value={color[key]}
                {...(key === 'l' || key === 'alpha' ? { min: 0, max: 1 } : {})}
                {...(key === 'c' ? { min: 0 } : {})}
                onCommit={(value) => {
                  const next = Object.freeze({ ...color, [key]: value });
                  onChange(next);
                  if (onCommit !== undefined) onCommit(next);
                }}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
