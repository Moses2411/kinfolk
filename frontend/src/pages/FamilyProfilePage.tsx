import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ConstellationBackdrop } from "../components/Brand";
import { Modal } from "../components/Modal";
import { PostCard } from "../components/PostCard";
import { PublicLineage } from "../components/PublicLineage";
import { useToast } from "../components/Toast";
import { ArrowRightIcon, HeartIcon, LockIcon, ShieldIcon, SparkIcon } from "../components/icons";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { generationPosition, lifespan } from "../lib/format";
import type {
  FamilyProfile,
  HomePostRead,
  LobbyJoinResponse,
  PublicTreePayload,
} from "../lib/types";

export function FamilyProfilePage() {
  const { slug = "" } = useParams();
  const { user, applyToken, switchHouse } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [profile, setProfile] = useState<FamilyProfile | null>(null);
  const [tree, setTree] = useState<PublicTreePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [followingBusy, setFollowingBusy] = useState(false);

  // Deep links from a post menu: /families/{slug}?story={id}
  const storyParam = searchParams.get("story");
  const linkedStoryId = storyParam && /^\d+$/.test(storyParam) ? Number(storyParam) : null;
  const hasLinkedStory =
    !!linkedStoryId && !!profile?.stories.some((story) => story.id === linkedStoryId);
  const [flashStory, setFlashStory] = useState<number | null>(null);
  const flashedStoryRef = useRef<number | null>(null);

  const [joining, setJoining] = useState(false);
  const [joinNodeId, setJoinNodeId] = useState("");
  const [joinNote, setJoinNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [joinError, setJoinError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setJoining(false);
    try {
      const [profileRes, treeRes] = await Promise.all([
        api<FamilyProfile>(`/discover/families/${slug}`),
        api<PublicTreePayload>(`/discover/families/${slug}/tree`).catch(() => null),
      ]);
      setProfile(profileRes);
      setTree(treeRes);
    } catch (err) {
      setProfile(null);
      setTree(null);
      setError(err instanceof Error ? err.message : "This house is not in the Atlas.");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    load();
  }, [load]);

  // When arriving from a copied post link, bring that post into view and
  // briefly highlight it.
  useEffect(() => {
    if (!linkedStoryId || loading || !hasLinkedStory) return;
    if (flashedStoryRef.current === linkedStoryId) return;
    flashedStoryRef.current = linkedStoryId;
    setFlashStory(linkedStoryId);
    const frame = window.requestAnimationFrame(() => {
      document
        .getElementById(`story-${linkedStoryId}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    const timer = window.setTimeout(() => setFlashStory(null), 5000);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [linkedStoryId, loading, hasLinkedStory]);

  const openPlaces = useMemo(() => {
    if (!tree) return [];
    return tree.nodes
      .filter((node) => !node.claimed)
      .sort((a, b) => a.generation - b.generation || a.birth_order - b.birth_order);
  }, [tree]);

  const nextPath = `/families/${slug}`;

  async function toggleFollow() {
    if (!profile || followingBusy) return;
    if (!user) {
      navigate(`/auth?next=${encodeURIComponent(nextPath)}`);
      return;
    }
    if (user.status === "pending_vouch") {
      push("You can follow houses once your family vouches for you.");
      navigate("/lobby");
      return;
    }
    if (user.status !== "active") return;
    setFollowingBusy(true);
    try {
      const res = await api<{ following: boolean; followers: number }>(
        `/discover/families/${slug}/follow`,
        { method: "POST" }
      );
      setProfile({
        ...profile,
        viewer_following: res.following,
        family: {
          ...profile.family,
          followers: res.followers,
          is_following: res.following,
          viewer_is_member: profile.family.viewer_is_member,
        },
      });
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not update follow.", "error");
    } finally {
      setFollowingBusy(false);
    }
  }

  /** Keep the header Follow button and every post menu in sync after a menu toggle. */
  function applyFollowState(following: boolean) {
    setProfile((prev) => {
      if (!prev || prev.viewer_following === following) return prev;
      return {
        ...prev,
        viewer_following: following,
        family: {
          ...prev.family,
          is_following: following,
          followers: Math.max(0, prev.family.followers + (following ? 1 : -1)),
          viewer_is_member: prev.family.viewer_is_member,
        },
      };
    });
  }

  function removePublicStory(id: number) {
    setProfile((prev) => {
      if (!prev || !prev.stories.some((story) => story.id === id)) return prev;
      return {
        ...prev,
        stories: prev.stories.filter((story) => story.id !== id),
        family: { ...prev.family, stories: Math.max(0, prev.family.stories - 1) },
      };
    });
  }

  function handleStoryUpdated(updated: HomePostRead) {
    if (updated.visibility !== "public") {
      removePublicStory(updated.id);
      return;
    }
    setProfile((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        stories: prev.stories.map((story) =>
          story.id === updated.id
            ? { ...story, title: updated.title, body: updated.body, category: updated.category }
            : story
        ),
      };
    });
  }

  function openJoin() {
    setJoinError("");
    setJoinNodeId("");
    setJoinNote("");
    setJoining(true);
  }

  async function requestJoin(event: FormEvent) {
    event.preventDefault();
    if (!profile) return;
    if (!joinNodeId) {
      setJoinError("Please choose the place on the tree that belongs to you.");
      return;
    }
    if (joinNote.trim().length < 4) {
      setJoinError("Tell the family a little about how you belong to this house.");
      return;
    }
    setSubmitting(true);
    setJoinError("");
    try {
      const res = await api<LobbyJoinResponse>("/auth/lobby-attach", {
        method: "POST",
        body: { claimed_node_id: Number(joinNodeId), relationship_note: joinNote.trim() },
      });
      applyToken(res);
      push("Your request is with the family. Two members will vouch for you.");
      setJoining(false);
      navigate("/lobby");
    } catch (err) {
      setJoinError(err instanceof Error ? err.message : "Could not send the request.");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="shell">
        <div className="skeleton" style={{ height: 280, borderRadius: 22, marginBottom: 20 }} />
        <div className="profile-grid">
          <div className="skeleton" style={{ height: 320, borderRadius: 18 }} />
          <div className="skeleton" style={{ height: 220, borderRadius: 18 }} />
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="shell">
        <div className="state-card state-card--wide state-card--error" role="alert">
          <span className="state-card__icon"><LockIcon size={28} /></span>
          <p className="eyebrow">Heritage Atlas</p>
          <h1>We couldn’t open that family house</h1>
          <p className="muted">{error || "This house may be private, or its path has changed."}</p>
          <div className="state-card__actions">
            <Link to="/atlas" className="btn btn--primary">Explore the Atlas</Link>
            <button type="button" className="btn btn--ghost" onClick={load}>Try again</button>
          </div>
        </div>
      </div>
    );
  }

  const { family } = profile;
  const isGuest = !user;
  const isPending = user?.status === "pending_vouch";
  const viewerMembership =
    user?.memberships?.find((membership) => membership.tree_id === family.id) ?? null;
  const requestPending = profile.viewer_request_pending;

  return (
    <div className="shell house-page">
      <section className={`house-hero cover-${family.cover_theme}`}>
        <ConstellationBackdrop className="house-hero__constellation" />
        <div className="house-hero__inner">
          <div className="house-hero__crest">
            {family.photo_thumb_url ? (
              <img src={family.photo_thumb_url} alt={`${family.name} crest`} />
            ) : (
              <span>
                {family.name
                  .replace(/^The /i, "")
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((word) => word[0])
                  .join("")
                  .toUpperCase()}
              </span>
            )}
          </div>
          <div className="house-hero__copy">
            <p className="eyebrow eyebrow--light">
              Family house · Legacy rank #{family.legacy_rank}
              {family.is_featured ? " · Featured" : ""}
            </p>
            <h1>{family.name}</h1>
            {family.motto && <p className="house-hero__motto">“{family.motto}”</p>}
            <div className="house-hero__meta">
              {family.hometown && <span>{family.hometown}</span>}
              {family.founded_year && <span>est. {family.founded_year}</span>}
              <span>{family.generations} generations</span>
              <span>{family.lives} lives</span>
              <span>{family.branches} branches</span>
              <span>{family.followers} followers</span>
            </div>
          </div>
        </div>
      </section>

      <div className="house-actions">
        <div className="house-actions__left">
          <button
            type="button"
            className={`btn ${profile.viewer_following ? "btn--subtle" : "btn--primary"}`}
            onClick={toggleFollow}
            disabled={followingBusy}
            aria-pressed={profile.viewer_following}
          >
            <HeartIcon size={17} filled={profile.viewer_following} />
            {profile.viewer_following ? "Following" : isGuest ? "Sign in to follow" : "Follow this house"}
          </button>
          {profile.viewer_can_join && !requestPending && (
            <button type="button" className="btn btn--ghost" onClick={openJoin}>
              <ShieldIcon size={17} /> Request to join
            </button>
          )}
          {requestPending && !profile.viewer_is_member && (
            <Link to="/lobby" className="btn btn--ghost">
              <ShieldIcon size={17} /> Request in review
            </Link>
          )}
          {isGuest && (
            <Link
              to={`/auth?next=${encodeURIComponent(nextPath)}`}
              className="btn btn--ghost"
            >
              Sign in to request a place
            </Link>
          )}
          {profile.viewer_is_member && (
            <>
              <span className="badge badge--family">
                You belong to this house{viewerMembership?.role === "tree_admin" ? " · Keeper" : ""}
              </span>
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => {
                  switchHouse(family.slug);
                  navigate("/tree");
                }}
              >
                Open your lineage <ArrowRightIcon size={15} />
              </button>
            </>
          )}
        </div>
        <button
          type="button"
          className="btn btn--ghost btn--sm"
          onClick={() => {
            navigator.clipboard
              ?.writeText(`${window.location.origin}/families/${family.slug}`)
              .then(
                () => push("Link to this house copied."),
                () => push("Could not copy the link.", "error")
              );
          }}
        >
          Share this house
        </button>
      </div>

      <div className="profile-grid">
        <div className="profile-stories">
          {profile.origin_story && (
            <section className="card origin-card">
              <p className="eyebrow"><SparkIcon size={14} /> The origin story</p>
              <p className="origin-card__text">{profile.origin_story}</p>
            </section>
          )}

          {tree && (
            <section className="card lineage-card">
              <div className="section-head">
                <div>
                  <p className="eyebrow">The public lineage</p>
                  <h2>A house across {tree.stats.generations} {tree.stats.generations === 1 ? "generation" : "generations"}</h2>
                </div>
                <span className="small muted">Shared by the family</span>
              </div>
              <PublicLineage tree={tree} />
            </section>
          )}

          <section className="house-stories">
            <div className="section-head">
              <div>
                <p className="eyebrow">Public posts</p>
                <h2>From the {family.name.replace(/^The /i, "")} archive</h2>
              </div>
              <span className="badge badge--neutral">{profile.stories.length} {profile.stories.length === 1 ? "post" : "posts"}</span>
            </div>
            <p className="small muted" style={{ marginTop: -4 }}>
              Permanent posts shared with the Atlas. 24-hour stories stay inside the house for
              members only.
            </p>

            {profile.stories.length === 0 ? (
              <div className="state-card">
                <span className="state-card__icon"><SparkIcon size={24} /></span>
                <h3>No public posts yet</h3>
                <p className="muted">
                  This house keeps its posts private for now. Follow it and you’ll see them here
                  when the family chooses to share.
                </p>
              </div>
            ) : (
              <div className="stack">
                {profile.stories.map((story) => {
                  const post: HomePostRead = {
                    id: story.id,
                    title: story.title,
                    body: story.body,
                    category: story.category,
                    visibility: "public",
                    author_id: story.author_id ?? 0,
                    author_name: story.author_name,
                    author_role: "member",
                    author_photo_url: story.author_photo_url,
                    branch_name: story.branch_name,
                    media: story.media,
                    created_at: story.created_at,
                    reactions: story.reactions,
                    comments_count: story.comments_count,
                    viewer_reacted: story.viewer_reacted,
                    tree_id: family.id,
                    tree_name: family.name,
                    tree_slug: family.slug,
                    tree_visibility: "public",
                    cover_theme: family.cover_theme,
                    source: "discover",
                    is_mine: false,
                    can_delete: false,
                    viewer_follows: profile.viewer_following,
                  };
                  const canManageStory =
                    !!user &&
                    user.status === "active" &&
                    profile.viewer_is_member &&
                    (viewerMembership?.role === "tree_admin" || story.author_id === user.id);
                  return (
                    <PostCard
                      key={story.id}
                      post={post}
                      initialComments={story.comments}
                      canManage={canManageStory}
                      viewerInHouse={profile.viewer_is_member}
                      viewerFollows={profile.viewer_following}
                      onFollowChange={applyFollowState}
                      onUpdated={handleStoryUpdated}
                      onDeleted={() => removePublicStory(story.id)}
                      highlighted={flashStory === story.id}
                    />
                  );
                })}
              </div>
            )}
          </section>
        </div>

        <aside className="profile-side">
          {!profile.viewer_is_member && (
            <section className="card join-card">
              <p className="eyebrow"><ShieldIcon size={14} /> Part of this family?</p>
              <h3>Come home to your place on the tree.</h3>
              {isGuest && (
                <>
                  <p className="small muted">
                    Create a free account or sign in to follow {family.name} and request an open
                    place on the lineage. Two members of the house will vouch for you.
                  </p>
                  <Link
                    to={`/auth?next=${encodeURIComponent(nextPath)}`}
                    className="btn btn--primary btn--block"
                  >
                    Sign in to request a place
                  </Link>
                  <Link to="/auth?mode=signup" className="btn btn--ghost btn--block">
                    Create a free account
                  </Link>
                </>
              )}
              {isPending && (
                <>
                  <p className="small muted">
                    Your account is in the waiting room. Once your family vouches for you, you’ll be
                    able to join this house.
                  </p>
                  <Link to="/lobby" className="btn btn--primary btn--block">
                    Go to the waiting room
                  </Link>
                </>
              )}
              {user?.status === "active" && !profile.viewer_is_member && requestPending && (
                <>
                  <p className="small muted">
                    Your request to join {family.name} is with the family. Two members need to
                    vouch for you — your other houses stay exactly as they are while you wait.
                  </p>
                  <Link to="/lobby" className="btn btn--primary btn--block">
                    Check your request in the lobby
                  </Link>
                </>
              )}
              {user?.status === "active" && !profile.viewer_is_member && !requestPending && (
                <>
                  <p className="small muted">
                    {profile.viewer_can_join
                      ? `${profile.unclaimed_lives} ${profile.unclaimed_lives === 1 ? "place is" : "places are"} still waiting on this tree. Request yours and two members of the house will vouch for you.`
                      : "This house hasn’t opened any places for new relatives right now. Follow it to see future posts."}
                  </p>
                  {profile.viewer_can_join && openPlaces.length > 0 && (
                    <button type="button" className="btn btn--primary btn--block" onClick={openJoin}>
                      Request to join {family.name}
                    </button>
                  )}
                </>
              )}
              {user?.status === "rejected" && (
                <p className="small muted">
                  Your earlier request to join a house wasn’t approved. Follow this house to stay
                  close to its public posts.
                </p>
              )}
              <p className="small muted join-card__note">
                <LockIcon size={13} /> Private posts, 24-hour stories and full family details stay
                inside the house.
              </p>
            </section>
          )}

          {profile.generation_breakdown.length > 0 && (
            <section className="card side-section">
              <h3>Generations</h3>
              <div className="gen-list">
                {profile.generation_breakdown.map((gen) => (
                  <div className="stat-row" key={gen.generation}>
                    <span>{gen.label}</span>
                    <b>{gen.count} {gen.count === 1 ? "life" : "lives"}</b>
                  </div>
                ))}
              </div>
            </section>
          )}

          {profile.branches.length > 0 && (
            <section className="card side-section">
              <h3>Branches</h3>
              <div className="gen-list">
                {profile.branches.map((branch) => (
                  <div className="stat-row" key={branch.id}>
                    <span>
                      {branch.name}
                      {branch.spouse_name ? ` & ${branch.spouse_name}` : ""}
                    </span>
                    <b>{branch.children_count}</b>
                  </div>
                ))}
              </div>
            </section>
          )}
        </aside>
      </div>

      {joining && (
        <Modal onClose={() => setJoining(false)} labelledBy="join-title">
          <div className="modal__head">
            <div>
              <p className="eyebrow"><ShieldIcon size={14} /> Two-member vouch</p>
              <h2 id="join-title">Request to join {family.name}</h2>
            </div>
            <button type="button" className="icon-btn" onClick={() => setJoining(false)} aria-label="Close">
              ×
            </button>
          </div>
          <p className="muted small" style={{ marginBottom: 16 }}>
            Choose the place on the tree that belongs to you, and tell the family how you belong.
            Two members — at least one a keeper or relative on your branch — will vouch for you.
            {((user?.memberships ?? []).length > 0) &&
              " This adds the house to your account without changing your other houses."}
          </p>
          <form onSubmit={requestJoin} className="stack">
            {tree ? (
              <div className="field">
                <label htmlFor="join-node">Which place on the tree is yours?</label>
                <select
                  id="join-node"
                  className="select"
                  value={joinNodeId}
                  onChange={(event) => setJoinNodeId(event.target.value)}
                  required
                  data-autofocus
                >
                  <option value="">Choose an open place…</option>
                  {openPlaces.map((node) => (
                    <option key={node.id} value={node.id}>
                      {node.full_name}
                      {node.spouse_name ? ` & ${node.spouse_name}` : ""} — {generationPosition(node.generation)}
                      {lifespan(node) ? ` (${lifespan(node)})` : ""}
                    </option>
                  ))}
                </select>
                <span className="field__hint">
                  {openPlaces.length === 0
                    ? "Every place on this tree is already claimed. Ask a keeper to add you as a new person."
                    : `${openPlaces.length} open ${openPlaces.length === 1 ? "place" : "places"} on this tree.`}
                </span>
              </div>
            ) : (
              <div className="form-error">
                This house hasn’t shared its public lineage yet, so there are no places to choose
                from. Ask a keeper to invite you directly.
              </div>
            )}
            <div className="field">
              <label htmlFor="join-note">How do you belong to this family?</label>
              <textarea
                id="join-note"
                className="textarea"
                value={joinNote}
                onChange={(event) => setJoinNote(event.target.value)}
                placeholder="e.g. I’m the daughter of Samuel and granddaughter of Chukwuma Okonkwo…"
                maxLength={600}
                required
              />
            </div>
            {joinError && <p className="form-error" role="alert">{joinError}</p>}
            <div className="modal__actions">
              <button type="button" className="btn btn--ghost" onClick={() => setJoining(false)} disabled={submitting}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn btn--primary"
                disabled={submitting || !tree || openPlaces.length === 0}
              >
                {submitting ? "Sending request…" : "Send request"}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
