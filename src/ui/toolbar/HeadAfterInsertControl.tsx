import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type { JSX } from 'react';

export function EditHeadStatus({
  snapshot,
}: Readonly<{ snapshot: AppSnapshot }>): JSX.Element {
  return (
    <div className="head-status">
      編集ヘッド{' '}
      <output aria-live="polite">{snapshot.scene.editHead.label}</output>
    </div>
  );
}

export function HeadAfterInsertControl({
  snapshot,
  onIntent,
}: Readonly<{
  snapshot: AppSnapshot;
  onIntent: (intent: EditorIntent) => void;
}>): JSX.Element {
  return (
    <button
      type="button"
      aria-pressed={snapshot.editor.session.headAfterInsert === 'drag-end'}
      title="ノートを入力した後の編集ヘッドの位置"
      onClick={() =>
        onIntent({
          type: 'set-head-after-insert',
          value:
            snapshot.editor.session.headAfterInsert === 'drag-start'
              ? 'drag-end'
              : 'drag-start',
        })
      }
    >
      入力後の編集ヘッド:{' '}
      {snapshot.editor.session.headAfterInsert === 'drag-start'
        ? '始点に残す'
        : '終点に移動'}
    </button>
  );
}
