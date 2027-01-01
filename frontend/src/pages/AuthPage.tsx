import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { AuthLayout } from "../components/AuthLayout";
import { PasswordField } from "../components/PasswordField";
import { landingFor, safeNextPath, useAuth } from "../lib/auth";

type Tab = "login" | "signup";

export function AuthPage() {
  const { user, ready, login, signup } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const legacyInvite = params.get("invite");
  const next = params.get("next");
  const mode = params.get("mode");
  const initialTab: Tab = mode === "signup" ? "signup" : "login";

  const [tab, setTab] = useState<Tab>(initialTab);
  const [loginForm, setLoginForm] = useState({ email: "", password: "" });
  const [signupForm, setSignupForm] = useState({
    full_name: "",
    email: "",
    password: "",
    hometown: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);

  // Legacy links of the form /auth?invite=… still open the claim page.
  if (legacyInvite) {
    return <Navigate to={`/invite/${encodeURIComponent(legacyInvite)}`} replace />;
  }

  // Already signed in? Go where you were headed.
  if (ready && user) {
    return <Navigate to={landingFor(user, next)} replace />;
  }

  function switchTab(nextTab: Tab) {
    setTab(nextTab);
    setError("");
  }

  async function handleLogin(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const signedIn = await login(loginForm.email.trim(), loginForm.password);
      navigate(landingFor(signedIn, next), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignup(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const created = await signup({
        full_name: signupForm.full_name.trim(),
        email: signupForm.email.trim(),
        password: signupForm.password,
        hometown: signupForm.hometown.trim() || undefined,
      });
      const fallback = next ? safeNextPath(next, "/welcome") : "/welcome";
      navigate(landingFor(created, fallback), { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "We could not create your account.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      asideTitle="Every family has a story. Bring yours home."
      asideLede="Found a family house, invite the people who share your name, and keep the photographs and memories that matter — private by default, open to the world only when you choose."
      marks={["Private family houses", "Two-person vouch", "Heritage Atlas"]}
    >
      <div className="tabs" role="tablist" aria-label="Account">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "login"}
          className={`tabs__tab ${tab === "login" ? "active" : ""}`}
          onClick={() => switchTab("login")}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "signup"}
          className={`tabs__tab ${tab === "signup" ? "active" : ""}`}
          onClick={() => switchTab("signup")}
        >
          Create account
        </button>
      </div>

      {error && (
        <div className="form-error" role="alert">
          {error}
        </div>
      )}

      {tab === "login" ? (
        <form onSubmit={handleLogin} className="stack" noValidate>
          <h1 className="auth__title">Welcome back</h1>
          <p className="auth__sub">Sign in to your family house and pick up where you left off.</p>
          <div className="field">
            <label htmlFor="login-email">Email address</label>
            <input
              id="login-email"
              className="input"
              type="email"
              value={loginForm.email}
              onChange={(event) => setLoginForm((f) => ({ ...f, email: event.target.value }))}
              autoComplete="email"
              placeholder="you@example.com"
              required
              autoFocus
            />
          </div>
          <PasswordField
            label="Password"
            value={loginForm.password}
            onChange={(value) => setLoginForm((f) => ({ ...f, password: value }))}
            autoComplete="current-password"
            placeholder="Your password"
          />
          <div className="auth__row">
            <span className="small muted">Trouble signing in?</span>
            <Link
              to={`/forgot-password${loginForm.email ? `?email=${encodeURIComponent(loginForm.email)}` : ""}`}
              className="link"
            >
              Forgot password?
            </Link>
          </div>
          <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
            {busy ? "Signing in…" : "Sign in"}
          </button>
          <p className="auth__switch">
            New to KinFolk?{" "}
            <button type="button" className="link" onClick={() => switchTab("signup")}>
              Create your free account
            </button>
          </p>
        </form>
      ) : (
        <form onSubmit={handleSignup} className="stack" noValidate>
          <h1 className="auth__title">Begin your family story</h1>
          <p className="auth__sub">
            Create a free account to explore the Atlas, follow family houses, or found one of your own.
          </p>
          <div className="field">
            <label htmlFor="signup-name">Full name</label>
            <input
              id="signup-name"
              className="input"
              value={signupForm.full_name}
              onChange={(event) => setSignupForm((f) => ({ ...f, full_name: event.target.value }))}
              autoComplete="name"
              placeholder="Ada Okonkwo"
              required
              autoFocus
            />
          </div>
          <div className="field">
            <label htmlFor="signup-email">Email address</label>
            <input
              id="signup-email"
              className="input"
              type="email"
              value={signupForm.email}
              onChange={(event) => setSignupForm((f) => ({ ...f, email: event.target.value }))}
              autoComplete="email"
              placeholder="you@example.com"
              required
            />
          </div>
          <PasswordField
            label="Password"
            value={signupForm.password}
            onChange={(value) => setSignupForm((f) => ({ ...f, password: value }))}
            autoComplete="new-password"
            placeholder="At least 8 characters"
            hint="At least 8 characters, with at least one letter and one number."
            minLength={8}
            required
          />
          <div className="field">
            <label htmlFor="signup-hometown">
              Hometown <span className="field__optional">optional</span>
            </label>
            <input
              id="signup-hometown"
              className="input"
              value={signupForm.hometown}
              onChange={(event) => setSignupForm((f) => ({ ...f, hometown: event.target.value }))}
              autoComplete="address-level2"
              placeholder="Where is home?"
            />
          </div>
          <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
            {busy ? "Creating your account…" : "Create my account"}
          </button>
          <p className="auth__switch">
            Already have an account?{" "}
            <button type="button" className="link" onClick={() => switchTab("login")}>
              Sign in
            </button>
          </p>
          <p className="auth__legal small muted">
            By creating an account you agree to keep KinFolk a kind place for every family.
          </p>
        </form>
      )}
    </AuthLayout>
  );
}
