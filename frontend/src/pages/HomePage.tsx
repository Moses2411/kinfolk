import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { Composer } from "../components/Composer";
import { FoundHouseModal } from "../components/FoundHouseModal";
import { PostCard } from "../components/PostCard";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { HomeFeedResponse, HomePostRead, PostRead, TreePayload } from "../lib/types";

export function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const isMember = user?.family_node_id != null;
  const [founding, setFounding] = useState(false);
  const [composing, setComposing] = useState(false);

  const [tree, setTree] = useState<TreePayload | null>(null);
  const [posts, setPosts] = useState<HomePostRead[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!isMember) return;
    api<TreePayload>("/tree").then(setTree).catch(() => {});
  }, [isMember]);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api<HomeFeedResponse>("/feed/home", { params: { limit: 20 } });
      setPosts(res.items);
      setCursor(res.next_cursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your home feed.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  async function loadMore() {
    if (loadingMore || cursor == null) return;
    setLoadingMore(true);
    try {
      const res = await api<HomeFeedResponse>("/feed/home", {
        params: { limit: 20, before_id: cursor },
      });
      setPosts((prev) => {
        const seen = new Set(prev.map((p) => p.id));
        return [...prev, ...res.items.filter((p) => !seen.has(p.id))];
      });
      setCursor(res.next_cursor);
    } catch {
      /* ignore */
    } finally {
      setLoadingMore(false);
    }
  }

  function handlePosted(post: PostRead) {
    if (!tree) return;
    const homePost: HomePostRead = {
      ...post,
      tree_id: tree.tree_id,
      tree_name: tree.name,
      tree_slug: tree.slug,
      cover_theme: tree.cover_theme,
      source: "family",
    };
    setPosts((prev) => [homePost, ...prev]);
  }

  function handleDeleted(id: number) {
    setPosts((prev) => prev.filter((p) => p.id !== id));
  }

  if (loading) {
    return (
      <div className="shell feed">
        <div className="skeleton" style={{ height: 120 }} />
        <div className="skeleton" style={{ height: 320 }} />
        <div className="skeleton" style={{ height: 320 }} />
      </div>
    );
  }

  return (
    <div className="shell">
      <div className="feed">
        {error && <p className="form-error">{error}</p>}

        {isMember && tree ? (
          <div className="composer-trigger" onClick={() => setComposing(true)}>
            <Avatar name={user!.full_name} photoUrl={user!.node?.photo_thumb_url} />
            <span className="composer-trigger__text">Share a memory, milestone, or update…</span>
            <span className="btn btn--primary btn--sm">Post</span>
          </div>
        ) : (
          <div className="panel" style={{ padding: 20 }}>
            <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 14 }}>
              <span className="brand__mark" style={{ width: 44, height: 44, fontSize: 20 }}>K</span>
              <div>
                <h3 style={{ marginBottom: 2 }}>Bring your family together</h3>
                <p className="muted small">Found your family's house and invite the people you love.</p>
              </div>
            </div>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
              <button className="btn btn--primary" onClick={() => setFounding(true)}>
                Start your family
              </button>
              <Link to="/atlas" className="btn btn--ghost">
                Explore the Atlas
              </Link>
            </div>
          </div>
        )}

        {posts.length === 0 && !error && (
          <div className="empty">
            <h3>Nothing here yet</h3>
            <p>Follow a family house in the Atlas and their public stories will appear here.</p>
            <Link to="/atlas" className="btn btn--primary">
              Find families to follow
            </Link>
          </div>
        )}

        {posts.map((post) => (
          <PostCard key={post.id} post={post} onDeleted={() => handleDeleted(post.id)} />
        ))}

        {cursor != null && (
          <button className="btn btn--ghost btn--block" onClick={loadMore} disabled={loadingMore}>
            {loadingMore ? "Loading…" : "Load more stories"}
          </button>
        )}
      </div>

      {founding && <FoundHouseModal onClose={() => setFounding(false)} onCreated={() => navigate("/tree")} />}

      {composing && tree && <Composer tree={tree} onClose={() => setComposing(false)} onPosted={handlePosted} />}
    </div>
  );
}
