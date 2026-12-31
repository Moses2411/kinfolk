import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, setToken } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { PublicInvite, TokenResponse } from "../lib/types";

export function AuthPage() {
  const { login, signup, setUser } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const inviteToken = params.get("invite");

  const [tab, setTab] = useState<"login" | "signup">("login");
  const [form, setForm] = useState({ full_name: "", email: "", password: "", hometown: "", bio: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [invite, setInvite] = useState<PublicInvite | null>(null);
  const [inviteError, setInviteError] = useState("");
  const [claim, setClaim] = useState({ full_name: "", email: "", password: "", answer: "" });

  useEffect(() => {
    if (!inviteToken) return;
    api<PublicInvite>(`/public/invites/${inviteToken}`)
      .then(setInvite)
      .catch((err) => setInviteError(err instanceof Error ? err.message : "This invitation is not valid."));
  }, [inviteToken]);

  function update(key: keyof typeof form, value: string) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  async function handleLogin(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await login(form.email, form.password);
      navigate("/");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function handleSignup(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await signup({
        full_name: form.full_name,
        email: form.email,
        password: form.password,
        hometown: form.hometown || undefined,
        bio: form.bio || undefined,
      });
      navigate("/welcome");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create the account.");
    } finally {
      setBusy(false);
    }
  }

  async function handleClaim(e: FormEvent) {
    e.preventDefault();
    if (!inviteToken) return;
    setBusy(true);
    setInviteError("");
    try {
      const res = await api<TokenResponse>("/auth/claim", {
        method: "POST",
        body: {
          token: inviteToken,
          full_name: claim.full_name,
          email: claim.email,
          password: claim.password,
          kinship_answer: invite?.requires_answer ? claim.answer : undefined,
        },
      });
      setToken(res.access_token);
      setUser(res.user);
      navigate("/");
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : "Could not claim the invitation.");
    } finally {
      setBusy(false);
    }
  }

  // Invite claim view ------------------------------------------------------
  if (inviteToken) {
    return (
      <div className="auth">
        <div className="auth__brand">
          <div>
            <div className="brand" style={{ color: "#f6efe4", marginBottom: 40 }}>
              <span className="brand__mark">K</span>
              <span className="brand__name" style={{ color: "#fff" }}>
                Kin<span style={{ color: "#c9a363" }}>Folk</span>
              </span>
            </div>
            <h1>A place is being kept for you.</h1>
            <p className="lede" style={{ marginTop: 16 }}>
              Someone in the family has prepared a spot on the tree and written how you belong.
            </p>
          </div>
          <div className="marks">
            <span className="mark-chip">Private by default</span>
            <span className="mark-chip">Two-person vouch</span>
            <span className="mark-chip">Your family's own record</span>
          </div>
        </div>
        <div className="auth__panel">
          <div className="auth__card">
            {inviteError && <p className="form-error" style={{ marginBottom: 14 }}>{inviteError}</p>}
            {!invite && !inviteError && <p className="muted">Reading your invitation…</p>}
            {invite && (
              <>
                <div className="panel" style={{ marginBottom: 20 }}>
                  <p className="small muted">Prepared for you by {invite.prepared_by_name ?? "the family"}</p>
                  <h2 style={{ fontSize: 22, margin: "8px 0" }}>
                    {invite.family_node.full_name}
                    {invite.parent_name ? ` · ${invite.parent_name}` : ""}
                  </h2>
                  {invite.invited_relationship && (
                    <p className="drawer__relation">{invite.invited_relationship}</p>
                  )}
                  {invite.invitation_story && <p className="drawer__story">{invite.invitation_story}</p>}
                </div>
                <form onSubmit={handleClaim}>
                  <div className="field">
                    <label>Your name</label>
                    <input
                      className="input"
                      value={claim.full_name}
                      onChange={(e) => setClaim((c) => ({ ...c, full_name: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Email</label>
                    <input
                      className="input"
                      type="email"
                      value={claim.email}
                      onChange={(e) => setClaim((c) => ({ ...c, email: e.target.value }))}
                      required
                    />
                  </div>
                  <div className="field">
                    <label>Password</label>
                    <input
                      className="input"
                      type="password"
                      value={claim.password}
                      onChange={(e) => setClaim((c) => ({ ...c, password: e.target.value }))}
                      required
                    />
                  </div>
                  {invite.requires_answer && (
                    <div className="field">
                      <label>{invite.challenge_question}</label>
                      <input
                        className="input"
                        value={claim.answer}
                        onChange={(e) => setClaim((c) => ({ ...c, answer: e.target.value }))}
                        required
                      />
                    </div>
                  )}
                  <button className="btn btn--primary btn--block" type="submit" disabled={busy}>
                    {busy ? "Joining…" : "Claim my place"}
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="auth">
      <div className="auth__brand">
        <div>
          <div className="brand" style={{ color: "#f6efe4", marginBottom: 48 }}>
            <span className="brand__mark">K</span>
            <span className="brand__name" style={{ color: "#fff" }}>
              Kin<span style={{ color: "#c9a363" }}>Folk</span>
            </span>
          </div>
          <h1>Every name deserves a keeper.</h1>
          <p className="lede" style={{ marginTop: 18 }}>
            KinFolk is a private heritage tree and a public atlas of families — a place to keep the
            names, faces and stories that make a family yours.
          </p>
        </div>
        <div className="marks">
          <span className="mark-chip">3D lineage constellation</span>
          <span className="mark-chip">Photo-first stories</span>
          <span className="mark-chip">The Heritage Atlas</span>
        </div>
      </div>

      <div className="auth__panel">
        <div className="auth__card">
          <h2>Welcome home</h2>
          <p className="sub">Sign in or create a free explorer account.</p>

          <div className="auth__tabs">
            <button className={tab === "login" ? "active" : ""} onClick={() => setTab("login")}>
              Sign in
            </button>
            <button className={tab === "signup" ? "active" : ""} onClick={() => setTab("signup")}>
              Create account
            </button>
          </div>

          {error && <p className="form-error" style={{ marginBottom: 12 }}>{error}</p>}

          {tab === "login" ? (
            <form onSubmit={handleLogin}>
              <div className="field">
                <label>Email</label>
                <input
                  className="input"
                  type="email"
                  value={form.email}
                  onChange={(e) => update("email", e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Password</label>
                <input
                  className="input"
                  type="password"
                  value={form.password}
                  onChange={(e) => update("password", e.target.value)}
                  required
                />
              </div>
              <button className="btn btn--primary btn--block" type="submit" disabled={busy}>
                {busy ? "Signing in…" : "Sign in"}
              </button>
            </form>
          ) : (
            <form onSubmit={handleSignup}>
              <div className="field">
                <label>Your name</label>
                <input
                  className="input"
                  value={form.full_name}
                  onChange={(e) => update("full_name", e.target.value)}
                  required
                  minLength={2}
                />
              </div>
              <div className="field">
                <label>Email</label>
                <input
                  className="input"
                  type="email"
                  value={form.email}
                  onChange={(e) => update("email", e.target.value)}
                  required
                />
              </div>
              <div className="field">
                <label>Password</label>
                <input
                  className="input"
                  type="password"
                  value={form.password}
                  onChange={(e) => update("password", e.target.value)}
                  required
                  minLength={8}
                  placeholder="At least 8 characters, a letter and a number"
                />
              </div>
              <div className="field">
                <label>Hometown (optional)</label>
                <input
                  className="input"
                  value={form.hometown}
                  onChange={(e) => update("hometown", e.target.value)}
                />
              </div>
              <button className="btn btn--primary btn--block" type="submit" disabled={busy}>
                {busy ? "Creating…" : "Create account"}
              </button>
            </form>
          )}

          <p className="auth__foot">
            Just looking?{" "}
            <a href="/atlas" onClick={(e) => { e.preventDefault(); navigate("/atlas"); }}>
              Explore the Heritage Atlas
            </a>
            .
          </p>
        </div>
      </div>
    </div>
  );
}
