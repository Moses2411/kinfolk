import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { FlagIcon } from "./icons";
import { Modal } from "./Modal";
import { useToast } from "./Toast";

const QUICK_REASONS = ["Spam or misleading", "Offensive or disrespectful", "Shares private information", "Not a genuine family post"];

interface ReportModalProps {
  target: { kind: "post" | "comment"; id: number; label?: string };
  onClose: () => void;
  onSubmitted?: () => void;
}

export function ReportModal({ target, onClose, onSubmitted }: ReportModalProps) {
  const { push } = useToast();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (reason.trim().length < 5) {
      setError("Please tell the moderators a little more (at least 5 characters).");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const path = target.kind === "post" ? `/discover/posts/${target.id}/report` : `/discover/comments/${target.id}/report`;
      const res = await api<{ message: string }>(path, {
        method: "POST",
        body: { reason: reason.trim() },
      });
      push(res.message);
      onSubmitted?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the report.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal onClose={onClose} labelledBy="report-title" className="modal--narrow">
      <div className="modal__head">
        <div>
          <p className="eyebrow"><FlagIcon size={14} /> Community report</p>
          <h2 id="report-title">Report this {target.kind === "post" ? "post" : "comment"}</h2>
        </div>
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
          ×
        </button>
      </div>
      <p className="muted small" style={{ marginBottom: 14 }}>
        Reports go to the KinFolk moderators. They can dismiss the report or remove the content from public view.
        {target.label ? ` — “${target.label}”` : ""}
      </p>
      <form onSubmit={submit}>
        <div className="chip-row" style={{ marginBottom: 12 }}>
          {QUICK_REASONS.map((item) => (
            <button
              type="button"
              key={item}
              className={`chip ${reason === item ? "chip--active" : ""}`}
              onClick={() => setReason(item)}
            >
              {item}
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="report-reason">What is wrong with it?</label>
          <textarea
            id="report-reason"
            className="textarea"
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            placeholder="Describe the concern in your own words…"
            maxLength={600}
            data-autofocus
            required
          />
        </div>
        {error && <p className="form-error" role="alert" style={{ marginBottom: 12 }}>{error}</p>}
        <div className="modal__actions">
          <button type="button" className="btn btn--ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="btn btn--primary" disabled={busy || !reason.trim()}>
            {busy ? "Sending…" : "Send report"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
