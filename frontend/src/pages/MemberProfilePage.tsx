import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { PostCard } from "../components/PostCard";
import { ShieldIcon } from "../components/icons";
import { api } from "../lib/api";
import { generationPosition, lifespan } from "../lib/format";
import type { HomePostRead, MemberProfile, PostRead } from "../lib/types";

export function MemberProfilePage() {
  const { nodeId = "" } = useParams();
  const [profile, setProfile] = useState<MemberProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    return api<MemberProfile>(`/tree/members/${nodeId}`)
      .then(setProfile)
      .catch((err) =>
        setError(err instanceof Error ? err.message : "Could not load this family member.")
      )
      .finally(() => setLoading(false));
  }, [nodeId]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading) {
    return (
      <div className="shell member-profile-page">
        <div className="skeleton" style={{ height: 230, borderRadius: 12, marginBottom: 16 }} />
        <div className="skeleton" style={{ height: 260, borderRadius: 12 }} />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="shell member-profile-page">
        <div className="state-card state-card--wide" role="alert">
          <span className="state-card__icon"><ShieldIcon size={24} /></span>
          <h1>Profile unavailable</h1>
          <p className="muted">{error || "This family member isn’t in your house."}</p>
          <div className="state-card__actions">
            <Link to="/tree" className="btn btn--primary">Back to tree</Link>
            <Link to="/" className="btn btn--ghost">Home</Link>
          </div>
        </div>
      </div>
    );
  }

  const { node } = profile;
  const toHomePost = (post: PostRead): HomePostRead => ({
    id: post.id,
    title: post.title,
    body: post.body,
    category: post.category,
    visibility: post.visibility,
    author_id: post.author_id,
    author_name: post.author_name,
    author_role: post.author_role,
    author_photo_url: post.author_photo_url,
    author_node_id: post.author_node_id,
    branch_name: post.branch_name,
    media: post.media,
    created_at: post.created_at,
    reactions: post.reactions,
    comments_count: post.comments_count,
    viewer_reacted: post.viewer_reacted,
    tree_id: profile.tree_id,
    tree_name: profile.tree_name,
    tree_slug: profile.tree_slug,
    tree_visibility: profile.tree_visibility,
    cover_theme: profile.cover_theme,
    source: "family",
    is_mine: post.is_mine,
    can_delete: post.can_delete,
    viewer_follows: false,
  });

  return (
    <div className="shell member-profile-page">
      <div className="member-profile__back">
        <Link to="/tree" className="link small">← Back to family tree</Link>
      </div>

      <section className="card member-profile-hero">
        <div className="member-profile-hero__main">
          <Avatar name={node.full_name} photoUrl={node.photo_thumb_url ?? node.photo_url} size="lg" />
          <div className="member-profile-hero__copy">
            <div className="member-profile-hero__name">
              <h1>{node.full_name}</h1>
              {profile.is_you && <span className="badge badge--family">You</span>}
              {profile.claimed ? (
                profile.role === "tree_admin" ? (
                  <span className="badge badge--neutral">Keeper</span>
                ) : (
                  <span className="badge badge--neutral">Family member</span>
                )
              ) : (
                <span className="badge badge--unclaimed">Open place</span>
              )}
            </div>
            <p className="member-profile-hero__meta muted small">
              {[
                profile.relationship &&
                  (profile.relationship === "you" ? "This is you" : `Your ${profile.relationship}`),
                generationPosition(node.generation),
                lifespan(node),
                node.spouse_name ? `Partner: ${node.spouse_name}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p className="small muted member-profile-hero__house">
              {profile.tree_name}
              {profile.branch ? ` · ${profile.branch.full_name} branch` : ""}
              {profile.hometown ? ` · ${profile.hometown}` : ""}
            </p>

            {profile.bio && <p className="member-profile-hero__bio">{profile.bio}</p>}
            {profile.life_story && (
              <div className="member-profile-hero__story">
                <p className="eyebrow">About</p>
                <p>{profile.life_story}</p>
              </div>
            )}
            {!profile.claimed && (
              <p className="member-profile-hero__open small muted">
                This place hasn’t been claimed yet. When a relative joins the family, their profile
                and posts will appear here.
              </p>
            )}

            <div className="member-profile-hero__stats">
              <span><b>{profile.stats.shared_posts}</b> shared posts</span>
              <span><b>{profile.stats.active_stories}</b> active stories</span>
              {profile.joined_at && (
                <span>
                  Joined{" "}
                  <b>
                    {new Date(profile.joined_at).toLocaleDateString(undefined, {
                      month: "short",
                      year: "numeric",
                    })}
                  </b>
                </span>
              )}
            </div>

            <div className="member-profile-hero__actions">
              {profile.is_you && (
                <Link to="/settings" className="btn btn--ghost btn--sm">Edit your details</Link>
              )}
              {profile.viewer_can_manage && !profile.is_you && (
                <Link to="/tree" className="btn btn--ghost btn--sm">Edit on the tree</Link>
              )}
              {profile.tree_visibility === "public" && (
                <Link to={`/families/${profile.tree_slug}`} className="btn btn--ghost btn--sm">
                  Public house page
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="member-profile__posts">
        <div className="section-title">
          <h2>Shared posts</h2>
          <span className="small muted">
            {profile.stats.shared_posts} {profile.stats.shared_posts === 1 ? "post" : "posts"}
          </span>
        </div>
        {profile.recent_posts.length === 0 ? (
          <div className="state-card">
            <h3>No shared posts yet</h3>
            <p className="muted">
              {profile.claimed
                ? "When they share an update with the family, it will appear here."
                : "Posts will appear here once this place is claimed."}
            </p>
          </div>
        ) : (
          <div className="stack">
            {profile.recent_posts.map((post) => (
              <PostCard
                key={post.id}
                post={toHomePost(post)}
                viewerInHouse
                onDeleted={() =>
                  setProfile((prev) =>
                    prev
                      ? {
                          ...prev,
                          stats: {
                            ...prev.stats,
                            shared_posts: Math.max(0, prev.stats.shared_posts - 1),
                          },
                          recent_posts: prev.recent_posts.filter((item) => item.id !== post.id),
                        }
                      : prev
                  )
                }
                onUpdated={(updated) =>
                  setProfile((prev) =>
                    prev
                      ? {
                          ...prev,
                          recent_posts: prev.recent_posts.map((item) =>
                            item.id === updated.id
                              ? {
                                  ...item,
                                  title: updated.title,
                                  body: updated.body,
                                  category: updated.category,
                                  visibility: updated.visibility,
                                  media: updated.media,
                                  reactions: updated.reactions,
                                  comments_count: updated.comments_count,
                                  viewer_reacted: updated.viewer_reacted,
                                }
                              : item
                          ),
                        }
                      : prev
                  )
                }
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
