import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BrandLink, Wordmark } from "../components/Brand";
import { HouseCard, houseCrest } from "../components/HouseCard";
import { NavBar } from "../components/NavBar";
import { useAuth } from "../lib/auth";
import { categoryLabel, timeAgo } from "../lib/format";
import { api } from "../lib/api";
import type { AtlasHighlights, DirectoryFamilyCard } from "../lib/types";
import {
  CommentIcon,
  PlusIcon,
  ShareIcon,
  SparkIcon,
} from "../components/icons";

export function LandingPage() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [data, setData] = useState<AtlasHighlights | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api<AtlasHighlights>("/discover/highlights");
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the Atlas.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (location.hash) {
      const id = location.hash.slice(1);
      const timer = window.setTimeout(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 60);
      return () => window.clearTimeout(timer);
    }
    window.scrollTo({ top: 0 });
    return undefined;
  }, [location.hash, location.key]);

  function handleGuestFollow(card: DirectoryFamilyCard) {
    if (user) {
      navigate(`/families/${card.slug}`);
    } else {
      navigate(`/auth?mode=signup&next=${encodeURIComponent(`/families/${card.slug}`)}`);
    }
  }

  const stats = data?.stats;
  const featured = data?.featured ?? [];
  const stories = data?.stories ?? [];
  const heroHouse = featured[0];
  const heroStory = stories[0];
  const previewAuthor = heroStory?.author_name ?? "Ada Okonkwo";
  const previewHouse = heroHouse?.name ?? "The Okonkwo Family";
  const previewTitle = heroStory?.title || "Sunday at Grandma’s house";
  const previewBody = heroStory?.body
    ? `${heroStory.body.slice(0, 128)}${heroStory.body.length > 128 ? "…" : ""}`
    : "The whole family gathered around the table again.";

  return (
    <div className="landing landing--social">
      <NavBar />

      <main id="main">
        <section className="lp-hero">
          <div className="lp-hero__copy">
            <h1>Your family. One place to share.</h1>
            <p className="lp-hero__sub">
              Post photos, share 24-hour stories, and keep your family tree together — privately or
              with the world.
            </p>
            <div className="lp-hero__actions">
              <Link to="/auth?mode=signup" className="btn btn--primary btn--lg">
                Create account
              </Link>
              <Link to="/atlas" className="btn btn--ghost btn--lg">
                Explore families
              </Link>
            </div>
            <dl className="lp-stats">
              <div>
                <dt>{stats ? stats.houses : "—"}</dt>
                <dd>Families</dd>
              </div>
              <div>
                <dt>{stats ? stats.lives : "—"}</dt>
                <dd>People</dd>
              </div>
              <div>
                <dt>{stats ? stats.stories : "—"}</dt>
                <dd>Posts</dd>
              </div>
            </dl>
          </div>

          <div className="lp-phone" aria-hidden="true">
            <div className="lp-phone__screen">
              <div className="lp-phone__bar">
                <Wordmark />
                <span className="lp-phone__dot" />
              </div>
              <div className="lp-stories">
                <span className="lp-story lp-story--add">
                  <PlusIcon size={16} />
                </span>
                {featured.slice(0, 4).map((card) => (
                  <span className="lp-story" key={card.id}>
                    <span className="lp-story__ring">
                      {card.photo_thumb_url ? (
                        <img src={card.photo_thumb_url} alt="" />
                      ) : (
                        <span>{houseCrest(card.name)}</span>
                      )}
                    </span>
                  </span>
                ))}
              </div>
              <article className="lp-post">
                <div className="lp-post__head">
                  <span className="lp-post__avatar">{previewAuthor.slice(0, 1)}</span>
                  <div>
                    <b>{previewAuthor}</b>
                    <small>
                      {previewHouse}
                      {heroStory ? ` · ${timeAgo(heroStory.created_at)}` : ""}
                    </small>
                  </div>
                </div>
                <div
                  className={`lp-post__media cover-${
                    heroStory?.cover_theme ?? heroHouse?.cover_theme ?? "ochre"
                  }`}
                >
                  {heroStory?.image_url ? (
                    <img src={heroStory.image_url} alt="" />
                  ) : (
                    <span>{heroHouse ? houseCrest(heroHouse.name) : "K"}</span>
                  )}
                </div>
                <div className="lp-post__body">
                  <b>{previewTitle}</b>
                  <p>{previewBody}</p>
                </div>
                <div className="lp-post__actions">
                  <span>
                    <span aria-hidden="true" className="emoji-sign">🌳</span> {heroStory?.reactions ?? 12}
                  </span>
                  <span>
                    <CommentIcon size={17} /> {heroStory?.comments_count ?? 3}
                  </span>
                  <span>
                    <ShareIcon size={17} />
                  </span>
                </div>
              </article>
            </div>
          </div>
        </section>

        <section className="lp-section lp-section--tint" id="houses">
          <div className="lp-section__head">
            <div>
              <h2>Families on Kinfolk</h2>
              <p>Public houses from the Atlas.</p>
            </div>
            <Link to="/atlas" className="lp-more">
              See all
            </Link>
          </div>

          {loading ? (
            <div className="house-grid">
              {[0, 1, 2].map((item) => (
                <div className="house-card house-card--skeleton" key={item} aria-hidden="true">
                  <div className="skeleton skeleton--cover" />
                  <div className="skeleton skeleton--line" />
                  <div className="skeleton skeleton--line skeleton--short" />
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="state-card" role="alert">
              <h3>Couldn’t load families</h3>
              <p className="muted">{error}</p>
              <button type="button" className="btn btn--primary" onClick={load}>
                Try again
              </button>
            </div>
          ) : featured.length === 0 ? (
            <div className="state-card">
              <h3>No public families yet</h3>
              <p className="muted">Create the first family house on Kinfolk.</p>
              <Link to="/auth?mode=signup" className="btn btn--primary">
                Create account
              </Link>
            </div>
          ) : (
            <div className="house-grid">
              {featured.map((card) => (
                <HouseCard
                  key={card.id}
                  card={{ ...card, is_following: false }}
                  onFollow={handleGuestFollow}
                  followLabel="Follow"
                />
              ))}
            </div>
          )}
        </section>

        <section className="lp-section" id="stories">
          <div className="lp-section__head">
            <div>
              <h2>Recent posts</h2>
              <p>Publicly shared by families on Kinfolk.</p>
            </div>
          </div>

          {loading ? (
            <div className="story-grid">
              {[0, 1].map((item) => (
                <div className="story-card story-card--skeleton" key={item} aria-hidden="true">
                  <div className="skeleton skeleton--cover" />
                  <div className="skeleton skeleton--line" />
                  <div className="skeleton skeleton--line skeleton--short" />
                </div>
              ))}
            </div>
          ) : stories.length === 0 ? (
            <div className="state-card">
              <span className="state-card__icon">
                <SparkIcon size={24} />
              </span>
              <h3>No public posts yet</h3>
              <p className="muted">Public family posts will appear here.</p>
            </div>
          ) : (
            <div className="story-grid">
              {stories.map((story) => (
                <article className="story-card" key={story.id}>
                  <Link
                    to={`/families/${story.tree_slug}`}
                    className={`story-card__media cover-${story.cover_theme}`}
                    aria-label={`View ${story.tree_name}`}
                  >
                    {story.image_url ? (
                      <img src={story.image_url} alt="" loading="lazy" />
                    ) : (
                      <span className="story-card__glyph">
                        <SparkIcon size={24} />
                      </span>
                    )}
                    <span className="story-card__chip">{categoryLabel(story.category)}</span>
                  </Link>
                  <div className="story-card__body">
                    <h3>
                      <Link to={`/families/${story.tree_slug}`}>{story.title}</Link>
                    </h3>
                    <p>{story.body}</p>
                    <div className="story-card__meta">
                      <Link to={`/families/${story.tree_slug}`} className="story-card__tree">
                        {story.tree_name}
                      </Link>
                      <span className="story-card__dot">·</span>
                      <span>{timeAgo(story.created_at)}</span>
                      <span className="story-card__counts">
                        <span>
                          <span aria-hidden="true" className="emoji-sign">🌳</span> {story.reactions}
                        </span>
                        <span>
                          <CommentIcon size={14} /> {story.comments_count}
                        </span>
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {!user && (
          <section className="lp-cta">
            <div>
              <h2>Bring your family together.</h2>
              <p>Create a private house, invite relatives, and start sharing.</p>
            </div>
            <Link to="/auth?mode=signup" className="btn btn--primary btn--lg">
              Create account
            </Link>
          </section>
        )}
      </main>

      <footer className="lp-footer">
        <div className="lp-footer__inner">
          <BrandLink to="/" />
          <nav aria-label="Footer">
            <Link to="/atlas">Explore</Link>
            <Link to="/auth">Sign in</Link>
            <Link to="/forgot-password">Forgot password</Link>
          </nav>
          <span>© {new Date().getFullYear()} Kinfolk</span>
        </div>
      </footer>
    </div>
  );
}
