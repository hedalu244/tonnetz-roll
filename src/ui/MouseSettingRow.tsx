import type { ReactNode } from 'react';

export function SettingRow({
  label,
  description,
  child = false,
  children,
}: Readonly<{
  label: string;
  description?: string | undefined;
  child?: boolean;
  children: ReactNode;
}>) {
  return (
    <div
      className={`mouse-setting-row${child ? ' mouse-setting-row--child' : ''}`}
    >
      <div className="mouse-setting-label">{label}</div>
      <div className="mouse-setting-control">
        {children}
        {description && (
          <p className="mouse-setting-description">{description}</p>
        )}
      </div>
    </div>
  );
}
