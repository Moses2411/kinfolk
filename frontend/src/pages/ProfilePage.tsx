import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { FoundHouseModal } from "../components/FoundHouseModal";
import { HouseCard, houseCrest } from "../components/HouseCard";
import { PostCard } from "../components/PostCard";
import { useToast } from "../components/Toast";
import { ArrowRightIcon, HeartIcon, PlusIcon, ShieldIcon, SparkIcon } from "../components/icons";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type {
  DirectoryFamilyCard,
  FollowingResponse,
  HomePostRead,
  MediaRead,
  PostRead,
  TreePayload,
  UserProfile,
} from "../lib/types";

export function ProfilePage() {
  const { user, setUser, activeHouse, switchHouse } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const fileRef = useRef<HTMLInputElement>(null);

  const [tree, setTree] = useState<TreePayload | null>(null);
  const [posts, setPosts] = useState<PostRead[]>([]);
  const [following, setFollowing] = useState<DirectoryFamilyCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [followingLoading, setFollowingLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [founding, setFounding] = useState(false);

  const memberships = user?.memberships ?? [];
  const activeMembership =
    memberships.find((item) => item.tree_slug === activeHouse) ?? memberships[0] ?? null;
  const isMember = memberships.length > 0;
  const isActive = user?.status === "active";

  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      setLoading(true);
      try {
        if ((user.memberships ?? []).length > 0) {
          const [treeRes, feed] = await Promise.all([
            api<TreePayload>("/tree").catch(() => null),
            api<{ items: PostRead[] }>("/feed/posts", { params: { mine: "true", limit: 50 } }).catch(() => ({ items: [] })),
          ]);
          if (!active) return;
          setTree(treeRes);
          setPosts(feed.items);
        } else {
          setTree(null);
          setPosts([]);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user, activeHouse]);

  const loadFollowing = useCallback(async () => {
    if (!isActive) {
      setFollowing([]);
      return;
    }
    setFollowingLoading(true);
    try {
      const res = await api<FollowingResponse>("/discover/following");
      setFollowing(res.items);
    } catch {
      /* following shelf is optional */
    } finally {
      setFollowingLoading(false);
    }
  }, [isActive]);

  useEffect(() => {
    loadFollowing();
  }, [loadFollowing]);

  async function changePhoto(file: File) {
    if (!user || !isMember) return;
    const nodeId = tree?.viewer_node_id ?? activeMembership?.node?.id ?? null;
    if (!nodeId) {
      push("Your place in this house is not ready yet.", "error");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const asset = await api<MediaRead>("/media/upload?purpose=profile", {
        method: "POST",
        formData: form,
      });
      await api(`/tree/nodes/${nodeId}/photo`, {
        method: "POST",
        body: { asset_id: asset.id },
      });
      const me = await api<UserProfile>("/auth/me");
      setUser(me);
      push("Profile picture updated.");
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not update your picture.", "error");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function unfollow(card: DirectoryFamilyCard) {
    try {
      const res = await api<{ following: boolean; followers: number }>(
        `/discover/families/${card.slug}/follow`,
        { method: "POST" }
      );
      if (!res.following) {
        setFollowing((prev) => prev.filter((item) => item.slug !== card.slug));
        push(`You unfollowed ${card.name}.`);
      }
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not update follow.", "error");
    }
  }

  if (!user) return null;

  const roleLabel = activeMembership
    ? activeMembership.role === "tree_admin"
      ? "Keeper · Tree admin"
      : "Family member"
    : user.status === "pending_vouch"
      ? "Waiting for a vouch"
      : user.status === "rejected"
        ? "In review"
        : "Explorer";

  function toHomePost(post: PostRead): HomePostRead {
    return {
      ...post,
      tree_id: tree?.tree_id ?? 0,
      tree_name: tree?.name ?? "Family",
      tree_slug: tree?.slug ?? "",
      tree_visibility: tree?.visibility ?? "private",
      cover_theme: tree?.cover_theme ?? "ochre",
      source: "family",
      viewer_follows: false,
    };
  }

  function handlePostUpdated(updated: HomePostRead) {
    setPosts((prev) =>
      prev.map((post) =>
        post.id === updated.id
          ? {
              ...post,
              title: updated.title,
              body: updated.body,
              category: updated.category,
              visibility: updated.visibility,
            }
          : post
      )
    );
  }

  function handlePostDeleted(id: number) {
    setPosts((prev) => prev.filter((post) => post.id !== id));
  }

  const activeNode = activeMembership?.node ?? null;
  const nodeContext = activeNode
    ? `${activeNode.generation === 0 ? "Root of" : activeNode.generation === 1 ? "Branch of" : "Rising generation of"} `
    : null;

  return (
    <div className="shell profile-page">
      <section className="card profile-hero">
        <div className="profile-hero__avatar">
          <Avatar name={user.full_name} photoUrl={activeNode?.photo_thumb_url} size="lg" />
          {isMember && (
            <button
              type="button"
              className="btn btn--subtle btn--sm profile-hero__edit"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? "…" : "Edit photo"}
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(event) => event.target.files?.[0] && changePhoto(event.target.files[0])}
          />
        </div>

        <div className="profile-hero__body">
          <p className="eyebrow">Your profile</p>
          <div className="profile-hero__name">
            <h1>{user.full_name}</h1>
            <span className="badge badge--family">{roleLabel}</span>
            {user.is_platform_admin && (
              <span className="badge badge--moderator"><ShieldIcon size={12} /> Moderator</span>
            )}
          </div>
          <p className="muted">{user.email}</p>
          {nodeContext && (
            <p className="small muted">
              {nodeContext}
              <b style={{ color: "var(--text)" }}>{tree?.name ?? activeMembership?.tree_name ?? "your family house"}</b>
              {activeNode?.spouse_name ? ` · with ${activeNode.spouse_name}` : ""}
            </p>
          )}
          {user.bio && <p className="profile-hero__bio">{user.bio}</p>}
          {user.hometown && <p className="muted small profile-hero__place">{user.hometown}</p>}
        </div>

        <div className="profile-hero__actions">
          <Link to="/settings" className="btn btn--ghost btn--sm">Edit profile &amp; settings</Link>
          {isMember && activeMembership && (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => {
                switchHouse(activeMembership.tree_slug);
                navigate("/tree");
              }}
            >
              Open lineage <ArrowRightIcon size={15} />
            </button>
          )}
        </div>
      </section>

      {user.status === "pending_vouch" && (
        <section className="notice notice--gold">
          <span className="notice__icon"><ShieldIcon size={20} /></span>
          <div>
            <b>Your account is in the waiting room.</b>
            <p className="small muted">
              Two members of the family house need to vouch for you before you can see the tree and
              share posts. You can check your progress at any time.
            </p>
          </div>
          <Link to="/lobby" className="btn btn--primary btn--sm">Go to the waiting room</Link>
        </section>
      )}

      {isMember && (
        <section className="profile-section">
          <div className="section-head">
            <div>
              <p className="eyebrow"><SparkIcon size={14} /> Your heritage</p>
              <h2>Houses you belong to</h2>
            </div>
            {isActive && (
              <button type="button" className="btn btn--ghost btn--sm" onClick={() => setFounding(true)}>
                <PlusIcon size={15} /> Found another house
              </button>
            )}
          </div>
          <div className="membership-grid">
            {memberships.map((membership) => (
              <article
                key={membership.tree_id}
                className={`card membership-card${membership.tree_slug === activeMembership?.tree_slug ? " membership-card--active" : ""}`}
              >
                <div className="membership-card__head">
                  <div className={`membership-card__cover cover-${membership.cover_theme}`}>
                    {houseCrest(membership.tree_name)}
                  </div>
                  <div>
                    <h3>{membership.tree_name}</h3>
                    <p className="small muted">
                      {membership.role === "tree_admin" ? "Keeper" : "Family member"} ·{" "}
                      {membership.tree_visibility === "public" ? "Public house" : "Private house"}
                    </p>
                  </div>
                </div>
                <div className="membership-card__place">
                  <span className="eyebrow">Your place</span>
                  {membership.node ? (
                    <>
                      <b>{membership.node.full_name}</b>
                      <span className="small muted">
                        {membership.node.generation === 0
                          ? "Root of the lineage"
                          : membership.node.generation === 1
                            ? "Branch of the lineage"
                            : `${membership.node.generation} generations deep`}
                        {" · "}joined {new Date(membership.joined_at).toLocaleDateString(undefined, { month: "short", year: "numeric" })}
                      </span>
                    </>
                  ) : (
                    <span className="small muted">Your place will appear here soon.</span>
                  )}
                </div>
                <button
                  type="button"
                  className="btn btn--primary btn--sm btn--block"
                  onClick={() => {
                    switchHouse(membership.tree_slug);
                    navigate("/tree");
                  }}
                >
                  Open lineage <ArrowRightIcon size={15} />
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {isActive && (
        <section className="profile-section">
          <div className="section-head">
            <div>
              <p className="eyebrow"><HeartIcon size={14} /> Following</p>
              <h2>Houses you follow</h2>
            </div>
            <Link to="/atlas" className="btn btn--ghost btn--sm">Find more houses</Link>
          </div>
          {followingLoading ? (
            <div className="house-grid house-grid--shelf">
              {[0, 1, 2].map((item) => (
                <div className="skeleton" style={{ height: 250, borderRadius: 18 }} key={item} />
              ))}
            </div>
          ) : following.length === 0 ? (
            <div className="inline-empty">
              <span className="inline-empty__icon"><HeartIcon size={20} /></span>
              <div>
                <b>You aren’t following any houses yet.</b>
                <p className="small muted">
                  Follow a family house in the Atlas and their public posts will appear on your home feed.
                </p>
              </div>
              <Link to="/atlas" className="btn btn--primary btn--sm">Explore the Atlas</Link>
            </div>
          ) : (
            <div className="house-grid house-grid--shelf">
              {following.map((card) => (
                <HouseCard key={card.id} card={card} onFollow={unfollow} compact />
              ))}
            </div>
          )}
        </section>
      )}

      {isMember ? (
        <section className="feed profile-stories">
          <div className="section-head">
            <div>
              <p className="eyebrow"><SparkIcon size={14} /> Your archive{activeMembership ? ` · ${activeMembership.tree_name}` : ""}</p>
              <h2>My posts{activeMembership ? ` in ${activeMembership.tree_name}` : ""}</h2>
            </div>
            <Link to="/" className="btn btn--ghost btn--sm">
              <PlusIcon size={15} /> Share a post
            </Link>
          </div>
          {loading ? (
            <div className="skeleton" style={{ height: 220, borderRadius: 18 }} />
          ) : posts.length === 0 ? (
            <div className="state-card">
              <span className="state-card__icon"><SparkIcon size={24} /></span>
              <h3>No posts yet</h3>
              <p className="muted">Share your first post from the home feed — it will live here in your permanent archive.</p>
              <Link to="/" className="btn btn--primary">Share your first post</Link>
            </div>
          ) : (
            posts.map((post) => (
              <PostCard
                key={post.id}
                post={toHomePost(post)}
                onUpdated={handlePostUpdated}
                onDeleted={() => handlePostDeleted(post.id)}
              />
            ))
          )}
        </section>
      ) : isActive ? (
        <section className="profile-section">
          <div className="explorer-callout card">
            <div>
              <p className="eyebrow"><SparkIcon size={14} /> Explorer</p>
              <h2>Ready to bring your own family together?</h2>
              <p className="muted">
                You can keep exploring the Atlas for as long as you like. When you’re ready, found
                a family house of your own — it takes a minute, and you become its first keeper.
              </p>
            </div>
            <div className="explorer-callout__actions">
              <button type="button" className="btn btn--primary" onClick={() => setFounding(true)}>
                <PlusIcon size={16} /> Found a family house
              </button>
              <Link to="/atlas" className="btn btn--ghost">Explore the Atlas</Link>
            </div>
          </div>
        </section>
      ) : null}

      {founding && (
        <FoundHouseModal
          onClose={() => setFounding(false)}
          onCreated={() => {
            setFounding(false);
            navigate("/tree?welcome=1");
          }}
        />
      )}
    </div>
  );
}
