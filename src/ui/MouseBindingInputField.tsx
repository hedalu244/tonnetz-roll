import { useEffect, useId, useRef } from 'react';
import type {
  KeyboardEvent as ReactKeyboardEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  WheelEvent as ReactWheelEvent,
} from 'react';
import type { ModifierKey, PointerButton } from '../application/config';
import { normalizeBindingKey } from '../application/config';

export type CapturedChord = Readonly<{
  modifiers: readonly ModifierKey[];
  key?: string;
}>;
type HeldCaptureKey = Readonly<{ code: string; key: string }>;

function captureModifiers(event: {
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}): readonly ModifierKey[] {
  return [
    ...(event.ctrlKey ? (['ctrl'] as const) : []),
    ...(event.shiftKey ? (['shift'] as const) : []),
    ...(event.altKey ? (['alt'] as const) : []),
    ...(event.metaKey ? (['meta'] as const) : []),
  ];
}

function capturedChord(
  modifiers: readonly ModifierKey[],
  keys: readonly HeldCaptureKey[],
): CapturedChord {
  const key = keys.at(-1)?.key;
  return { modifiers, ...(key === undefined ? {} : { key }) };
}

function mouseButton(button: number): PointerButton | null {
  if (button === 0) return 'left';
  if (button === 1) return 'middle';
  if (button === 2) return 'right';
  return null;
}

function isModifierEventKey(key: string): boolean {
  return (
    key === 'Control' || key === 'Shift' || key === 'Alt' || key === 'Meta'
  );
}

export function MouseBindingInputField({
  label,
  accepts,
  value,
  placeholder,
  description,
  onButton,
  onKeys,
  hideLabel = false,
}: Readonly<{
  label: '入力' | 'キー';
  accepts: 'button' | 'wheel' | 'key';
  value: string | null;
  placeholder: string;
  description: string;
  onButton?: (button: PointerButton, chord: CapturedChord) => void;
  onKeys: (chord: CapturedChord) => void;
  hideLabel?: boolean;
}>) {
  const field = useRef<HTMLDivElement>(null);
  const heldKeys = useRef<HeldCaptureKey[]>([]);
  const contextMenuCleanup = useRef<(() => void) | null>(null);
  const id = useId();
  const labelId = `mouse-binding-input-label-${id}`;
  const descriptionId = `mouse-binding-input-description-${id}`;

  useEffect(() => {
    const element = field.current;
    const dialog = element?.closest('dialog');
    if (!element || !(dialog instanceof HTMLDialogElement)) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (isModifierEventKey(event.key)) return;
      const normalized = normalizeBindingKey(event.key);
      if (!normalized.ok) return;
      const code = event.code || normalized.value;
      heldKeys.current = [
        ...heldKeys.current.filter((held) => held.code !== code),
        { code, key: normalized.value },
      ];
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const normalized = normalizeBindingKey(event.key);
      const code = event.code || (normalized.ok ? normalized.value : '');
      if (code)
        heldKeys.current = heldKeys.current.filter(
          (held) => held.code !== code,
        );
    };
    const clearHeldKeys = () => {
      heldKeys.current = [];
    };
    const preventWheelDefault = (event: WheelEvent) => event.preventDefault();
    dialog.addEventListener('keydown', onKeyDown, true);
    dialog.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', clearHeldKeys);
    element.addEventListener('wheel', preventWheelDefault, { passive: false });
    return () => {
      dialog.removeEventListener('keydown', onKeyDown, true);
      dialog.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('blur', clearHeldKeys);
      element.removeEventListener('wheel', preventWheelDefault);
      contextMenuCleanup.current?.();
      clearHeldKeys();
    };
  }, []);

  const chordFromEvent = (event: {
    ctrlKey: boolean;
    shiftKey: boolean;
    altKey: boolean;
    metaKey: boolean;
  }) => capturedChord(captureModifiers(event), heldKeys.current);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation();
    const button = mouseButton(event.button);
    if (event.pointerType !== 'mouse' || button === null) return;
    if (event.button === 2) {
      contextMenuCleanup.current?.();
      const prevent = (contextMenuEvent: MouseEvent) => {
        contextMenuEvent.preventDefault();
        release();
      };
      const release = () => {
        window.removeEventListener('contextmenu', prevent, true);
        window.removeEventListener('pointerdown', release, true);
        if (contextMenuCleanup.current === release)
          contextMenuCleanup.current = null;
      };
      window.addEventListener('contextmenu', prevent, true);
      window.addEventListener('pointerdown', release, true);
      contextMenuCleanup.current = release;
    }
    event.currentTarget.focus({ preventScroll: true });
    if (accepts === 'button') onButton?.(button, chordFromEvent(event));
  };

  const onAuxClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.button === 1) event.preventDefault();
  };

  const onWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (accepts === 'wheel') onKeys(chordFromEvent(event));
  };

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation();
    if (event.key === 'Tab') return;
    event.preventDefault();
    if (accepts !== 'key') return;
    if (!isModifierEventKey(event.key) && !normalizeBindingKey(event.key).ok)
      return;
    onKeys(chordFromEvent(event));
  };

  return (
    <div className="mouse-binding-input-field">
      <span
        id={labelId}
        className={`mouse-binding-input-label${hideLabel ? ' visually-hidden' : ''}`}
      >
        {label}
      </span>
      <div
        ref={field}
        className="mouse-binding-input"
        role="group"
        aria-labelledby={labelId}
        aria-describedby={descriptionId}
        tabIndex={0}
        onPointerDown={onPointerDown}
        onAuxClick={onAuxClick}
        onContextMenu={(event) => {
          event.preventDefault();
          event.stopPropagation();
        }}
        onMouseDown={(event) => {
          event.stopPropagation();
          if (event.button === 1) event.preventDefault();
        }}
        onWheel={onWheel}
        onKeyDown={onKeyDown}
        data-empty={value === null || undefined}
      >
        <output aria-live="polite">{value ?? placeholder}</output>
      </div>
      <span
        id={descriptionId}
        className="operation-settings-row-description mouse-binding-input-description"
      >
        {description}
      </span>
    </div>
  );
}
