import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AuthLayout } from "../components/AuthLayout";
import { MailIcon, ArrowRightIcon, CheckIcon } from "../components/icons";
import { api } from "../lib/api";
import type { ForgotPasswordResponse } from "../lib/types";

export function ForgotPasswordPage() {
  const [params] = useSearchParams();
  const [email, setEmail] = useState(params.get("email") ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<ForgotPasswordResponse | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await api<ForgotPasswordResponse>("/auth/forgot-password", {
        method: "POST",
        body: { email: email.trim() },
      });
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "We could not send the reset link. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      asideTitle="Lost the key to your family house?"
      asideLede="It happens to the best of us. Tell us where to send a reset link and you will be back among your stories in a minute. For your safety, every other device will be signed out."
      marks={["Secure single-use link", "Expires in 30 minutes", "Signs out old sessions"]}
    >
      {result ? (
        <div className="stack">
          <span className="success-badge" aria-hidden="true">
            <MailIcon size={26} />
          </span>
          <h1 className="auth__title">Check your inbox</h1>
          <p className="auth__sub">{result.message}</p>
          {result.dev_reset_url && (
            <div className="dev-callout" role="note">
              <b>Development mode</b>
              <p className="small">
                Email delivery is set to the console, so here is your reset link for local testing.
                Set <code>EMAIL_BACKEND=smtp</code> to send real emails.
              </p>
              <a href={result.dev_reset_url} className="btn btn--primary btn--sm">
                Open reset link <ArrowRightIcon size={15} />
              </a>
            </div>
          )}
          <ul className="check-list small">
            <li><CheckIcon size={15} /> The link works once and expires in 30 minutes.</li>
            <li><CheckIcon size={15} /> Requesting a new link cancels the previous one.</li>
            <li><CheckIcon size={15} /> No email? Check spam, or try again in a few minutes.</li>
          </ul>
          <button
            type="button"
            className="btn btn--ghost btn--block"
            onClick={() => {
              setResult(null);
              setError("");
            }}
          >
            Use a different email
          </button>
          <Link to="/auth" className="btn btn--subtle btn--block">
            Back to sign in
          </Link>
        </div>
      ) : (
        <form onSubmit={submit} className="stack">
          <h1 className="auth__title">Reset your password</h1>
          <p className="auth__sub">
            Enter the email address on your account and we will send a link to choose a new password.
          </p>
          {error && (
            <div className="form-error" role="alert">
              {error}
            </div>
          )}
          <div className="field">
            <label htmlFor="forgot-email">Email address</label>
            <input
              id="forgot-email"
              className="input"
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              autoComplete="email"
              placeholder="you@example.com"
              required
              autoFocus
            />
          </div>
          <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
            {busy ? "Sending link…" : "Send reset link"}
          </button>
          <p className="auth__switch">
            Remembered it? <Link to="/auth" className="link">Sign in instead</Link>
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
