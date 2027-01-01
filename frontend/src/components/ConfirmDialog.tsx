import type { ReactNode } from "react";
import { Modal } from "./Modal";
import { TrashIcon } from "./icons";

interface ConfirmDialogProps {
  title: string;
  body: ReactNode;
  confirmLabel: string;
  busyLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Narrow confirmation dialog for destructive actions. Cancel is focused by default. */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  busyLabel,
  busy = false,
  onConfirm,
  onClose,
}: ConfirmDialogProps) {
  return (
    <Modal
      onClose={() => {
        if (!busy) onClose();
      }}
      labelledBy="confirm-dialog-title"
      className="modal--narrow"
    >
      <div className="confirm-dialog">
        <span className="confirm-dialog__icon">
          <TrashIcon size={22} />
        </span>
        <p className="eyebrow">Please confirm</p>
        <h2 id="confirm-dialog-title">{title}</h2>
        <p className="muted confirm-dialog__body">{body}</p>
        <div className="modal__actions confirm-dialog__actions">
          <button
            type="button"
            className="btn btn--ghost"
            onClick={onClose}
            disabled={busy}
            data-autofocus
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn--danger-solid"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? (busyLabel ?? "Working…") : confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
