import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { Composer } from "../components/Composer";
import { FamilyProfileEditor } from "../components/FamilyProfileEditor";
import { FoundHouseModal } from "../components/FoundHouseModal";
import { HouseCard, houseCrest } from "../components/HouseCard";
import { InviteModal } from "../components/InviteModal";
import { PostCard } from "../components/PostCard";
import { StoryTray } from "../components/StoryTray";
import { useToast } from "../components/Toast";
import { AtlasIcon, PlusIcon, ShieldIcon, SparkIcon, UserIcon } from "../components/icons";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type {
  DirectoryFamilyCard,
  FamilyDirectoryResponse,
  HomeFeedResponse,
  HomePostRead,
  PostRead,
  TreePayload,
} from "../lib/types";

export function HomePage() {
  const { user, activeHouse } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();
  const memberships = user?.memberships ?? [];
  const isMember = memberships.length > 0;
  const isExplorer = !isMember && user?.status === "active";

  const [founding, setFounding] = useState(false);
  const [composing, setComposing] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);

  const [tree, setTree] = useState<TreePayload | null>(null);
  const [posts, setPosts] = useState<HomePostRead[]>([]);
  const [cursor, setCursor] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");

  const [suggestions, setSuggestions] = useState<DirectoryFamilyCard[]>([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);

  const loadTree = useCallback(async () => {
    if (!isMember) {
      setTree(null);
      return;
    }
    try {
      setTree(await api<TreePayload>("/tree"));
    } catch {
      /* the house card is optional */
    }
  }, [isMember, activeHouse]);

  useEffect(() => {
    loadTree();
  }, [loadTree]);

  const loadInitial = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api<HomeFeedResponse>("/feed/home", { params: { limit: 20 } });
      setPosts(res.items);
      setCursor(res.next_cursor);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn’t load your feed.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadInitial();
  }, [loadInitial]);

  const loadSuggestions = useCallback(async () => {
    if (!isExplorer) {
      setSuggestions([]);
      return;
    }
    setSuggestionsLoading(true);
    try {
      const res = await api<FamilyDirectoryResponse>("/discover/families", {
        params: { sort: "legacy", limit: 12 },
      });
      setSuggestions(res.items.filter((card) => !card.is_following).slice(0, 3));
    } catch {
      /* suggestions are optional */
    } finally {
      setSuggestionsLoading(false);
    }
  }, [isExplorer]);

  useEffect(() => {
    loadSuggestions();
  }, [loadSuggestions]);

  async function loadMore() {
    if (loadingMore || cursor == null) return;
    setLoadingMore(true);
    try {
      const res = await api<HomeFeedResponse>("/feed/home", {
        params: { limit: 20, before_id: cursor },
      });
      setPosts((prev) => {
        const seen = new Set(prev.map((post) => post.id));
        return [...prev, ...res.items.filter((post) => !seen.has(post.id))];
      });
      setCursor(res.next_cursor);
    } catch (err) {
      push(err instanceof Error ? err.message : "Couldn’t load more posts.", "error");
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
      tree_visibility: tree.visibility,
      cover_theme: tree.cover_theme,
      source: "family",
      viewer_follows: false,
    };
    setPosts((prev) => [homePost, ...prev]);
  }

  function handleDeleted(id: number) {
    setPosts((prev) => prev.filter((post) => post.id !== id));
  }

  function handleUpdated(updated: HomePostRead) {
    setPosts((prev) => prev.map((post) => (post.id === updated.id ? updated : post)));
  }

  function handleFollowChange(slug: string, following: boolean) {
    if (following) {
      setPosts((prev) =>
        prev.map((post) =>
          post.tree_slug === slug
            ? {
                ...post,
                viewer_follows: true,
                source: post.source === "discover" ? ("following" as const) : post.source,
              }
            : post
        )
      );
      loadSuggestions();
      return;
    }
    loadSuggestions();
    loadInitial();
  }

  async function toggleSuggestionFollow(card: DirectoryFamilyCard) {
    try {
      const res = await api<{ following: boolean; followers: number }>(
        `/discover/families/${card.slug}/follow`,
        { method: "POST" }
      );
      setSuggestions((prev) =>
        prev.map((item) =>
          item.slug === card.slug
            ? { ...item, is_following: res.following, followers: res.followers }
            : item
        )
      );
      push(res.following ? `Following ${card.name}.` : `Unfollowed ${card.name}.`);
      loadInitial();
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not update follow.", "error");
    }
  }

  const firstName = user?.full_name.split(" ")[0] ?? "there";
  const crest = tree ? houseCrest(tree.name) : "";

  return (
    <div className="shell home">
      <div className="home-layout">
        <div className="feed">
          {isMember && tree && <StoryTray tree={tree} />}

          {isMember && tree ? (
            <div className="composer-trigger">
              <Link to="/profile" aria-label="View your profile" className="composer-trigger__avatar">
                <Avatar
                  name={user!.full_name}
                  photoUrl={
                    tree.nodes.find((node) => node.is_you)?.photo_thumb_url ??
                    user!.node?.photo_thumb_url
                  }
                />
              </Link>
              <button type="button" className="composer-trigger__textbtn" onClick={() => setComposing(true)}>
                <span className="composer-trigger__text">What's on your mind, {firstName}?</span>
                <span className="btn btn--primary btn--sm" aria-hidden="true">
                  Post
                </span>
              </button>
            </div>
          ) : (
            <section className="home-banner">
              <div className="home-banner__copy">
                <h2>Find your family</h2>
                <p className="muted small">
                  Follow family houses or start one of your own.
                </p>
              </div>
              <div className="home-banner__actions">
                <button type="button" className="btn btn--primary" onClick={() => setFounding(true)}>
                  <PlusIcon size={16} /> Start a family house
                </button>
                <Link to="/atlas" className="btn btn--ghost">
                  Explore
                </Link>
              </div>
            </section>
          )}

          {loading ? (
            <div className="stack" aria-label="Loading feed">
              <div className="skeleton" style={{ height: 140, borderRadius: 12 }} />
              <div className="skeleton" style={{ height: 320, borderRadius: 12 }} />
              <div className="skeleton" style={{ height: 280, borderRadius: 12 }} />
            </div>
          ) : error ? (
            <div className="state-card state-card--error" role="alert">
              <h3>Couldn’t load your feed</h3>
              <p className="muted">{error}</p>
              <button type="button" className="btn btn--primary" onClick={loadInitial}>
                Try again
              </button>
            </div>
          ) : posts.length === 0 ? (
            <div className="state-card">
              <span className="state-card__icon">
                <SparkIcon size={24} />
              </span>
              <h3>{isMember ? "No posts yet" : "Your feed is empty"}</h3>
              <p className="muted">
                {isMember
                  ? "Share the first post with your family."
                  : "Follow a family house to see their public posts here."}
              </p>
              <div className="state-card__actions">
                {isMember ? (
                  <button type="button" className="btn btn--primary" onClick={() => setComposing(true)}>
                    Share a post
                  </button>
                ) : (
                  <Link to="/atlas" className="btn btn--primary">
                    Find families
                  </Link>
                )}
                {!isMember && (
                  <button type="button" className="btn btn--ghost" onClick={() => setFounding(true)}>
                    Start a family house
                  </button>
                )}
              </div>
            </div>
          ) : (
            <>
              {posts.map((post) => (
                <PostCard
                  key={post.id}
                  post={post}
                  onDeleted={() => handleDeleted(post.id)}
                  onUpdated={handleUpdated}
                  onFollowChange={(following) => handleFollowChange(post.tree_slug, following)}
                />
              ))}
              {cursor != null && (
                <button
                  type="button"
                  className="btn btn--ghost btn--block"
                  onClick={loadMore}
                  disabled={loadingMore}
                >
                  {loadingMore ? "Loading…" : "Load more"}
                </button>
              )}
            </>
          )}
        </div>

        <aside className="home-side" aria-label="Overview">
          {isMember && tree ? (
            <>
              <section className="side-card">
                <div className={`house-mini__cover cover-${tree.cover_theme}`}>
                  {tree.photo_thumb_url ? <img src={tree.photo_thumb_url} alt="" /> : <span>{crest}</span>}
                </div>
                <h3>{tree.name}</h3>
                <p className="small muted">
                  {tree.hometown || "Family house"}
                  {tree.founded_year ? ` · Est. ${tree.founded_year}` : ""}
                </p>
                {!tree.viewer_has_full_access && tree.viewer_access_branch && (
                  <p className="small muted house-mini__scope">
                    Branch access: {tree.viewer_access_branch.full_name} and descendants
                  </p>
                )}
                <div className="house-mini__stats">
                  <span>
                    <b>{tree.stats.generations}</b> generations
                  </span>
                  <span>
                    <b>{tree.stats.total_nodes}</b> people
                  </span>
                  <span>
                    <b>{tree.stats.branches}</b> branches
                  </span>
                </div>
                {tree.viewer_is_admin && (
                  <button
                    type="button"
                    className="btn btn--subtle btn--sm btn--block house-mini__edit"
                    onClick={() => setEditingProfile(true)}
                  >
                    Edit family profile
                  </button>
                )}
                <div className="house-mini__actions">
                  <Link to="/tree" className="btn btn--primary btn--sm">
                    Open tree
                  </Link>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowInvite(true)}>
                    Invite
                  </button>
                </div>
                {memberships.length > 1 && (
                  <Link to="/profile" className="link small house-mini__all">
                    All houses ({memberships.length})
                  </Link>
                )}
              </section>

              <section className="side-card">
                <h3>Shortcuts</h3>
                <ul className="side-links">
                  <li>
                    <Link to="/lobby">
                      <span className="side-links__icon">
                        <ShieldIcon size={17} />
                      </span>
                      <b>Requests</b>
                    </Link>
                  </li>
                  <li>
                    <Link to="/atlas">
                      <span className="side-links__icon">
                        <AtlasIcon size={17} />
                      </span>
                      <b>Explore families</b>
                    </Link>
                  </li>
                  <li>
                    <Link to="/profile">
                      <span className="side-links__icon">
                        <UserIcon size={17} />
                      </span>
                      <b>Your profile</b>
                    </Link>
                  </li>
                </ul>
              </section>
            </>
          ) : (
            <>
              <section className="side-card">
                <div className="side-card__head">
                  <h3>Suggested families</h3>
                  <Link to="/atlas" className="link small">
                    See all
                  </Link>
                </div>
                {suggestionsLoading ? (
                  <div className="stack">
                    <div className="skeleton" style={{ height: 84, borderRadius: 10 }} />
                    <div className="skeleton" style={{ height: 84, borderRadius: 10 }} />
                  </div>
                ) : suggestions.length > 0 ? (
                  <div className="stack stack--tight">
                    {suggestions.map((card) => (
                      <HouseCard key={card.id} card={card} onFollow={toggleSuggestionFollow} compact />
                    ))}
                  </div>
                ) : (
                  <p className="small muted">No suggestions right now.</p>
                )}
              </section>
              <section className="side-card side-card--cta">
                <h3>Start a family house</h3>
                <p className="small muted">Bring your family together on Kinfolk.</p>
                <button type="button" className="btn btn--primary btn--sm btn--block" onClick={() => setFounding(true)}>
                  Get started
                </button>
              </section>
            </>
          )}
        </aside>
      </div>

      {founding && (
        <FoundHouseModal
          onClose={() => setFounding(false)}
          onCreated={() => {
            setFounding(false);
            navigate("/tree?welcome=1");
          }}
        />
      )}

      {composing && tree && (
        <Composer tree={tree} onClose={() => setComposing(false)} onPosted={handlePosted} />
      )}

      {showInvite && tree && (
        <InviteModal tree={tree} onClose={() => setShowInvite(false)} onChanged={loadTree} />
      )}

      {editingProfile && tree && tree.viewer_is_admin && (
        <FamilyProfileEditor
          tree={tree}
          onClose={() => setEditingProfile(false)}
          onSaved={(updated) => setTree(updated)}
        />
      )}
    </div>
  );
}
