import { useEffect, useId, useRef } from 'react';
import type { RefObject } from 'react';

type Props = Readonly<{
  open: boolean;
  title: string;
  message: string;
  opener: RefObject<HTMLElement | null>;
  onConfirm: () => void;
  onClose: () => void;
}>;

export function RestoreConfirmDialog({
  open,
  title,
  message,
  opener,
  onConfirm,
  onClose,
}: Props) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      cancelButton.current?.focus();
    } else if (!open && element.open) element.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      className="operation-settings-child-dialog operation-settings-confirm-dialog"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        dialog.current?.close();
      }}
      onClose={(event) => {
        if (event.target !== event.currentTarget) return;
        onClose();
        requestAnimationFrame(() => opener.current?.focus());
      }}
      onClick={(event) => {
        if (event.target === dialog.current) event.preventDefault();
      }}
    >
      <h2 id={titleId}>{title}</h2>
      <p>{message}</p>
      <footer className="operation-settings-child-actions">
        <button
          type="button"
          onClick={() => {
            onConfirm();
            dialog.current?.close();
          }}
        >
          戻す
        </button>
        <button
          type="button"
          ref={cancelButton}
          onClick={() => dialog.current?.close()}
        >
          キャンセル
        </button>
      </footer>
    </dialog>
  );
}
