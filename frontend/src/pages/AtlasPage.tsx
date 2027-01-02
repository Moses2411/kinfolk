import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { FoundHouseModal } from "../components/FoundHouseModal";
import { HouseCard } from "../components/HouseCard";
import { JoinHouseModal } from "../components/JoinHouseModal";
import { useToast } from "../components/Toast";
import { PlusIcon, SearchIcon, ShieldIcon } from "../components/icons";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { DirectoryFamilyCard, FamilyDirectoryResponse } from "../lib/types";

const SORTS = [
  { value: "legacy", label: "Top" },
  { value: "generations", label: "Generations" },
  { value: "lives", label: "Most people" },
  { value: "interaction", label: "Most active" },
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
  const [joinTarget, setJoinTarget] = useState<DirectoryFamilyCard | null>(null);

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
        if (reset) setError(err instanceof Error ? err.message : "Couldn’t load families.");
        else push(err instanceof Error ? err.message : "Couldn’t load more families.", "error");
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
      push("You can follow houses once you’re vouched in.");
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
      push(res.following ? `Following ${card.name}.` : `Unfollowed ${card.name}.`);
    } catch (err) {
      push(err instanceof Error ? err.message : "Couldn’t update follow.", "error");
    }
  }

  const isPending = user?.status === "pending_vouch";
  const isActive = user?.status === "active";
  const hasHouse = (user?.memberships ?? []).length > 0;

  return (
    <div className="shell explore-page">
      <header className="explore-head">
        <div>
          <h1>Explore</h1>
          <p className="muted">Find public family houses to follow or request to join.</p>
        </div>
        {isActive && (
          <button type="button" className="btn btn--primary" onClick={() => setFounding(true)}>
            <PlusIcon size={16} /> {hasHouse ? "Start another house" : "Start a family house"}
          </button>
        )}
        {isPending && (
          <Link to="/lobby" className="btn btn--ghost">
            <ShieldIcon size={16} /> Requests
          </Link>
        )}
      </header>

      <div className="explore-search">
        <div className="search-field">
          <SearchIcon size={18} />
          <input
            className="input"
            placeholder="Search families, hometowns…"
            aria-label="Search family houses"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="chip-row" role="group" aria-label="Sort family houses">
          {SORTS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`chip ${sort === option.value ? "active" : ""}`}
              onClick={() => setSort(option.value)}
              aria-pressed={sort === option.value}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>

      <p className="explore-meta small muted" aria-live="polite">
        {loading
          ? "Loading…"
          : `${total} ${total === 1 ? "family" : "families"}${
              debouncedQuery ? ` for “${debouncedQuery}”` : ""
            }`}
      </p>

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
          <h3>Couldn’t load families</h3>
          <p className="muted">{error}</p>
          <button type="button" className="btn btn--primary" onClick={() => load(0, true)}>
            Try again
          </button>
        </div>
      ) : items.length === 0 ? (
        <div className="state-card">
          <span className="state-card__icon">
            <SearchIcon size={24} />
          </span>
          <h3>No results for “{debouncedQuery}”</h3>
          <p className="muted">Try another search.</p>
          <div className="state-card__actions">
            <button type="button" className="btn btn--ghost" onClick={() => setQuery("")}>
              Clear search
            </button>
            {!user && (
              <Link to="/auth?mode=signup" className="btn btn--primary">
                Create account
              </Link>
            )}
          </div>
        </div>
      ) : (
        <>
          <div className="house-grid">
            {items.map((card) => (
              <HouseCard
                key={card.id}
                card={card}
                onFollow={toggleFollow}
                onJoin={setJoinTarget}
              />
            ))}
          </div>
          {offset < total && (
            <button
              type="button"
              className="btn btn--ghost btn--block"
              style={{ marginTop: 16 }}
              onClick={() => load(offset, false)}
              disabled={loadingMore}
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          )}
        </>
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

      {joinTarget && (
        <JoinHouseModal
          slug={joinTarget.slug}
          familyName={joinTarget.name}
          onClose={() => setJoinTarget(null)}
        />
      )}
    </div>
  );
}
