import { useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AuthLayout } from "../components/AuthLayout";
import { PasswordField } from "../components/PasswordField";
import { useToast } from "../components/Toast";
import { api } from "../lib/api";
import { landingFor, useAuth } from "../lib/auth";
import type { TokenResponse } from "../lib/types";

export function ResetPasswordPage() {
  const [params] = useSearchParams();
  const token = params.get("token") ?? "";
  const { applyToken } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();

  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [linkDead, setLinkDead] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (password !== confirm) {
      setError("Those two passwords do not match.");
      return;
    }
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      setError("Use at least 8 characters, including a letter and a number.");
      return;
    }
    setBusy(true);
    try {
      const res = await api<TokenResponse>("/auth/reset-password", {
        method: "POST",
        body: { token, new_password: password },
      });
      const signedIn = applyToken(res);
      push("Password updated. You are signed in.");
      navigate(landingFor(signedIn), { replace: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : "We could not reset your password.";
      setError(message);
      if (/invalid|expired|token|reset link/i.test(message)) setLinkDead(true);
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <AuthLayout
        asideTitle="Choose a new password."
        asideLede="Reset links are single-use and expire quickly to keep your family's stories safe."
      >
        <div className="stack">
          <h1 className="auth__title">This link is incomplete</h1>
          <p className="auth__sub">
            The reset link is missing its security token. Request a fresh link and we will get you
            back into your account.
          </p>
          <Link to="/forgot-password" className="btn btn--primary btn--block">
            Request a new reset link
          </Link>
          <Link to="/auth" className="btn btn--subtle btn--block">
            Back to sign in
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      asideTitle="Choose a new password."
      asideLede="Pick something only you would know, with at least eight characters including a letter and a number. Once saved, every other device is signed out — and this one is signed straight in."
    >
      <form onSubmit={submit} className="stack">
        <h1 className="auth__title">Set a new password</h1>
        <p className="auth__sub">
          Almost there. Choose a new password for your KinFolk account.
        </p>
        {error && (
          <div className="form-error" role="alert">
            {error}
            {linkDead && (
              <>
                {" "}
                <Link to="/forgot-password" className="link">
                  Request a new link
                </Link>
              </>
            )}
          </div>
        )}
        <PasswordField
          label="New password"
          value={password}
          onChange={setPassword}
          autoComplete="new-password"
          placeholder="At least 8 characters"
          hint="At least 8 characters, with at least one letter and one number."
          minLength={8}
          required
          autoFocus
        />
        <PasswordField
          label="Confirm new password"
          value={confirm}
          onChange={setConfirm}
          autoComplete="new-password"
          placeholder="Type it once more"
          required
        />
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {busy ? "Saving password…" : "Save password & sign in"}
        </button>
        <p className="auth__switch">
          <Link to="/auth" className="link">Back to sign in</Link>
        </p>
      </form>
    </AuthLayout>
  );
}
