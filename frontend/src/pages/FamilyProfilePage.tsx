import { useEffect, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { PostCard } from "../components/PostCard";
import { useToast } from "../components/Toast";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { FamilyProfile, HomePostRead } from "../lib/types";

export function FamilyProfilePage() {
  const { slug = "" } = useParams();
  const { user } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();

  const [profile, setProfile] = useState<FamilyProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(false);
  const [joinNote, setJoinNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError("");
    api<FamilyProfile>(`/discover/families/${slug}`)
      .then(setProfile)
      .catch((err) => setError(err instanceof Error ? err.message : "This house is not in the atlas."))
      .finally(() => setLoading(false));
  }, [slug]);

  async function toggleFollow() {
    if (!user) {
      navigate("/auth");
      return;
    }
    if (!profile) return;
    const res = await api<{ following: boolean; followers: number }>(`/discover/families/${slug}/follow`, { method: "POST" });
    setProfile({
      ...profile,
      viewer_following: res.following,
      family: { ...profile.family, followers: res.followers, is_following: res.following },
    });
  }

  async function requestJoin(e: FormEvent) {
    e.preventDefault();
    if (!user || !profile) return;
    setSubmitting(true);
    try {
      const tree = await api<{ nodes: { id: number; claimed: boolean }[] }>(`/discover/families/${slug}/tree`);
      const unclaimed = tree.nodes.find((n) => !n.claimed);
      if (!unclaimed) throw new Error("No open places remain in this house.");
      await api("/auth/lobby-attach", {
        method: "POST",
        body: { claimed_node_id: unclaimed.id, relationship_note: joinNote },
      });
      push("Your request is in review. Two keepers will vouch for you.");
      setJoining(false);
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not send the request.", "error");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="shell">
        <div className="skeleton" style={{ height: 220, marginBottom: 20 }} />
        <div className="skeleton" style={{ height: 320 }} />
      </div>
    );
  }

  if (error || !profile) {
    return (
      <div className="shell">
        <div className="empty">
          <h3>House not found</h3>
          <p>{error}</p>
        </div>
      </div>
    );
  }

  const { family } = profile;

  return (
    <div className="shell">
      <div className={`profile-cover cover-${family.cover_theme}`}>
        {family.photo_thumb_url && (
          <img
            src={family.photo_thumb_url}
            alt=""
            style={{ width: 72, height: 72, borderRadius: "50%", objectFit: "cover", border: "3px solid rgba(255,255,255,0.65)", marginBottom: 14 }}
          />
        )}
        <p style={{ opacity: 0.8, fontSize: 13, textTransform: "uppercase", letterSpacing: "0.14em" }}>
          Family house · Legacy rank #{family.legacy_rank}
        </p>
        <h1>{family.name}</h1>
        {family.motto && <div className="motto">“{family.motto}”</div>}
        <div className="meta">
          <span>{family.hometown}</span>
          {family.founded_year && <span>est. {family.founded_year}</span>}
          <span>{family.generations} generations</span>
          <span>{family.lives} lives</span>
          <span>{family.followers} followers</span>
        </div>
      </div>

      <div className="profile-grid">
        <div className="profile-stories">
          <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 6 }}>
            <button className={`btn ${profile.viewer_following ? "btn--subtle" : "btn--primary"}`} onClick={toggleFollow}>
              {profile.viewer_following ? "Following ✓" : "Follow this house"}
            </button>
            {profile.viewer_can_join && (
              <button className="btn btn--ghost" onClick={() => (user ? setJoining(true) : navigate("/auth"))}>
                Request to join
              </button>
            )}
          </div>

          {profile.origin_story && (
            <div className="panel">
              <h3>The origin story</h3>
              <p style={{ color: "var(--text-2)", whiteSpace: "pre-wrap" }}>{profile.origin_story}</p>
            </div>
          )}

          {profile.stories.map((story) => {
            const post: HomePostRead = {
              id: story.id,
              title: story.title,
              body: story.body,
              category: story.category,
              visibility: "public",
              author_id: 0,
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
              cover_theme: family.cover_theme,
              source: "discover",
              is_mine: false,
              can_delete: false,
            };
            return <PostCard key={story.id} post={post} initialComments={story.comments} />;
          })}
          {profile.stories.length === 0 && (
            <div className="empty">
              <h3>No public stories yet</h3>
              <p>This house hasn't shared any stories to its public archive.</p>
            </div>
          )}
        </div>

        <div className="profile-side">
          <div className="panel">
            <h3>Generations</h3>
            <div className="gen-list">
              {profile.generation_breakdown.map((gen) => (
                <div className="stat-row" key={gen.generation}>
                  <span>{gen.label}</span>
                  <b>{gen.count} lives</b>
                </div>
              ))}
            </div>
          </div>
          <div className="panel">
            <h3>Branches</h3>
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
        </div>
      </div>

      {joining && (
        <div className="modal-backdrop" onClick={() => setJoining(false)}>
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ marginBottom: 6 }}>Request to join {family.name}</h2>
            <p className="muted small" style={{ marginBottom: 16 }}>
              Two keepers — one a relative on your branch — must vouch for you before you can read the private tree.
            </p>
            <form onSubmit={requestJoin}>
              <div className="field">
                <label>How do you belong to this family?</label>
                <textarea className="textarea" value={joinNote} onChange={(e) => setJoinNote(e.target.value)} required />
              </div>
              <button className="btn btn--primary btn--block" type="submit" disabled={submitting}>
                {submitting ? "Sending…" : "Send request"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
