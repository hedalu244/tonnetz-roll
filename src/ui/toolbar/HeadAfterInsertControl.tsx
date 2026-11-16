import { memo } from 'react';
import type { AppSnapshot, EditorIntent } from '../../application/interaction';
import type { JSX } from 'react';

export const EditHeadStatus = memo(function EditHeadStatus({
  label,
}: Readonly<{ label: string }>): JSX.Element {
  return (
    <div className="head-status">
      編集ヘッド <output aria-live="polite">{label}</output>
    </div>
  );
});

export const HeadAfterInsertControl = memo(function HeadAfterInsertControl({
  headAfterInsert,
  onIntent,
}: Readonly<{
  headAfterInsert: AppSnapshot['editor']['session']['headAfterInsert'];
  onIntent: (intent: EditorIntent) => void;
}>): JSX.Element {
  return (
    <button
      type="button"
      aria-pressed={headAfterInsert === 'drag-end'}
      title="ノートを入力した後の編集ヘッドの位置"
      onClick={() =>
        onIntent({
          type: 'set-head-after-insert',
          value: headAfterInsert === 'drag-start' ? 'drag-end' : 'drag-start',
        })
      }
    >
      入力後の編集ヘッド:{' '}
      {headAfterInsert === 'drag-start' ? '始点に残す' : '終点に移動'}
    </button>
  );
});
