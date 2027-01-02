import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { FoundHouseModal } from "../components/FoundHouseModal";
import { houseCrest } from "../components/HouseCard";
import { Modal } from "../components/Modal";
import { PostCard } from "../components/PostCard";
import { useToast } from "../components/Toast";
import { PlusIcon, ShieldIcon, SparkIcon } from "../components/icons";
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
  const [listModal, setListModal] = useState<"houses" | "following" | null>(null);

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
      push("Photo updated.");
    } catch (err) {
      push(err instanceof Error ? err.message : "Couldn’t update your photo.", "error");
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
        push(`Unfollowed ${card.name}.`);
      }
    } catch (err) {
      push(err instanceof Error ? err.message : "Couldn’t update follow.", "error");
    }
  }

  if (!user) return null;

  const roleLabel = activeMembership
    ? activeMembership.role === "tree_admin"
      ? "Keeper"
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
  const metaItems = [
    roleLabel,
    activeMembership?.tree_name ?? null,
    user.hometown || null,
  ].filter(Boolean);

  return (
    <div className="shell profile-page">
      <section className="card profile-head">
        <div className="profile-head__avatar">
          <Avatar name={user.full_name} photoUrl={activeNode?.photo_thumb_url} size="lg" />
          {isMember && (
            <button
              type="button"
              className="profile-photo-btn"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? "…" : "Change photo"}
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

        <div className="profile-head__body">
          <div className="profile-head__name">
            <h1>{user.full_name}</h1>
            {user.is_platform_admin && (
              <span className="badge badge--moderator">
                <ShieldIcon size={12} /> Moderator
              </span>
            )}
          </div>
          <p className="profile-head__meta small muted">{metaItems.join(" · ")}</p>
          {user.bio && <p className="profile-head__bio">{user.bio}</p>}
          <div className="profile-head__stats">
            <button
              type="button"
              className="profile-stat"
              onClick={() => document.getElementById("profile-posts")?.scrollIntoView({ behavior: "smooth", block: "start" })}
            >
              <b>{posts.length}</b> posts
            </button>
            <button type="button" className="profile-stat" onClick={() => setListModal("houses")}>
              <b>{memberships.length}</b> houses
            </button>
            <button type="button" className="profile-stat" onClick={() => setListModal("following")}>
              <b>{following.length}</b> following
            </button>
          </div>
        </div>

        <div className="profile-head__actions">
          <Link to="/settings" className="btn btn--ghost btn--sm">
            Edit profile
          </Link>
          {isMember && activeMembership && (
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => {
                switchHouse(activeMembership.tree_slug);
                navigate("/tree");
              }}
            >
              Open tree
            </button>
          )}
        </div>
      </section>

      {user.status === "pending_vouch" && (
        <section className="notice notice--gold">
          <span className="notice__icon">
            <ShieldIcon size={19} />
          </span>
          <div>
            <b>Waiting for a vouch</b>
            <p className="small muted">
              Two members must vouch for you before you can join the house.
            </p>
          </div>
          <Link to="/lobby" className="btn btn--primary btn--sm">
            Requests
          </Link>
        </section>
      )}

      {isMember && (
        <section className="profile-section">
          <div className="profile-section__head">
            <h2>Your houses</h2>
            {isActive && (
              <button
                type="button"
                className="btn btn--ghost btn--sm"
                onClick={() => setFounding(true)}
              >
                <PlusIcon size={15} /> Start a house
              </button>
            )}
          </div>
          <div className="membership-grid">
            {memberships.map((membership) => (
              <article
                key={membership.tree_id}
                className={`card membership-card${
                  membership.tree_slug === activeMembership?.tree_slug
                    ? " membership-card--active"
                    : ""
                }`}
              >
                <div className="membership-card__head">
                  <div className={`membership-card__cover cover-${membership.cover_theme}`}>
                    {houseCrest(membership.tree_name)}
                  </div>
                  <div>
                    <h3>{membership.tree_name}</h3>
                    <p className="small muted">
                      {membership.role === "tree_admin" ? "Keeper" : "Family member"} ·{" "}
                      {membership.tree_visibility === "public" ? "Public" : "Private"}
                    </p>
                  </div>
                </div>
                <div className="membership-card__place">
                  {membership.node ? (
                    <>
                      <b>{membership.node.full_name}</b>
                      <span className="small muted">
                        {membership.node.generation === 0
                          ? "Root"
                          : membership.node.generation === 1
                            ? "Branch"
                            : `${membership.node.generation} generations deep`}{" "}
                        · joined{" "}
                        {new Date(membership.joined_at).toLocaleDateString(undefined, {
                          month: "short",
                          year: "numeric",
                        })}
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
                  Open tree
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Following list moved into the "following" stat modal (Instagram-style). */}

      {isMember ? (
        <section className="feed profile-stories" id="profile-posts">
          <div className="profile-section__head">
            <h2>Posts</h2>
            <Link to="/" className="btn btn--ghost btn--sm">
              <PlusIcon size={15} /> New post
            </Link>
          </div>
          {loading ? (
            <div className="skeleton" style={{ height: 220, borderRadius: 12 }} />
          ) : posts.length === 0 ? (
            <div className="state-card">
              <span className="state-card__icon">
                <SparkIcon size={22} />
              </span>
              <h3>No posts yet</h3>
              <p className="muted">Posts you share will appear here.</p>
              <Link to="/" className="btn btn--primary">
                Create post
              </Link>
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
              <h2>Start your family tree</h2>
              <p className="muted">Create a family house and invite your relatives.</p>
            </div>
            <div className="explorer-callout__actions">
              <button type="button" className="btn btn--primary" onClick={() => setFounding(true)}>
                <PlusIcon size={16} /> Start a family house
              </button>
              <Link to="/atlas" className="btn btn--ghost">
                Explore
              </Link>
            </div>
          </div>
        </section>
      ) : null}

      {listModal === "houses" && (
        <Modal onClose={() => setListModal(null)} labelledBy="profile-houses-title">
          <div className="modal__head">
            <p className="eyebrow">Profile</p>
            <h2 id="profile-houses-title">Houses</h2>
            <p className="small muted">The family houses you belong to.</p>
          </div>
          {memberships.length === 0 ? (
            <p className="muted">You’re not in a house yet.</p>
          ) : (
            <div className="list-modal__items">
              {memberships.map((membership) => (
                <button
                  key={membership.tree_id}
                  type="button"
                  className="list-row list-row--action"
                  onClick={() => {
                    switchHouse(membership.tree_slug);
                    setListModal(null);
                    navigate("/tree");
                  }}
                >
                  <div className={`list-row__crest cover-${membership.cover_theme}`}>{houseCrest(membership.tree_name)}</div>
                  <div className="list-row__body">
                    <b>{membership.tree_name}</b>
                    <span className="small muted">
                      {membership.role === "tree_admin" ? "Keeper" : "Family member"} · {membership.tree_visibility === "public" ? "Public" : "Private"}
                    </span>
                  </div>
                  <span className="small muted">Open</span>
                </button>
              ))}
            </div>
          )}
          <div className="modal__actions">
            {isActive && (
              <button type="button" className="btn btn--primary btn--sm" onClick={() => { setListModal(null); setFounding(true); }}>
                <PlusIcon size={15} /> Start a house
              </button>
            )}
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setListModal(null)}>Close</button>
          </div>
        </Modal>
      )}

      {listModal === "following" && (
        <Modal onClose={() => setListModal(null)} labelledBy="profile-following-title">
          <div className="modal__head">
            <p className="eyebrow">Profile</p>
            <h2 id="profile-following-title">Following</h2>
            <p className="small muted">Houses you follow. Their public posts appear in your feed.</p>
          </div>
          {followingLoading ? (
            <p className="muted">Loading…</p>
          ) : following.length === 0 ? (
            <div className="inline-empty">
              <span className="inline-empty__icon"><span aria-hidden="true" className="emoji-sign emoji-sign--runner">🏃</span></span>
              <div>
                <b>Not following any houses yet</b>
                <p className="small muted">Follow families to see their public posts in your feed.</p>
              </div>
            </div>
          ) : (
            <div className="list-modal__items">
              {following.map((card) => (
                <div key={card.id} className="list-row">
                  <Link
                    to={`/families/${card.slug}`}
                    className="list-row__link"
                    onClick={() => setListModal(null)}
                  >
                    <div className={`list-row__crest cover-${card.cover_theme}`}>{houseCrest(card.name)}</div>
                    <div className="list-row__body">
                      <b>{card.name}</b>
                      <span className="small muted">{card.lives} people · {card.followers} followers</span>
                    </div>
                  </Link>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => void unfollow(card)}>
                    <span aria-hidden="true" className="emoji-sign emoji-sign--runner">🏃</span> Following
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="modal__actions">
            <Link to="/atlas" className="btn btn--primary btn--sm" onClick={() => setListModal(null)}>Find families</Link>
            <button type="button" className="btn btn--ghost btn--sm" onClick={() => setListModal(null)}>Close</button>
          </div>
        </Modal>
      )}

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
