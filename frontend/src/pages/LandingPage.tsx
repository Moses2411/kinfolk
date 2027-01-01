import { useCallback, useEffect, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { BrandLink, ConstellationBackdrop, Wordmark } from "../components/Brand";
import { HouseCard, houseCrest } from "../components/HouseCard";
import { NavBar } from "../components/NavBar";
import { useAuth } from "../lib/auth";
import { categoryLabel, timeAgo } from "../lib/format";
import { api } from "../lib/api";
import type { AtlasHighlights, DirectoryFamilyCard } from "../lib/types";
import {
  ArrowRightIcon,
  AtlasIcon,
  CommentIcon,
  HeartIcon,
  LineageIcon,
  LockIcon,
  ShieldIcon,
  SparkIcon,
} from "../components/icons";

const STEPS = [
  {
    n: "01",
    icon: <LineageIcon size={22} />,
    title: "Found your family house",
    body: "Start with yourself. KinFolk shapes the first generations for you, then you add the names, faces and branches as you remember them.",
  },
  {
    n: "02",
    icon: <ShieldIcon size={22} />,
    title: "Invite the family you trust",
    body: "Prepare a place for a relative and send a personal link. Existing members vouch for newcomers, so the archive stays family-only.",
  },
  {
    n: "03",
    icon: <SparkIcon size={22} />,
    title: "Tell the stories that matter",
    body: "Milestones, photographs, recipes, the way Grandma said your name. Keep them private, or open your house to the Heritage Atlas.",
  },
];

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
      setError(err instanceof Error ? err.message : "The Atlas could not be reached.");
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

  return (
    <div className="landing">
      <NavBar />

      <main id="main">
        {/* ------------------------------------------------------------ Hero */}
        <section className="hero">
          <ConstellationBackdrop className="hero__constellation" />
          <div className="hero__glow" aria-hidden="true" />
          <div className="hero__inner">
            <div className="hero__copy">
              <p className="eyebrow eyebrow--light">
                <SparkIcon size={14} /> The living heritage network
              </p>
              <h1>
                Every family has a story <em>worth keeping.</em>
              </h1>
              <p className="hero__lede">
                KinFolk is a living constellation of your family — a private home for the tree,
                the photographs and the stories that bind generations, and a Heritage Atlas to
                share them with the world whenever you are ready.
              </p>
              <div className="hero__cta">
                <Link to="/auth?mode=signup" className="btn btn--gold btn--lg">
                  Found your family house <ArrowRightIcon size={18} />
                </Link>
                <Link to="/atlas" className="btn btn--outline-light btn--lg">
                  Explore the Atlas
                </Link>
              </div>
              <p className="hero__note">
                <LockIcon size={15} /> Free to start · Your tree stays private until you choose to share it
              </p>
            </div>

            <div className="hero__visual" aria-hidden="true">
              <div className="orbit orbit--one" />
              <div className="orbit orbit--two" />
              <div className="hero-card hero-card--house">
                <div className={`hero-card__cover cover-${heroHouse?.cover_theme ?? "ochre"}`}>
                  {heroHouse?.photo_thumb_url ? (
                    <img src={heroHouse.photo_thumb_url} alt="" />
                  ) : (
                    <span>{houseCrest(heroHouse?.name ?? "KinFolk Family")}</span>
                  )}
                </div>
                <div className="hero-card__body">
                  <span className="hero-card__label">Family house</span>
                  <b>{heroHouse?.name ?? "The Okonkwo Lineage"}</b>
                  <span className="hero-card__muted">
                    {heroHouse?.hometown ?? "Ndoni, Nigeria"}
                    {heroHouse?.founded_year ? ` · est. ${heroHouse.founded_year}` : ""}
                  </span>
                  <div className="hero-card__stats">
                    <span><b>{heroHouse?.generations ?? 4}</b> generations</span>
                    <span><b>{heroHouse?.lives ?? 32}</b> lives</span>
                    <span><b>{heroHouse?.stories ?? 12}</b> posts</span>
                  </div>
                </div>
              </div>

              <div className="hero-card hero-card--story">
                <span className="hero-card__label">
                  <SparkIcon size={12} /> {categoryLabel(heroStory?.category ?? "memory")}
                </span>
                <b>{heroStory?.title ?? "The day the whole street came home"}</b>
                <p>{heroStory?.body?.slice(0, 96) ?? "A story from the family archive, kept for the next generation."}</p>
                <div className="hero-card__meta">
                  <span className="avatar-stack">
                    <i>{(heroStory?.author_name ?? "K").slice(0, 1)}</i>
                    <i>{(heroHouse?.name ?? "F").slice(0, 1)}</i>
                  </span>
                  <span>{heroStory ? timeAgo(heroStory.created_at) : "Kept forever"}</span>
                </div>
              </div>

              <div className="hero-pill hero-pill--vouch">
                <span className="hero-pill__icon"><ShieldIcon size={16} /></span>
                <span>
                  <b>Vouched in by family</b>
                  <small>Two relatives welcome every newcomer</small>
                </span>
              </div>
            </div>
          </div>

          <div className="hero__stats" role="list" aria-label="KinFolk at a glance">
            <div role="listitem"><b>{stats ? stats.houses : "—"}</b><span>family houses in the Atlas</span></div>
            <div role="listitem"><b>{stats ? stats.lives : "—"}</b><span>lives remembered</span></div>
            <div role="listitem"><b>{stats ? stats.stories : "—"}</b><span>posts kept</span></div>
            <div role="listitem"><b>{stats ? stats.members : "—"}</b><span>members welcomed home</span></div>
          </div>
        </section>

        {/* ------------------------------------------------------ How it works */}
        <section className="landing-section" id="how-it-works">
          <div className="landing-section__head">
            <p className="eyebrow">How KinFolk works</p>
            <h2>Three quiet steps to bring everyone back together.</h2>
            <p className="lede">
              No spreadsheets. No scattered group chats. Just one place your family can return to,
              year after year.
            </p>
          </div>
          <div className="steps-grid">
            {STEPS.map((step) => (
              <article className="step-card" key={step.n}>
                <div className="step-card__top">
                  <span className="step-card__icon">{step.icon}</span>
                  <span className="step-card__num">{step.n}</span>
                </div>
                <h3>{step.title}</h3>
                <p>{step.body}</p>
              </article>
            ))}
          </div>
        </section>

        {/* ---------------------------------------------------- Featured houses */}
        <section className="landing-section landing-section--alt" id="houses">
          <div className="landing-section__head landing-section__head--row">
            <div>
              <p className="eyebrow">From the Heritage Atlas</p>
              <h2>Families who opened their doors.</h2>
            </div>
            <Link to="/atlas" className="btn btn--ghost">
              Browse every house <ArrowRightIcon size={16} />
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
            <div className="state-card state-card--error" role="alert">
              <h3>We could not reach the Atlas just now.</h3>
              <p className="muted">{error}</p>
              <button type="button" className="btn btn--primary" onClick={load}>
                Try again
              </button>
            </div>
          ) : featured.length === 0 ? (
            <div className="state-card">
              <Wordmark />
              <h3>The Atlas is waiting for its first family house.</h3>
              <p className="muted">Yours could be the first story told here.</p>
              <Link to="/auth?mode=signup" className="btn btn--primary">
                Found your family house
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

        {/* -------------------------------------------------------------- Posts */}
        <section className="landing-section" id="stories">
          <div className="landing-section__head">
            <p className="eyebrow">Recent public posts</p>
            <h2>Kept by families, shared with care.</h2>
            <p className="lede">
              A photograph from a wedding in 1974. A recipe nobody wrote down until now. The small
              moments that turn a name list into a living heritage.
            </p>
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
              <SparkIcon size={30} />
              <h3>No public posts yet.</h3>
              <p className="muted">When a family chooses to share, their posts will appear here.</p>
              <Link to="/auth?mode=signup" className="btn btn--primary">
                Share your first post
              </Link>
            </div>
          ) : (
            <div className="story-grid">
              {stories.map((story) => (
                <article className="story-card" key={story.id}>
                  <Link
                    to={`/families/${story.tree_slug}`}
                    className={`story-card__media cover-${story.cover_theme}`}
                    aria-label={`Read posts from ${story.tree_name}`}
                  >
                    {story.image_url ? (
                      <img src={story.image_url} alt="" loading="lazy" />
                    ) : (
                      <span className="story-card__glyph">
                        <SparkIcon size={26} />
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
                        <span><HeartIcon size={14} /> {story.reactions}</span>
                        <span><CommentIcon size={14} /> {story.comments_count}</span>
                      </span>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        {/* -------------------------------------------------------- For families */}
        <section className="landing-section landing-section--split">
          <div className="split-card split-card--private">
            <ConstellationBackdrop className="split-card__constellation" />
            <p className="eyebrow eyebrow--light"><LockIcon size={14} /> For your family only</p>
            <h2>A private home for the people who made you.</h2>
            <p>
              Every house has its own front door. Invite relatives with a personal link, and
              existing members vouch for newcomers before the tree opens to them.
            </p>
            <ul className="feature-list feature-list--light">
              <li><ShieldIcon size={18} /> Two-person vouch keeps every branch protected</li>
              <li><LineageIcon size={18} /> An interactive lineage that grows with each generation</li>
              <li><HeartIcon size={18} /> Permanent posts plus quick 24-hour stories in one home</li>
            </ul>
            <Link to="/auth?mode=signup" className="btn btn--gold">
              Start your family house <ArrowRightIcon size={16} />
            </Link>
          </div>
          <div className="split-card split-card--public">
            <p className="eyebrow"><AtlasIcon size={14} /> When you are ready to share</p>
            <h2>Open your door to the Heritage Atlas.</h2>
            <p>
              Keep your house private for as long as you like. When your family is ready, open it
              to the Atlas so relatives you have never met can find you — and follow the story as
              it unfolds.
            </p>
            <ul className="feature-list">
              <li><AtlasIcon size={18} /> A public profile for your house, with your story and motto</li>
              <li><SparkIcon size={18} /> Share public posts that anyone can read and react to</li>
              <li><HeartIcon size={18} /> Followers who celebrate each milestone with you</li>
            </ul>
            <Link to="/atlas" className="btn btn--primary">
              Wander the Atlas <ArrowRightIcon size={16} />
            </Link>
          </div>
        </section>

        {/* --------------------------------------------------------------- CTA */}
        {!user && (
          <section className="landing-cta">
            <ConstellationBackdrop className="landing-cta__constellation" />
            <div className="landing-cta__inner">
              <p className="eyebrow eyebrow--light"><SparkIcon size={14} /> Your family story starts here</p>
              <h2>The next chapter is waiting to be told.</h2>
              <p>Join families everywhere who are keeping their names, faces and stories for the generations still to come.</p>
              <div className="hero__cta">
                <Link to="/auth?mode=signup" className="btn btn--gold btn--lg">
                  Create your free account <ArrowRightIcon size={18} />
                </Link>
                <Link to="/atlas" className="btn btn--outline-light btn--lg">
                  Explore the Atlas
                </Link>
              </div>
            </div>
          </section>
        )}
      </main>

      <footer className="landing-footer">
        <div className="landing-footer__inner">
          <div className="landing-footer__brand">
            <BrandLink to="/" light />
            <p>Every name kept · Every story told · Every generation connected.</p>
          </div>
          <div className="landing-footer__cols">
            <div>
              <h4>Discover</h4>
              <Link to="/atlas">Heritage Atlas</Link>
              <Link to="/#houses">Featured houses</Link>
              <Link to="/#stories">Recent posts</Link>
            </div>
            <div>
              <h4>Begin</h4>
              <Link to="/auth?mode=signup">Create an account</Link>
              <Link to="/auth">Sign in</Link>
              <Link to="/#how-it-works">How it works</Link>
            </div>
            <div>
              <h4>Account</h4>
              <Link to="/forgot-password">Forgot password</Link>
              <Link to="/lobby">Waiting room</Link>
            </div>
          </div>
        </div>
        <div className="landing-footer__base">
          <span>© {new Date().getFullYear()} KinFolk. The living heritage network for every family.</span>
          <span>Made with care for the generations still to come.</span>
        </div>
      </footer>
    </div>
  );
}
