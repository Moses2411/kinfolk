import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { DirectoryFamilyCard, FamilyDirectoryResponse } from "../lib/types";
import { useToast } from "../components/Toast";
import { FoundHouseModal } from "../components/FoundHouseModal";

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
  const [items, setItems] = useState<DirectoryFamilyCard[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [founding, setFounding] = useState(false);

  const load = useCallback(
    async (nextOffset: number, reset: boolean) => {
      reset ? setLoading(true) : setLoadingMore(true);
      try {
        const res = await api<FamilyDirectoryResponse>("/discover/families", {
          params: { sort, q: query || undefined, limit: 24, offset: nextOffset },
        });
        setItems((prev) => (reset ? res.items : [...prev, ...res.items]));
        setTotal(res.total);
        setOffset(nextOffset + res.items.length);
      } catch {
        /* ignore */
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [sort, query]
  );

  useEffect(() => {
    load(0, true);
  }, [load]);

  async function toggleFollow(card: DirectoryFamilyCard) {
    if (!user) {
      navigate("/auth");
      return;
    }
    try {
      const res = await api<{ following: boolean; followers: number }>(
        `/discover/families/${card.slug}/follow`,
        { method: "POST" }
      );
      setItems((prev) =>
        prev.map((c) => (c.slug === card.slug ? { ...c, is_following: res.following, followers: res.followers } : c))
      );
    } catch (err) {
      push(err instanceof Error ? err.message : "Could not follow.", "error");
    }
  }

  return (
    <div className="shell">
      <div className="page-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap" }}>
        <div>
          <h1>The Heritage Atlas</h1>
          <p>A ranked directory of family houses — find yours, follow the ones you love.</p>
        </div>
        {user?.is_explorer && (
          <button className="btn btn--primary" onClick={() => setFounding(true)}>
            Found a family house
          </button>
        )}
      </div>

      <div className="filters">
        <input className="input" placeholder="Search by name, hometown or motto…" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="segmented">
          {SORTS.map((s) => (
            <button key={s.value} className={sort === s.value ? "active" : ""} onClick={() => setSort(s.value)}>
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="house-grid">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="skeleton" style={{ height: 190 }} />
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="empty">
          <h3>No houses match</h3>
          <p>Try a different name, hometown or motto.</p>
        </div>
      ) : (
        <>
          <div className="house-grid">
            {items.map((card) => (
              <HouseCard key={card.id} card={card} onFollow={toggleFollow} />
            ))}
          </div>
          {offset < total && (
            <button className="btn btn--ghost btn--block" style={{ marginTop: 20 }} onClick={() => load(offset, false)} disabled={loadingMore}>
              {loadingMore ? "Loading…" : "Load more houses"}
            </button>
          )}
        </>
      )}

      {founding && (
        <FoundHouseModal
          onClose={() => setFounding(false)}
          onCreated={(slug) => navigate(`/families/${slug}`)}
        />
      )}
    </div>
  );
}

function HouseCard({ card, onFollow }: { card: DirectoryFamilyCard; onFollow: (card: DirectoryFamilyCard) => void }) {
  const crest = card.name
    .replace(/^(The )/i, "")
    .split(/[\s–-]+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="house-card">
      <Link to={`/families/${card.slug}`} className={`house-card__cover cover-${card.cover_theme}`}>
        {card.photo_thumb_url ? (
          <img
            src={card.photo_thumb_url}
            alt=""
            style={{ width: 56, height: 56, borderRadius: "50%", objectFit: "cover", border: "2px solid rgba(255,255,255,0.65)" }}
          />
        ) : (
          <span className="house-card__crest">{crest}</span>
        )}
      </Link>
      <div>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
          <h3>
            <Link to={`/families/${card.slug}`} style={{ color: "inherit", textDecoration: "none" }}>
              {card.name}
            </Link>
          </h3>
          {card.is_featured && <span className="badge badge--discover">Featured</span>}
        </div>
        {card.motto && <div className="motto">“{card.motto}”</div>}
        <div className="small muted" style={{ marginTop: 4 }}>
          {card.hometown}
          {card.founded_year ? ` · est. ${card.founded_year}` : ""}
        </div>
      </div>
      <div className="house-card__meta">
        <span><b>{card.generations}</b> gen</span>
        <span><b>{card.lives}</b> lives</span>
        <span><b>{card.branches}</b> branches</span>
        <span><b>{card.followers}</b> followers</span>
      </div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button className={`btn btn--sm ${card.is_following ? "btn--subtle" : "btn--primary"}`} onClick={() => onFollow(card)}>
          {card.is_following ? "Following ✓" : "Follow"}
        </button>
        <span className="small muted">Legacy rank #{card.legacy_rank}</span>
      </div>
    </div>
  );
}
