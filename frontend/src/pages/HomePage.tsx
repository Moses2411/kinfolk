import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar } from "../components/Avatar";
import { Composer } from "../components/Composer";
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

function greetingForNow(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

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
      setError(err instanceof Error ? err.message : "Could not load your home feed.");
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
      push(err instanceof Error ? err.message : "Could not load more posts.", "error");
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
      // Posts already on screen from this house are now followed posts.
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
    // Unfollowing changes which posts belong in the feed; reload the first
    // page so the curated backfill and suggestions reflect the server truth.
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
      push(
        res.following
          ? `You’re now following ${card.name}. Their public posts will appear in your feed.`
          : `You unfollowed ${card.name}.`
      );
      loadInitial();
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not update follow.", "error");
    }
  }

  const firstName = user?.full_name.split(" ")[0] ?? "friend";
  const greeting = useMemo(greetingForNow, []);
  const crest = tree ? houseCrest(tree.name) : "";

  return (
    <div className="shell home">
      <div className="home-layout">
        <div className="feed">
          <header className="feed-head">
            <div>
              <p className="eyebrow">{isMember && tree ? tree.name : "Your home"}</p>
              <h1>{greeting}, {firstName}</h1>
              <p className="muted">
                {isMember
                  ? memberships.length > 1
                    ? "Posts from all your family houses and the houses you follow."
                    : "The latest posts from your family house and the houses you follow."
                  : "Public posts from the family houses you follow, gathered in one quiet place."}
              </p>
            </div>
            {isMember && tree && (
              <button type="button" className="btn btn--primary" onClick={() => setComposing(true)}>
                <PlusIcon size={16} /> Share a post
              </button>
            )}
          </header>

          {isMember && tree && <StoryTray tree={tree} />}

          {isMember && tree ? (
            <button type="button" className="composer-trigger" onClick={() => setComposing(true)}>
              <Avatar
                name={user!.full_name}
                photoUrl={
                  tree.nodes.find((node) => node.is_you)?.photo_thumb_url ??
                  user!.node?.photo_thumb_url
                }
              />
              <span className="composer-trigger__text">
                Post a memory, milestone, or update you want to keep…
              </span>
              <span className="btn btn--primary btn--sm" aria-hidden="true">Post</span>
            </button>
          ) : (
            <section className="home-banner">
              <div className="home-banner__copy">
                <p className="eyebrow"><SparkIcon size={14} /> Your family, gathered</p>
                <h2>Found a house for your family</h2>
                <p className="muted small">
                  Start with yourself, then invite relatives when you’re ready. Your tree stays
                  private until you choose to open it to the Atlas.
                </p>
              </div>
              <div className="home-banner__actions">
                <button type="button" className="btn btn--primary" onClick={() => setFounding(true)}>
                  <PlusIcon size={16} /> Found a house
                </button>
                <Link to="/atlas" className="btn btn--ghost">Explore Atlas</Link>
              </div>
            </section>
          )}

          {loading ? (
            <div className="stack" aria-label="Loading your feed">
              <div className="skeleton" style={{ height: 150, borderRadius: 18 }} />
              <div className="skeleton" style={{ height: 300, borderRadius: 18 }} />
              <div className="skeleton" style={{ height: 280, borderRadius: 18 }} />
            </div>
          ) : error ? (
            <div className="state-card state-card--error" role="alert">
              <h3>We couldn’t gather your posts.</h3>
              <p className="muted">{error}</p>
              <button type="button" className="btn btn--primary" onClick={loadInitial}>Try again</button>
            </div>
          ) : posts.length === 0 ? (
            <div className="state-card">
              <span className="state-card__icon"><SparkIcon size={26} /></span>
              <h3>{isMember ? "Your family feed is quiet for now." : "Your feed is waiting for its first post."}</h3>
              <p className="muted">
                {isMember
                  ? "Share the first post — a memory, milestone or photograph — and your family will see it here."
                  : "Follow a family house and their public posts will gather here. You can also found a house of your own whenever you’re ready."}
              </p>
              <div className="state-card__actions">
                {isMember ? (
                  <button type="button" className="btn btn--primary" onClick={() => setComposing(true)}>
                    Share a post
                  </button>
                ) : (
                  <Link to="/atlas" className="btn btn--primary">Find houses to follow</Link>
                )}
                {!isMember && (
                  <button type="button" className="btn btn--ghost" onClick={() => setFounding(true)}>
                    Found your own house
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
                  {loadingMore ? "Loading…" : "Load more posts"}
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
                <p className="eyebrow">
                  {memberships.length > 1 ? "Active family house" : "Your family house"}
                </p>
                <h3>{tree.name}</h3>
                <p className="small muted">
                  {tree.hometown || "Hometown not told yet"}
                  {tree.founded_year ? ` · est. ${tree.founded_year}` : ""}
                </p>
                <div className="house-mini__stats">
                  <span><b>{tree.stats.generations}</b> generations</span>
                  <span><b>{tree.stats.total_nodes}</b> lives</span>
                  <span><b>{tree.stats.claimed_nodes}</b> claimed</span>
                </div>
                <div className="house-mini__actions">
                  <Link to="/tree" className="btn btn--primary btn--sm">Open lineage</Link>
                  <button type="button" className="btn btn--ghost btn--sm" onClick={() => setShowInvite(true)}>
                    Invite family
                  </button>
                </div>
                {memberships.length > 1 && (
                  <Link to="/profile" className="link small house-mini__all">
                    All your houses ({memberships.length})
                  </Link>
                )}
              </section>

              <section className="side-card">
                <h3>Good to know</h3>
                <ul className="side-links">
                  <li>
                    <Link to="/lobby">
                      <span className="side-links__icon"><ShieldIcon size={17} /></span>
                      <span>
                        <b>Vouch queue</b>
                        <small>Welcome relatives waiting at the door</small>
                      </span>
                    </Link>
                  </li>
                  <li>
                    <Link to="/atlas">
                      <span className="side-links__icon"><AtlasIcon size={17} /></span>
                      <span>
                        <b>Heritage Atlas</b>
                        <small>Discover other family houses</small>
                      </span>
                    </Link>
                  </li>
                  <li>
                    <Link to="/profile">
                      <span className="side-links__icon"><UserIcon size={17} /></span>
                      <span>
                        <b>Your profile</b>
                        <small>Your posts and the houses you follow</small>
                      </span>
                    </Link>
                  </li>
                </ul>
              </section>
            </>
          ) : (
            <>
              <section className="side-card">
                <div className="side-card__head">
                  <h3>Houses to follow</h3>
                  <Link to="/atlas" className="link small">See all</Link>
                </div>
                {suggestionsLoading ? (
                  <div className="stack">
                    <div className="skeleton" style={{ height: 84, borderRadius: 14 }} />
                    <div className="skeleton" style={{ height: 84, borderRadius: 14 }} />
                  </div>
                ) : suggestions.length > 0 ? (
                  <div className="stack stack--tight">
                    {suggestions.map((card) => (
                      <HouseCard key={card.id} card={card} onFollow={toggleSuggestionFollow} compact />
                    ))}
                  </div>
                ) : (
                  <p className="small muted">
                    You’re following every house in the Atlas for now — new families join all the time.
                  </p>
                )}
              </section>
              <section className="side-card side-card--cta">
                <span className="side-card__icon"><SparkIcon size={22} /></span>
                <h3>Have a tree to bring home?</h3>
                <p className="small muted">
                  Found your own family house and invite relatives whenever you’re ready.
                </p>
                <button type="button" className="btn btn--primary btn--sm btn--block" onClick={() => setFounding(true)}>
                  Found a house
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
    </div>
  );
}
