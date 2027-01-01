import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ConstellationBackdrop } from "../components/Brand";
import { FoundHouseModal } from "../components/FoundHouseModal";
import { HouseCard } from "../components/HouseCard";
import { useToast } from "../components/Toast";
import { ArrowRightIcon, PlusIcon, SearchIcon, ShieldIcon, SparkIcon } from "../components/icons";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { DirectoryFamilyCard, FamilyDirectoryResponse } from "../lib/types";

const SORTS = [
  { value: "legacy", label: "Legacy" },
  { value: "generations", label: "Longest lineage" },
  { value: "lives", label: "Most lives" },
  { value: "interaction", label: "Most interaction" },
  { value: "newest", label: "Newest" },
];

export function AtlasPage() {
  const { user } = useAuth();
  const { push } = useToast();
  const navigate = useNavigate();

  const [sort, setSort] = useState("legacy");
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [items, setItems] = useState<DirectoryFamilyCard[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const [founding, setFounding] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [query]);

  const load = useCallback(
    async (nextOffset: number, reset: boolean) => {
      if (reset) {
        setLoading(true);
        setError("");
      } else {
        setLoadingMore(true);
      }
      try {
        const res = await api<FamilyDirectoryResponse>("/discover/families", {
          params: { sort, q: debouncedQuery || undefined, limit: 24, offset: nextOffset },
        });
        setItems((prev) => (reset ? res.items : [...prev, ...res.items]));
        setTotal(res.total);
        setOffset(nextOffset + res.items.length);
      } catch (err) {
        if (reset) setError(err instanceof Error ? err.message : "The Atlas could not be reached.");
        else push(err instanceof Error ? err.message : "Could not load more houses.", "error");
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [sort, debouncedQuery, push]
  );

  useEffect(() => {
    load(0, true);
  }, [load]);

  async function toggleFollow(card: DirectoryFamilyCard) {
    if (!user) {
      navigate("/auth?next=%2Fatlas");
      return;
    }
    if (user.status === "pending_vouch") {
      push("You can follow houses once your family vouches for you.");
      navigate("/lobby");
      return;
    }
    if (user.status !== "active") return;
    try {
      const res = await api<{ following: boolean; followers: number }>(
        `/discover/families/${card.slug}/follow`,
        { method: "POST" }
      );
      setItems((prev) =>
        prev.map((item) =>
          item.slug === card.slug
            ? { ...item, is_following: res.following, followers: res.followers }
            : item
        )
      );
      if (res.following) push(`You’re now following ${card.name}.`);
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not update follow.", "error");
    }
  }

  const isPending = user?.status === "pending_vouch";
  const isActive = user?.status === "active";
  const hasHouse = (user?.memberships ?? []).length > 0;

  return (
    <div className="shell atlas">
      <section className="atlas-hero">
        <ConstellationBackdrop className="atlas-hero__constellation" />
        <div className="atlas-hero__copy">
          <p className="eyebrow eyebrow--light"><SparkIcon size={14} /> The Heritage Atlas</p>
          <h1>Discover families. <em>Follow their posts.</em></h1>
          <p className="lede">
            A living directory of family houses who chose to open their doors. Read their public
            posts, follow the houses that move you, and find a branch you might belong to.
          </p>
          <div className="atlas-hero__actions">
            {!user && (
              <>
                <Link to="/auth?mode=signup" className="btn btn--gold">
                  Start your family house <ArrowRightIcon size={16} />
                </Link>
                <Link to="/auth?next=%2Fatlas" className="btn btn--outline-light">
                  Sign in to follow
                </Link>
              </>
            )}
            {isActive && (
              <button type="button" className="btn btn--gold" onClick={() => setFounding(true)}>
                <PlusIcon size={16} /> {hasHouse ? "Found another house" : "Found a family house"}
              </button>
            )}
            {isPending && (
              <Link to="/lobby" className="btn btn--gold">
                <ShieldIcon size={16} /> Go to the waiting room
              </Link>
            )}
          </div>
        </div>
        <div className="atlas-hero__count" aria-live="polite">
          <b>{loading ? "…" : total}</b>
          <span>{total === 1 ? "family house" : "family houses"} open to the world</span>
        </div>
      </section>

      <div className="filters filters--atlas">
        <div className="search-field">
          <SearchIcon size={18} />
          <input
            className="input"
            placeholder="Search by name, hometown or motto…"
            aria-label="Search family houses"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="segmented" role="group" aria-label="Sort family houses">
          {SORTS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={sort === option.value ? "active" : ""}
              onClick={() => setSort(option.value)}
              aria-pressed={sort === option.value}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="house-grid">
          {Array.from({ length: 6 }).map((_, index) => (
            <div className="house-card house-card--skeleton" key={index} aria-hidden="true">
              <div className="skeleton skeleton--cover" />
              <div className="skeleton skeleton--line" />
              <div className="skeleton skeleton--line skeleton--short" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="state-card state-card--error" role="alert">
          <h3>We couldn’t open the Atlas.</h3>
          <p className="muted">{error}</p>
          <button type="button" className="btn btn--primary" onClick={() => load(0, true)}>
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="state-card">
          <span className="state-card__icon"><SearchIcon size={26} /></span>
          <h3>No houses match “{debouncedQuery}”.</h3>
          <p className="muted">Try a different name, hometown or motto — or be the first to plant this branch of the Atlas.</p>
          <div className="state-card__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setQuery("")}>
              Clear search
            </button>
            {!user && (
              <Link to="/auth?mode=signup" className="btn btn--primary">Found your family house</Link>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="house-grid">
            {items.map((card) => (
              <HouseCard key={card.id} card={card} onFollow={toggleFollow} />
            ))}
          </div>
          {offset < total && (
            <button
              type="button"
              className="btn btn--ghost btn--block"
              style={{ marginTop: 20 }}
              onClick={() => load(offset, false)}
              disabled={loadingMore}
            >
              {loadingMore ? "Loading…" : `Load more houses (${total - offset} remaining)`}
            </button>
          )}
        </>
      )}

      {!user && (
        <section className="atlas-invite">
          <div>
            <p className="eyebrow"><SparkIcon size={14} /> Is your family here?</p>
            <h2>Every house in the Atlas began with one name.</h2>
            <p className="muted small">
              Create a free account to follow houses, then found your own family house when you’re
              ready. You decide who sees it — and when.
            </p>
          </div>
          <Link to="/auth?mode=signup" className="btn btn--primary btn--lg">
            Begin your family story <ArrowRightIcon size={17} />
          </Link>
        </section>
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
