import { memo, useEffect, useRef } from 'react';
import type { EditorIntent } from '../application/interaction';

type ConfirmationDialogsProps = Readonly<{
  pendingReplace: boolean;
  pendingPasteUnlock: readonly string[] | null;
  onIntent: (intent: EditorIntent) => void;
}>;

export const ConfirmationDialogs = memo(function ConfirmationDialogs({
  pendingReplace,
  pendingPasteUnlock,
  onIntent,
}: ConfirmationDialogsProps) {
  const replaceDialog = useRef<HTMLDialogElement>(null);
  const pasteUnlockDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = replaceDialog.current;
    if (dialog === null) return;
    if (pendingReplace && !dialog.open) dialog.showModal();
    if (!pendingReplace && dialog.open) dialog.close();
  }, [pendingReplace]);

  useEffect(() => {
    const dialog = pasteUnlockDialog.current;
    if (dialog === null) return;
    if (pendingPasteUnlock !== null && !dialog.open) dialog.showModal();
    if (pendingPasteUnlock === null && dialog.open) dialog.close();
  }, [pendingPasteUnlock]);

  return (
    <>
      <dialog
        ref={replaceDialog}
        aria-labelledby="replace-dialog-title"
        onCancel={(event) => {
          event.preventDefault();
          onIntent({ type: 'cancel-replace' });
        }}
      >
        <h2 id="replace-dialog-title">保存していない変更があります</h2>
        <p>現在の内容は失われます。続行しますか？</p>
        <div className="dialog-actions">
          <button
            type="button"
            onClick={() => onIntent({ type: 'confirm-replace' })}
          >
            続行
          </button>
          <button
            type="button"
            onClick={() => onIntent({ type: 'cancel-replace' })}
          >
            キャンセル
          </button>
        </div>
      </dialog>
      <dialog
        ref={pasteUnlockDialog}
        aria-labelledby="paste-unlock-dialog-title"
        onCancel={(event) => {
          event.preventDefault();
          onIntent({ type: 'cancel-paste-unlock' });
        }}
      >
        <h2 id="paste-unlock-dialog-title">ロックを解除して貼り付けますか？</h2>
        <p>
          {pendingPasteUnlock?.join('、')}
          のロックと非表示を解除して貼り付けます。
        </p>
        <div className="dialog-actions">
          <button
            type="button"
            onClick={() => onIntent({ type: 'confirm-paste-unlock' })}
          >
            はい
          </button>
          <button
            type="button"
            onClick={() => onIntent({ type: 'cancel-paste-unlock' })}
          >
            いいえ
          </button>
        </div>
      </dialog>
    </>
  );
});
