import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { JoinHouseModal } from "../components/JoinHouseModal";
import { Modal } from "../components/Modal";
import { PostCard } from "../components/PostCard";
import { PublicLineage } from "../components/PublicLineage";
import { useToast } from "../components/Toast";
import { LockIcon, ShareIcon, ShieldIcon } from "../components/icons";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { generationPosition, lifespan } from "../lib/format";
import type { FamilyFollowerRead, FamilyFollowersResponse, FamilyProfile, HomePostRead, PublicTreePayload } from "../lib/types";

export function FamilyProfilePage() {
  const { slug = "" } = useParams();
  const { user, switchHouse } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const [profile, setProfile] = useState<FamilyProfile | null>(null);
  const [tree, setTree] = useState<PublicTreePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [followingBusy, setFollowingBusy] = useState(false);
  const [listModal, setListModal] = useState<"people" | "generations" | "followers" | null>(null);
  const [followers, setFollowers] = useState<FamilyFollowerRead[]>([]);
  const [followersLoading, setFollowersLoading] = useState(false);

  // Deep links from a post menu: /families/{slug}?story={id}
  const storyParam = searchParams.get("story");
  const linkedStoryId = storyParam && /^\d+$/.test(storyParam) ? Number(storyParam) : null;
  const hasLinkedStory =
    !!linkedStoryId && !!profile?.stories.some((story) => story.id === linkedStoryId);
  const [flashStory, setFlashStory] = useState<number | null>(null);
  const flashedStoryRef = useRef<number | null>(null);

  const [joining, setJoining] = useState(false);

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

  const nextPath = `/families/${slug}`;

  async function toggleFollow() {
    if (!profile || followingBusy) return;
    if (!user) {
      navigate(`/auth?next=${encodeURIComponent(nextPath)}`);
      return;
    }
    if (user.status === "pending_vouch") {
      push("You can follow houses once you’re vouched in.");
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
      push(err instanceof Error ? err.message : "Couldn’t update follow.", "error");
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
    setJoining(true);
  }

  async function openFollowers() {
    setListModal("followers");
    if (followersLoading) return;
    setFollowersLoading(true);
    try {
      const res = await api<FamilyFollowersResponse>(`/discover/families/${slug}/followers`);
      setFollowers(res.items);
    } catch {
      /* optional */
    } finally {
      setFollowersLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="shell">
        <div className="skeleton" style={{ height: 260, borderRadius: 12, marginBottom: 16 }} />
        <div className="profile-grid">
          <div className="skeleton" style={{ height: 320, borderRadius: 12 }} />
          <div className="skeleton" style={{ height: 220, borderRadius: 12 }} />
        </div>
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="shell">
        <div className="state-card state-card--wide state-card--error" role="alert">
          <span className="state-card__icon">
            <LockIcon size={26} />
          </span>
          <h1>Family not found</h1>
          <p className="muted">{error || "This house is private or no longer available."}</p>
          <div className="state-card__actions">
            <Link to="/atlas" className="btn btn--primary">
              Explore families
            </Link>
            <button type="button" className="btn btn--ghost" onClick={load}>
              Try again
            </button>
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
  const crest = family.name
    .replace(/^The /i, "")
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();

  return (
    <div className="shell house-page">
      <section className="card house-head">
        <div className={`house-head__cover cover-${family.cover_theme}`} aria-hidden="true" />
        <div className="house-head__body">
          <div className="house-head__avatar">
            {family.photo_thumb_url ? (
              <img src={family.photo_thumb_url} alt={`${family.name} crest`} />
            ) : (
              <span>{crest}</span>
            )}
          </div>

          <div className="house-head__info">
            <div className="house-head__title">
              <h1>{family.name}</h1>
              {family.is_featured && <span className="badge badge--family">Featured</span>}
              {profile.viewer_is_member && (
                <span className="badge badge--family">
                  Member{viewerMembership?.role === "tree_admin" ? " · Keeper" : ""}
                </span>
              )}
            </div>
            {family.motto && <p className="house-head__motto">“{family.motto}”</p>}
            <div className="house-head__meta">
              {family.hometown && <span>{family.hometown}</span>}
              {family.founded_year && <span>Est. {family.founded_year}</span>}
              <button type="button" className="profile-stat" onClick={() => setListModal("generations")}>
                <b>{family.generations}</b> generations
              </button>
              <button type="button" className="profile-stat" onClick={() => setListModal("people")}>
                <b>{family.lives}</b> people
              </button>
              <button type="button" className="profile-stat" onClick={() => void openFollowers()}>
                <b>{family.followers}</b> followers
              </button>
            </div>
          </div>

          <div className="house-head__actions">
            <button
              type="button"
              className={`btn ${profile.viewer_following ? "btn--subtle" : "btn--primary"}`}
              onClick={toggleFollow}
              disabled={followingBusy}
              aria-pressed={profile.viewer_following}
            >
              <span aria-hidden="true" className="emoji-sign emoji-sign--runner">🏃</span>
              {profile.viewer_following ? "Following" : isGuest ? "Sign in to follow" : "Follow"}
            </button>
            {!isGuest && profile.viewer_can_join && !requestPending && (
              <button type="button" className="btn btn--ghost" onClick={openJoin}>
                <ShieldIcon size={17} /> Join house
              </button>
            )}
            {requestPending && !profile.viewer_is_member && (
              <Link to="/lobby" className="btn btn--ghost">
                <ShieldIcon size={17} /> Request pending
              </Link>
            )}
            {isGuest && (
              <Link to={`/auth?next=${encodeURIComponent(nextPath)}`} className="btn btn--ghost">
                Sign in to join
              </Link>
            )}
            {profile.viewer_is_member && (
              <button
                type="button"
                className="btn btn--ghost"
                onClick={() => {
                  switchHouse(family.slug);
                  navigate("/tree");
                }}
              >
                Open tree
              </button>
            )}
            <button
              type="button"
              className="btn btn--ghost"
              onClick={() => {
                navigator.clipboard
                  ?.writeText(`${window.location.origin}/families/${family.slug}`)
                  .then(
                    () => push("Link copied."),
                    () => push("Couldn’t copy the link.", "error")
                  );
              }}
            >
              <ShareIcon size={16} /> Share
            </button>
          </div>
        </div>
      </section>

      <div className="profile-grid">
        <div className="profile-stories">
          <section className="house-stories">
            <div className="section-title">
              <h2>Posts</h2>
              <span className="small muted">
                {profile.stories.length} {profile.stories.length === 1 ? "post" : "posts"}
              </span>
            </div>

            {profile.stories.length === 0 ? (
              <div className="state-card">
                <h3>No public posts yet</h3>
                <p className="muted">
                  Follow this house to see future public posts here.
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
                    author_node_id: story.author_node_id ?? null,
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

          {tree && (
            <section className="card lineage-card">
              <div className="section-title">
                <h2>Family tree</h2>
                <span className="small muted">
                  {tree.stats.generations}{" "}
                  {tree.stats.generations === 1 ? "generation" : "generations"}
                </span>
              </div>
              <PublicLineage tree={tree} />
            </section>
          )}
        </div>

        <aside className="profile-side">
          {profile.origin_story && (
            <section className="card origin-card">
              <h3>About</h3>
              <p className="origin-card__text">{profile.origin_story}</p>
            </section>
          )}

          {!profile.viewer_is_member && (
            <section className="card join-card">
              <h3>{requestPending ? "Request pending" : `Join ${family.name}`}</h3>
              {isGuest && (
                <>
                  <p className="small muted">
                    Sign in or create an account to follow this house and request a place.
                  </p>
                  <Link
                    to={`/auth?next=${encodeURIComponent(nextPath)}`}
                    className="btn btn--primary btn--block"
                  >
                    Sign in
                  </Link>
                  <Link
                    to={`/auth?mode=signup&next=${encodeURIComponent(nextPath)}`}
                    className="btn btn--ghost btn--block"
                  >
                    Create account
                  </Link>
                </>
              )}
              {isPending && (
                <>
                  <p className="small muted">Your account is waiting for a vouch.</p>
                  <Link to="/lobby" className="btn btn--primary btn--block">
                    Requests
                  </Link>
                </>
              )}
              {user?.status === "active" && !profile.viewer_is_member && requestPending && (
                <>
                  <p className="small muted">
                    The house keeper and one other family member need to vouch for you.
                  </p>
                  <Link to="/lobby" className="btn btn--primary btn--block">
                    View request
                  </Link>
                </>
              )}
              {user?.status === "active" && !profile.viewer_is_member && !requestPending && (
                <>
                  <p className="small muted">
                    {profile.viewer_can_join
                      ? `${profile.unclaimed_lives} ${
                          profile.unclaimed_lives === 1 ? "place is" : "places are"
                        } open on this tree.`
                      : "This house isn’t accepting new members right now."}
                  </p>
                  {profile.viewer_can_join && profile.unclaimed_lives > 0 && (
                    <button type="button" className="btn btn--primary btn--block" onClick={openJoin}>
                      Request to join
                    </button>
                  )}
                </>
              )}
              {user?.status === "rejected" && (
                <p className="small muted">
                  Your earlier request wasn’t approved. You can still follow this house.
                </p>
              )}
            </section>
          )}

          {profile.generation_breakdown.length > 0 && (
            <section className="card side-section">
              <h3>Generations</h3>
              <div className="gen-list">
                {profile.generation_breakdown.map((gen) => (
                  <div className="stat-row" key={gen.generation}>
                    <span>{gen.label}</span>
                    <b>
                      {gen.count} {gen.count === 1 ? "person" : "people"}
                    </b>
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

      {listModal === "people" && (
        <Modal onClose={() => setListModal(null)} labelledBy="family-people-title">
          <div className="modal__head">
            <p className="eyebrow">{family.name}</p>
            <h2 id="family-people-title">People</h2>
            <p className="small muted">People recorded in this family tree.</p>
          </div>
          {!tree ? (
            <p className="muted">Loading people…</p>
          ) : tree.nodes.length === 0 ? (
            <p className="muted">No people to show yet.</p>
          ) : (
            <div className="list-modal__items">
              {tree.nodes.map((node) => (
                <div key={node.id} className="list-row">
                  <div className={`list-row__crest cover-${family.cover_theme}`}>{(node.full_name || "?").slice(0, 1).toUpperCase()}</div>
                  <div className="list-row__body">
                    <b>{node.full_name}</b>
                    <span className="small muted">
                      {generationPosition(node.generation)}
                      {lifespan(node) ? ` · ${lifespan(node)}` : ""}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="modal__actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setListModal(null)}>Close</button>
          </div>
        </Modal>
      )}

      {listModal === "generations" && (
        <Modal onClose={() => setListModal(null)} labelledBy="family-generations-title">
          <div className="modal__head">
            <p className="eyebrow">{family.name}</p>
            <h2 id="family-generations-title">Generations</h2>
            <p className="small muted">How this family is spread across generations.</p>
          </div>
          {profile.generation_breakdown.length === 0 ? (
            <p className="muted">No generations to show yet.</p>
          ) : (
            <div className="list-modal__items">
              {profile.generation_breakdown.map((gen) => (
                <div key={gen.generation} className="list-row">
                  <div className="list-row__body">
                    <b>{gen.label}</b>
                    <span className="small muted">{gen.count} {gen.count === 1 ? "person" : "people"}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="modal__actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setListModal(null)}>Close</button>
          </div>
        </Modal>
      )}

      {listModal === "followers" && (
        <Modal onClose={() => setListModal(null)} labelledBy="family-followers-title">
          <div className="modal__head">
            <p className="eyebrow">{family.name}</p>
            <h2 id="family-followers-title">Followers</h2>
            <p className="small muted">People following this house.</p>
          </div>
          {followersLoading ? (
            <p className="muted">Loading…</p>
          ) : followers.length === 0 ? (
            <p className="muted">No followers yet.</p>
          ) : (
            <div className="list-modal__items">
              {followers.map((follower) => (
                <div key={follower.user_id} className="list-row">
                  <div className={`list-row__crest cover-${family.cover_theme}`}>{(follower.full_name || "?").slice(0, 1).toUpperCase()}</div>
                  <div className="list-row__body">
                    <b>{follower.full_name}</b>
                    <span className="small muted">Following since {new Date(follower.followed_at).toLocaleDateString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="modal__actions">
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setListModal(null)}>Close</button>
          </div>
        </Modal>
      )}

      {joining && (
        <JoinHouseModal
          slug={slug}
          familyName={family.name}
          tree={tree}
          onClose={() => setJoining(false)}
        />
      )}
    </div>
  );
}
