import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ConstellationBackdrop } from "../components/Brand";
import { useToast } from "../components/Toast";
import {
  ArrowRightIcon,
  CheckIcon,
  LockIcon,
  PersonIcon,
  ShieldIcon,
  SparkIcon,
} from "../components/icons";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { generationPosition, lifespan, timeAgo } from "../lib/format";
import type { LobbyStatus, VouchActionResponse, VouchRequest } from "../lib/types";

export function LobbyPage() {
  const { user } = useAuth();
  const membershipsCount = user?.memberships?.length ?? 0;
  const isActiveMember = user?.status === "active" && membershipsCount > 0;
  const [hasPendingRequest, setHasPendingRequest] = useState(false);
  const [checkingRequest, setCheckingRequest] = useState(false);

  useEffect(() => {
    if (!user || !isActiveMember) {
      setHasPendingRequest(false);
      setCheckingRequest(false);
      return;
    }
    let active = true;
    setCheckingRequest(true);
    api<LobbyStatus>("/auth/lobby-status")
      .then((res) => {
        if (active) setHasPendingRequest(res.status === "pending_vouch");
      })
      .catch(() => {
        if (active) setHasPendingRequest(false);
      })
      .finally(() => {
        if (active) setCheckingRequest(false);
      });
    return () => {
      active = false;
    };
  }, [user, isActiveMember]);

  if (!user) return null;
  if (user.status === "pending_vouch") return <PendingRoom />;
  if (isActiveMember) {
    if (checkingRequest) {
      return (
        <div className="shell lobby">
          <div className="skeleton" style={{ height: 170, borderRadius: 18 }} />
          <div className="skeleton" style={{ height: 240, borderRadius: 18, marginTop: 18 }} />
        </div>
      );
    }
    if (hasPendingRequest) return <PendingRoom />;
    return <VouchQueue />;
  }
  return <ExplorerLobby />;
}

/* ------------------------------------------------------------------ */
/* Pending applicants: the waiting room                                */
/* ------------------------------------------------------------------ */

function PendingRoom() {
  const { user, refreshUser, logout, switchHouse } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const [status, setStatus] = useState<LobbyStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const promotedRef = useRef(false);
  const alreadyMember = (user?.memberships ?? []).length > 0;

  const check = useCallback(
    async (manual = false) => {
      if (manual) setRefreshing(true);
      try {
        const res = await api<LobbyStatus>("/auth/lobby-status");
        setError("");
        if (res.status === "active") {
          if (!promotedRef.current) {
            promotedRef.current = true;
            const previousTreeIds = new Set((user?.memberships ?? []).map((item) => item.tree_id));
            const me = await refreshUser();
            const memberships = me?.memberships ?? [];
            const joined = memberships.find((item) => !previousTreeIds.has(item.tree_id));
            if (joined) {
              switchHouse(joined.tree_slug);
              push(`Welcome to ${joined.tree_name} — the house is now part of your account.`);
              navigate("/tree", { replace: true });
              return;
            }
            if (memberships.length > 0) {
              push(alreadyMember ? "Your family houses are up to date." : "You have been vouched in — welcome home!");
              navigate("/", { replace: true });
            } else {
              push("Your account is active.");
              navigate("/welcome", { replace: true });
            }
          }
          return;
        }
        setStatus(res);
      } catch (err) {
        if (manual) setError(err instanceof Error ? err.message : "Could not refresh your status.");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [alreadyMember, navigate, push, refreshUser, switchHouse, user?.memberships]
  );

  useEffect(() => {
    check();
    const timer = window.setInterval(() => check(), 15000);
    return () => window.clearInterval(timer);
  }, [check]);

  const firstName = user?.full_name.split(" ")[0] ?? "friend";

  if (loading) {
    return (
      <div className="shell lobby">
        <div className="skeleton" style={{ height: 190, borderRadius: 20 }} />
        <div className="skeleton" style={{ height: 280, borderRadius: 18, marginTop: 18 }} />
      </div>
    );
  }

  if (status?.status === "rejected") {
    if (alreadyMember) {
      return (
        <div className="shell">
          <div className="state-card state-card--wide">
            <span className="state-card__icon"><LockIcon size={28} /></span>
            <p className="eyebrow">House request</p>
            <h1>That request wasn’t approved this time</h1>
            <p className="muted">
              The keepers of that family house chose not to approve this request. Your account and
              your other family houses are untouched.
            </p>
            <div className="state-card__actions">
              <Link to="/tree" className="btn btn--primary">Open your lineage</Link>
              <Link to="/" className="btn btn--ghost">Go to Home</Link>
            </div>
          </div>
        </div>
      );
    }
    return (
      <div className="shell">
        <div className="state-card state-card--wide">
          <span className="state-card__icon"><LockIcon size={28} /></span>
          <p className="eyebrow">Waiting room</p>
          <h1>Your request was not approved</h1>
          <p className="muted">
            The keepers of the family house reviewed your request and chose not to approve it this
            time. If you believe this was a mistake, reach out to the family member who first
            invited you.
          </p>
          <div className="state-card__actions">
            <Link to="/atlas" className="btn btn--primary">
              Explore the Atlas
            </Link>
            <button type="button" className="btn btn--ghost" onClick={() => { logout(); navigate("/"); }}>
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (status?.status === "none") {
    return (
      <div className="shell">
        <div className="state-card state-card--wide">
          <span className="state-card__icon"><ShieldIcon size={28} /></span>
          <p className="eyebrow">Waiting room</p>
          <h1>No lobby request found</h1>
          <p className="muted">{status.message}</p>
          <div className="state-card__actions">
            <Link to="/atlas" className="btn btn--primary">Explore the Atlas</Link>
            <Link to="/settings" className="btn btn--ghost">Account settings</Link>
          </div>
        </div>
      </div>
    );
  }

  const approvals = status?.approvals ?? [];
  const required = status?.approvals_required ?? 2;
  const count = status?.approvals_count ?? approvals.length;
  const node = status?.claimed_node ?? null;

  return (
    <div className="shell lobby">
      <section className="lobby-hero">
        <ConstellationBackdrop className="lobby-hero__constellation" />
        <div className="lobby-hero__copy">
          <p className="eyebrow eyebrow--light"><ShieldIcon size={14} /> Waiting room</p>
          <h1>{alreadyMember ? "Almost there" : "Almost home"}, {firstName}.</h1>
          <p className="lede">
            {alreadyMember ? (
              node ? (
                <>You asked to add this house as <b>{node.full_name}</b>. The house keeper and one
                other family member need to vouch for you — your other houses stay right where they are.</>
              ) : (
                <>Your request to add another family house is with its members. The house keeper
                and one other member must approve it.</>
              )
            ) : node ? (
              <>You asked to join the family as <b>{node.full_name}</b>. The house keeper and one
              other family member need to vouch for you before the doors open.</>
            ) : (
              <>The house keeper and one other family member need to vouch for you before the doors open.</>
            )}
          </p>
          <div className="vouch-slots" aria-label={`${count} of ${required} vouches received`}>
            {Array.from({ length: required }).map((_, index) => {
              const approval = approvals[index];
              return (
                <div className={`vouch-slot ${approval ? "vouch-slot--filled" : ""}`} key={index}>
                  <span className="vouch-slot__mark">
                    {approval ? <CheckIcon size={16} /> : index + 1}
                  </span>
                  <span>
                    {approval ? (
                      <>
                        <b>{approval.voter_name}</b>
                        <small>{approval.voter_node ?? "Family member"} · {timeAgo(approval.created_at)}</small>
                      </>
                    ) : (
                      <>
                        <b>Waiting for a vouch</b>
                        <small>{index === 0 ? "House keeper or family member" : "Another family member"}</small>
                      </>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <div className="lobby-grid">
        <section className="card lobby-card">
          <div className="lobby-card__head">
            <div>
              <p className="eyebrow">Your request</p>
              <h2>{count >= required ? "Final review in progress" : `${required - count} vouch${required - count === 1 ? "" : "es"} to go`}</h2>
            </div>
            <button
              type="button"
              className="btn btn--ghost btn--sm"
              onClick={() => check(true)}
              disabled={refreshing}
            >
              {refreshing ? "Checking…" : "Check again"}
            </button>
          </div>
          <p className="lobby-card__message">{status?.message}</p>
          {error && <p className="form-error" role="alert">{error}</p>}

          {node && (
            <div className="invite-place">
              <span className="invite-place__avatar">
                {node.photo_thumb_url ? <img src={node.photo_thumb_url} alt="" /> : <PersonIcon size={26} />}
              </span>
              <div className="invite-place__body">
                <span className="invite-place__label">The place you are claiming</span>
                <b>{node.full_name}</b>
                <span className="small muted">
                  {[lifespan(node), generationPosition(node.generation), node.spouse_name ? `Partner: ${node.spouse_name}` : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </div>
            </div>
          )}

          {status?.access_branch && (
            <div className="join-scope">
              <span className="join-scope__icon"><ShieldIcon size={16} /></span>
              <div>
                {status.access_branch.generation === 0 ? (
                  <>
                    <b>Whole-house access</b>
                    <p className="small muted">
                      You’re joining at the root, so after approval you can see the full house.
                    </p>
                  </>
                ) : (
                  <>
                    <b>{status.access_branch.full_name} branch access</b>
                    <p className="small muted">
                      After approval, your membership covers {status.access_branch.full_name} and
                      their descendants. Other branches stay private.
                    </p>
                  </>
                )}
              </div>
            </div>
          )}

          {approvals.some((item) => item.note) && (
            <div className="vouch-notes">
              {approvals.filter((item) => item.note).map((item) => (
                <blockquote key={item.id}>
                  “{item.note}”
                  <footer>— {item.voter_name}, {timeAgo(item.created_at)}</footer>
                </blockquote>
              ))}
            </div>
          )}
        </section>

        <aside className="lobby-side">
          <section className="card lobby-side__card">
            <h3>What happens next</h3>
            <ol className="lobby-steps">
              <li><b>Members see your request.</b> Every active member who can see your branch sees you in the Lobby.</li>
              <li><b>The keeper and one other member vouch for you.</b> Both approvals are required — a keeper must be one of them.</li>
              <li><b>The doors open.</b> Once the second vouch lands, this page brings you straight into {alreadyMember ? "the new house on your account" : "your family home"}.</li>
            </ol>
            <p className="small muted">This page checks for new vouches every few seconds while it is open.</p>
          </section>
          <section className="card lobby-side__card">
            <h3>While you wait</h3>
            <div className="lobby-links">
              {alreadyMember && (
                <Link to="/tree" className="lobby-link">
                  <span><b>Go to your family</b><small>Open the houses you belong to</small></span>
                  <ArrowRightIcon size={16} />
                </Link>
              )}
              <Link to="/atlas" className="lobby-link">
                <span><b>Explore families</b><small>Browse public family houses</small></span>
                <ArrowRightIcon size={16} />
              </Link>
              <Link to="/settings" className="lobby-link">
                <span><b>Check your profile</b><small>Add a hometown or a few words about you</small></span>
                <ArrowRightIcon size={16} />
              </Link>
            </div>
            <button
              type="button"
              className="btn btn--ghost btn--sm btn--block"
              onClick={() => { logout(); navigate("/"); }}
            >
              Sign out
            </button>
          </section>
        </aside>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Active members: the vouch queue                                     */
/* ------------------------------------------------------------------ */

function VouchQueue() {
  const { user, activeHouse } = useAuth();
  const activeMembership =
    (user?.memberships ?? []).find((item) => item.tree_slug === activeHouse) ??
    user?.memberships?.[0] ??
    null;
  const isHouseKeeper = activeMembership?.role === "tree_admin";
  const { push } = useToast();
  const [view, setView] = useState<"pending" | "history">("pending");
  const [items, setItems] = useState<VouchRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [confirmReject, setConfirmReject] = useState<number | null>(null);

  const load = useCallback(async (nextView: "pending" | "history") => {
    setLoading(true);
    setError("");
    try {
      const res = await api<VouchRequest[]>("/verification/requests", {
        params: { status: nextView === "pending" ? "pending" : "all", limit: 50 },
      });
      setItems(nextView === "history" ? res.filter((item) => item.status !== "pending") : res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the vouch queue.");
    } finally {
      setLoading(false);
    }
  }, [activeHouse]);

  useEffect(() => {
    load(view);
  }, [load, view]);

  async function vouch(request: VouchRequest) {
    setBusyId(request.id);
    try {
      const res = await api<VouchActionResponse>(`/verification/requests/${request.id}/vouch`, {
        method: "POST",
        body: { note: notes[request.id]?.trim() || undefined },
      });
      push(res.message);
      setNotes((prev) => ({ ...prev, [request.id]: "" }));
      if (res.request.status === "pending") {
        setItems((prev) => prev.map((item) => (item.id === request.id ? res.request : item)));
      } else {
        setItems((prev) => prev.filter((item) => item.id !== request.id));
      }
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not record your vouch.", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function decline(request: VouchRequest) {
    setBusyId(request.id);
    try {
      await api<VouchRequest>(`/verification/requests/${request.id}/reject`, { method: "POST" });
      push(`Request from ${request.claimant_name} declined.`);
      setItems((prev) => prev.filter((item) => item.id !== request.id));
      setConfirmReject(null);
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not decline the request.", "error");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="shell lobby">
      <div className="page-head page-head--split">
        <div>
          <p className="eyebrow">
            <ShieldIcon size={14} /> The lobby{activeMembership ? ` · ${activeMembership.tree_name}` : ""}
          </p>
          <h1>Vouch queue</h1>
          <p>
            Relatives waiting to come home. Every newcomer needs the house keeper’s vouch plus one
            other active family member’s vouch. Branch-scoped requests are only shown to members who
            can see that branch.
          </p>
        </div>
        <div className="lobby-rules" aria-label="How vouching works">
          <span><b>2</b> vouches needed</span>
          <span><b>1</b> must be the house keeper</span>
          <span><b>1</b> other active member</span>
        </div>
      </div>

      <div className="tabs tabs--compact" role="tablist" aria-label="Lobby requests">
        <button
          type="button"
          role="tab"
          aria-selected={view === "pending"}
          className={`tabs__tab ${view === "pending" ? "active" : ""}`}
          onClick={() => setView("pending")}
        >
          Waiting {view === "pending" && !loading ? `(${items.length})` : ""}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={view === "history"}
          className={`tabs__tab ${view === "history" ? "active" : ""}`}
          onClick={() => setView("history")}
        >
          Recently decided
        </button>
      </div>

      {loading ? (
        <div className="stack">
          <div className="skeleton" style={{ height: 170, borderRadius: 18 }} />
          <div className="skeleton" style={{ height: 170, borderRadius: 18 }} />
        </div>
      ) : error ? (
        <div className="state-card" role="alert">
          <h3>We couldn’t load the vouch queue.</h3>
          <p className="muted">{error}</p>
          <button type="button" className="btn btn--primary" onClick={() => load(view)}>Try again</button>
        </div>
      ) : items.length === 0 ? (
        <div className="state-card state-card--wide">
          <span className="state-card__icon"><SparkIcon size={28} /></span>
          <h3>{view === "pending" ? "No one is waiting at the door." : "Nothing decided yet."}</h3>
          <p className="muted">
            {view === "pending"
              ? "When a relative asks to join your family house, they will appear here for a vouch."
              : "Requests you and your family approve or decline will be listed here."}
          </p>
          {view === "pending" && (
            <Link to="/tree" className="btn btn--primary">Go to your lineage</Link>
          )}
        </div>
      ) : (
        <div className="stack">
          {items.map((request) => {
            const firstName = request.claimant_name.split(" ")[0];
            const isPending = request.status === "pending";
            const node = request.claimed_node;
            const claimantNode = request.claimant_node;
            const busy = busyId === request.id;
            return (
              <article className={`card vouch-card ${isPending ? "" : "vouch-card--decided"}`} key={request.id}>
                <div className="vouch-card__head">
                  <div className="vouch-card__person">
                    <span className="invite-place__avatar">
                      {claimantNode?.photo_thumb_url ? (
                        <img src={claimantNode.photo_thumb_url} alt="" />
                      ) : (
                        <PersonIcon size={24} />
                      )}
                    </span>
                    <div>
                      <h3>{request.claimant_name}</h3>
                      <span className="small muted">
                        {request.claimant_email} · asked {timeAgo(request.created_at)}
                      </span>
                    </div>
                  </div>
                  <div className="vouch-card__badges">
                    {isPending ? (
                      <>
                        <span className="badge badge--neutral">{request.approvals_count}/{request.approvals_required} vouches</span>
                        {request.has_keeper_vouch ? (
                          <span className="badge badge--family">Keeper vouch ✓</span>
                        ) : (
                          <span className="badge badge--pending">Keeper vouch needed</span>
                        )}
                      </>
                    ) : request.status === "approved" ? (
                      <span className="badge badge--family">Welcomed home</span>
                    ) : (
                      <span className="badge badge--danger">Declined</span>
                    )}
                  </div>
                </div>

                <p className="vouch-card__claim">
                  <span className="small muted">Claiming the place of</span>{" "}
                  <b>{node.full_name}</b>
                  <span className="small muted">
                    {" "}· {generationPosition(node.generation)}
                    {lifespan(node) ? ` · ${lifespan(node)}` : ""}
                  </span>
                </p>
                {request.access_branch && (
                  <p className="small muted vouch-card__scope">
                    {request.access_branch.generation === 0
                      ? "Joining with whole-house access."
                      : `Joining with ${request.access_branch.full_name} branch access only.`}
                  </p>
                )}

                {request.relationship_note && (
                  <blockquote className="vouch-card__note">“{request.relationship_note}”</blockquote>
                )}

                {request.approvals.length > 0 && (
                  <div className="vouch-approvals">
                    {request.approvals.map((approval) => (
                      <span className="vouch-approval" key={approval.id} title={approval.note ?? undefined}>
                        <CheckIcon size={13} /> {approval.voter_name}
                        {approval.voter_node ? ` · ${approval.voter_node}` : ""}
                      </span>
                    ))}
                  </div>
                )}

                {isPending && (
                  <div className="vouch-card__actions">
                    {request.can_vouch ? (
                      <>
                        <input
                          className="input"
                          value={notes[request.id] ?? ""}
                          onChange={(event) =>
                            setNotes((prev) => ({ ...prev, [request.id]: event.target.value }))
                          }
                          placeholder={`Optional note — how do you know ${firstName}?`}
                          maxLength={600}
                          aria-label={`Note for ${request.claimant_name}`}
                        />
                        <button
                          type="button"
                          className="btn btn--primary"
                          onClick={() => vouch(request)}
                          disabled={busy}
                        >
                          {busy ? "Recording…" : `Vouch for ${firstName}`}
                        </button>
                      </>
                    ) : request.viewer_has_vouched ? (
                      <span className="vouch-done"><CheckIcon size={16} /> You have vouched for {firstName}.</span>
                    ) : (
                      <span className="small muted">You can’t vouch for this request.</span>
                    )}
                    {isHouseKeeper && (
                      <div className="vouch-card__decline">
                        {confirmReject === request.id ? (
                          <>
                            <span className="small">Decline this request?</span>
                            <button type="button" className="btn btn--danger btn--sm" onClick={() => decline(request)} disabled={busy}>
                              Yes, decline
                            </button>
                            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setConfirmReject(null)} disabled={busy}>
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button type="button" className="link link--danger small" onClick={() => setConfirmReject(request.id)}>
                            Decline request
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {!isPending && request.decided_at && (
                  <p className="small muted vouch-card__decided">
                    {request.status === "approved" ? "Welcomed" : "Declined"} {timeAgo(request.decided_at)} ago
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Active explorers: no house yet                                      */
/* ------------------------------------------------------------------ */

function ExplorerLobby() {
  return (
    <div className="shell">
      <div className="state-card state-card--wide">
        <span className="state-card__icon"><SparkIcon size={28} /></span>
        <p className="eyebrow">The lobby</p>
        <h1>You’re not attached to a family house yet</h1>
        <p className="muted">
          As an explorer you can follow family houses in the Heritage Atlas and enjoy their public
          posts. When you find your family — or feel ready to begin your own — the lobby is where
          relatives are welcomed in.
        </p>
        <div className="state-card__actions">
          <Link to="/atlas" className="btn btn--primary">Explore the Atlas</Link>
          <Link to="/" className="btn btn--ghost">Go to Home</Link>
        </div>
      </div>
    </div>
  );
}
