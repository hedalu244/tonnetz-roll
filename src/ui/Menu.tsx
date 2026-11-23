import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { JSX, ReactNode } from 'react';
import { Icon } from './Icon';

const MenuCloseContext = createContext<(() => void) | null>(null);

export function Menu({
  label,
  ariaLabel,
  pressed,
  onOpen,
  children,
}: Readonly<{
  label: ReactNode;
  ariaLabel?: string;
  pressed?: boolean;
  onOpen?: () => void;
  children: ReactNode;
}>): JSX.Element {
  const menu = useRef<HTMLDetailsElement>(null);
  const menuItems = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => {
    if (menu.current !== null) menu.current.open = false;
  }, []);
  const closeAndFocus = useCallback(() => {
    close();
    menu.current?.querySelector('summary')?.focus();
  }, [close]);
  const onPointerDown = useCallback(
    (event: PointerEvent) => {
      if (event.target instanceof Node && menu.current?.contains(event.target))
        return;
      close();
    },
    [close],
  );
  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      closeAndFocus();
    },
    [closeAndFocus],
  );

  useLayoutEffect(() => {
    if (!open) return;
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onKeyDown, onPointerDown, open]);

  return (
    <details
      className="menu"
      ref={menu}
      onToggle={(event) => {
        const nextOpen = event.currentTarget.open;
        setOpen(nextOpen);
        const items = menuItems.current;
        if (items !== null) {
          if (nextOpen) {
            items.style.left = '';
            items.style.right = '';
            if (
              items.getBoundingClientRect().right >
              document.documentElement.clientWidth
            ) {
              items.style.left = 'auto';
              items.style.right = '0';
            }
          } else {
            items.style.left = '';
            items.style.right = '';
          }
        }
        if (nextOpen) onOpen?.();
      }}
    >
      <summary aria-label={ariaLabel} aria-pressed={pressed}>
        {label}
      </summary>
      <MenuCloseContext.Provider value={closeAndFocus}>
        <div className="menu-items" ref={menuItems}>
          {children}
        </div>
      </MenuCloseContext.Provider>
    </details>
  );
}

export function MenuItem({
  label,
  shortcut,
  disabled,
  testId,
  onSelect,
}: Readonly<{
  label: string;
  shortcut?: string | undefined;
  disabled?: boolean;
  testId?: string;
  onSelect: () => void;
}>): JSX.Element {
  const close = useContext(MenuCloseContext);
  return (
    <button
      type="button"
      className="menu-item"
      disabled={disabled}
      data-testid={testId}
      onClick={() => {
        close?.();
        onSelect();
      }}
    >
      <span className="menu-item-icon" aria-hidden="true" />
      <span>{label}</span>
      {shortcut !== undefined && (
        <span className="menu-item-shortcut">{shortcut}</span>
      )}
    </button>
  );
}

export function MenuCheckItem({
  label,
  checked,
  onToggle,
}: Readonly<{
  label: string;
  checked: boolean;
  onToggle: () => void;
}>): JSX.Element {
  const close = useContext(MenuCloseContext);
  return (
    <button
      type="button"
      className="menu-item menu-item-check"
      aria-pressed={checked}
      onClick={() => {
        close?.();
        onToggle();
      }}
    >
      <span className="menu-item-icon" aria-hidden="true">
        {checked && <Icon name="check" />}
      </span>
      <span>{label}</span>
    </button>
  );
}

export function MenuSeparator(): JSX.Element {
  return <hr className="menu-separator" role="separator" />;
}

export function MenuHeading({
  label,
}: Readonly<{ label: string }>): JSX.Element {
  return (
    <div className="menu-heading" role="heading" aria-level={3}>
      {label}
    </div>
  );
}
