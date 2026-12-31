import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { PostCard } from "../components/PostCard";
import { useToast } from "../components/Toast";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { HomePostRead, MediaRead, PostRead, TreePayload, UserProfile } from "../lib/types";

export function ProfilePage() {
  const { user, setUser } = useAuth();
  const { push } = useToast();
  const fileRef = useRef<HTMLInputElement>(null);

  const [tree, setTree] = useState<TreePayload | null>(null);
  const [posts, setPosts] = useState<PostRead[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  const isMember = user?.family_node_id != null;

  useEffect(() => {
    if (!user) return;
    let active = true;
    (async () => {
      setLoading(true);
      try {
        if (user.family_node_id != null) {
          const [t, feed] = await Promise.all([
            api<TreePayload>("/tree"),
            api<{ items: PostRead[] }>("/feed/posts", { params: { mine: "true", limit: 50 } }),
          ]);
          if (!active) return;
          setTree(t);
          setPosts(feed.items);
        }
      } catch {
        /* feed/tree optional on the profile */
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [user]);

  async function changePhoto(file: File) {
    if (!user || !isMember) return;
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const asset = await api<MediaRead>("/media/upload?purpose=profile", {
        method: "POST",
        formData: form,
      });
      await api(`/tree/nodes/${user.family_node_id}/photo`, {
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

  if (!user) return null;

  const roleLabel = user.is_admin
    ? "Tree admin"
    : user.is_verified
      ? "Family member"
      : user.is_explorer
        ? "Explorer"
        : "In review";

  function toHomePost(post: PostRead): HomePostRead {
    return {
      ...post,
      tree_id: tree?.tree_id ?? 0,
      tree_name: tree?.name ?? "Family",
      tree_slug: tree?.slug ?? "",
      cover_theme: tree?.cover_theme ?? "ochre",
      source: "family",
    };
  }

  return (
    <div className="shell">
      <div className="profile-hero panel" style={{ display: "flex", gap: 22, alignItems: "center", flexWrap: "wrap" }}>
        <div style={{ position: "relative" }}>
          <Avatar name={user.full_name} photoUrl={user.node?.photo_thumb_url} size="lg" />
          {isMember && (
            <button
              className="btn btn--subtle btn--sm"
              style={{ position: "absolute", bottom: -8, left: "50%", transform: "translateX(-50%)", whiteSpace: "nowrap" }}
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
            >
              {uploading ? "…" : "Edit"}
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            hidden
            onChange={(e) => e.target.files?.[0] && changePhoto(e.target.files[0])}
          />
        </div>

        <div style={{ flex: 1, minWidth: 220 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <h1 style={{ fontSize: 28 }}>{user.full_name}</h1>
            <span className="badge badge--family">{roleLabel}</span>
            <Link to="/settings" className="btn btn--ghost btn--sm" style={{ marginLeft: "auto" }}>
              Settings
            </Link>
          </div>
          <p className="muted" style={{ marginTop: 4 }}>{user.email}</p>
          {user.node && (
            <p className="muted small" style={{ marginTop: 2 }}>
              {user.node.generation === 0 ? "Root of" : user.node.generation === 1 ? "Branch of" : "Rising generation of"}{" "}
              <b style={{ color: "var(--text)" }}>{tree?.name ?? "the family"}</b>
              {user.node.spouse_name ? ` · with ${user.node.spouse_name}` : ""}
            </p>
          )}
          {user.bio && <p style={{ marginTop: 10, color: "var(--text-2)", maxWidth: "60ch" }}>{user.bio}</p>}
          {user.hometown && <p className="muted small" style={{ marginTop: 4 }}>{user.hometown}</p>}
        </div>
      </div>

      {isMember ? (
        <div className="feed" style={{ marginTop: 26 }}>
          <h2 style={{ fontSize: 22, marginBottom: 4 }}>My stories</h2>
          <p className="muted small" style={{ marginBottom: 16 }}>
            Everything you've shared with the family.
          </p>
          {loading ? (
            <div className="skeleton" style={{ height: 200 }} />
          ) : posts.length === 0 ? (
            <div className="empty">
              <h3>No stories yet</h3>
              <p>Share your first memory from the home feed.</p>
              <Link to="/" className="btn btn--primary">Go to Home</Link>
            </div>
          ) : (
            posts.map((post) => <PostCard key={post.id} post={toHomePost(post)} />)
          )}
        </div>
      ) : (
        <div className="feed" style={{ marginTop: 26 }}>
          <div className="empty">
            <h3>You're an explorer</h3>
            <p>Browse the Atlas, follow houses you love — or found your own family's house.</p>
            <Link to="/atlas" className="btn btn--primary">Open the Heritage Atlas</Link>
          </div>
        </div>
      )}
    </div>
  );
}
