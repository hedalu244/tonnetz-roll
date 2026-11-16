import { memo } from 'react';
import type { EditorIntent, Notice } from '../application/interaction';

type NoticesProps = Readonly<{
  notices: readonly Notice[];
  onIntent: (intent: EditorIntent) => void;
}>;

export const Notices = memo(function Notices({
  notices,
  onIntent,
}: NoticesProps) {
  return (
    notices.length > 0 && (
      <div className="notice-region">
        {notices.length >= 2 && (
          <div className="notice-list-actions">
            <button
              type="button"
              onClick={() => onIntent({ type: 'dismiss-all-notices' })}
            >
              すべて閉じる
            </button>
          </div>
        )}
        <div className="notice-list" aria-live="polite">
          {notices.map((notice) => (
            <div
              className={`notice notice--${notice.severity}`}
              key={notice.id}
              role={notice.severity === 'warning' ? 'alert' : 'status'}
            >
              {notice.message}
              <button
                type="button"
                aria-label="通知を閉じる"
                onClick={() =>
                  onIntent({ type: 'dismiss-notice', id: notice.id })
                }
              >
                閉じる
              </button>
            </div>
          ))}
        </div>
      </div>
    )
  );
});
