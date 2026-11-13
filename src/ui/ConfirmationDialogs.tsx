import { useEffect, useRef } from 'react';
import type { AppSnapshot, EditorIntent } from '../application/interaction';

type ConfirmationDialogsProps = Readonly<{
  snapshot: AppSnapshot;
  onIntent: (intent: EditorIntent) => void;
}>;

export function ConfirmationDialogs({
  snapshot,
  onIntent,
}: ConfirmationDialogsProps) {
  const replaceDialog = useRef<HTMLDialogElement>(null);
  const recoveryDialog = useRef<HTMLDialogElement>(null);
  const pasteUnlockDialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = replaceDialog.current;
    if (dialog === null) return;
    if (snapshot.pendingReplace && !dialog.open) dialog.showModal();
    if (!snapshot.pendingReplace && dialog.open) dialog.close();
  }, [snapshot.pendingReplace]);

  useEffect(() => {
    const dialog = recoveryDialog.current;
    if (dialog === null) return;
    if (snapshot.pendingRecovery !== null && !dialog.open) dialog.showModal();
    if (snapshot.pendingRecovery === null && dialog.open) dialog.close();
  }, [snapshot.pendingRecovery]);

  useEffect(() => {
    const dialog = pasteUnlockDialog.current;
    if (dialog === null) return;
    if (snapshot.pendingPasteUnlock !== null && !dialog.open)
      dialog.showModal();
    if (snapshot.pendingPasteUnlock === null && dialog.open) dialog.close();
  }, [snapshot.pendingPasteUnlock]);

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
        ref={recoveryDialog}
        aria-labelledby="recovery-dialog-title"
        onCancel={(event) => {
          event.preventDefault();
          onIntent({ type: 'discard-autosave' });
        }}
      >
        <h2 id="recovery-dialog-title">保存していない内容があります</h2>
        <p>前回の編集内容({snapshot.pendingRecovery})を復元しますか？</p>
        <div className="dialog-actions">
          <button
            type="button"
            onClick={() => onIntent({ type: 'restore-autosave' })}
          >
            復元
          </button>
          <button
            type="button"
            onClick={() => onIntent({ type: 'discard-autosave' })}
          >
            破棄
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
          {snapshot.pendingPasteUnlock?.join('、')}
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
}
