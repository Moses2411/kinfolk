import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AuthLayout } from "../components/AuthLayout";
import { Wordmark } from "../components/Brand";
import { PasswordField } from "../components/PasswordField";
import { useToast } from "../components/Toast";
import { PersonIcon, ShieldIcon, SparkIcon } from "../components/icons";
import { ApiError, api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { lifespan } from "../lib/format";
import type { PublicInvite, TokenResponse } from "../lib/types";

export function ClaimInvitePage() {
  const { token = "" } = useParams();
  const { user, ready, applyToken, logout, switchHouse } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const signedIn = ready && Boolean(user);
  const membershipsCount = user?.memberships?.length ?? 0;
  const returnTo = `/invite/${token}`;

  const [invite, setInvite] = useState<PublicInvite | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState({ full_name: "", email: "", password: "", answer: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [needsSignIn, setNeedsSignIn] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    api<PublicInvite>(`/public/invites/${encodeURIComponent(token)}`)
      .then((res) => {
        if (!active) return;
        setInvite(res);
        setForm((f) => ({ ...f, full_name: f.full_name || res.family_node.full_name }));
      })
      .catch((err) => {
        if (active) setLoadError(err instanceof Error ? err.message : "This invitation is not valid.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!invite) return;
    setBusy(true);
    setError("");
    setNeedsSignIn(false);
    try {
      const payload: Record<string, unknown> = { token };
      if (invite.requires_answer || form.answer.trim()) payload.kinship_answer = form.answer.trim();
      if (!signedIn) {
        payload.full_name = form.full_name.trim();
        payload.email = form.email.trim();
        payload.password = form.password;
      }
      const previousTreeIds = new Set((user?.memberships ?? []).map((item) => item.tree_id));
      const res = await api<TokenResponse>("/auth/claim", {
        method: "POST",
        body: payload,
      });
      applyToken(res);
      const memberships = res.user.memberships ?? [];
      const joined =
        memberships.find((item) => !previousTreeIds.has(item.tree_id)) ??
        memberships[memberships.length - 1] ??
        null;
      if (joined) {
        switchHouse(joined.tree_slug);
        push(
          previousTreeIds.size > 0
            ? `${joined.tree_name} is now part of your family houses.`
            : `Welcome home, ${res.user.full_name.split(" ")[0]}.`
        );
      } else {
        push(`Welcome home, ${res.user.full_name.split(" ")[0]}.`);
      }
      navigate(joined ? "/tree" : "/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) setNeedsSignIn(true);
      setError(err instanceof Error ? err.message : "We could not claim this invitation. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="auth-state">
        <Wordmark className="auth-state__brand" />
        <p className="muted">Opening your invitation…</p>
      </div>
    );
  }

  if (!ready) {
    return (
      <div className="auth-state">
        <Wordmark className="auth-state__brand" />
        <p className="muted">Checking your session…</p>
      </div>
    );
  }

  if (loadError || !invite || !invite.valid) {
    return (
      <div className="auth-state">
        <Wordmark className="auth-state__brand" />
        <p className="eyebrow">Invitation</p>
        <h1>This invitation can’t be opened.</h1>
        <p className="muted" role="alert">
          {loadError || "This invitation is no longer valid."}
        </p>
        <p className="small muted">
          Invitations are single-use and expire after a set time. Ask the family member who invited
          you to prepare a fresh place for you — or explore the Atlas in the meantime.
        </p>
        <div className="auth-state__actions">
          <Link to="/atlas" className="btn btn--primary">
            Explore the Atlas
          </Link>
          <Link to="/" className="btn btn--ghost">
            Back to KinFolk
          </Link>
        </div>
      </div>
    );
  }

  const node = invite.family_node;
  const life = lifespan(node);
  const expires = new Date(
    /(?:Z|[+-]\d{2}:?\d{2})$/.test(invite.expires_at) ? invite.expires_at : `${invite.expires_at}Z`
  ).toLocaleString(undefined, { month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });

  return (
    <AuthLayout
      asideTitle="A place has been kept for you."
      asideLede={`Someone in ${invite.tree_name} prepared a spot on the family tree with you in mind. Claim it to step inside the house, see the whole lineage, and add your part of the story.`}
      marks={[invite.tree_name, "Single-use invitation", `Valid until ${expires}`]}
    >
      <form onSubmit={submit} className="stack">
        <p className="eyebrow">Invitation to {invite.tree_name}</p>
        <h1 className="auth__title">
          {signedIn && membershipsCount > 0 ? "Add this house to your account" : "Claim your place"}
        </h1>
        {signedIn && user && (
          <p className="auth__sub">
            You’re signed in as <b>{user.email}</b>.{" "}
            {membershipsCount > 0
              ? "Accepting this invitation adds the house to your account — no new account needed."
              : "Accept this invitation to step into your family house."}
          </p>
        )}

        <div className="invite-place">
          <span className="invite-place__avatar">
            {node.photo_thumb_url ? (
              <img src={node.photo_thumb_url} alt="" />
            ) : (
              <PersonIcon size={26} />
            )}
          </span>
          <div className="invite-place__body">
            <span className="invite-place__label">Your place on the tree</span>
            <b>{node.full_name}</b>
            <span className="small muted">
              {[life, invite.invited_relationship, invite.parent_name ? `child of ${invite.parent_name}` : null]
                .filter(Boolean)
                .join(" · ") || "A place in the family lineage"}
            </span>
            {node.spouse_name && <span className="small muted">Partner: {node.spouse_name}</span>}
          </div>
        </div>

        {(invite.invitation_story || invite.prepared_by_name) && (
          <blockquote className="invite-note">
            {invite.invitation_story && <p>“{invite.invitation_story}”</p>}
            {invite.prepared_by_name && <footer>— prepared by {invite.prepared_by_name}</footer>}
          </blockquote>
        )}

        {error && (
          <div className="form-error" role="alert">
            {error}
            {needsSignIn && (
              <>
                {" "}
                <Link to={`/auth?next=${encodeURIComponent(returnTo)}`} className="link">
                  Sign in and return to this invitation
                </Link>
              </>
            )}
          </div>
        )}

        {!signedIn && (
          <>
            <div className="field">
              <label htmlFor="claim-name">Your full name</label>
              <input
                id="claim-name"
                className="input"
                value={form.full_name}
                onChange={(event) => setForm((f) => ({ ...f, full_name: event.target.value }))}
                autoComplete="name"
                required
                data-autofocus
              />
            </div>
            <div className="field">
              <label htmlFor="claim-email">Email address</label>
              <input
                id="claim-email"
                className="input"
                type="email"
                value={form.email}
                onChange={(event) => setForm((f) => ({ ...f, email: event.target.value }))}
                autoComplete="email"
                placeholder="you@example.com"
                required
              />
            </div>
            <PasswordField
              label="Create a password"
              value={form.password}
              onChange={(value) => setForm((f) => ({ ...f, password: value }))}
              autoComplete="new-password"
              placeholder="At least 8 characters"
              hint="At least 8 characters, with at least one letter and one number."
              minLength={8}
              required
            />
          </>
        )}

        {invite.requires_answer && invite.challenge_question && (
          <div className="field">
            <label htmlFor="claim-answer">
              <ShieldIcon size={14} /> {invite.challenge_question}
            </label>
            <input
              id="claim-answer"
              className="input"
              value={form.answer}
              onChange={(event) => setForm((f) => ({ ...f, answer: event.target.value }))}
              placeholder="Your answer"
              required
              data-autofocus={signedIn ? true : undefined}
            />
            <span className="field__hint">
              A small check that you belong to this branch of the family.
            </span>
          </div>
        )}
        <button type="submit" className="btn btn--primary btn--block" disabled={busy}>
          {busy
            ? signedIn && membershipsCount > 0
              ? "Adding this house…"
              : "Claiming your place…"
            : signedIn && membershipsCount > 0
              ? `Add ${invite.tree_name} to my houses`
              : "Claim my place"}
        </button>
        {signedIn ? (
          <p className="auth__switch">
            Not you?{" "}
            <button
              type="button"
              className="link"
              onClick={() => {
                logout();
                setError("");
                setNeedsSignIn(false);
              }}
            >
              Sign out and claim for someone else
            </button>
          </p>
        ) : (
          <p className="auth__switch">
            Already have an account?{" "}
            <Link to={`/auth?next=${encodeURIComponent(returnTo)}`} className="link">
              Sign in to add this house to your account
            </Link>
          </p>
        )}
        <p className="auth__legal small muted">
          <SparkIcon size={13} /> One account can belong to several family houses. You choose what,
          if anything, is shared with the Atlas.
        </p>
      </form>
    </AuthLayout>
  );
}
