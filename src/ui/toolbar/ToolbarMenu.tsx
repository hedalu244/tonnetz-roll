import { useRef } from 'react';
import type { ReactNode } from 'react';

export function ToolbarMenu({
  label,
  children,
}: Readonly<{
  label: string;
  children: (close: () => void) => ReactNode;
}>) {
  const menu = useRef<HTMLDetailsElement>(null);
  const close = () => {
    if (menu.current !== null) menu.current.open = false;
  };

  return (
    <details className="toolbar-menu" ref={menu}>
      <summary>{label}</summary>
      <div className="toolbar-menu-items">{children(close)}</div>
    </details>
  );
}
