import type { EditorIntent, Notice } from '../application/interaction';

export function createNotices(initialNotices: readonly string[]) {
  let notices: readonly Notice[] = Object.freeze(
    initialNotices.map((message, index) =>
      Object.freeze({
        id: `notice-${index + 1}`,
        severity: 'warning' as const,
        message,
      }),
    ),
  );
  let noticeIndex = notices.length;

  function addNotice(
    message: string,
    severity: Notice['severity'] = 'warning',
  ): void {
    noticeIndex += 1;
    notices = Object.freeze([
      ...notices,
      Object.freeze({
        id: `notice-${noticeIndex}`,
        severity,
        message,
      }),
    ]);
  }

  function handleIntent(intent: EditorIntent): boolean {
    if (intent.type === 'dismiss-notice') {
      const nextNotices = notices.filter(({ id }) => id !== intent.id);
      if (nextNotices.length !== notices.length)
        notices = Object.freeze(nextNotices);
      return true;
    }
    if (intent.type === 'dismiss-all-notices') {
      if (notices.length > 0) notices = Object.freeze([]);
      return true;
    }
    return false;
  }

  return Object.freeze({
    addNotice,
    handleIntent,
    notices: () => notices,
  });
}
